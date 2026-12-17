/* eslint-disable @typescript-eslint/no-explicit-any */
import { io } from 'socket.io-client';
import type { ErrorCode } from '../game/types.ts';
import type { AnyView } from '../game/view.ts';

export type Role = 'host' | 'player' | 'tv';
export interface Creds {
	code: string;
	role: Role;
	secret?: string;
	playerId?: string;
}
export interface SocketLike {
	on(ev: string, fn: (...a: any[]) => void): void;
	emit(ev: string, ...a: any[]): void;
	connected: boolean;
}

export const CALL_TIMEOUT_MS = 8000;
const keyFor = (role: Role) => `festquiz:creds:${role}`;

export function createSession(
	socket: SocketLike,
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
	timeoutMs: number = CALL_TIMEOUT_MS
) {
	let view = $state<AnyView | null>(null);
	let status = $state<'connecting' | 'online' | 'offline'>(
		socket.connected ? 'online' : 'connecting'
	);
	let creds = $state<Creds | null>(null);
	let lastError = $state<ErrorCode | null>(null);
	let removed = $state(false);
	let role: Role | null = null;
	let offset = 0;

	function load(r: Role): Creds | null {
		try {
			const raw = storage.getItem(keyFor(r));
			return raw ? (JSON.parse(raw) as Creds) : null;
		} catch {
			return null;
		}
	}

	// Calls made while offline (or before resume has settled) wait here, never in
	// socket.io's own send buffer: that one is flushed before our resume and would reach
	// the server on an unauthenticated socket. A queued call whose timeout fired is dropped.
	interface Queued {
		send: () => void;
		expired: () => boolean;
		drop: () => void;
	}
	let queue: Queued[] = [];
	let ready = socket.connected;
	// Bumped on every connect/disconnect so a resume from an earlier connection can't
	// release the queue (it may settle by timeout while we are offline again).
	let connection = 0;
	/** Reactive; incremented on every connect (not on disconnect). */
	let epoch = $state(0);

	function flush() {
		if (!socket.connected) return;
		ready = true;
		const due = queue;
		queue = [];
		for (const q of due) if (!q.expired()) q.send();
	}

	function request<T>(
		event: string,
		payload: unknown,
		direct: boolean,
		callTimeoutMs: number = timeoutMs
	): Promise<{ ok: true } & T> {
		return new Promise((resolve, reject) => {
			let done = false;
			const drop = () => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				reject('notAllowed' as ErrorCode);
			};
			const timer = setTimeout(() => {
				if (done) return;
				done = true;
				lastError = 'timeout';
				reject('timeout' as ErrorCode);
			}, callTimeoutMs);
			const ack = (res: { ok: boolean; error?: ErrorCode } & Record<string, unknown>) => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				if (res?.ok) {
					lastError = null;
					resolve(res as { ok: true } & T);
				} else {
					const err = res?.error ?? 'notAllowed';
					lastError = err;
					reject(err);
				}
			};
			const send = () => {
				if (payload === undefined) socket.emit(event, ack);
				else socket.emit(event, payload, ack);
			};
			if (direct || (socket.connected && ready)) send();
			else queue.push({ send, expired: () => done, drop });
		});
	}

	function call<T = object>(
		event: string,
		payload?: unknown,
		opts?: { timeoutMs?: number }
	): Promise<{ ok: true } & T> {
		return request<T>(event, payload, false, opts?.timeoutMs);
	}

	function remember(c: Creds) {
		storage.setItem(keyFor(c.role), JSON.stringify(c));
		removed = false;
		if (c.role === role) creds = c;
	}

	function forget() {
		if (role) storage.removeItem(keyFor(role));
		creds = null;
	}

	let resumeToken = 0;
	// After a resume the server's state wins, even if its version went backwards
	// (e.g. a restart from an older snapshot): the bind view arrives before the ack.
	let acceptNext: string | null = null;
	/** Resumes with stored creds; resolves once the server has answered (or there was nothing to do). */
	function resume(): Promise<void> {
		if (!role) return Promise.resolve();
		const active = role;
		const c = load(active);
		creds = c;
		if (!c) return Promise.resolve();
		const token = ++resumeToken;
		const current = () => token === resumeToken && role === active;
		const sameStored = () => {
			const s = load(active);
			return !!s && s.code === c.code && s.secret === c.secret;
		};
		acceptNext = c.code;
		return request<{ playerId?: string }>(
			'resume',
			{ code: c.code, role: c.role, secret: c.secret },
			true
		).then(
			(res) => {
				if (current()) acceptNext = null;
				if (!current() || !sameStored()) return;
				if (res.playerId && res.playerId !== c.playerId) remember({ ...c, playerId: res.playerId });
			},
			(err: ErrorCode) => {
				if (current()) acceptNext = null;
				if (!current() || !sameStored()) return;
				if (err === 'unknownGame' || err === 'invalidSecret') {
					storage.removeItem(keyFor(active));
					creds = null;
					view = null;
				}
			}
		);
	}

	function useRole(r: Role) {
		if (role !== r) {
			view = null;
			offset = 0;
			// Calls queued under another role must never go out under this one.
			const stale = queue;
			queue = [];
			for (const q of stale) q.drop();
		}
		role = r;
		removed = false;
		creds = load(r);
		if (socket.connected) resume();
	}

	// One socket.on per event, fanned out to subscribers.
	const subscribers = new Map<string, Set<(...a: any[]) => void>>();
	function subscribe(event: string, fn: (...a: any[]) => void): () => void {
		let set = subscribers.get(event);
		if (!set) {
			const subs = new Set<(...a: any[]) => void>();
			set = subs;
			subscribers.set(event, subs);
			socket.on(event, (...a: any[]) => {
				for (const f of [...subs]) f(...a);
			});
		}
		set.add(fn);
		return () => void set.delete(fn);
	}

	socket.on('connect', () => {
		status = 'online';
		ready = false;
		const mine = ++connection;
		epoch++;
		resume().finally(() => {
			if (mine === connection) flush();
		});
	});
	socket.on('disconnect', () => {
		status = 'offline';
		ready = false;
		connection++;
	});
	socket.on('view', (v: AnyView) => {
		if (role && v.role !== role) return;
		const fresh = acceptNext === v.code;
		if (fresh) acceptNext = null;
		else if (view && view.code === v.code && v.version <= view.version) return;
		view = v;
		offset = v.serverNow - Date.now();
	});
	socket.on('removed', () => {
		// Another tab may already have stored newer creds (e.g. it revoked the other host
		// devices and got a new secret): only drop what this tab was using.
		const stored = role ? load(role) : null;
		if (stored && creds && stored.code === creds.code && stored.secret === creds.secret) forget();
		else creds = null;
		removed = true;
		view = null;
	});

	return {
		get view() {
			return view;
		},
		get epoch() {
			return epoch;
		},
		get status() {
			return status;
		},
		get creds() {
			return creds;
		},
		get lastError() {
			return lastError;
		},
		get removed() {
			return removed;
		},
		offset: () => offset,
		call,
		subscribe,
		remember,
		forget,
		useRole
	};
}

export type Session = ReturnType<typeof createSession>;

let instance: Session | null = null;
/** Lazy browser singleton: connects on first call (never during import/SSR). */
export function getSession(): Session {
	if (!instance) {
		instance = createSession(io(), localStorage);
	}
	return instance;
}

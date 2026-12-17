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

	function call<T = object>(event: string, payload?: unknown): Promise<{ ok: true } & T> {
		return new Promise((resolve, reject) => {
			let done = false;
			const timer = setTimeout(() => {
				if (done) return;
				done = true;
				lastError = 'timeout';
				reject('timeout' as ErrorCode);
			}, timeoutMs);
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
			if (payload === undefined) socket.emit(event, ack);
			else socket.emit(event, payload, ack);
		});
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
	function resume() {
		if (!role) return;
		const active = role;
		const c = load(active);
		creds = c;
		if (!c) return;
		const token = ++resumeToken;
		const current = () => token === resumeToken && role === active;
		const sameStored = () => {
			const s = load(active);
			return !!s && s.code === c.code && s.secret === c.secret;
		};
		call<{ playerId?: string }>('resume', { code: c.code, role: c.role, secret: c.secret }).then(
			(res) => {
				if (!current() || !sameStored()) return;
				if (res.playerId && res.playerId !== c.playerId) remember({ ...c, playerId: res.playerId });
			},
			(err: ErrorCode) => {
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
		}
		role = r;
		removed = false;
		creds = load(r);
		if (socket.connected) resume();
	}

	socket.on('connect', () => {
		status = 'online';
		resume();
	});
	socket.on('disconnect', () => {
		status = 'offline';
	});
	socket.on('view', (v: AnyView) => {
		if (role && v.role !== role) return;
		if (view && view.code === v.code && v.version <= view.version) return;
		view = v;
		offset = v.serverNow - Date.now();
	});
	socket.on('removed', () => {
		forget();
		removed = true;
		view = null;
	});

	return {
		get view() {
			return view;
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

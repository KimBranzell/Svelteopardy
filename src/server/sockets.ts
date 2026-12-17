import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { normalizeCode } from '../lib/game/code.ts';
import { DEFAULT_SETTINGS } from '../lib/game/constants.ts';
import type { Action, ErrorCode, PlayerId, Settings } from '../lib/game/types.ts';
import { hostView, playerView, tvView, type AnyView } from '../lib/game/view.ts';
import {
	markPlayed,
	duplicateCategory,
	deleteCategory,
	deleteFinal,
	isStartable,
	mergeImport,
	sanitizeBank,
	sanitizeBoard,
	sanitizeCategory,
	sanitizeFinal,
	toGameBoard
} from '../lib/bank/ops.ts';
import type { Bank } from '../lib/bank/types.ts';
import type { BankStore } from './bank.ts';
import { Registry, type LiveGame } from './registry.ts';
import type { SettingsStore } from './settings.ts';

export interface SocketData {
	code?: string;
	role?: 'host' | 'player' | 'tv';
	playerId?: PlayerId;
}

export interface SocketOptions {
	isLocal: (socket: Socket) => boolean;
	bank: BankStore;
	settings: SettingsStore;
	onQuit: () => void;
	save?: (games: LiveGame[]) => void;
	gameSettings?: Partial<Settings>;
	random?: () => number;
}

type Reply = { ok: true; [key: string]: unknown } | { ok: false; error: ErrorCode };
type Ack = (res: Reply) => void;
type Handler = (socket: Socket, payload: unknown) => Reply;

const PAIR_TTL_MS = 10 * 60_000;
const MAX_STR = 200;

const fail = (error: ErrorCode): Reply => ({ ok: false, error });
const room = (code: string) => `game:${code}`;
const ADMIN_ROOM = 'admin';
const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
	typeof v === 'string' && v.length <= MAX_STR ? v : null;

function safeEqual(a: string, b: string): boolean {
	const ha = createHash('sha256').update(a).digest();
	const hb = createHash('sha256').update(b).digest();
	return timingSafeEqual(ha, hb);
}

/** Validates and copies a host action; anything outside the R7 whitelist is rejected. */
function parseHostAction(payload: unknown): Action | null {
	if (!isObj(payload)) return null;
	switch (payload.type) {
		case 'start':
		case 'openBuzzers':
		case 'reveal':
		case 'backToBoard':
		case 'undo':
		case 'end':
			return { type: payload.type };
		case 'select': {
			const cell = payload.cell;
			if (!isObj(cell) || !Number.isInteger(cell.category) || !Number.isInteger(cell.row))
				return null;
			return {
				type: 'select',
				cell: { category: cell.category as number, row: cell.row as number }
			};
		}
		case 'judge': {
			if (typeof payload.correct !== 'boolean') return null;
			if (payload.expect === undefined) return { type: 'judge', correct: payload.correct };
			const expect = str(payload.expect);
			return expect === null ? null : { type: 'judge', correct: payload.correct, expect };
		}
		case 'adjustScore': {
			const playerId = str(payload.playerId);
			if (playerId === null || !Number.isSafeInteger(payload.delta)) return null;
			return { type: 'adjustScore', playerId, delta: payload.delta as number };
		}
		default:
			return null;
	}
}

export function attachSockets(io: Server, opts: SocketOptions) {
	let closing = false;
	const registry = new Registry({
		onChange: (code) => broadcast(code),
		save: opts.save,
		...(opts.random ? { random: opts.random } : {})
	});

	function socketsIn(code: string): Socket[] {
		const ids = io.sockets.adapter.rooms.get(room(code));
		if (!ids) return [];
		const out: Socket[] = [];
		for (const id of ids) {
			const s = io.sockets.sockets.get(id);
			if (s) out.push(s);
		}
		return out;
	}

	function viewFor(socket: Socket): AnyView | null {
		const { code, role, playerId } = socket.data as SocketData;
		if (!code || !role) return null;
		const game = registry.get(code);
		if (!game) return null;
		const now = Date.now();
		try {
			if (role === 'host') return hostView(game.state, now);
			if (role === 'tv') return tvView(game.state, now);
			return playerId ? playerView(game.state, playerId, now) : null;
		} catch {
			return null; // e.g. a player that was just removed
		}
	}

	function sendView(socket: Socket) {
		const view = viewFor(socket);
		if (view) socket.emit('view', view);
	}

	function broadcast(code: string) {
		for (const s of socketsIn(code)) sendView(s);
	}

	function setConnected(code: string, playerId: PlayerId, connected: boolean) {
		const game = registry.get(code);
		const p = game?.state.players.find((x) => x.id === playerId);
		if (game && p && p.connected !== connected)
			registry.dispatch(code, { type: 'setConnected', playerId, connected });
	}

	// Drops the socket's current identity; a player with no other socket becomes disconnected.
	function release(socket: Socket, next?: SocketData) {
		const { code, playerId, role } = socket.data as SocketData;
		if (code) socket.leave(room(code));
		socket.data = {};
		const sameIdentity = next?.code === code && next?.playerId === playerId;
		if (code && role === 'player' && playerId && !sameIdentity) {
			const held = socketsIn(code).some((s) => (s.data as SocketData).playerId === playerId);
			if (!held) setConnected(code, playerId, false);
		}
	}

	function bind(socket: Socket, data: SocketData) {
		release(socket, data);
		socket.data = data;
		if (data.code) socket.join(room(data.code));
		sendView(socket);
	}

	/** Tells matching sockets they are out ('removed') and unbinds them from the game. */
	function evict(code: string, match: (s: Socket) => boolean) {
		for (const s of socketsIn(code)) {
			if (!match(s)) continue;
			s.emit('removed');
			s.leave(room(code));
			s.data = {};
		}
	}

	function lookup(payload: unknown): { code: string; game: LiveGame } | Reply {
		const raw = isObj(payload) ? str(payload.code) : null;
		const code = raw === null ? null : normalizeCode(raw);
		if (code === null) return fail('invalidCode');
		const game = registry.get(code);
		return game ? { code, game } : fail('unknownGame');
	}

	const requireHost = (socket: Socket): { code: string; game: LiveGame } | Reply => {
		const { code, role } = socket.data as SocketData;
		if (role !== 'host' || !code) return fail('notAllowed');
		const game = registry.get(code);
		return game ? { code, game } : fail('unknownGame');
	};

	// Admin = the host machine itself, or a socket bound as host of a game that still exists.
	// Checked on every event and again when pushing, never cached on the socket.
	const isAdmin = (socket: Socket): boolean => {
		if (opts.isLocal(socket)) return true;
		const { code, role } = socket.data as SocketData;
		return role === 'host' && !!code && !!registry.get(code);
	};

	/** Pushes the bank to admin sockets that are still admin; `except` is the sender. */
	function pushBank(except?: Socket) {
		const ids = io.sockets.adapter.rooms.get(ADMIN_ROOM);
		if (!ids) return;
		const msg = { rev: opts.bank.rev, bank: opts.bank.get() };
		for (const id of [...ids]) {
			const s = io.sockets.sockets.get(id);
			if (!s || s === except) continue;
			if (!isAdmin(s)) {
				s.leave(ADMIN_ROOM);
				continue;
			}
			s.emit('bank', msg);
		}
	}

	type Edit = (bank: Bank) => Bank;
	/** Saves a bank change, answers with `data(rev)` and tells the other admins. */
	function commit(
		socket: Socket,
		edit: Edit,
		data: () => Record<string, unknown> = () => ({})
	): Reply {
		try {
			opts.bank.update(edit);
		} catch (err) {
			console.error('[sockets] bank save failed', err);
			return fail('saveFailed');
		}
		pushBank(socket);
		return { ok: true, rev: opts.bank.rev, ...data() };
	}

	const admin =
		(handler: Handler): Handler =>
		(socket, payload) =>
			isAdmin(socket) ? handler(socket, payload) : fail('notAllowed');

	const MAX_ID = 100;
	const idOf = (payload: unknown): string | null =>
		isObj(payload) && typeof payload.id === 'string' && payload.id.length <= MAX_ID
			? payload.id
			: null;
	const noop = (): Reply => ({ ok: true, rev: opts.bank.rev });

	/** Server-owned fields: id when absent, createdAt/lastPlayedAt from the stored item. */
	function withServerFields<T extends { id: string; createdAt: number; updatedAt: number }>(
		raw: unknown,
		stored: T[],
		sanitize: (raw: unknown) => T | null,
		now: number
	): T | null {
		if (!isObj(raw)) return null;
		if (raw.id !== undefined && (typeof raw.id !== 'string' || raw.id.length > MAX_ID)) return null;
		const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : opts.bank.newId();
		const item = sanitize({ ...raw, id });
		if (!item) return null;
		const old = stored.find((x) => x.id === item.id);
		const next = { ...item, createdAt: old?.createdAt ?? now, updatedAt: now };
		if (!('lastPlayedAt' in item)) return next;
		const played = (old as { lastPlayedAt?: number | null } | undefined)?.lastPlayedAt ?? null;
		return { ...next, lastPlayedAt: played };
	}
	const upsert = <T extends { id: string }>(list: T[], item: T): T[] =>
		list.some((x) => x.id === item.id)
			? list.map((x) => (x.id === item.id ? item : x))
			: [...list, item];

	/** "Senast spelad": a clue of the category was shown. Never allowed to break the game action. */
	function markCategoryPlayed(game: LiveGame, column: number) {
		const id = game.source?.categoryIds[column];
		if (!id) return;
		try {
			opts.bank.update((b) => markPlayed(b, [id], Date.now()));
			pushBank();
		} catch (err) {
			console.error('[sockets] could not mark category played', err);
		}
	}

	const handlers: Record<string, Handler> = {
		'admin:hello': admin((socket) => {
			socket.join(ADMIN_ROOM);
			return { ok: true, rev: opts.bank.rev, note: opts.bank.note };
		}),
		'bank:get': admin(() => ({ ok: true, rev: opts.bank.rev, bank: opts.bank.get() })),
		'bank:export': admin(() => ({ ok: true, bank: opts.bank.get() })),
		'bank:saveCategory': admin((socket, payload) => {
			const item = withServerFields(
				isObj(payload) ? payload.category : null,
				opts.bank.get().categories,
				sanitizeCategory,
				Date.now()
			);
			if (!item) return fail('invalidItem');
			return commit(
				socket,
				(b) => ({ ...b, categories: upsert(b.categories, item) }),
				() => ({ category: item })
			);
		}),
		'bank:deleteCategory': admin((socket, payload) => {
			const id = idOf(payload);
			if (id === null) return fail('invalidItem');
			if (!opts.bank.get().categories.some((c) => c.id === id)) return noop();
			return commit(socket, (b) => deleteCategory(b, id));
		}),
		'bank:duplicateCategory': admin((socket, payload) => {
			const id = idOf(payload);
			if (id === null || !opts.bank.get().categories.some((c) => c.id === id))
				return fail('invalidItem');
			const newId = opts.bank.newId();
			return commit(
				socket,
				(b) => duplicateCategory(b, id, newId, Date.now()),
				() => ({ category: opts.bank.get().categories.find((c) => c.id === newId) })
			);
		}),
		'bank:saveFinal': admin((socket, payload) => {
			const item = withServerFields(
				isObj(payload) ? payload.final : null,
				opts.bank.get().finals,
				sanitizeFinal,
				Date.now()
			);
			if (!item) return fail('invalidItem');
			return commit(
				socket,
				(b) => ({ ...b, finals: upsert(b.finals, item) }),
				() => ({ final: item })
			);
		}),
		'bank:deleteFinal': admin((socket, payload) => {
			const id = idOf(payload);
			if (id === null) return fail('invalidItem');
			if (!opts.bank.get().finals.some((f) => f.id === id)) return noop();
			return commit(socket, (b) => deleteFinal(b, id));
		}),
		'bank:saveBoard': admin((socket, payload) => {
			const item = withServerFields(
				isObj(payload) ? payload.board : null,
				opts.bank.get().boards,
				sanitizeBoard,
				Date.now()
			);
			if (!item) return fail('invalidItem');
			return commit(
				socket,
				(b) => ({ ...b, boards: upsert(b.boards, item) }),
				() => ({ board: item })
			);
		}),
		'bank:deleteBoard': admin((socket, payload) => {
			const id = idOf(payload);
			if (id === null) return fail('invalidItem');
			if (!opts.bank.get().boards.some((x) => x.id === id)) return noop();
			return commit(socket, (b) => ({ ...b, boards: b.boards.filter((x) => x.id !== id) }));
		}),
		'bank:import': admin((socket, payload) => {
			const clean = isObj(payload) ? sanitizeBank(payload.data) : null;
			if (!clean) return fail('invalidImport');
			let summary = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
			const res = commit(
				socket,
				(b) => {
					const merged = mergeImport(b, clean.bank, Date.now(), () => opts.bank.newId());
					summary = { ...merged.summary, skipped: merged.summary.skipped + clean.dropped };
					return merged.bank;
				},
				() => ({ summary })
			);
			return res;
		}),
		'settings:get': admin(() => ({ ok: true, settings: opts.settings.get() })),
		'settings:save': admin((_socket, payload) => {
			let saved;
			try {
				saved = opts.settings.save(isObj(payload) ? payload.settings : null);
			} catch (err) {
				console.error('[sockets] settings save failed', err);
				return fail('saveFailed');
			}
			return saved ? { ok: true, settings: saved } : fail('invalidSettings');
		}),
		'host:create': (socket, payload) => {
			if (!opts.isLocal(socket)) return fail('notAllowed');
			const settings = { ...DEFAULT_SETTINGS, ...opts.settings.get(), ...opts.gameSettings };
			const wanted = isObj(payload) ? payload.boardId : undefined;
			let game: LiveGame;
			if (wanted === undefined) {
				game = registry.create(undefined, undefined, settings);
			} else {
				const bank = opts.bank.get();
				const board =
					typeof wanted === 'string' ? bank.boards.find((b) => b.id === wanted) : undefined;
				if (!board) return fail('unknownBoard');
				if (!isStartable(bank, board)) return fail('boardNotReady');
				game = registry.create(
					{ rounds: [toGameBoard(bank, board)], final: null },
					{
						boardId: board.id,
						categoryIds: board.round1.filter((id): id is string => id !== null)
					},
					settings
				);
			}
			const code = game.state.code;
			bind(socket, { code, role: 'host' });
			return { ok: true, code, secret: game.secrets.host };
		},
		'host:pair': (socket) => {
			const h = requireHost(socket);
			if ('ok' in h) return h;
			const now = Date.now();
			const tokens = h.game.secrets.pairTokens.filter((t) => t.expiresAt > now);
			const token = randomUUID();
			tokens.push({ token, expiresAt: now + PAIR_TTL_MS });
			h.game.secrets.pairTokens = tokens;
			registry.persist();
			return { ok: true, path: `/host/claim/${token}` };
		},
		'host:claim': (socket, payload) => {
			const token = isObj(payload) ? str(payload.token) : null;
			if (token === null) return fail('invalidSecret');
			const now = Date.now();
			for (const game of registry.all()) {
				const tokens = game.secrets.pairTokens;
				const hit = tokens.find((t) => safeEqual(t.token, token));
				if (!hit) continue;
				game.secrets.pairTokens = tokens.filter((t) => t !== hit); // single use
				registry.persist();
				if (hit.expiresAt <= now) return fail('invalidSecret');
				const code = game.state.code;
				bind(socket, { code, role: 'host' });
				return { ok: true, code, secret: game.secrets.host };
			}
			return fail('invalidSecret');
		},
		// Loopback only: lets the host machine get back into any live game, e.g. from
		// another browser that has no saved credentials.
		'host:list': (socket) => {
			if (!opts.isLocal(socket)) return fail('notAllowed');
			const games = registry
				.all()
				.sort((a, b) => b.updatedAt - a.updatedAt)
				.map((g) => ({
					code: g.state.code,
					phase: g.state.phase.kind,
					players: g.state.players.length
				}));
			return { ok: true, games };
		},
		'host:reclaim': (socket, payload) => {
			if (!opts.isLocal(socket)) return fail('notAllowed');
			const found = lookup(payload);
			if ('ok' in found) return found;
			bind(socket, { code: found.code, role: 'host' });
			return { ok: true, code: found.code, secret: found.game.secrets.host };
		},
		// Spec §4: host devices can be revoked from the computer. Rotates the host secret,
		// voids unused pair links and evicts every other host socket of the game.
		'host:revokeDevices': (socket) => {
			const h = requireHost(socket);
			if ('ok' in h) return h;
			if (!opts.isLocal(socket)) return fail('notAllowed');
			h.game.secrets.host = randomUUID();
			h.game.secrets.pairTokens = [];
			registry.persist();
			evict(h.code, (s) => s !== socket && (s.data as SocketData).role === 'host');
			return { ok: true, secret: h.game.secrets.host };
		},
		'host:action': (socket, payload) => {
			const h = requireHost(socket);
			if ('ok' in h) return h;
			const action = parseHostAction(payload);
			if (!action) return fail('notAllowed');
			const result = registry.dispatch(h.code, action);
			if (result.error) return fail(result.error);
			if (action.type === 'select') markCategoryPlayed(h.game, action.cell.category);
			return { ok: true };
		},
		'host:remove': (socket, payload) => {
			const h = requireHost(socket);
			if ('ok' in h) return h;
			const playerId = isObj(payload) ? str(payload.playerId) : null;
			if (playerId === null) return fail('unknownPlayer');
			const result = registry.removePlayer(h.code, playerId);
			if (result.error) return fail(result.error);
			evict(h.code, (s) => (s.data as SocketData).playerId === playerId);
			return { ok: true };
		},
		'host:quit': (socket) => {
			const h = requireHost(socket);
			if ('ok' in h) return h;
			if (!opts.isLocal(socket)) return fail('notAllowed');
			// The ack is queued before onQuit runs; the default quit delays process exit.
			setImmediate(opts.onQuit);
			return { ok: true };
		},
		'player:join': (socket, payload) => {
			const found = lookup(payload);
			if ('ok' in found) return found;
			const name = isObj(payload) ? str(payload.name) : null;
			if (name === null) return fail('invalidName');
			const res = registry.addPlayer(found.code, name);
			if ('error' in res) return fail(res.error);
			setConnected(found.code, res.playerId, true);
			bind(socket, { code: found.code, role: 'player', playerId: res.playerId });
			return { ok: true, playerId: res.playerId, secret: res.secret };
		},
		'player:buzz': (socket) => {
			const { code, role, playerId } = socket.data as SocketData;
			if (role !== 'player' || !code || !playerId) return fail('notAllowed');
			if (!registry.get(code)) return fail('unknownGame');
			const result = registry.dispatch(code, { type: 'buzz', playerId });
			return result.error ? fail(result.error) : { ok: true };
		},
		'tv:watch': (socket, payload) => {
			const found = lookup(payload);
			if ('ok' in found) return found;
			bind(socket, { code: found.code, role: 'tv' });
			return { ok: true };
		},
		resume: (socket, payload) => {
			const found = lookup(payload);
			if ('ok' in found) return found;
			const { code, game } = found;
			const role = (payload as Record<string, unknown>).role;
			const secret = str((payload as Record<string, unknown>).secret);
			if (role === 'tv') {
				bind(socket, { code, role: 'tv' });
				return { ok: true };
			}
			if (role === 'host') {
				if (secret === null || !safeEqual(secret, game.secrets.host)) return fail('invalidSecret');
				bind(socket, { code, role: 'host' });
				return { ok: true };
			}
			if (role === 'player') {
				const entry =
					secret === null
						? undefined
						: Object.entries(game.secrets.players).find(([, s]) => safeEqual(s, secret));
				if (!entry) return fail('invalidSecret');
				const playerId = entry[0];
				setConnected(code, playerId, true);
				bind(socket, { code, role: 'player', playerId });
				return { ok: true, playerId };
			}
			return fail('notAllowed');
		}
	};

	io.on('connection', (socket) => {
		socket.data = {};
		for (const [event, handler] of Object.entries(handlers)) {
			socket.on(event, (...args: unknown[]) => {
				const last = args.at(-1);
				const ack: Ack | null = typeof last === 'function' ? (last as Ack) : null;
				const payload = typeof args[0] === 'function' ? undefined : args[0];
				let reply: Reply;
				try {
					reply = handler(socket, payload);
				} catch (err) {
					console.error('[sockets]', event, err);
					reply = fail('notAllowed');
				}
				try {
					ack?.(reply);
				} catch {
					// a misbehaving client must not take the server down
				}
			});
		}
		socket.on('disconnect', () => {
			if (closing) return; // shutdown must not dispatch, re-arm timers or write to disk
			try {
				release(socket);
			} catch (err) {
				console.error('[sockets] disconnect', err);
			}
		});
	});

	return {
		registry,
		beginClose: () => {
			closing = true;
		}
	};
}

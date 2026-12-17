import type { ErrorCode } from '../game/types.ts';
import { CLUES_PER_CATEGORY } from '../bank/limits.ts';
import { deleteCategory, deleteFinal } from '../bank/ops.ts';
import type { Bank, BankCategory, BankFinal, BankLoadNote, SavedBoard } from '../bank/types.ts';
import { isLocalHostname } from './lan.ts';
import { getSession, type Session } from './session.svelte.ts';

export type Access = 'checking' | 'granted' | 'denied' | 'error';
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export type Kind = 'category' | 'final' | 'board';
export type Focus = { id: string; field?: string } | null;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function getAt(o: unknown, path: string[]): unknown {
	let cur = o as Record<string, unknown> | undefined;
	for (const k of path) cur = cur?.[k] as Record<string, unknown> | undefined;
	return cur;
}
function setAt(o: unknown, path: string[], value: unknown) {
	let cur = o as Record<string, unknown>;
	for (const k of path.slice(0, -1)) {
		cur = cur[k] as Record<string, unknown>;
		if (!cur || typeof cur !== 'object') return;
	}
	cur[path.at(-1)!] = value;
}

/** The incoming item, except that the focused field keeps the local text. */
function keepFocusedField<T extends { id: string }>(local: T, incoming: T, focused: Focus): T {
	if (!focused || focused.id !== incoming.id) return incoming;
	if (!focused.field) return local;
	const path = focused.field.split('.');
	const mine = getAt(local, path);
	if (mine === undefined) return incoming;
	const out = clone(incoming);
	setAt(out, path, clone(mine));
	return out;
}

function mergeList<T extends { id: string }>(
	local: T[],
	incoming: T[],
	pending: Set<string>,
	focused: Focus
): T[] {
	const mine = new Map(local.map((x) => [x.id, x]));
	const out: T[] = [];
	const seen = new Set<string>();
	for (const item of incoming) {
		const l = mine.get(item.id);
		seen.add(item.id);
		if (l && pending.has(item.id)) out.push(l);
		else if (l) out.push(keepFocusedField(l, item, focused));
		else out.push(item);
	}
	// Created/edited here but not yet on the server.
	for (const l of local) if (!seen.has(l.id) && pending.has(l.id)) out.push(l);
	return out;
}

/**
 * Merges a bank from the server into the local one. Pending (unsent or in-flight) items keep
 * their local version; the focused field keeps the local text even if the item is replaced.
 */
export function mergeIncoming(
	local: Bank,
	incoming: Bank,
	pending: Set<string>,
	focused: Focus
): Bank {
	return {
		version: 1,
		categories: mergeList(local.categories, incoming.categories, pending, focused),
		finals: mergeList(local.finals, incoming.finals, pending, focused),
		boards: mergeList(local.boards, incoming.boards, pending, focused)
	};
}

const emptyCategory = (): Omit<BankCategory, 'id'> => ({
	name: '',
	clues: Array.from({ length: CLUES_PER_CATEGORY }, () => ({ question: '', answer: '' })),
	createdAt: 0,
	updatedAt: 0,
	lastPlayedAt: null
});
const emptyFinal = (): Omit<BankFinal, 'id'> => ({
	category: '',
	question: '',
	answer: '',
	createdAt: 0,
	updatedAt: 0,
	lastPlayedAt: null
});
const emptyBoard = (): Omit<SavedBoard, 'id'> => ({
	name: '',
	round1: [null, null, null],
	round2: null,
	finalId: null,
	createdAt: 0,
	updatedAt: 0
});

const SPEC = {
	category: {
		save: 'bank:saveCategory',
		del: 'bank:deleteCategory',
		field: 'category',
		list: 'categories'
	},
	final: { save: 'bank:saveFinal', del: 'bank:deleteFinal', field: 'final', list: 'finals' },
	board: { save: 'bank:saveBoard', del: 'bank:deleteBoard', field: 'board', list: 'boards' }
} as const;

type Item = BankCategory | BankFinal | SavedBoard;

export function createBankClient(
	session: Session,
	opts: { debounceMs?: number; local?: boolean } = {}
) {
	const debounceMs = opts.debounceMs ?? 600;
	const local =
		opts.local ?? (typeof location !== 'undefined' ? isLocalHostname(location.hostname) : true);

	let access = $state<Access>('checking');
	let bank = $state.raw<Bank | null>(null);
	let rev = $state(0);
	let note = $state<BankLoadNote | null>(null);
	let save = $state<SaveState>('idle');
	let noteDismissed = false;

	let focused: Focus = null;
	let opened = false;
	let syncing: Promise<void> | null = null;
	// Highest rev pushed while the current sync is in flight (a stale bank:get must not undo it).
	let pushedDuringSync = 0;

	// key = `${kind}:${id}`
	const pending = new Map<string, { kind: Kind; id: string }>();
	const failed = new Set<string>();
	// Rejected by the server as invalid: not retried until edited again.
	const invalid = new Set<string>();
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	let attempts = 0;
	let disposed = false;
	const versions = new Map<string, number>();
	const timers = new Map<string, ReturnType<typeof setTimeout>>();
	const inflight = new Map<string, Promise<boolean>>();
	const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
	const pendingIds = () => new Set([...pending.values()].map((p) => p.id));

	function refreshSave() {
		if (failed.size > 0) save = 'error';
		else if (pending.size > 0) save = 'saving';
		else if (save !== 'idle') save = 'saved';
	}

	function find(kind: Kind, id: string): Item | undefined {
		return (bank?.[SPEC[kind].list] as Item[] | undefined)?.find((x) => x.id === id);
	}
	function put(kind: Kind, item: Item) {
		if (!bank) return;
		const list = bank[SPEC[kind].list] as Item[];
		const next = list.some((x) => x.id === item.id)
			? list.map((x) => (x.id === item.id ? item : x))
			: [...list, item];
		bank = { ...bank, [SPEC[kind].list]: next };
	}
	function applyRev(r: unknown) {
		if (typeof r === 'number' && r > rev) rev = r;
	}

	async function send(key: string): Promise<boolean> {
		const running = inflight.get(key);
		if (running) return running;
		const entry = pending.get(key);
		if (!entry) return true;
		const p = (async () => {
			const spec = SPEC[entry.kind];
			const sentVersion = versions.get(key);
			const item = find(entry.kind, entry.id);
			if (!item) {
				pending.delete(key);
				return true;
			}
			try {
				const res = await session.call<Record<string, unknown>>(spec.save, {
					[spec.field]: clone(item)
				});
				applyRev(res.rev);
				if (!pending.has(key)) return true; // removed meanwhile
				failed.delete(key);
				const server = res[spec.field] as Item | undefined;
				if (versions.get(key) === sentVersion) {
					pending.delete(key);
					const current = find(entry.kind, entry.id);
					if (server && current) put(entry.kind, keepFocusedField(current, server, focused));
				} else if (!timers.has(key)) {
					void send(key);
				}
				refreshSave();
				return true;
			} catch (err) {
				failed.add(key);
				if ((err as ErrorCode) === 'invalidItem') invalid.add(key);
				refreshSave();
				return false;
			}
		})();
		inflight.set(key, p);
		try {
			return await p;
		} finally {
			inflight.delete(key);
		}
	}

	function edit(kind: Kind, item: Item) {
		const key = keyOf(kind, item.id);
		put(kind, item);
		pending.set(key, { kind, id: item.id });
		versions.set(key, (versions.get(key) ?? 0) + 1);
		failed.delete(key);
		invalid.delete(key);
		save = 'saving';
		refreshSave();
		clearTimeout(timers.get(key));
		timers.set(
			key,
			setTimeout(() => {
				timers.delete(key);
				void send(key);
			}, debounceMs)
		);
	}

	async function settle(key: string): Promise<void> {
		clearTimeout(timers.get(key));
		timers.delete(key);
		for (let i = 0; i < 5; i++) {
			const running = inflight.get(key);
			if (running) await running;
			if (!pending.has(key) || failed.has(key)) return;
			if (!inflight.has(key) && !(await send(key))) return;
		}
	}

	async function flush(): Promise<void> {
		await Promise.all([...pending.keys()].map(settle));
	}

	function retryPending() {
		for (const key of pending.keys()) {
			if (invalid.has(key)) continue;
			clearTimeout(timers.get(key));
			timers.delete(key);
			void send(key);
		}
	}

	async function sync(): Promise<void> {
		try {
			pushedDuringSync = 0;
			const hello = await session.call<{ rev: number; note: BankLoadNote | null }>('admin:hello');
			if (!noteDismissed) note = hello.note ?? null;
			const got = await session.call<{ rev: number; bank: Bank }>('bank:get');
			if (disposed) return;
			// A full snapshot is authoritative (the server's counter restarts at 0 on restart), unless a
			// push with a higher rev arrived while this sync was in flight: that state is newer.
			if (!bank || got.rev >= pushedDuringSync) {
				bank = bank ? mergeIncoming(bank, got.bank, pendingIds(), focused) : got.bank;
				rev = got.rev;
			}
			access = 'granted';
			opened = true;
			attempts = 0;
			retryPending();
		} catch (err) {
			if (disposed) return;
			if ((err as ErrorCode) === 'notAllowed') {
				access = 'denied';
				return;
			}
			if (access !== 'granted') access = 'error';
			// Timeout, saveFailed, offline: back off 2 s, 4 s, 8 s ... capped at 30 s.
			const delay = Math.min(30000, 2000 * 2 ** attempts++);
			retryTimer = setTimeout(() => {
				retryTimer = null;
				void runSync();
			}, delay);
		}
	}
	function runSync(): Promise<void> {
		if (disposed) return Promise.resolve();
		if (retryTimer) {
			clearTimeout(retryTimer);
			retryTimer = null;
		}
		syncing ??= sync().finally(() => (syncing = null));
		return syncing;
	}

	async function open(): Promise<void> {
		if (!local && !opened) session.useRole('host');
		opened = true;
		await runSync();
	}

	const unsubscribers = [
		session.subscribe('bank', (msg: { rev: number; bank: Bank }) => {
			if (!msg || typeof msg.rev !== 'number' || !msg.bank) return;
			if (bank && msg.rev <= rev) return;
			bank = bank ? mergeIncoming(bank, msg.bank, pendingIds(), focused) : msg.bank;
			rev = msg.rev;
			pushedDuringSync = Math.max(pushedDuringSync, msg.rev);
		}),
		// Room membership is lost on reconnect: say hello again and catch up.
		session.subscribe('connect', () => {
			if (opened && access !== 'denied') void runSync();
		})
	];

	const onLeave = () => void flush();
	if (typeof window !== 'undefined') {
		window.addEventListener('beforeunload', onLeave);
		window.addEventListener('pagehide', onLeave);
	}

	async function create<T extends Item>(kind: Kind, base: Omit<T, 'id'>): Promise<T> {
		const spec = SPEC[kind];
		const res = await session.call<Record<string, unknown>>(spec.save, { [spec.field]: base });
		applyRev(res.rev);
		const item = res[spec.field] as T;
		put(kind, item);
		return item;
	}

	async function duplicateCategory(id: string): Promise<BankCategory> {
		await settle(keyOf('category', id));
		const res = await session.call<{ rev: number; category: BankCategory }>(
			'bank:duplicateCategory',
			{ id }
		);
		applyRev(res.rev);
		put('category', res.category);
		return res.category;
	}

	async function remove(kind: Kind, id: string): Promise<void> {
		const key = keyOf(kind, id);
		const was = pending.get(key);
		const wasVersion = versions.get(key);
		const wasFailed = failed.has(key);
		const wasInvalid = invalid.has(key);
		clearTimeout(timers.get(key));
		timers.delete(key);
		pending.delete(key);
		failed.delete(key);
		invalid.delete(key);
		versions.delete(key);
		refreshSave();
		let res: { rev: number };
		try {
			res = await session.call<{ rev: number }>(SPEC[kind].del, { id });
		} catch (err) {
			// Keep unsaved local edits protected from the next merge and try saving them again.
			if (was && find(kind, id)) {
				pending.set(key, was);
				versions.set(key, wasVersion ?? 1);
				if (wasFailed) failed.add(key);
				if (wasInvalid) invalid.add(key);
				refreshSave();
				if (!wasInvalid && !disposed)
					timers.set(
						key,
						setTimeout(() => {
							timers.delete(key);
							void send(key);
						}, debounceMs)
					);
			}
			throw err;
		}
		applyRev(res.rev);
		if (!bank) return;
		if (kind === 'category') bank = deleteCategory(bank, id);
		else if (kind === 'final') bank = deleteFinal(bank, id);
		else bank = { ...bank, boards: bank.boards.filter((b) => b.id !== id) };
	}

	function dispose() {
		// Send pending edits now (acks come through session.call, not our subscriptions).
		disposed = true;
		void flush();
		for (const off of unsubscribers) off();
		for (const t of timers.values()) clearTimeout(t);
		timers.clear();
		if (retryTimer) clearTimeout(retryTimer);
		retryTimer = null;
		if (typeof window !== 'undefined') {
			window.removeEventListener('beforeunload', onLeave);
			window.removeEventListener('pagehide', onLeave);
		}
	}

	return {
		get access() {
			return access;
		},
		get bank() {
			return bank;
		},
		get rev() {
			return rev;
		},
		get note() {
			return note;
		},
		get save() {
			return save;
		},
		open,
		/** Fetches the bank again (after an import, which is not pushed back to its sender). */
		refresh: runSync,
		/** The load note is shown once: dismissing clears it for the rest of this page session. */
		dismissNote() {
			note = null;
			noteDismissed = true;
		},
		editCategory: (c: BankCategory) => edit('category', c),
		editFinal: (f: BankFinal) => edit('final', f),
		editBoard: (b: SavedBoard) => edit('board', b),
		createCategory: (partial: Partial<BankCategory> = {}) => {
			const rest: Partial<BankCategory> = { ...partial };
			delete rest.id;
			return create<BankCategory>('category', { ...emptyCategory(), ...rest });
		},
		createFinal: () => create<BankFinal>('final', emptyFinal()),
		createBoard: () => create<SavedBoard>('board', emptyBoard()),
		duplicateCategory,
		remove,
		focus(id: string | null, field?: string) {
			focused = id ? { id, field } : null;
		},
		flush,
		dispose
	};
}

export type BankClient = ReturnType<typeof createBankClient>;

let instance: BankClient | null = null;
/** Lazy browser singleton shared across navigation; never disposed. */
export function getBankClient(): BankClient {
	instance ??= createBankClient(getSession());
	return instance;
}

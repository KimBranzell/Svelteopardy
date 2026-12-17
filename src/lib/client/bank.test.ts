/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Bank, BankCategory, BankFinal, SavedBoard } from '../bank/types.ts';
import { createBankClient, mergeIncoming } from './bank.svelte.ts';
import { createSession, type SocketLike } from './session.svelte.ts';

class FakeSocket implements SocketLike {
	connected = false;
	handlers: Record<string, ((...a: any[]) => void)[]> = {};
	sent: { ev: string; args: any[] }[] = [];
	respond: (ev: string, payload: any) => any = () => ({ ok: true });
	on(ev: string, fn: (...a: any[]) => void) {
		(this.handlers[ev] ??= []).push(fn);
	}
	emit(ev: string, ...a: any[]) {
		this.sent.push({ ev, args: a });
		const ack = a.at(-1);
		if (typeof ack === 'function') ack(this.respond(ev, a[0]));
	}
	fire(ev: string, ...a: any[]) {
		for (const h of this.handlers[ev] ?? []) h(...a);
	}
	connect() {
		this.connected = true;
		this.fire('connect');
	}
	disconnect() {
		this.connected = false;
		this.fire('disconnect');
	}
	count(ev: string) {
		return this.sent.filter((s) => s.ev === ev).length;
	}
}

const memStorage = () => {
	const m = new Map<string, string>();
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
};

const cat = (id: string, name = id, over: Partial<BankCategory> = {}): BankCategory => ({
	id,
	name,
	clues: Array.from({ length: 5 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
	createdAt: 1,
	updatedAt: 1,
	lastPlayedAt: null,
	...over
});
const fin = (id: string): BankFinal => ({
	id,
	category: 'k',
	question: 'q',
	answer: 'a',
	createdAt: 1,
	updatedAt: 1,
	lastPlayedAt: null
});
const board = (id: string, round1: (string | null)[]): SavedBoard => ({
	id,
	name: id,
	round1,
	round2: null,
	finalId: null,
	createdAt: 1,
	updatedAt: 1
});
const mkBank = (
	categories: BankCategory[] = [],
	finals: BankFinal[] = [],
	boards: SavedBoard[] = []
): Bank => ({
	version: 1,
	categories,
	finals,
	boards
});

let sock: FakeSocket;
let serverBank: Bank;
let serverRev: number;
let nextId: number;
beforeEach(() => {
	vi.useFakeTimers();
	sock = new FakeSocket();
	serverBank = mkBank([cat('c1'), cat('c2')], [fin('f1')]);
	serverRev = 5;
	nextId = 1;
	sock.respond = (ev, p) => {
		if (ev === 'admin:hello') return { ok: true, rev: serverRev, note: null };
		if (ev === 'bank:get') return { ok: true, rev: serverRev, bank: structuredClone(serverBank) };
		if (ev === 'bank:saveCategory') {
			const category = { ...p.category, id: p.category.id ?? `n${nextId++}`, updatedAt: 99 };
			serverRev++;
			return { ok: true, rev: serverRev, category };
		}
		if (ev === 'bank:saveFinal') {
			const final = { ...p.final, id: p.final.id ?? `n${nextId++}`, updatedAt: 99 };
			serverRev++;
			return { ok: true, rev: serverRev, final };
		}
		if (ev === 'bank:saveBoard') {
			const b = { ...p.board, id: p.board.id ?? `n${nextId++}`, updatedAt: 99 };
			serverRev++;
			return { ok: true, rev: serverRev, board: b };
		}
		if (ev === 'bank:duplicateCategory') {
			serverRev++;
			return { ok: true, rev: serverRev, category: cat(`n${nextId++}`, 'kopia') };
		}
		if (ev.startsWith('bank:delete')) {
			serverRev++;
			return { ok: true, rev: serverRev };
		}
		return { ok: true };
	};
});
afterEach(() => vi.useRealTimers());

async function opened(opts: { local?: boolean; debounceMs?: number } = {}) {
	const session = createSession(sock, memStorage());
	sock.connect();
	const client = createBankClient(session, { local: true, ...opts });
	await client.open();
	return client;
}
const saves = (ev = 'bank:saveCategory') => sock.sent.filter((s) => s.ev === ev);

test('open: admin:hello then bank:get, access granted', async () => {
	const c = await opened();
	expect(
		sock.sent.map((s) => s.ev).filter((e) => e.startsWith('admin') || e === 'bank:get')
	).toEqual(['admin:hello', 'bank:get']);
	expect(c.access).toBe('granted');
	expect(c.rev).toBe(5);
	expect(c.bank?.categories.map((x) => x.id)).toEqual(['c1', 'c2']);
});

test('notAllowed on admin:hello → access denied, no bank:get', async () => {
	sock.respond = () => ({ ok: false, error: 'notAllowed' });
	const c = await opened();
	expect(c.access).toBe('denied');
	expect(sock.count('bank:get')).toBe(0);
	expect(c.bank).toBeNull();
});

test('a non-local device takes the host role first', async () => {
	const session = createSession(sock, memStorage());
	const spy = vi.spyOn(session, 'useRole');
	sock.connect();
	const c = createBankClient(session, { local: false });
	await c.open();
	expect(spy).toHaveBeenCalledWith('host');
	const local = createBankClient(session, { local: true });
	spy.mockClear();
	await local.open();
	expect(spy).not.toHaveBeenCalled();
});

test('rapid edits to one category send one save after the debounce', async () => {
	const c = await opened();
	const base = c.bank!.categories[0]!;
	c.editCategory({ ...base, name: 'A' });
	await vi.advanceTimersByTimeAsync(300);
	c.editCategory({ ...base, name: 'AB' });
	await vi.advanceTimersByTimeAsync(300);
	c.editCategory({ ...base, name: 'ABC' });
	expect(c.bank!.categories[0]!.name).toBe('ABC');
	expect(c.save).toBe('saving');
	await vi.advanceTimersByTimeAsync(599);
	expect(saves()).toHaveLength(0);
	await vi.advanceTimersByTimeAsync(2);
	expect(saves()).toHaveLength(1);
	expect(saves()[0]!.args[0].category.name).toBe('ABC');
	expect(c.save).toBe('saved');
	expect(c.rev).toBe(6);
});

test('save ack replaces the item with the server version unless newer edits are pending', async () => {
	const c = await opened({ debounceMs: 10 });
	const base = c.bank!.categories[0]!;
	c.editCategory({ ...base, name: 'X' });
	await vi.advanceTimersByTimeAsync(11);
	expect(c.bank!.categories[0]!.updatedAt).toBe(99);

	// Newer edit while the first save is in flight: ack must not clobber it.
	const held: ((r: any) => void)[] = [];
	const orig = sock.respond;
	sock.emit = function (this: FakeSocket, ev: string, ...a: any[]) {
		this.sent.push({ ev, args: a });
		const ack = a.at(-1);
		if (ev === 'bank:saveCategory') held.push(() => ack(orig(ev, a[0])));
		else ack(orig(ev, a[0]));
	};
	c.editCategory({ ...c.bank!.categories[0]!, name: 'Y' });
	await vi.advanceTimersByTimeAsync(11);
	c.editCategory({ ...c.bank!.categories[0]!, name: 'YZ' });
	held.shift()!({});
	await vi.advanceTimersByTimeAsync(0);
	expect(c.bank!.categories[0]!.name).toBe('YZ');
	await vi.advanceTimersByTimeAsync(11);
	held.shift()!({});
	await vi.advanceTimersByTimeAsync(0);
	expect(saves().at(-1)!.args[0].category.name).toBe('YZ');
	expect(c.save).toBe('saved');
});

test('push merges other items but keeps pending items and the focused field', async () => {
	const c = await opened();
	const [c1, c2] = c.bank!.categories;
	c.editCategory({ ...c1!, name: 'mine' }); // pending
	c.focus('c2', 'clues.1.question');
	const typed = {
		...c2!,
		clues: c2!.clues.map((x, i) => (i === 1 ? { ...x, question: 'typing…' } : x))
	};
	c.editCategory(typed);
	// c2 is now pending too; a different, non-pending item arrives alongside
	sock.fire('bank', {
		rev: 9,
		bank: mkBank([cat('c1', 'theirs'), cat('c2', 'c2-theirs'), cat('c3')], [fin('f1')])
	});
	expect(c.rev).toBe(9);
	const names = Object.fromEntries(c.bank!.categories.map((x) => [x.id, x.name]));
	expect(names).toEqual({ c1: 'mine', c2: 'c2', c3: 'c3' });
	expect(c.bank!.categories.find((x) => x.id === 'c2')!.clues[1]!.question).toBe('typing…');
});

test('a bank push with rev ≤ current is ignored', async () => {
	const c = await opened();
	sock.fire('bank', { rev: 5, bank: mkBank([cat('zzz')]) });
	sock.fire('bank', { rev: 4, bank: mkBank([cat('zzz')]) });
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['c1', 'c2']);
	sock.fire('bank', { rev: 6, bank: mkBank([cat('zzz')]) });
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['zzz']);
});

test('failed save marks error and retries on reconnect', async () => {
	const c = await opened({ debounceMs: 10 });
	const ok = sock.respond;
	sock.respond = (ev, p) =>
		ev === 'bank:saveCategory' ? { ok: false, error: 'saveFailed' } : ok(ev, p);
	c.editCategory({ ...c.bank!.categories[0]!, name: 'Q' });
	await vi.advanceTimersByTimeAsync(11);
	expect(c.save).toBe('error');
	expect(saves()).toHaveLength(1);
	sock.respond = ok;
	sock.disconnect();
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(saves()).toHaveLength(2);
	expect(c.save).toBe('saved');
});

test('reconnect re-sends admin:hello and bank:get and merges missed pushes', async () => {
	const c = await opened();
	expect(sock.count('admin:hello')).toBe(1);
	sock.disconnect();
	serverBank = mkBank([cat('c1', 'moved'), cat('c2'), cat('c9')], [fin('f1')]);
	serverRev = 8;
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(sock.count('admin:hello')).toBe(2);
	expect(sock.count('bank:get')).toBe(2);
	expect(c.rev).toBe(8);
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['c1', 'c2', 'c9']);
});

test('createCategory returns the server id and adds it to the bank', async () => {
	const c = await opened();
	const made = await c.createCategory({ name: 'Ny' });
	expect(made.id).toBe('n1');
	expect(saves()[0]!.args[0].category.id).toBeUndefined();
	expect(saves()[0]!.args[0].category.name).toBe('Ny');
	expect(saves()[0]!.args[0].category.clues).toHaveLength(5);
	expect(c.bank!.categories.map((x) => x.id)).toContain('n1');
	expect(c.rev).toBe(6);
});

test('createFinal, createBoard and duplicateCategory use the server item', async () => {
	const c = await opened();
	expect((await c.createFinal()).id).toBe('n1');
	const b = await c.createBoard();
	expect(b.id).toBe('n2');
	expect(b.round1).toHaveLength(3);
	expect((await c.duplicateCategory('c1')).id).toBe('n3');
	expect(c.bank!.finals.map((x) => x.id)).toContain('n1');
	expect(c.bank!.boards.map((x) => x.id)).toContain('n2');
	expect(c.bank!.categories.map((x) => x.id)).toContain('n3');
});

test('remove deletes locally, empties board slots and cancels pending saves', async () => {
	serverBank = mkBank([cat('c1'), cat('c2')], [], [board('b1', ['c1', 'c2', null])]);
	const c = await opened();
	c.editCategory({ ...c.bank!.categories[0]!, name: 'edited' });
	await c.remove('category', 'c1');
	await vi.advanceTimersByTimeAsync(1000);
	expect(saves()).toHaveLength(0);
	expect(sock.count('bank:deleteCategory')).toBe(1);
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['c2']);
	expect(c.bank!.boards[0]!.round1).toEqual([null, 'c2', null]);
	expect(c.save).not.toBe('saving');
});

test('flush sends pending saves immediately', async () => {
	const c = await opened();
	c.editCategory({ ...c.bank!.categories[0]!, name: 'now' });
	await c.flush();
	expect(saves()).toHaveLength(1);
	expect(c.save).toBe('saved');
});

test('mergeIncoming: pending keeps local, focused field keeps local text, rest from incoming', () => {
	const local = mkBank([cat('a', 'local-a'), cat('b', 'local-b'), cat('d')], [fin('f1')]);
	const incoming = mkBank(
		[cat('a', 'in-a'), cat('b', 'in-b'), cat('c', 'in-c')],
		[{ ...fin('f1'), question: 'in-q' }, fin('f2')]
	);
	const out = mergeIncoming(local, incoming, new Set(['a']), { id: 'b', field: 'name' });
	expect(out.categories.map((x) => [x.id, x.name])).toEqual([
		['a', 'local-a'],
		['b', 'local-b'],
		['c', 'in-c']
	]);
	expect(out.finals.map((x) => [x.id, x.question])).toEqual([
		['f1', 'in-q'],
		['f2', 'q']
	]);
	// focused field only: other fields of the focused item come from incoming
	const inc2 = mkBank([cat('b', 'in-b', { updatedAt: 7 })]);
	const out2 = mergeIncoming(mkBank([cat('b', 'local-b')]), inc2, new Set(), {
		id: 'b',
		field: 'name'
	});
	expect(out2.categories[0]).toMatchObject({ name: 'local-b', updatedAt: 7 });
});

test('mergeIncoming keeps a pending local-only item', () => {
	const out = mergeIncoming(mkBank([cat('new')]), mkBank([cat('a')]), new Set(['new']), null);
	expect(out.categories.map((x) => x.id)).toEqual(['a', 'new']);
});

test('dispose flushes a pending edit', async () => {
	const c = await opened();
	c.editCategory({ ...c.bank!.categories[0]!, name: 'last words' });
	c.dispose();
	await vi.advanceTimersByTimeAsync(0);
	expect(saves()).toHaveLength(1);
	expect(saves()[0]!.args[0].category.name).toBe('last words');
});

test('invalidItem marks error and is not retried on reconnect or by timers', async () => {
	const c = await opened({ debounceMs: 10 });
	const ok = sock.respond;
	sock.respond = (ev, p) =>
		ev === 'bank:saveCategory' ? { ok: false, error: 'invalidItem' } : ok(ev, p);
	c.editCategory({ ...c.bank!.categories[0]!, name: 'bad' });
	await vi.advanceTimersByTimeAsync(11);
	expect(c.save).toBe('error');
	sock.disconnect();
	sock.connect();
	await vi.advanceTimersByTimeAsync(60000);
	expect(saves()).toHaveLength(1);
});

test('remove failure keeps local edits pending', async () => {
	const c = await opened({ debounceMs: 10 });
	const ok = sock.respond;
	sock.respond = (ev, p) =>
		ev === 'bank:deleteCategory' ? { ok: false, error: 'saveFailed' } : ok(ev, p);
	c.editCategory({ ...c.bank!.categories[0]!, name: 'keep me' });
	await expect(c.remove('category', 'c1')).rejects.toBe('saveFailed');
	// a push must not overwrite the unsaved edit
	sock.fire('bank', { rev: 50, bank: mkBank([cat('c1', 'theirs'), cat('c2')], [fin('f1')]) });
	expect(c.bank!.categories[0]!.name).toBe('keep me');
	await vi.advanceTimersByTimeAsync(11);
	expect(saves().at(-1)!.args[0].category.name).toBe('keep me');
});

test('first sync failure exposes error and retries with backoff until granted', async () => {
	const ok = sock.respond;
	let fail = 2;
	sock.respond = (ev, p) =>
		ev === 'admin:hello' && fail-- > 0 ? { ok: false, error: 'saveFailed' } : ok(ev, p);
	const c = await opened();
	expect(c.access).toBe('error');
	await vi.advanceTimersByTimeAsync(1999);
	expect(sock.count('admin:hello')).toBe(1);
	await vi.advanceTimersByTimeAsync(2);
	expect(sock.count('admin:hello')).toBe(2);
	expect(c.access).toBe('error');
	await vi.advanceTimersByTimeAsync(4001);
	expect(sock.count('admin:hello')).toBe(3);
	expect(c.access).toBe('granted');
	await vi.advanceTimersByTimeAsync(60000);
	expect(sock.count('admin:hello')).toBe(3);
});

test('a full snapshot with a lower rev (server restart) resets rev so later pushes apply', async () => {
	const c = await opened();
	expect(c.rev).toBe(5);
	sock.disconnect();
	serverRev = 1;
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(c.rev).toBe(1);
	sock.fire('bank', { rev: 2, bank: mkBank([cat('after')]) });
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['after']);
});

test('a push newer than the bank:get snapshot, arriving mid-sync, is not overwritten', async () => {
	const c = await opened();
	const pushed = mkBank([cat('c1'), cat('c2'), cat('pushed')], [fin('f1')]);
	const base = sock.respond;
	sock.respond = (ev, p) => {
		if (ev === 'bank:get') {
			sock.fire('bank', { rev: 7, bank: pushed });
			return { ok: true, rev: 6, bank: structuredClone(serverBank) }; // snapshot taken before the change
		}
		return base(ev, p);
	};
	sock.disconnect();
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(c.rev).toBe(7);
	expect(c.bank!.categories.map((x) => x.id)).toEqual(['c1', 'c2', 'pushed']);
});

test('a sync in flight at dispose schedules no retry and does not touch the session', async () => {
	sock.respond = () => ({ ok: false, error: 'saveFailed' });
	const session = createSession(sock, memStorage());
	sock.connect();
	const c = createBankClient(session, { local: true });
	const p = c.open();
	c.dispose();
	await p;
	const before = sock.sent.length;
	await vi.advanceTimersByTimeAsync(60000);
	expect(sock.sent.length).toBe(before);
});

test('remove failure restores the failed state of the item', async () => {
	const c = await opened({ debounceMs: 10 });
	const ok = sock.respond;
	sock.respond = (ev, p) =>
		ev === 'bank:saveCategory' || ev === 'bank:deleteCategory'
			? { ok: false, error: 'saveFailed' }
			: ok(ev, p);
	c.editCategory({ ...c.bank!.categories[0]!, name: 'x' });
	await vi.advanceTimersByTimeAsync(11);
	expect(c.save).toBe('error');
	await expect(c.remove('category', 'c1')).rejects.toBe('saveFailed');
	expect(c.save).toBe('error');
});

test('dismissNote clears the note and a later sync does not bring it back', async () => {
	const note = { kind: 'droppedItems', count: 2 };
	sock.respond = ((orig) => (ev: string, p: any) =>
		ev === 'admin:hello' ? { ok: true, rev: serverRev, note } : orig(ev, p))(sock.respond);
	const client = await opened();
	expect(client.note).toEqual(note);
	client.dismissNote();
	expect(client.note).toBeNull();
	await client.open();
	expect(client.note).toBeNull();
});

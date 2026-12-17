import { chmodSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Bank, BankCategory, ImportSummary } from '../../src/lib/bank/types.ts';
import type { HostView, TvView } from '../../src/lib/game/view.ts';
import { sampleBoard } from '../../src/lib/game/sampleBoard.ts';
import { currentBoard } from '../../src/lib/game/machine.ts';
import type { ServerOptions } from '../../src/server/main.ts';
import { createHarness, type Client } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

const LAN = { lan: true };
const lanAware: Partial<ServerOptions> = {
	isLocal: (socket) => !(socket.handshake.auth as { lan?: boolean }).lan
};
const start = () => t.start(lanAware);

const clues = (tag: string) =>
	Array.from({ length: 5 }, (_, i) => ({
		question: `Fråga ${tag}${i}`,
		answer: `Svar ${tag}${i}`
	}));
const category = (name: string, extra: Record<string, unknown> = {}) => ({
	name,
	clues: clues(name),
	...extra
});

type Data<T> = { ok: true } & T;
async function admin(c: Client) {
	expect(await c.emit('admin:hello')).toMatchObject({ ok: true });
}
async function bank(c: Client): Promise<Bank> {
	const res = (await c.emit('bank:get')) as Data<{ bank: Bank }>;
	expect(res.ok).toBe(true);
	return res.bank;
}

const BANK_EVENTS: [string, unknown?][] = [
	['admin:hello'],
	['bank:get'],
	['bank:saveCategory', { category: category('X') }],
	['bank:deleteCategory', { id: 'x' }],
	['bank:duplicateCategory', { id: 'x' }],
	['bank:saveFinal', { final: { category: 'a', question: 'b', answer: 'c' } }],
	['bank:deleteFinal', { id: 'x' }],
	['bank:saveBoard', { board: { name: 'b', round1: [null, null, null] } }],
	['bank:deleteBoard', { id: 'x' }],
	['bank:import', { data: {} }],
	['bank:export'],
	['settings:get'],
	['settings:save', { settings: { buzzMs: 10000, answerMs: 15000 } }],
	['host:create', { boardId: 'x' }]
];

test('player and tv sockets get notAllowed for every bank and settings event', async () => {
	const s = await start();
	const h = await t.host(s);
	const tv = await t.client(s, LAN);
	await tv.emit('tv:watch', { code: h.code });
	const p = await t.client(s, LAN);
	await p.emit('player:join', { code: h.code, name: 'Anna' });
	const stranger = await t.client(s, LAN);
	for (const c of [tv, p, stranger])
		for (const [event, payload] of BANK_EVENTS)
			expect(await c.emit(event, payload), event).toEqual({ ok: false, error: 'notAllowed' });
});

test('bound host on a LAN socket may use the bank; unbound LAN socket may not', async () => {
	const s = await start();
	const h = await t.host(s);
	const pair = (await h.c.emit('host:pair')) as Data<{ path: string }>;
	const token = pair.path.split('/').at(-1);
	const lanHost = await t.client(s, LAN);
	expect(await lanHost.emit('host:claim', { token })).toMatchObject({ ok: true });
	expect((await bank(lanHost)).categories.length).toBeGreaterThan(0);
	expect(await lanHost.emit('settings:get')).toMatchObject({ ok: true });
	// still loopback only
	expect(await lanHost.emit('host:create')).toEqual({ ok: false, error: 'notAllowed' });
	const unbound = await t.client(s, LAN);
	expect(await unbound.emit('bank:get')).toEqual({ ok: false, error: 'notAllowed' });
});

test('saveCategory assigns id, keeps createdAt and lastPlayedAt', async () => {
	const s = await start();
	const c = await t.client(s);
	const created = (await c.emit('bank:saveCategory', { category: category('  Rymden ') })) as Data<{
		rev: number;
		category: BankCategory;
	}>;
	expect(created.ok).toBe(true);
	const first = created.category;
	expect(first.id).toMatch(/\S/);
	expect(first.name).toBe('Rymden');
	expect(first.createdAt).toBeGreaterThan(0);
	expect(first.lastPlayedAt).toBeNull();
	// client-supplied times are ignored, stored ones are kept
	const saved = (await c.emit('bank:saveCategory', {
		category: { ...first, name: 'Rymden 2', createdAt: 5, updatedAt: 5, lastPlayedAt: 99 }
	})) as Data<{ rev: number; category: BankCategory }>;
	expect(saved.category.createdAt).toBe(first.createdAt);
	expect(saved.category.lastPlayedAt).toBeNull();
	expect(saved.category.updatedAt).toBeGreaterThanOrEqual(first.updatedAt);
	expect(saved.rev).toBeGreaterThan(created.rev);
	const b = await bank(c);
	expect(b.categories.filter((x) => x.id === first.id)).toHaveLength(1);
	expect(b.categories.find((x) => x.id === first.id)?.name).toBe('Rymden 2');
});

test('invalid items are rejected with invalidItem and leave the bank untouched', async () => {
	const s = await start();
	const c = await t.client(s);
	const before = await bank(c);
	const long = { ...category('X'), clues: [{ question: 'q'.repeat(400), answer: 'a' }] };
	for (const [event, payload] of [
		['bank:saveCategory', { category: long }],
		['bank:saveCategory', { category: 'nope' }],
		['bank:saveCategory', {}],
		['bank:saveFinal', { final: { category: 'a', question: 'q'.repeat(400), answer: 'x' } }],
		['bank:saveBoard', { board: { name: 'b', round1: [null] } }]
	] as const)
		expect(await c.emit(event, payload), event).toEqual({ ok: false, error: 'invalidItem' });
	expect(await bank(c)).toEqual(before);
});

test('duplicate, delete, finals and boards round-trip', async () => {
	const s = await start();
	const c = await t.client(s);
	const b0 = await bank(c);
	const src = b0.categories[0]!;
	const dup = (await c.emit('bank:duplicateCategory', { id: src.id })) as Data<{
		category: BankCategory;
	}>;
	expect(dup.category.id).not.toBe(src.id);
	expect(await c.emit('bank:duplicateCategory', { id: 'nope' })).toEqual({
		ok: false,
		error: 'invalidItem'
	});
	const fin = (await c.emit('bank:saveFinal', {
		final: { category: 'Slut', question: 'Q?', answer: 'A' }
	})) as Data<{ final: { id: string } }>;
	const brd = (await c.emit('bank:saveBoard', {
		board: { name: 'Ny', round1: [src.id, dup.category.id, null], finalId: fin.final.id }
	})) as Data<{ board: { id: string; createdAt: number; round2: null } }>;
	expect(brd.board.round2).toBeNull();
	// saving a board with an unknown id creates it
	const made = (await c.emit('bank:saveBoard', {
		board: { id: 'my-id', name: 'Egen', round1: [null, null, null] }
	})) as Data<{ board: { id: string } }>;
	expect(made.board.id).toBe('my-id');
	await c.emit('bank:deleteCategory', { id: src.id });
	await c.emit('bank:deleteFinal', { id: fin.final.id });
	await c.emit('bank:deleteBoard', { id: 'my-id' });
	const b1 = await bank(c);
	expect(b1.categories.some((x) => x.id === src.id)).toBe(false);
	expect(b1.finals.some((x) => x.id === fin.final.id)).toBe(false);
	expect(b1.boards.some((x) => x.id === 'my-id')).toBe(false);
	const nb = b1.boards.find((x) => x.id === brd.board.id)!;
	expect(nb.round1).toEqual([null, dup.category.id, null]);
	expect(nb.finalId).toBeNull();
	const exp = (await c.emit('bank:export')) as Data<{ bank: Bank }>;
	expect(exp.bank).toEqual(b1);
});

test('other admin sockets receive bank push, sender does not', async () => {
	const s = await start();
	const a = await t.client(s);
	const b = await t.client(s);
	const outsider = await t.client(s, LAN);
	await admin(a);
	await admin(b);
	await outsider.emit('admin:hello');
	const got = (c: Client) => {
		const seen: { rev: number; bank: Bank }[] = [];
		c.socket.on('bank', (m) => seen.push(m));
		return seen;
	};
	const [ga, gb, go] = [got(a), got(b), got(outsider)];
	const res = (await a.emit('bank:saveCategory', { category: category('Push') })) as Data<{
		rev: number;
	}>;
	await new Promise((r) => setTimeout(r, 150));
	expect(gb).toHaveLength(1);
	expect(gb[0]!.rev).toBe(res.rev);
	expect(gb[0]!.bank.categories.some((x) => x.name === 'Push')).toBe(true);
	expect(ga).toHaveLength(0);
	expect(go).toHaveLength(0);
});

test('a host that lost its game stops receiving bank pushes and access', async () => {
	const s = await start();
	const h = await t.host(s);
	const pair = (await h.c.emit('host:pair')) as Data<{ path: string }>;
	const lanHost = await t.client(s, LAN);
	await lanHost.emit('host:claim', { token: pair.path.split('/').at(-1) });
	await admin(lanHost);
	const seen: unknown[] = [];
	lanHost.socket.on('bank', (m) => seen.push(m));
	await h.c.emit('host:revokeDevices'); // evicts the LAN host
	await admin(h.c);
	await h.c.emit('bank:saveCategory', { category: category('Efter') });
	const other = await t.client(s);
	await admin(other);
	await other.emit('bank:saveCategory', { category: category('Efter2') });
	await new Promise((r) => setTimeout(r, 150));
	expect(seen).toHaveLength(0);
	expect(await lanHost.emit('bank:get')).toEqual({ ok: false, error: 'notAllowed' });
});

test('import: non-bank rejected and bank untouched; partial file summarised', async () => {
	const s = await start();
	const c = await t.client(s);
	const before = await bank(c);
	for (const data of [{ random: true }, [], 'str', null, { version: 2, categories: [] }])
		expect(await c.emit('bank:import', { data }), JSON.stringify(data)).toEqual({
			ok: false,
			error: 'invalidImport'
		});
	expect(await c.emit('bank:import', {})).toEqual({ ok: false, error: 'invalidImport' });
	expect(await bank(c)).toEqual(before);

	const incoming = {
		version: 1,
		categories: [
			{ ...before.categories[0] }, // unchanged
			{ id: 'new1', name: 'Ny', clues: clues('N'), createdAt: 1, updatedAt: 1, lastPlayedAt: null },
			{ id: 'bad1', name: 'Lång', clues: [{ question: 'q'.repeat(400), answer: 'a' }] }
		],
		finals: [],
		boards: []
	};
	const res = (await c.emit('bank:import', { data: incoming })) as Data<{
		rev: number;
		summary: ImportSummary;
	}>;
	expect(res.ok).toBe(true);
	expect(res.summary).toEqual({ added: 1, updated: 0, unchanged: 1, skipped: 1 });
	const after = await bank(c);
	expect(after.categories.some((x) => x.id === 'new1')).toBe(true);
	expect(after.categories.some((x) => x.id === 'bad1')).toBe(false);
});

test('settings save and validate', async () => {
	const s = await start();
	const c = await t.client(s);
	expect(await c.emit('settings:get')).toEqual({
		ok: true,
		settings: { buzzMs: 10000, answerMs: 15000 }
	});
	expect(await c.emit('settings:save', { settings: { buzzMs: 1000, answerMs: 15000 } })).toEqual({
		ok: false,
		error: 'invalidSettings'
	});
	expect(await c.emit('settings:save', {})).toEqual({ ok: false, error: 'invalidSettings' });
	expect(await c.emit('settings:save', { settings: { buzzMs: 7000, answerMs: 20000 } })).toEqual({
		ok: true,
		settings: { buzzMs: 7000, answerMs: 20000 }
	});
	expect(await c.emit('settings:get')).toMatchObject({ settings: { buzzMs: 7000 } });
});

async function firstBoard(c: Client) {
	const b = await bank(c);
	return { bank: b, board: b.boards[0]! };
}

test('host:create from board uses board categories and saved timers', async () => {
	const s = await start();
	const c = await t.client(s);
	await c.emit('settings:save', { settings: { buzzMs: 7000, answerMs: 20000 } });
	const { bank: b, board } = await firstBoard(c);
	const res = (await c.emit('host:create', { boardId: board.id })) as Data<{ code: string }>;
	expect(res.ok).toBe(true);
	const hv = await c.until<HostView>((v) => v.role === 'host');
	expect(hv.board.categories).toEqual(
		board.round1.map((id) => b.categories.find((x) => x.id === id)!.name)
	);
	expect(hv.settings).toMatchObject({ buzzMs: 7000, answerMs: 20000 });
	expect(hv.timing).toEqual({ buzzMs: 7000, answerMs: 20000 });
	const tv = await t.client(s, LAN);
	await tv.emit('tv:watch', { code: res.code });
	expect((await tv.until<TvView>((v) => v.role === 'tv')).timing).toEqual({
		buzzMs: 7000,
		answerMs: 20000
	});
	const game = s.registry.get(res.code)!;
	expect(game.source).toEqual({
		boardId: board.id,
		categoryIds: board.round1,
		finalId: board.finalId // the seeded board has a final
	});
});

test('host:create without boardId keeps the built-in board and has no source', async () => {
	const s = await start();
	const h = await t.host(s);
	const hv = await h.c.until<HostView>((v) => v.role === 'host');
	expect(hv.board.categories).toEqual(sampleBoard.categories.map((x) => x.name));
	expect(s.registry.get(h.code)!.source).toBeUndefined();
});

test('host:create errors: unknown board, incomplete board, non-local', async () => {
	const s = await start();
	const c = await t.client(s);
	expect(await c.emit('host:create', { boardId: 'nope' })).toEqual({
		ok: false,
		error: 'unknownBoard'
	});
	expect(await c.emit('host:create', { boardId: 42 })).toEqual({
		ok: false,
		error: 'unknownBoard'
	});
	const made = (await c.emit('bank:saveBoard', {
		board: { name: 'Tom', round1: [null, null, null] }
	})) as Data<{ board: { id: string } }>;
	expect(await c.emit('host:create', { boardId: made.board.id })).toEqual({
		ok: false,
		error: 'boardNotReady'
	});
	const lan = await t.client(s, LAN);
	expect(await lan.emit('host:create', { boardId: made.board.id })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
});

test('editing the bank during a live game does not change the game', async () => {
	const s = await start();
	const c = await t.client(s);
	const { bank: b, board } = await firstBoard(c);
	await c.emit('host:create', { boardId: board.id });
	const before = (await c.until<HostView>((v) => v.role === 'host')).board;
	const cat = b.categories.find((x) => x.id === board.round1[0])!;
	await c.emit('bank:saveCategory', {
		category: { ...cat, name: 'Ändrad', clues: clues('Z') }
	});
	await c.emit('bank:deleteCategory', { id: board.round1[1] });
	await c.emit('host:action', { type: 'start' }); // no players: rejected, forces nothing
	const code = [...s.registry.all()][0]!.state.code;
	const live = currentBoard(s.registry.get(code)!.state);
	expect(live.categories.map((x) => x.name)).toEqual(before.categories);
	expect(live.categories[0]!.clues[0]!.question).toBe(cat.clues[0]!.question);
});

test('select marks the category played', async () => {
	const s = await start();
	const c = await t.client(s);
	const other = await t.client(s);
	await admin(other);
	const pushes: Bank[] = [];
	other.socket.on('bank', (m: { bank: Bank }) => pushes.push(m.bank));
	const { board } = await firstBoard(c);
	const res = (await c.emit('host:create', { boardId: board.id })) as Data<{ code: string }>;
	await t.joinGame(s, res.code, 'Anna');
	await t.joinGame(s, res.code, 'Bo');
	expect(await c.emit('host:action', { type: 'start' })).toEqual({ ok: true });
	expect((await bank(c)).categories.every((x) => x.lastPlayedAt === null)).toBe(true);
	expect(await c.emit('host:action', { type: 'select', cell: { category: 1, row: 0 } })).toEqual({
		ok: true
	});
	const after = await bank(c);
	const played = after.categories.filter((x) => x.lastPlayedAt !== null).map((x) => x.id);
	expect(played).toEqual([board.round1[1]]);
	await new Promise((r) => setTimeout(r, 150));
	expect(
		pushes.at(-1)?.categories.find((x) => x.id === board.round1[1])?.lastPlayedAt
	).not.toBeNull();
});

test('a game without source never touches the bank on select', async () => {
	const s = await start();
	const h = await t.host(s);
	await t.joinGame(s, h.code, 'Anna');
	await t.joinGame(s, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	expect(await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } })).toEqual({
		ok: true
	});
	expect((await bank(h.c)).categories.every((x) => x.lastPlayedAt === null)).toBe(true);
});

/** Makes every write into the data dir fail (EACCES) while `fn` runs. */
async function readOnlyDir<T>(fn: () => Promise<T>): Promise<T> {
	// The failed writes are logged by the server; that is the expected behaviour here.
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	chmodSync(t.dir, 0o500);
	try {
		return await fn();
	} finally {
		chmodSync(t.dir, 0o700);
		log.mockRestore();
	}
}

// POSIX permissions.
test.skipIf(process.platform === 'win32')(
	'a failing disk write acks saveFailed and leaves the bank unchanged',
	async () => {
		const s = await start();
		const c = await t.client(s);
		const before = await bank(c);
		const pushed: unknown[] = [];
		const other = await t.client(s);
		await admin(other);
		other.socket.on('bank', (m) => pushed.push(m));
		await readOnlyDir(async () => {
			expect(await c.emit('bank:saveCategory', { category: category('Fel') })).toEqual({
				ok: false,
				error: 'saveFailed'
			});
			expect(
				await c.emit('settings:save', { settings: { buzzMs: 7000, answerMs: 20000 } })
			).toEqual({
				ok: false,
				error: 'saveFailed'
			});
		});
		await new Promise((r) => setTimeout(r, 100));
		expect(pushed).toHaveLength(0);
		expect(await bank(c)).toEqual(before);
		expect(await c.emit('settings:get')).toMatchObject({ settings: { buzzMs: 10000 } });
	}
);

test('delete of an unknown id is a no-op: no write, no rev bump, no push', async () => {
	const s = await start();
	const c = await t.client(s);
	const other = await t.client(s);
	await admin(other);
	const pushed: unknown[] = [];
	other.socket.on('bank', (m) => pushed.push(m));
	const rev = ((await c.emit('bank:get')) as Data<{ rev: number }>).rev;
	for (const e of ['bank:deleteCategory', 'bank:deleteFinal', 'bank:deleteBoard'])
		expect(await c.emit(e, { id: 'nope' }), e).toEqual({ ok: true, rev });
	await new Promise((r) => setTimeout(r, 100));
	expect(pushed).toHaveLength(0);
});

test('client ids longer than 100 characters are rejected', async () => {
	const s = await start();
	const c = await t.client(s);
	const id = 'x'.repeat(101);
	expect(await c.emit('bank:saveCategory', { category: category('L', { id }) })).toEqual({
		ok: false,
		error: 'invalidItem'
	});
	expect(await c.emit('bank:deleteCategory', { id })).toEqual({ ok: false, error: 'invalidItem' });
});

test('lastPlayedAt sent on a first create is ignored', async () => {
	const s = await start();
	const c = await t.client(s);
	const res = (await c.emit('bank:saveCategory', {
		category: category('Ny', { lastPlayedAt: 12345 })
	})) as Data<{ category: BankCategory }>;
	expect(res.category.lastPlayedAt).toBeNull();
});

// POSIX permissions.
test.skipIf(process.platform === 'win32')(
	'a failing markPlayed during select still acks ok and the game advances',
	async () => {
		const s = await start();
		const c = await t.client(s);
		const { board } = await firstBoard(c);
		const res = (await c.emit('host:create', { boardId: board.id })) as Data<{ code: string }>;
		await t.joinGame(s, res.code, 'Anna');
		await t.joinGame(s, res.code, 'Bo');
		await c.emit('host:action', { type: 'start' });
		await readOnlyDir(async () => {
			expect(
				await c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } })
			).toEqual({
				ok: true
			});
		});
		expect(s.registry.get(res.code)!.state.phase.kind).toBe('reading');
		expect((await bank(c)).categories.every((x) => x.lastPlayedAt === null)).toBe(true);
	}
);

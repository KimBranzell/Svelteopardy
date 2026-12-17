/** Plan 3 over real sockets: wager tiles, round 2, the final, source marking and restore. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Bank, BankCategory, BankFinal, SavedBoard } from '../../src/lib/bank/types.ts';
import { createGame } from '../../src/lib/game/machine.ts';
import { sampleBoard, sampleGameBoard } from '../../src/lib/game/sampleBoard.ts';
import type { GameState } from '../../src/lib/game/types.ts';
import type { HostView, PlayerView } from '../../src/lib/game/view.ts';
import type { RunningServer } from '../../src/server/main.ts';
import { createHarness, type Client } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

type Data<T> = { ok: true } & T;
const FINAL_Q = 'Slutfrågan?';
const FINAL_A = 'Slutsvaret';

const clues = (tag: string) =>
	Array.from({ length: 5 }, (_, i) => ({
		question: `${tag} fråga ${i}`,
		answer: `${tag} svar ${i}`
	}));

/** A bank with six playable categories and a final; returns saved ids. */
async function makeBank(
	c: Client,
	opts: { round2?: 'full' | 'incomplete' | 'none'; final?: boolean }
) {
	const ids: string[] = [];
	for (const tag of ['A', 'B', 'C', 'D', 'E', 'F']) {
		const r = (await c.emit('bank:saveCategory', {
			category: { name: `Kat ${tag}`, clues: clues(tag) }
		})) as Data<{ category: BankCategory }>;
		ids.push(r.category.id);
	}
	let finalId: string | null = null;
	if (opts.final) {
		const f = (await c.emit('bank:saveFinal', {
			final: { category: 'Slutkat', question: FINAL_Q, answer: FINAL_A }
		})) as Data<{ final: BankFinal }>;
		finalId = f.final.id;
	}
	const round2 =
		opts.round2 === 'full'
			? ids.slice(3)
			: opts.round2 === 'incomplete'
				? [ids[3]!, ids[4]!, null]
				: null;
	const b = (await c.emit('bank:saveBoard', {
		board: { name: 'Rundor', round1: ids.slice(0, 3), round2, finalId }
	})) as Data<{ board: SavedBoard }>;
	expect(b.ok).toBe(true);
	return { ids, finalId, boardId: b.board.id };
}

async function game(
	s: RunningServer,
	boardOpts: Parameters<typeof makeBank>[1],
	names = ['Anna', 'Bo']
) {
	const c = await t.client(s);
	const bank = await makeBank(c, boardOpts);
	const created = (await c.emit('host:create', { boardId: bank.boardId })) as Data<{
		code: string;
		secret: string;
	}>;
	expect(created.ok).toBe(true);
	const players = [];
	for (const n of names) players.push(await t.joinGame(s, created.code, n));
	const act = (a: object) => c.emit('host:action', a);
	const live = () => s.registry.get(created.code)!.state;
	const bankNow = async () => ((await c.emit('bank:get')) as Data<{ bank: Bank }>).bank;
	return { c, code: created.code, secret: created.secret, players, act, live, bank, bankNow };
}

test('a wager tile: wrong player wager rejected, host wager on behalf accepted', async () => {
	const s = await t.start();
	const g = await game(s, {});
	expect(await g.act({ type: 'start' })).toEqual({ ok: true });
	const tile = g.live().wagerCells[0]![0]!;
	const holder = g.live().controlId!;
	const mine = g.players.find((p) => p.playerId === holder)!;
	const other = g.players.find((p) => p.playerId !== holder)!;
	expect(await g.act({ type: 'select', cell: tile })).toEqual({ ok: true });
	const wager = await mine.c.until<PlayerView>((v) => v.phase === 'wager');
	expect(wager.prompt).toMatchObject({ kind: 'wager', min: 5 });
	expect(await other.c.emit('player:wager', { amount: 100 })).toEqual({
		ok: false,
		error: 'notYourTurn'
	});
	expect(await mine.c.emit('player:wager', { amount: 1 })).toEqual({
		ok: false,
		error: 'invalidWager'
	});
	expect(await mine.c.emit('player:wager', { amount: '100' })).toEqual({
		ok: false,
		error: 'invalidWager'
	});
	expect(await mine.c.emit('player:wager')).toEqual({ ok: false, error: 'invalidWager' });
	// the host sets it on behalf of the phase's player; the server fills playerId
	expect(await g.act({ type: 'wager', amount: 250, playerId: other.playerId })).toEqual({
		ok: true
	});
	const answering = await mine.c.until<PlayerView>((v) => v.phase === 'wagerAnswering');
	expect(answering.wager).toEqual({ playerId: holder, amount: 250 });
	expect(await g.act({ type: 'wager', amount: 250 })).toEqual({ ok: false, error: 'wrongPhase' });
	expect(await g.act({ type: 'judge', correct: true })).toEqual({ ok: true });
	expect(g.live().players.find((p) => p.id === holder)!.score).toBe(250);
	// and a player can wager for themself
	expect(await g.act({ type: 'backToBoard' })).toEqual({ ok: true });
	expect(await g.act({ type: 'setControl', playerId: other.playerId })).toEqual({ ok: true });
	expect(g.live().controlId).toBe(other.playerId);
	expect(await g.act({ type: 'setControl', playerId: 5 })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await g.act({ type: 'setControl', playerId: 'nobody' })).toEqual({
		ok: false,
		error: 'unknownPlayer'
	});
});

test('a client-sent rand is ignored', async () => {
	const s = await t.start({ random: () => 0 });
	const g = await game(s, {});
	expect(await g.act({ type: 'start', rand: 0.99 })).toEqual({ ok: true });
	// both at 0: the server's random(0) picks the first player, not rand 0.99
	expect(g.live().controlId).toBe(g.players[0]!.playerId);
});

test('host:create with round 2 and final → lobby options; incomplete round 2 → one round', async () => {
	const s = await t.start();
	const full = await game(s, { round2: 'full', final: true });
	const lobby = await full.c.until<HostView>((v) => v.role === 'host' && v.phase === 'lobby');
	expect(lobby.available).toEqual({ rounds2: true, final: true });
	expect(full.live().rounds).toHaveLength(2);
	expect(full.live().wagerCells.map((c) => c.length)).toEqual([1, 2]);
	expect(await full.act({ type: 'start', options: { rounds: 2 } })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await full.act({ type: 'start', options: { rounds: 3, final: true } })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await full.act({ type: 'start', options: { rounds: 2, final: false } })).toEqual({
		ok: true
	});
	expect(full.live().options).toEqual({ rounds: 2, final: false });

	const half = await game(s, { round2: 'incomplete', final: false });
	const v = await half.c.until<HostView>((x) => x.role === 'host' && x.phase === 'lobby');
	expect(v.available).toEqual({ rounds2: false, final: false });
	expect(half.live().rounds).toHaveLength(1);
	expect(await half.act({ type: 'start', options: { rounds: 2, final: false } })).toEqual({
		ok: false,
		error: 'optionUnavailable'
	});
	expect(await half.act({ type: 'start' })).toEqual({ ok: true });
});

test('a game without a board stays one round without a final', async () => {
	const s = await t.start();
	const h = await t.host(s);
	const v = await h.c.until<HostView>((x) => x.role === 'host');
	expect(v.available).toEqual({ rounds2: false, final: false });
});

/** Starts the game and gives everyone 1500 so they are eligible for the final. */
async function toFinal(g: Awaited<ReturnType<typeof game>>) {
	expect(await g.act({ type: 'start' })).toEqual({ ok: true });
	for (const p of g.players)
		expect(await g.act({ type: 'adjustScore', playerId: p.playerId, delta: 1500 })).toEqual({
			ok: true
		});
}

test('select in round 2 marks the round-2 category played; the final when answering starts', async () => {
	const s = await t.start();
	const g = await game(s, { round2: 'full', final: true });
	await toFinal(g);
	const before = await g.bankNow();
	expect(before.categories.every((c) => c.lastPlayedAt === null)).toBe(true);
	expect(await g.act({ type: 'select', cell: { category: 1, row: 0 } })).toEqual({ ok: true });
	let b = await g.bankNow();
	expect(b.categories.find((c) => c.id === g.bank.ids[1])!.lastPlayedAt).toEqual(
		expect.any(Number)
	);
	expect(b.categories.find((c) => c.id === g.bank.ids[4])!.lastPlayedAt).toBeNull();
	expect(await g.act({ type: 'reveal' })).toEqual({ ok: true });
	expect(await g.act({ type: 'backToBoard' })).toEqual({ ok: true });
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: true });
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: false, error: 'wrongPhase' });
	expect(await g.act({ type: 'nextRound', rand: 0 })).toEqual({ ok: true });
	expect(g.live().round).toBe(1);
	// a round-2 tile is a wager phase, and still marks its category
	const tile = g.live().wagerCells[1]![0]!;
	expect(await g.act({ type: 'select', cell: tile })).toEqual({ ok: true });
	b = await g.bankNow();
	expect(b.categories.find((c) => c.id === g.bank.ids[3 + tile.category])!.lastPlayedAt).toEqual(
		expect.any(Number)
	);
	expect(await g.act({ type: 'reveal' })).toEqual({ ok: true });
	expect(await g.act({ type: 'backToBoard' })).toEqual({ ok: true });
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: true });
	expect(g.live().phase.kind).toBe('finalCategory');
	expect((await g.bankNow()).finals.find((f) => f.id === g.bank.finalId)!.lastPlayedAt).toBeNull();
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect((await g.bankNow()).finals.find((f) => f.id === g.bank.finalId)!.lastPlayedAt).toBeNull();
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(g.live().phase.kind).toBe('finalAnswering');
	expect((await g.bankNow()).finals.find((f) => f.id === g.bank.finalId)!.lastPlayedAt).toEqual(
		expect.any(Number)
	);
});

test('final over sockets: wagers and answers acked; deadline timer fires; reveal to finished', async () => {
	const s = await t.start();
	const g = await game(s, { final: true }, ['Anna', 'Bo', 'Cia']);
	await toFinal(g);
	const [anna, bo, cia] = g.players as [
		(typeof g.players)[0],
		(typeof g.players)[0],
		(typeof g.players)[0]
	];
	// Cia has no points: not eligible. Anna 1500 → 1000, Bo 1500 → 1600 (higher, reveals last)
	expect(await g.act({ type: 'adjustScore', playerId: cia.playerId, delta: -1500 })).toEqual({
		ok: true
	});
	expect(await g.act({ type: 'adjustScore', playerId: anna.playerId, delta: -500 })).toEqual({
		ok: true
	});
	expect(await g.act({ type: 'adjustScore', playerId: bo.playerId, delta: 100 })).toEqual({
		ok: true
	});
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalWager', { amount: 400 })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalWager', { amount: 1001 })).toEqual({
		ok: false,
		error: 'invalidWager'
	});
	expect(await anna.c.emit('player:finalWager', { amount: 'x' })).toEqual({
		ok: false,
		error: 'invalidWager'
	});
	expect(await cia.c.emit('player:finalWager', { amount: 0 })).toEqual({
		ok: false,
		error: 'notEligible'
	});
	expect(await bo.c.emit('player:finalAnswer', { text: 'för tidigt' })).toEqual({
		ok: false,
		error: 'wrongPhase'
	});
	expect(await bo.c.emit('player:finalWager', { amount: 1600 })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalAnswer', { text: 'Annas svar' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalAnswer', { text: 5 })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await anna.c.emit('player:finalAnswer', { text: 'x'.repeat(501) })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await cia.c.emit('player:finalAnswer', { text: 'jag med' })).toEqual({
		ok: false,
		error: 'notEligible'
	});
	// the machine cuts an answer to 120 characters; the ack is still ok
	expect(await bo.c.emit('player:finalAnswer', { text: 'y'.repeat(300) })).toEqual({ ok: true });
	expect(g.live().finalAnswers[bo.playerId]).toHaveLength(120);
	expect(g.live().phase.kind).toBe('finalAnswering');

	// Wait out a short deadline over the real timer instead of 30 s: move it, then a
	// player answer (an accepted change) re-arms the registry's single timer for it.
	const live = s.registry.get(g.code)!;
	live.state = {
		...live.state,
		phase: { kind: 'finalAnswering', deadline: Date.now() + 250 }
	};
	expect(await bo.c.emit('player:finalAnswer', { text: 'Bos svar' })).toEqual({ ok: true });
	const reveal = await g.c.until<HostView>(
		(v) => v.role === 'host' && v.phase === 'finalReveal',
		3000
	);
	expect(reveal.finalOrder).toEqual([anna.playerId, bo.playerId]);
	expect(await anna.c.emit('player:finalAnswer', { text: 'sent' })).toEqual({
		ok: false,
		error: 'wrongPhase'
	});
	expect(await g.act({ type: 'judge', correct: false })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await g.act({ type: 'judge', correct: true })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	const done = await g.c.until<HostView>((v) => v.role === 'host' && v.phase === 'finished');
	const score = (id: string) => done.players.find((p) => p.id === id)!.score;
	expect(score(anna.playerId)).toBe(600);
	expect(score(bo.playerId)).toBe(3200);
	expect(g.live().phase.kind).toBe('finished');
});

test('tv and other players receive no final wager or answer before reveal', async () => {
	const s = await t.start();
	const g = await game(s, { final: true });
	await toFinal(g);
	const tv = await t.client(s);
	await tv.emit('tv:watch', { code: g.code });
	const [anna, bo] = g.players as [(typeof g.players)[0], (typeof g.players)[0]];
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalWager', { amount: 1234 })).toEqual({ ok: true });
	expect(await bo.c.emit('player:finalWager', { amount: 777 })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalAnswer', { text: 'HEMLIGT-ANNA' })).toEqual({ ok: true });
	expect(await bo.c.emit('player:finalAnswer', { text: 'HEMLIGT-BO' })).toEqual({ ok: true });
	await g.c.until<HostView>(
		(v) => v.role === 'host' && v.phase === 'finalAnswering' && v.final?.answeredIds.length === 2
	);
	const early = (c: Client) =>
		c.views.filter((v) => !['finalReveal', 'finished'].includes(v.phase));
	// Timestamps and random UUIDs can contain any digit run: blank them so a plain number
	// scan only sees real values (scores, wagers, versions).
	const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
	const text = (v: unknown) =>
		JSON.stringify(v, (k, x) =>
			k === 'serverNow' || k === 'deadline' ? 0 : typeof x === 'string' && UUID.test(x) ? 'id' : x
		);
	expect(early(tv).length).toBeGreaterThan(0);
	for (const v of early(tv)) {
		expect(text(v)).not.toMatch(/1234|777|HEMLIGT|wagerCells|finalWagers|finalAnswers/);
	}
	for (const v of early(anna.c)) {
		expect(text(v)).not.toMatch(/777|HEMLIGT-BO/);
		expect(text(v)).not.toMatch(/wagerCells|finalWagers|finalAnswers/);
	}
	for (const v of early(bo.c)) expect(text(v)).not.toMatch(/1234|HEMLIGT-ANNA/);
	// before finalAnswering the question is not on the TV either
	for (const v of tv.views.filter((x) => ['finalCategory', 'finalWagering'].includes(x.phase)))
		expect(text(v)).not.toContain(FINAL_Q);
	// the host sees it all
	const hv = g.c.last as HostView;
	expect(hv.finalWagers).toMatchObject({ [anna.playerId]: 1234, [bo.playerId]: 777 });
});

test('player resumes mid-final and gets the prompt with draft', async () => {
	const s = await t.start();
	const g = await game(s, { final: true });
	await toFinal(g);
	const [anna] = g.players as [(typeof g.players)[0]];
	expect(await g.act({ type: 'endRound' })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await g.act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await anna.c.emit('player:finalAnswer', { text: 'mitt utkast' })).toEqual({ ok: true });
	anna.c.socket.close();
	const again = await t.client(s);
	expect(
		await again.emit('resume', { code: g.code, role: 'player', secret: anna.secret })
	).toMatchObject({
		ok: true
	});
	const v = await again.until<PlayerView>(
		(x) => x.role === 'player' && x.phase === 'finalAnswering'
	);
	expect(v.prompt).toMatchObject({ kind: 'finalAnswer', current: 'mitt utkast' });
	expect(v.status).toBe('answering');
	// and a restart of the server keeps the draft and re-arms the deadline
	for (const c of t.clients) c.socket.close();
	await s.close();
	t.servers = [];
	const s2 = await t.start();
	const live = s2.registry.get(g.code)!.state;
	expect(live.finalAnswers[anna.playerId]).toBe('mitt utkast');
	expect(s2.registry.pendingTimers).toBe(1);
});

test('plan-2 live-games.json restores and continues', async () => {
	// A game as plans 1-2 saved it: `board`, no rounds/options/wagerCells/final fields.
	const now = createGame('KXTP', sampleGameBoard);
	const {
		rounds: _r,
		final: _f,
		round: _n,
		options: _o,
		controlId: _c,
		wagerCells: _w,
		finalWagers: _fw,
		finalAnswers: _fa,
		finalOrder: _fo,
		finalPlayers: _fp,
		...rest
	} = now;
	void [_r, _f, _n, _o, _c, _w, _fw, _fa, _fo, _fp];
	const old = {
		...rest,
		board: sampleBoard,
		players: [
			{ id: 'p1', name: 'Anna', score: 100, connected: true },
			{ id: 'p2', name: 'Bo', score: 0, connected: true }
		],
		phase: { kind: 'board' },
		undo: [
			{
				players: [],
				phase: { kind: 'board' },
				lockedOut: [],
				played: now.played
			}
		]
	} as unknown as GameState;
	mkdirSync(t.dir, { recursive: true });
	writeFileSync(
		join(t.dir, 'live-games.json'),
		JSON.stringify([
			{
				state: old,
				secrets: { host: 'host-secret', players: { p1: 's1', p2: 's2' }, pairTokens: [] },
				updatedAt: Date.now()
			}
		])
	);
	const s = await t.start();
	const host = await t.client(s);
	expect(await host.emit('resume', { code: 'KXTP', role: 'host', secret: 'host-secret' })).toEqual({
		ok: true
	});
	const hv = await host.until<HostView>((v) => v.role === 'host');
	expect(hv).toMatchObject({
		phase: 'board',
		roundCount: 1,
		wagerCells: [],
		available: { rounds2: false, final: false }
	});
	const anna = await t.client(s);
	expect(await anna.emit('resume', { code: 'KXTP', role: 'player', secret: 's1' })).toMatchObject({
		ok: true
	});
	const act = (a: object) => host.emit('host:action', a);
	// a plain game continues: buzz, judge, back to board
	expect(await act({ type: 'select', cell: { category: 0, row: 0 } })).toEqual({ ok: true });
	expect(await act({ type: 'openBuzzers' })).toEqual({ ok: true });
	expect(await anna.emit('player:buzz')).toEqual({ ok: true });
	expect(await act({ type: 'judge', correct: true })).toEqual({ ok: true });
	expect(await act({ type: 'backToBoard' })).toEqual({ ok: true });
	expect(await act({ type: 'undo' })).toEqual({ ok: true });
	const after = await host.until<HostView>((v) => v.role === 'host' && v.phase === 'revealed');
	expect(after.players.find((p) => p.id === 'p1')!.score).toBe(200);
	expect(s.registry.get('KXTP')!.state.rounds).toEqual([sampleBoard]);
});

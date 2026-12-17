import { describe, expect, test } from 'vitest';
import { clueAt, createGame, reduce, valueAt } from './machine.ts';
import { sampleBoard, sampleGameBoard } from './sampleBoard.ts';
import type { Action, CellRef, GameState } from './types.ts';

/** These tests script plain clues; wager tiles are covered in machine.wager.test.ts. */
const noTiles = (s: GameState): GameState => ({ ...s, wagerCells: s.wagerCells.map(() => []) });
const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const started = (): GameState => {
	let s = noTiles(createGame('KXTP', sampleGameBoard));
	for (const [id, name] of [
		['A', 'Anna'],
		['B', 'Bo'],
		['C', 'Cia']
	])
		s = ok(s, { type: 'join', playerId: id, name });
	return ok(s, { type: 'start' });
};
const cell: CellRef = { category: 0, row: 1 };
const reading = () => ok(started(), { type: 'select', cell });
const open = (now = 0) => ok(reading(), { type: 'openBuzzers' }, now);
const answering = (id = 'A', now = 0) => ok(open(), { type: 'buzz', playerId: id }, now);
const score = (s: GameState, id: string) => s.players.find((p) => p.id === id)!.score;

describe('question flow', () => {
	test('select → reading, played cell rejected', () => {
		const s = reading();
		expect(s.phase).toEqual({ kind: 'reading', cell });
		expect(s.lockedOut).toEqual([]);
		const revealed = ok(ok(s, { type: 'reveal' }), { type: 'backToBoard' });
		expect(revealed.phase.kind).toBe('board');
		const r = reduce(revealed, { type: 'select', cell }, 0);
		expect(r.error).toBe('cellPlayed');
		expect(r.state).toBe(revealed);
	});

	test('select resets lockedOut, wrong phase and bad cell rejected', () => {
		const s = { ...started(), lockedOut: ['A'] };
		expect(ok(s, { type: 'select', cell }).lockedOut).toEqual([]);
		const r = reduce(s, { type: 'select', cell: { category: 9, row: 9 } }, 0);
		expect(r.error).toBe('wrongPhase');
		expect(r.state).toBe(s);
		expect(reduce(reading(), { type: 'select', cell }, 0).error).toBe('wrongPhase');
	});

	test('early buzz gives 500 ms penalty', () => {
		const rd = reading();
		const r = reduce(rd, { type: 'buzz', playerId: 'A' }, 0);
		expect(r.error).toBe('tooEarly');
		expect(r.state).not.toBe(rd);
		expect(r.state.version).toBe(rd.version + 1);
		expect(r.state.phase.kind).toBe('reading');
		expect(r.state.penalizedUntil).toEqual({ A: 500 });
		expect(rd.penalizedUntil).toEqual({});
		const o = ok(r.state, { type: 'openBuzzers' }, 100);
		expect(o.phase).toEqual({ kind: 'open', cell, deadline: 10100 });
		expect(reduce(o, { type: 'buzz', playerId: 'A' }, 400).error).toBe('penalized');
		const a = ok(o, { type: 'buzz', playerId: 'A' }, 500);
		expect(a.phase).toEqual({ kind: 'answering', cell, playerId: 'A', deadline: 15500 });
	});

	test('first buzz wins, second same ms gets someoneAnswering', () => {
		const o = open();
		const a = ok(o, { type: 'buzz', playerId: 'A' }, 50);
		const r = reduce(a, { type: 'buzz', playerId: 'B' }, 50);
		expect(r.error).toBe('someoneAnswering');
		expect(r.state).toBe(a);
		expect(a.phase).toMatchObject({ kind: 'answering', playerId: 'A' });
	});

	test('wrong answer: -value, locked out, reopens for others', () => {
		const a = answering('A');
		const o = ok(a, { type: 'judge', correct: false }, 1000);
		expect(score(o, 'A')).toBe(-valueAt(o, cell));
		expect(o.lockedOut).toEqual(['A']);
		expect(o.phase).toEqual({ kind: 'open', cell, deadline: 11000 });
		expect(reduce(o, { type: 'buzz', playerId: 'A' }, 1001).error).toBe('lockedOut');
		const b = ok(o, { type: 'buzz', playerId: 'B' }, 1001);
		expect(b.phase).toMatchObject({ kind: 'answering', playerId: 'B' });
	});

	test('host can judge second buzzer after first was wrong', () => {
		let s = ok(answering('A'), { type: 'judge', correct: false }, 10);
		s = ok(s, { type: 'buzz', playerId: 'B' }, 20);
		s = ok(s, { type: 'judge', correct: true }, 30);
		expect(score(s, 'B')).toBe(valueAt(s, cell));
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: 'B' });
	});

	test('all locked out → revealed', () => {
		let s = answering('A');
		for (const id of ['A', 'B', 'C']) {
			if (id !== 'A') s = ok(s, { type: 'buzz', playerId: id }, 5);
			s = ok(s, { type: 'judge', correct: false }, 6);
		}
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
	});

	test('disconnected players do not keep question open', () => {
		let s = ok(answering('A'), { type: 'setConnected', playerId: 'C', connected: false });
		s = ok(s, { type: 'judge', correct: false });
		s = ok(s, { type: 'buzz', playerId: 'B' });
		s = ok(s, { type: 'judge', correct: false });
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
	});

	test('open deadline tick → revealed, no score change', () => {
		const o = open(0);
		const same = reduce(o, { type: 'tick' }, 9999);
		expect(same.state).toBe(o);
		expect(same.error).toBeUndefined();
		const s = ok(o, { type: 'tick' }, 10000);
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null, timedOut: true });
		expect(s.players.every((p) => p.score === 0)).toBe(true);
	});

	test('tick elsewhere is a silent no-op', () => {
		for (const s of [
			noTiles(createGame('KXTP', sampleGameBoard)),
			started(),
			reading(),
			answering()
		]) {
			const r = reduce(s, { type: 'tick' }, 1e9);
			expect(r.state).toBe(s);
			expect(r.error).toBeUndefined();
		}
	});

	test('answering deadline does not auto-resolve', () => {
		const a = answering('A', 0);
		const r = reduce(a, { type: 'tick' }, 1e9);
		expect(r.state).toBe(a);
		expect(r.state.phase.kind).toBe('answering');
	});

	test('disconnect while answering keeps answering', () => {
		const a = answering('A');
		const s = ok(a, { type: 'setConnected', playerId: 'A', connected: false });
		expect(s.phase).toEqual(a.phase);
		const j = ok(s, { type: 'judge', correct: true });
		expect(j.phase.kind).toBe('revealed');
	});

	test('removing answering player reopens buzzers', () => {
		const a = answering('A');
		const s = ok(a, { type: 'remove', playerId: 'A' }, 2000);
		expect(s.phase).toEqual({ kind: 'open', cell, deadline: 12000 });
		expect(s.players.map((p) => p.id)).toEqual(['B', 'C']);
		expect(s.players.every((p) => p.score === 0)).toBe(true);
	});

	test('removing answering player with nobody left to buzz → revealed', () => {
		let s = ok(answering('A'), { type: 'judge', correct: false });
		s = ok(s, { type: 'buzz', playerId: 'B' });
		s = ok(s, { type: 'setConnected', playerId: 'C', connected: false });
		s = ok(s, { type: 'remove', playerId: 'B' });
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
	});

	test('R12: removing a non-answering player in open with nobody left → revealed', () => {
		let s = open();
		s = ok(s, { type: 'setConnected', playerId: 'B', connected: false });
		s = { ...s, lockedOut: ['A'] };
		expect(ok(s, { type: 'remove', playerId: 'A' }).phase.kind).toBe('open');
		const r = ok(s, { type: 'remove', playerId: 'C' });
		expect(r.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
	});

	test('backToBoard marks played; last cell → finished', () => {
		let s = ok(ok(reading(), { type: 'reveal' }), { type: 'backToBoard' });
		expect(s.played[0]![1]).toBe(true);
		expect(s.phase).toEqual({ kind: 'board' });
		const all = s.played.map((r) => r.map(() => true));
		all[2]![2] = false;
		s = { ...s, played: all };
		s = ok(s, { type: 'select', cell: { category: 2, row: 2 } });
		s = ok(ok(s, { type: 'reveal' }), { type: 'backToBoard' });
		expect(s.phase).toEqual({ kind: 'finished' });
	});

	test('reveal from reading gives no points; wrong phase rejected', () => {
		const s = ok(reading(), { type: 'reveal' });
		expect(s.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
		expect(s.players.every((p) => p.score === 0)).toBe(true);
		expect(reduce(s, { type: 'reveal' }, 0).error).toBe('wrongPhase');
		expect(reduce(started(), { type: 'reveal' }, 0).error).toBe('wrongPhase');
	});

	test('wrong-phase actions and unknown buzzer', () => {
		const st = started();
		for (const a of [
			{ type: 'judge', correct: true },
			{ type: 'openBuzzers' },
			{ type: 'backToBoard' },
			{ type: 'buzz', playerId: 'A' }
		] as Action[]) {
			const r = reduce(st, a, 0);
			expect(r.error).toBe('wrongPhase');
			expect(r.state).toBe(st);
		}
		expect(reduce(reading(), { type: 'judge', correct: true }, 0).error).toBe('wrongPhase');
		expect(reduce(open(), { type: 'buzz', playerId: 'Z' }, 0).error).toBe('unknownPlayer');
		expect(reduce(open(), { type: 'openBuzzers' }, 0).error).toBe('wrongPhase');
	});

	test('end from any phase → finished', () => {
		for (const s of [noTiles(createGame('KXTP', sampleGameBoard)), started(), open(), answering()])
			expect(ok(s, { type: 'end' }).phase).toEqual({ kind: 'finished' });
	});

	test('clueAt / valueAt', () => {
		expect(clueAt(started(), cell)).toBe(sampleBoard.categories[0]!.clues[1]);
		expect(valueAt(started(), cell)).toBe(sampleBoard.values[1]);
	});

	test('purity: input state is never mutated', () => {
		const a = answering('A');
		const snap = structuredClone(a);
		reduce(a, { type: 'judge', correct: false }, 5);
		reduce(a, { type: 'remove', playerId: 'A' }, 5);
		expect(a).toEqual(snap);
	});
});

describe('final review minors', () => {
	test('a late joiner is locked out of the question in progress, free on the next', () => {
		for (const s of [reading(), open(), answering('A')]) {
			const j = ok(s, { type: 'join', playerId: 'D', name: 'Dag' });
			expect(j.lockedOut).toContain('D');
			expect(j.phase).toEqual(s.phase);
			// No early-buzz penalty either: they simply wait for the next question.
			const r = reduce(j, { type: 'buzz', playerId: 'D' }, 1);
			expect(r.error).toBe(s.phase.kind === 'answering' ? 'someoneAnswering' : 'lockedOut');
			expect(r.state.penalizedUntil).toEqual({});
		}
		const onBoard = ok(started(), { type: 'join', playerId: 'D', name: 'Dag' });
		expect(onBoard.lockedOut).toEqual([]);
		const j = ok(open(), { type: 'join', playerId: 'D', name: 'Dag' });
		const next = ok(ok(ok(j, { type: 'reveal' }), { type: 'backToBoard' }), {
			type: 'select',
			cell: { category: 1, row: 0 }
		});
		expect(next.lockedOut).toEqual([]);
		const o = ok(next, { type: 'openBuzzers' });
		expect(ok(o, { type: 'buzz', playerId: 'D' }).phase).toMatchObject({ playerId: 'D' });
	});

	test('a late joiner does not keep a wrong-answer reopen alive', () => {
		let s = ok(answering('A'), { type: 'join', playerId: 'D', name: 'Dag' });
		s = ok(s, { type: 'judge', correct: false });
		s = ok(ok(s, { type: 'buzz', playerId: 'B' }), { type: 'judge', correct: false });
		s = ok(ok(s, { type: 'buzz', playerId: 'C' }), { type: 'judge', correct: false });
		expect(s.phase.kind).toBe('revealed');
	});

	test('buzz after the question closed is tooLate', () => {
		expect(reduce(ok(open(), { type: 'reveal' }), { type: 'buzz', playerId: 'A' }, 1).error).toBe(
			'tooLate'
		);
		expect(reduce(open(0), { type: 'buzz', playerId: 'A' }, 10_000).error).toBe('tooLate');
	});

	test('judge with expect is rejected when someone else answers now', () => {
		const a = answering('A');
		const r = reduce(a, { type: 'judge', correct: true, expect: 'B' }, 1);
		expect(r.error).toBe('answererChanged');
		expect(r.state).toBe(a);
		const j = ok(a, { type: 'judge', correct: true, expect: 'A' });
		expect(score(j, 'A')).toBe(valueAt(j, cell));
	});

	test('adjustScore rejects deltas that are not safe integers', () => {
		const r = reduce(started(), { type: 'adjustScore', playerId: 'A', delta: 2 ** 60 }, 0);
		expect(r.error).toBe('notAllowed');
	});
});

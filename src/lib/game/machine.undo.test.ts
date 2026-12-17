import { describe, expect, test } from 'vitest';
import { createGame, reduce } from './machine.ts';
import { noTiles } from './testing.ts';
import { sampleGameBoard } from './sampleBoard.ts';
import type { Action, CellRef, GameState } from './types.ts';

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
const cell: CellRef = { category: 0, row: 1 }; // value 200
const answering = (id = 'A', now = 0) =>
	ok(
		ok(ok(started(), { type: 'select', cell }), { type: 'openBuzzers' }, now),
		{ type: 'buzz', playerId: id },
		now
	);
const score = (s: GameState, id: string) => s.players.find((p) => p.id === id)!.score;

describe('undo', () => {
	test('undo wrong judgement restores score, lockout and answering phase', () => {
		const a = answering('A', 0);
		const wrong = ok(a, { type: 'judge', correct: false }, 1000);
		expect(score(wrong, 'A')).toBe(-200);
		expect(wrong.lockedOut).toEqual(['A']);
		const u = ok(wrong, { type: 'undo' }, 5000);
		expect(score(u, 'A')).toBe(0);
		expect(u.lockedOut).toEqual([]);
		expect(u.phase).toEqual({ kind: 'answering', cell, playerId: 'A', deadline: 5000 + 15000 });
		expect(u.undo).toHaveLength(0);
	});

	test('undo correct judgement returns to answering', () => {
		const a = answering('B', 0);
		const right = ok(a, { type: 'judge', correct: true });
		expect(score(right, 'B')).toBe(200);
		const u = ok(right, { type: 'undo' }, 100);
		expect(score(u, 'B')).toBe(0);
		expect(u.phase).toMatchObject({ kind: 'answering', playerId: 'B' });
	});

	test('undo restoring open phase gets a fresh deadline', () => {
		const wrong = ok(answering('A', 0), { type: 'judge', correct: false }, 1000);
		const adj = ok(wrong, { type: 'adjustScore', playerId: 'C', delta: 1 });
		const u = ok(adj, { type: 'undo' }, 9000);
		expect(u.phase).toEqual({ kind: 'open', cell, deadline: 9000 + 10000 });
	});

	test('adjustScore changes score and is undoable', () => {
		const s = started();
		const adj = ok(s, { type: 'adjustScore', playerId: 'A', delta: -300 });
		expect(score(adj, 'A')).toBe(-300);
		expect(adj.version).toBe(s.version + 1);
		const u = ok(adj, { type: 'undo' });
		expect(score(u, 'A')).toBe(0);
	});

	test('adjustScore validation and zero no-op', () => {
		const s = started();
		expect(reduce(s, { type: 'adjustScore', playerId: 'Z', delta: 1 }, 0).error).toBe(
			'unknownPlayer'
		);
		for (const delta of [1.5, NaN, Infinity, '5' as unknown as number]) {
			const r = reduce(s, { type: 'adjustScore', playerId: 'A', delta }, 0);
			expect(r.error).toBe('notAllowed');
			expect(r.state).toBe(s);
		}
		const z = reduce(s, { type: 'adjustScore', playerId: 'A', delta: 0 }, 0);
		expect(z.error).toBeUndefined();
		expect(z.state).toBe(s);
		expect(s.undo).toHaveLength(0);
	});

	test('adjustScore allowed in lobby', () => {
		let s = noTiles(createGame('KXTP', sampleGameBoard));
		s = ok(s, { type: 'join', playerId: 'A', name: 'Anna' });
		expect(score(ok(s, { type: 'adjustScore', playerId: 'A', delta: 100 }), 'A')).toBe(100);
	});

	test('undo after backToBoard returns to revealed and unplays cell', () => {
		const right = ok(answering('A', 0), { type: 'judge', correct: true });
		const board = ok(right, { type: 'backToBoard' });
		expect(board.played[0]![1]).toBe(true);
		const u = ok(board, { type: 'undo' });
		expect(u.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: 'A' });
		expect(u.played[0]![1]).toBe(false);
	});

	test('nothing to undo', () => {
		const s = started();
		const r = reduce(s, { type: 'undo' }, 0);
		expect(r.error).toBe('nothingToUndo');
		expect(r.state).toBe(s);
	});

	test('undo stack capped at 20', () => {
		let s = started();
		for (let i = 0; i < 25; i++) s = ok(s, { type: 'adjustScore', playerId: 'A', delta: 1 });
		expect(s.undo).toHaveLength(20);
		for (let i = 0; i < 20; i++) s = ok(s, { type: 'undo' });
		expect(score(s, 'A')).toBe(5);
		expect(reduce(s, { type: 'undo' }, 0).error).toBe('nothingToUndo');
	});

	test('version keeps increasing through undo', () => {
		const adj = ok(started(), { type: 'adjustScore', playerId: 'A', delta: 5 });
		const u = ok(adj, { type: 'undo' });
		expect(u.version).toBe(adj.version + 1);
	});

	test('does not mutate input state', () => {
		const adj = ok(started(), { type: 'adjustScore', playerId: 'A', delta: 5 });
		const snap = structuredClone(adj);
		ok(adj, { type: 'undo' });
		expect(adj).toEqual(snap);
	});
});

describe('undo and player changes (R15)', () => {
	test('removed player is not resurrected', () => {
		let s = ok(started(), { type: 'adjustScore', playerId: 'A', delta: 100 });
		s = ok(s, { type: 'adjustScore', playerId: 'B', delta: 50 });
		s = ok(s, { type: 'remove', playerId: 'A' });
		const u = ok(s, { type: 'undo' }); // undoes B's +50; snapshot still has A
		expect(u.players.map((p) => p.id)).toEqual(['B', 'C']);
		expect(score(u, 'B')).toBe(0);
	});

	test('late joiner keeps current score when not in snapshot', () => {
		let s = ok(started(), { type: 'adjustScore', playerId: 'A', delta: 100 });
		s = ok(s, { type: 'join', playerId: 'D', name: 'Dan' });
		s = { ...s, players: s.players.map((p) => (p.id === 'D' ? { ...p, score: 40 } : p)) };
		const u = ok(s, { type: 'undo' });
		expect(score(u, 'A')).toBe(0);
		expect(score(u, 'D')).toBe(40);
	});

	test('removed player in snapshot stays removed, names and connected kept', () => {
		let s = ok(started(), { type: 'adjustScore', playerId: 'A', delta: 100 });
		s = ok(s, { type: 'remove', playerId: 'C' });
		s = ok(s, { type: 'setConnected', playerId: 'B', connected: false });
		const u = ok(s, { type: 'undo' });
		expect(u.players.map((p) => p.id)).toEqual(['A', 'B']);
		expect(u.players.find((p) => p.id === 'B')!.connected).toBe(false);
	});

	test('lockedOut is filtered to current players', () => {
		const wrong = ok(answering('A', 0), { type: 'judge', correct: false });
		const adj = ok(wrong, { type: 'adjustScore', playerId: 'B', delta: 1 });
		// snapshot of adj has lockedOut ['A']; remove A then undo
		const removed = ok(adj, { type: 'remove', playerId: 'A' });
		const u = ok(removed, { type: 'undo' });
		expect(u.lockedOut).toEqual([]);
	});

	test('answering player removed → undo restores open', () => {
		const wrong = ok(answering('A', 0), { type: 'judge', correct: false }, 1000);
		const b = ok(wrong, { type: 'buzz', playerId: 'B' }, 2000);
		const adj = ok(b, { type: 'adjustScore', playerId: 'C', delta: 1 });
		const removed = ok(adj, { type: 'remove', playerId: 'B' }, 3000);
		expect(removed.phase.kind).toBe('open');
		// Undo the adjust: snapshot phase answering(B), B gone
		const u = ok(removed, { type: 'undo' }, 4000);
		expect(u.phase).toEqual({ kind: 'open', cell, deadline: 4000 + 10000 });
		expect(u.players.map((p) => p.id)).toEqual(['A', 'C']);
	});

	test('answering player removed and nobody can buzz → undo restores revealed', () => {
		let s = ok(answering('A', 0), { type: 'adjustScore', playerId: 'B', delta: 1 });
		s = ok(s, { type: 'setConnected', playerId: 'B', connected: false });
		s = ok(s, { type: 'setConnected', playerId: 'C', connected: false });
		s = ok(s, { type: 'remove', playerId: 'A' });
		const u = ok(s, { type: 'undo' }, 10);
		expect(u.phase).toEqual({ kind: 'revealed', cell, correctPlayerId: null });
	});
});

describe('hardening (R13)', () => {
	test('buzz in open at or after deadline is tooLate, same ref (final review minor 3)', () => {
		const o = ok(ok(started(), { type: 'select', cell }), { type: 'openBuzzers' }, 0);
		for (const now of [10000, 10001]) {
			const r = reduce(o, { type: 'buzz', playerId: 'A' }, now);
			expect(r.error).toBe('tooLate');
			expect(r.state).toBe(o);
		}
		expect(reduce(o, { type: 'buzz', playerId: 'A' }, 9999).error).toBeUndefined();
	});

	test('non-integer cell input rejected', () => {
		const s = started();
		for (const c of [
			{ category: 0.5, row: 0 },
			{ category: 0, row: NaN },
			{ category: '0', row: '1' },
			{ category: undefined, row: 0 }
		]) {
			const r = reduce(s, { type: 'select', cell: c as unknown as CellRef }, 0);
			expect(r.error).toBe('wrongPhase');
			expect(r.state).toBe(s);
		}
	});

	test('end (Avsluta spelet) is undoable back to where the game was', () => {
		const s = started();
		const f = ok(s, { type: 'end' });
		expect(f.phase.kind).toBe('finished');
		expect(ok(f, { type: 'undo' }).phase).toEqual({ kind: 'board' });
	});

	test('end when finished is a no-op', () => {
		const f = ok(started(), { type: 'end' });
		expect(f.phase.kind).toBe('finished');
		const r = reduce(f, { type: 'end' }, 0);
		expect(r.error).toBeUndefined();
		expect(r.state).toBe(f);
	});
});

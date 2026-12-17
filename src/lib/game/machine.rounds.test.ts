import { describe, expect, test } from 'vitest';
import { ROUND2_VALUES } from './constants.ts';
import { availableOptions, createGame, currentBoard, reduce } from './machine.ts';
import { sampleBoard, sampleGameBoard } from './sampleBoard.ts';
import type { Action, Board, GameBoard, GameState } from './types.ts';

const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const round2: Board = { ...sampleBoard, values: ROUND2_VALUES };
const full: GameBoard = {
	rounds: [sampleBoard, round2],
	final: { category: 'Fin', question: 'Q?', answer: 'A' }
};
const lobby = (board: GameBoard = sampleGameBoard) => {
	let s = createGame('KXTP', board);
	for (const [id, name] of [
		['A', 'Anna'],
		['B', 'Bo'],
		['C', 'Cia']
	])
		s = ok(s, { type: 'join', playerId: id, name });
	return s;
};
const score = (s: GameState, id: string) => s.players.find((p) => p.id === id)!.score;
/** Plays every remaining cell of the current round as a reveal with nobody correct. */
const playOut = (s: GameState): GameState => {
	for (let c = 0; c < s.played.length; c++)
		for (let r = 0; r < s.played[c]!.length; r++) {
			if (s.played[c]![r]) continue;
			s = ok(s, { type: 'select', cell: { category: c, row: r } });
			s = ok(s, { type: 'reveal' });
			s = ok(s, { type: 'backToBoard' });
		}
	return s;
};

describe('options and control at start', () => {
	test('createGame shapes the model', () => {
		const s = createGame('KXTP', full);
		expect(s.rounds).toHaveLength(2);
		expect(s.round).toBe(0);
		expect(s.final).toEqual(full.final);
		expect(s.wagerCells.map((r) => r.length)).toEqual([1, 2]);
		expect(s.controlId).toBeNull();
		expect(s.finalOrder).toEqual([]);
		expect(currentBoard(s)).toBe(sampleBoard);
		expect(availableOptions(s)).toEqual({ rounds2: true, final: true });
		expect(availableOptions(createGame('KXTP', sampleGameBoard))).toEqual({
			rounds2: false,
			final: false
		});
	});

	test('start without options picks two rounds and final when the board has them', () => {
		expect(ok(lobby(full), { type: 'start' }).options).toEqual({ rounds: 2, final: true });
		expect(ok(lobby(), { type: 'start' }).options).toEqual({ rounds: 1, final: false });
	});

	test('start with an unavailable option → optionUnavailable', () => {
		for (const options of [
			{ rounds: 2, final: false },
			{ rounds: 1, final: true }
		] as const) {
			const s = lobby();
			const r = reduce(s, { type: 'start', options }, 0);
			expect(r.error).toBe('optionUnavailable');
			expect(r.state).toBe(s);
		}
		expect(
			ok(lobby(full), { type: 'start', options: { rounds: 1, final: false } }).options
		).toEqual({ rounds: 1, final: false });
	});

	test('start gives control to a random lowest-score player via rand', () => {
		expect(ok(lobby(), { type: 'start', rand: 0.99 }).controlId).toBe('C');
		expect(ok(lobby(), { type: 'start', rand: 0 }).controlId).toBe('A');
		expect(ok(lobby(), { type: 'start' }).controlId).toBe('A');
	});
});

describe('control', () => {
	const open = () => {
		let s = ok(lobby(), { type: 'start' });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		return ok(s, { type: 'openBuzzers' });
	};

	test('correct judge moves control; wrong judge and timeout keep it', () => {
		let s = ok(open(), { type: 'buzz', playerId: 'B' });
		s = ok(s, { type: 'judge', correct: false });
		expect(s.controlId).toBe('A');
		s = ok(s, { type: 'buzz', playerId: 'C' });
		s = ok(s, { type: 'judge', correct: true });
		expect(s.controlId).toBe('C');
		const timed = ok(open(), { type: 'tick' }, 10_000);
		expect(timed.phase.kind).toBe('revealed');
		expect(timed.controlId).toBe('A');
	});

	test('setControl rejects unknown players and wrong phases', () => {
		const s = ok(lobby(), { type: 'start' });
		const r = reduce(s, { type: 'setControl', playerId: 'ZZ' }, 0);
		expect(r.error).toBe('unknownPlayer');
		expect(r.state).toBe(s);
		expect(reduce(lobby(), { type: 'setControl', playerId: 'A' }, 0).error).toBe('wrongPhase');
		expect(ok(s, { type: 'setControl', playerId: 'B' }).controlId).toBe('B');
		const fin = ok(s, { type: 'end' });
		expect(reduce(fin, { type: 'setControl', playerId: 'A' }, 0).error).toBe('wrongPhase');
	});

	test('setControl is for round phases only: not in the intermission or the final', () => {
		const inter = playOut(ok(lobby(full), { type: 'start', options: { rounds: 2, final: true } }));
		expect(inter.phase.kind).toBe('intermission');
		const r = reduce(inter, { type: 'setControl', playerId: 'B' }, 0);
		expect(r.error).toBe('wrongPhase');
		expect(r.state).toBe(inter);
		let fin = ok(inter, { type: 'nextRound' });
		fin = ok(
			{ ...fin, players: fin.players.map((p) => ({ ...p, score: 100 })) },
			{ type: 'endRound' }
		);
		expect(fin.phase.kind).toBe('finalCategory');
		expect(reduce(fin, { type: 'setControl', playerId: 'B' }, 0).error).toBe('wrongPhase');
		const wag = ok(fin, { type: 'finalNext' });
		expect(wag.phase.kind).toBe('finalWagering');
		expect(reduce(wag, { type: 'setControl', playerId: 'B' }, 0).error).toBe('wrongPhase');
	});

	test('ending a one-round game early without a final can be undone from finished (R15)', () => {
		let s = ok(lobby(), { type: 'start' });
		const board = s;
		s = ok(s, { type: 'endRound' });
		expect(s.phase.kind).toBe('finished');
		s = ok(s, { type: 'undo' });
		expect(s.phase).toEqual({ kind: 'board' });
		expect(s.played).toEqual(board.played);
	});

	test('setControl is undoable', () => {
		const s = ok(ok(lobby(), { type: 'start' }), { type: 'setControl', playerId: 'B' });
		expect(ok(s, { type: 'undo' }).controlId).toBe('A');
	});
});

describe('rounds', () => {
	const started = (board: GameBoard) => ok(lobby(board), { type: 'start' });

	test('last clue of round 1 → intermission when two rounds chosen; → finished for one round', () => {
		const s2 = playOut(started(full));
		expect(s2.phase).toEqual({ kind: 'intermission', nextRound: 1 });
		const s1 = playOut(started(sampleGameBoard));
		expect(s1.phase.kind).toBe('finished');
		const oneOfTwo = playOut(
			ok(lobby(full), { type: 'start', options: { rounds: 1, final: true } })
		);
		expect(oneOfTwo.phase.kind).toBe('finalCategory');
	});

	test('endRound only from board; nextRound resets played and gives control to lowest score', () => {
		let s = started(full);
		expect(reduce(s, { type: 'nextRound' }, 0).error).toBe('wrongPhase');
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		expect(reduce(s, { type: 'endRound' }, 0).error).toBe('wrongPhase');
		s = ok(s, { type: 'openBuzzers' });
		s = ok(s, { type: 'buzz', playerId: 'B' });
		s = ok(s, { type: 'judge', correct: true });
		s = ok(s, { type: 'backToBoard' });
		s = ok(s, { type: 'endRound' });
		expect(s.phase).toEqual({ kind: 'intermission', nextRound: 1 });
		expect(reduce(s, { type: 'endRound' }, 0).error).toBe('wrongPhase');
		s = { ...s, lockedOut: ['A'] };
		s = ok(s, { type: 'nextRound', rand: 0.99 }); // A and C tied lowest → second of them
		expect(s.phase).toEqual({ kind: 'board' });
		expect(s.round).toBe(1);
		expect(currentBoard(s)).toBe(round2);
		expect(s.played.every((row) => row.every((v) => !v))).toBe(true);
		expect(s.lockedOut).toEqual([]);
		expect(s.controlId).toBe('C');
		expect(score(s, 'B')).toBe(100);
	});

	test('endRound on a one-round game finishes it', () => {
		expect(ok(started(sampleGameBoard), { type: 'endRound' }).phase.kind).toBe('finished');
	});

	test('round 2 clues use round 2 values', () => {
		let s = ok(started(full), { type: 'endRound' });
		s = ok(s, { type: 'nextRound' });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } }); // row 0 never holds a tile
		s = ok(s, { type: 'openBuzzers' });
		s = ok(s, { type: 'buzz', playerId: 'A' });
		s = ok(s, { type: 'judge', correct: true });
		expect(score(s, 'A')).toBe(200);
	});

	test('undo of the last backToBoard returns to the same round board', () => {
		let s = started(full);
		s = ok(s, { type: 'endRound' });
		s = ok(s, { type: 'nextRound' });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		s = ok(s, { type: 'reveal' });
		const before = s;
		s = ok(s, { type: 'backToBoard' });
		const undone = ok(s, { type: 'undo' });
		expect(undone.round).toBe(1);
		expect(undone.phase).toEqual(before.phase);
		expect(undone.played).toEqual(before.played);
	});

	test('undo of the backToBoard that ended a round returns to that round', () => {
		let s = ok(started(full), { type: 'select', cell: { category: 0, row: 0 } });
		s = ok(s, { type: 'reveal' });
		s = ok(s, { type: 'backToBoard' });
		s = playOut(s);
		expect(s.phase.kind).toBe('intermission');
		const undone = ok(s, { type: 'undo' });
		expect(undone.round).toBe(0);
		expect(undone.phase.kind).toBe('revealed');
		const next = ok(ok(s, { type: 'nextRound' }), { type: 'undo' });
		expect(next.round).toBe(0);
		expect(next.phase).toEqual({ kind: 'intermission', nextRound: 1 });
		expect(next.played.every((row) => row.every(Boolean))).toBe(true);
	});
});

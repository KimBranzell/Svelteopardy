import { describe, expect, test } from 'vitest';
import { ROUND2_VALUES } from './constants.ts';
import { createGame, placeWagerCells, reduce, wagerBounds } from './machine.ts';
import { sampleBoard } from './sampleBoard.ts';
import { seededRandom } from './testing.ts';
import type { Action, Board, CellRef, GameBoard, GameState } from './types.ts';

const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const round2: Board = { ...sampleBoard, values: ROUND2_VALUES };
const two: GameBoard = { rounds: [sampleBoard, round2], final: null };
const at = (category: number, row: number): CellRef => ({ category, row });

/** A started game whose round-1 wager tile is fixed at (1, 2). */
const game = (): GameState => {
	let s = createGame('KXTP', two, undefined, seededRandom(7));
	for (const [id, name] of [
		['A', 'Anna'],
		['B', 'Bo'],
		['C', 'Cia']
	])
		s = ok(s, { type: 'join', playerId: id, name });
	s = ok(s, { type: 'start', rand: 0 }); // control: A
	return { ...s, wagerCells: [[at(1, 2)], [at(0, 1), at(2, 3)]] };
};
const score = (s: GameState, id: string) => s.players.find((p) => p.id === id)!.score;
const withScore = (s: GameState, id: string, n: number): GameState => ({
	...s,
	players: s.players.map((p) => (p.id === id ? { ...p, score: n } : p))
});
const toWager = (s = game()) => ok(s, { type: 'select', cell: at(1, 2) });
const toAnswering = (s = game(), amount = 300) => {
	const w = toWager(s);
	return ok(w, { type: 'wager', playerId: (w.phase as { playerId: string }).playerId, amount });
};

describe('placeWagerCells', () => {
	test('1 in round 1, 2 in round 2, never row 0, distinct categories, deterministic', () => {
		for (let seed = 1; seed < 200; seed++) {
			const cells = placeWagerCells(two, seededRandom(seed));
			expect(cells[0]).toHaveLength(1);
			expect(cells[1]).toHaveLength(2);
			for (const round of cells) {
				for (const c of round) {
					expect(c.row).toBeGreaterThanOrEqual(1);
					expect(c.row).toBeLessThanOrEqual(4);
				}
				expect(new Set(round.map((c) => c.category)).size).toBe(round.length);
			}
			expect(placeWagerCells(two, seededRandom(seed))).toEqual(cells);
		}
		expect(placeWagerCells({ rounds: [sampleBoard], final: null }, seededRandom(3))).toHaveLength(
			1
		);
	});

	test('is total: a random() of exactly 1 and one-row boards stay in range', () => {
		const one: Board = { ...sampleBoard, values: [100] };
		for (const cells of placeWagerCells({ rounds: [sampleBoard, one], final: null }, () => 1)) {
			for (const c of cells) {
				expect(c.category).toBeLessThan(sampleBoard.categories.length);
				expect(c.row).toBeLessThan(5);
			}
		}
		expect(placeWagerCells({ rounds: [one], final: null }, () => 0.5)[0]![0]!.row).toBe(0);
	});

	test('createGame fills wagerCells', () => {
		const s = createGame('KXTP', two, undefined, seededRandom(5));
		expect(s.wagerCells.map((r) => r.length)).toEqual([1, 2]);
	});
});

describe('wager tile flow', () => {
	test('select on a wager cell → wager for the player with control', () => {
		const s = toWager();
		expect(s.phase).toEqual({ kind: 'wager', cell: at(1, 2), playerId: 'A' });
	});

	test('no control: the lowest-score player (ties → join order) wagers', () => {
		let s = withScore(game(), 'A', 100);
		s = withScore({ ...s, controlId: null }, 'C', -50);
		expect(toWager(s).phase).toMatchObject({ kind: 'wager', playerId: 'C' });
		const tie = { ...game(), controlId: null };
		expect(toWager(tie).phase).toMatchObject({ playerId: 'A' });
	});

	test('wager bounds: -300 in round 1 → 5..500; 1200 in round 2 → 5..1200', () => {
		const s = withScore(game(), 'A', -300);
		expect(wagerBounds(s, 'A')).toEqual({ min: 5, max: 500 });
		const r2 = withScore({ ...game(), round: 1 }, 'A', 1200);
		expect(wagerBounds(r2, 'A')).toEqual({ min: 5, max: 1200 });
		expect(
			wagerBounds({ ...r2, players: r2.players.map((p) => ({ ...p, score: 0 })) }, 'A')
		).toEqual({ min: 5, max: 1000 });
	});

	test('wager from another player → notYourTurn; 4, 501, 12.5 → invalidWager', () => {
		const s = toWager();
		expect(reduce(s, { type: 'wager', playerId: 'B', amount: 100 }, 0).error).toBe('notYourTurn');
		for (const amount of [4, 501, 12.5, NaN]) {
			const r = reduce(s, { type: 'wager', playerId: 'A', amount }, 0);
			expect(r.error).toBe('invalidWager');
			expect(r.state).toBe(s);
		}
		expect(reduce(game(), { type: 'wager', playerId: 'A', amount: 100 }, 0).error).toBe(
			'wrongPhase'
		);
		expect(toAnswering(game(), 5).phase).toMatchObject({ kind: 'wagerAnswering', wager: 5 });
		expect(toAnswering(game(), 500).phase).toMatchObject({ kind: 'wagerAnswering', wager: 500 });
	});

	test('correct wager adds and takes control; wrong subtracts and keeps control', () => {
		let s = toAnswering({ ...game(), controlId: 'A' });
		s = ok({ ...s, controlId: 'B' }, { type: 'judge', correct: true });
		expect(s.phase).toEqual({
			kind: 'revealed',
			cell: at(1, 2),
			correctPlayerId: 'A',
			wager: 300,
			wagerPlayerId: 'A'
		});
		expect(score(s, 'A')).toBe(300);
		expect(s.controlId).toBe('A');

		let w = toAnswering(game(), 250);
		w = ok(w, { type: 'judge', correct: false });
		expect(w.phase).toEqual({
			kind: 'revealed',
			cell: at(1, 2),
			correctPlayerId: null,
			wager: 250,
			wagerPlayerId: 'A'
		});
		expect(score(w, 'A')).toBe(-250);
		expect(w.controlId).toBe('A');
		expect(reduce(toAnswering(), { type: 'judge', correct: true, expect: 'B' }, 0).error).toBe(
			'answererChanged'
		);
	});

	test('reveal in wager phases changes no score; buzz → wrongPhase', () => {
		for (const s of [toWager(), toAnswering()]) {
			expect(reduce(s, { type: 'buzz', playerId: 'B' }, 0).error).toBe('wrongPhase');
			const r = ok(s, { type: 'reveal' });
			expect(r.phase).toMatchObject({ kind: 'revealed', correctPlayerId: null });
			expect(r.players).toEqual(s.players);
		}
	});

	test('removing the wager player reveals the clue', () => {
		for (const s of [toWager(), toAnswering()]) {
			const r = ok(s, { type: 'remove', playerId: 'A' });
			expect(r.phase).toMatchObject({ kind: 'revealed', cell: at(1, 2), correctPlayerId: null });
		}
		const other = ok(toAnswering(), { type: 'remove', playerId: 'C' });
		expect(other.phase.kind).toBe('wagerAnswering');
	});

	test('undo after a wager judgement restores score, phase and control', () => {
		for (const correct of [true, false]) {
			const before = toAnswering({ ...game(), controlId: 'B' }, 300);
			const judged = ok(before, { type: 'judge', correct });
			const undone = ok(judged, { type: 'undo' });
			expect(undone.phase).toEqual(before.phase);
			expect(undone.players).toEqual(before.players);
			expect(undone.controlId).toBe('B');
		}
	});

	test('backToBoard after a wager clue marks the cell played', () => {
		let s = ok(toAnswering(), { type: 'judge', correct: true });
		s = ok(s, { type: 'backToBoard' });
		expect(s.played[1]![2]).toBe(true);
		expect(s.phase.kind).toBe('board');
	});
});

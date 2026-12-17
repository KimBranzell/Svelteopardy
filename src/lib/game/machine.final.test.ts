import { describe, expect, test } from 'vitest';
import { FINAL_ANSWER_GRACE_MS, FINAL_ANSWER_MAX, FINAL_ANSWER_MS } from './constants.ts';
import { createGame, finalEligible, nextDeadline, reduce } from './machine.ts';
import { sampleBoard } from './sampleBoard.ts';
import type { Action, GameBoard, GameState } from './types.ts';

const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const bad = (s: GameState, a: Action, error: string, now = 0) =>
	expect(reduce(s, a, now).error).toBe(error);
const board: GameBoard = {
	rounds: [sampleBoard],
	final: { category: 'Historia', question: 'Q?', answer: 'A' }
};

/** Anna 300, Bo 100, Cia 100, Dan 0 — in the final category phase. */
const atCategory = (scores = [300, 100, 100, 0]): GameState => {
	let s = createGame('KXTP', board);
	const ids = ['A', 'B', 'C', 'D'];
	for (const id of ids) s = ok(s, { type: 'join', playerId: id, name: `P${id}` });
	s = ok(s, { type: 'start', rand: 0 });
	s = { ...s, players: s.players.map((p, i) => ({ ...p, score: scores[i]! })) };
	return ok(s, { type: 'endRound' });
};
const toWagering = (s = atCategory()) => ok(s, { type: 'finalNext' });
const toAnswering = (s = toWagering(), now = 1000) => ok(s, { type: 'finalNext' }, now);
const toReveal = (s = toAnswering()) =>
	ok(s, { type: 'tick' }, 1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
const score = (s: GameState, id: string) => s.players.find((p) => p.id === id)!.score;

describe('final', () => {
	test('final: category → wagering → answering → reveal → finished', () => {
		let s = atCategory();
		expect(s.phase.kind).toBe('finalCategory');
		s = ok(s, { type: 'finalNext' });
		expect(s.phase.kind).toBe('finalWagering');
		s = ok(s, { type: 'finalNext' }, 5);
		expect(s.phase).toEqual({ kind: 'finalAnswering', deadline: 5 + FINAL_ANSWER_MS });
		s = ok(s, { type: 'tick' }, 5 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
		expect(s.phase.kind).toBe('finalReveal');
		for (let i = 0; i < 3; i++) {
			s = ok(s, { type: 'judge', correct: true });
			s = ok(s, { type: 'finalNext' });
		}
		expect(s.phase.kind).toBe('finished');
	});

	test('nobody above 0 → finalNext from category goes to finished', () => {
		const s = atCategory([0, -50, 0, 0]);
		expect(finalEligible(s)).toEqual([]);
		expect(ok(s, { type: 'finalNext' }).phase.kind).toBe('finished');
	});

	test('without the final option the round ends in finished', () => {
		let s = createGame('KXTP', { ...board, final: null });
		for (const id of ['A', 'B']) s = ok(s, { type: 'join', playerId: id, name: id });
		s = ok(s, { type: 'start', rand: 0 });
		expect(ok(s, { type: 'endRound' }).phase.kind).toBe('finished');
	});

	test('final wager bounds 0..score; ineligible player → notEligible; change allowed until phase ends', () => {
		let s = toWagering();
		bad(s, { type: 'finalWager', playerId: 'B', amount: 101 }, 'invalidWager');
		bad(s, { type: 'finalWager', playerId: 'B', amount: -1 }, 'invalidWager');
		bad(s, { type: 'finalWager', playerId: 'B', amount: 1.5 }, 'invalidWager');
		bad(s, { type: 'finalWager', playerId: 'D', amount: 0 }, 'notEligible');
		bad(s, { type: 'finalWager', playerId: 'Z', amount: 0 }, 'unknownPlayer');
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 100 });
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 0 });
		expect(s.finalWagers).toEqual({ B: 0 });
		bad(atCategory(), { type: 'finalWager', playerId: 'B', amount: 5 }, 'wrongPhase');
		s = toAnswering(s);
		bad(s, { type: 'finalWager', playerId: 'B', amount: 5 }, 'wrongPhase');
	});

	test('finalNext during wagering counts missing wagers as 0', () => {
		let s = toWagering();
		s = ok(s, { type: 'finalWager', playerId: 'A', amount: 200 });
		s = toReveal(toAnswering(s));
		expect(s.finalOrder).toEqual(['B', 'C', 'A']);
		s = ok(s, { type: 'judge', correct: false }); // B had no wager
		expect(score(s, 'B')).toBe(100);
	});

	test('answers replace drafts, are trimmed and cut to 120, rejected after the deadline', () => {
		let s = toAnswering();
		const deadline = 1000 + FINAL_ANSWER_MS;
		s = ok(s, { type: 'finalAnswer', playerId: 'A', text: 'first' }, 2000);
		s = ok(s, { type: 'finalAnswer', playerId: 'A', text: `  ${'x'.repeat(200)}  ` }, 3000);
		expect(s.finalAnswers.A).toBe('x'.repeat(FINAL_ANSWER_MAX));
		bad(s, { type: 'finalAnswer', playerId: 'D', text: 'hej' }, 'notEligible', 3000);
		s = ok(s, { type: 'finalAnswer', playerId: 'A', text: 'late' }, deadline + 500);
		expect(s.finalAnswers.A).toBe('late');
		bad(
			s,
			{ type: 'finalAnswer', playerId: 'A', text: 'sent' },
			'tooLate',
			deadline + FINAL_ANSWER_GRACE_MS
		);
		bad(toWagering(), { type: 'finalAnswer', playerId: 'A', text: 'x' }, 'wrongPhase');
	});

	test('tick at the deadline locks answers and orders reveal lowest score first', () => {
		const s = toAnswering();
		const deadline = 1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS;
		expect(reduce(s, { type: 'tick' }, 1000 + FINAL_ANSWER_MS).state).toBe(s);
		expect(reduce(s, { type: 'tick' }, deadline - 1).state).toBe(s);
		const r = ok(s, { type: 'tick' }, deadline);
		expect(r.phase).toEqual({ kind: 'finalReveal', index: 0, judged: false, correct: null });
		expect(r.finalOrder).toEqual(['B', 'C', 'A']); // tie B/C by join order, D excluded
	});

	test('judge in reveal applies the wager; finalNext advances; removed player is skipped', () => {
		let s = toWagering();
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 60 });
		s = ok(s, { type: 'finalWager', playerId: 'C', amount: 40 });
		s = toReveal(toAnswering(s));
		bad(s, { type: 'finalNext' }, 'wrongPhase');
		bad(s, { type: 'judge', correct: true, expect: 'C' }, 'answererChanged');
		s = ok(s, { type: 'judge', correct: true, expect: 'B' });
		expect(score(s, 'B')).toBe(160);
		expect(s.phase).toEqual({ kind: 'finalReveal', index: 0, judged: true, correct: true });
		bad(s, { type: 'judge', correct: true }, 'wrongPhase');
		s = ok(s, { type: 'remove', playerId: 'C' });
		expect(s.finalOrder).toEqual(['B', 'A']);
		expect(s.finalWagers).toEqual({ B: 60 });
		s = ok(s, { type: 'finalNext' });
		expect(s.phase).toEqual({ kind: 'finalReveal', index: 1, judged: false, correct: null });
		s = ok(s, { type: 'remove', playerId: 'B' }); // earlier in the order: index shifts
		expect(s.phase).toEqual({ kind: 'finalReveal', index: 0, judged: false, correct: null });
		expect(s.finalOrder).toEqual(['A']);
		s = ok(s, { type: 'remove', playerId: 'A' });
		expect(s.phase.kind).toBe('finished');
	});

	test('end still finishes from anywhere in the final', () => {
		expect(ok(toAnswering(), { type: 'end' }).phase.kind).toBe('finished');
	});

	test('end during finalWagering is not undoable', () => {
		const s = ok(toWagering(), { type: 'end' });
		expect(s.phase.kind).toBe('finished');
		expect(s.undo.length).toBe(0);
		bad(s, { type: 'undo' }, 'nothingToUndo');
	});

	test('nextDeadline covers open and finalAnswering only', () => {
		expect(nextDeadline(atCategory())).toBeNull();
		expect(nextDeadline(toWagering())).toBeNull();
		expect(nextDeadline(toAnswering())).toBe(1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
		expect(nextDeadline(toReveal())).toBeNull();
		const open = {
			...atCategory(),
			phase: { kind: 'open' as const, cell: { category: 0, row: 0 }, deadline: 77 }
		};
		expect(nextDeadline(open)).toBe(77);
		const answering = {
			...open,
			phase: {
				kind: 'answering' as const,
				cell: { category: 0, row: 0 },
				playerId: 'A',
				deadline: 9
			}
		};
		expect(nextDeadline(answering)).toBeNull();
	});

	test('undo of a final judgement restores the score and judged flag', () => {
		let s = toWagering();
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 100 });
		s = toReveal(toAnswering(s));
		const before = s;
		s = ok(s, { type: 'judge', correct: true });
		expect(score(s, 'B')).toBe(200);
		s = ok(s, { type: 'undo' });
		expect(score(s, 'B')).toBe(100);
		expect(s.phase).toEqual(before.phase);
		expect(s.finalOrder).toEqual(before.finalOrder);
	});

	test('undo from wagering on never reaches back into the rounds (R8)', () => {
		let s = createGame('KXTP', board);
		for (const id of ['A', 'B']) s = ok(s, { type: 'join', playerId: id, name: id });
		s = ok(s, { type: 'start', rand: 0 });
		s = ok(s, { type: 'adjustScore', playerId: 'A', delta: 100 }); // entry with a board phase
		s = ok(s, { type: 'endRound' });
		expect(s.phase.kind).toBe('finalCategory');
		const states = [(s = toWagering(s)), (s = toAnswering(s))];
		for (const cur of states) {
			const r = reduce(cur, { type: 'undo' }, 5000);
			expect(r.error).toBe('nothingToUndo');
			expect(r.state).toBe(cur);
		}
	});

	test('ending the last round early can be undone from finalCategory (R15)', () => {
		let s = createGame('KXTP', board);
		for (const id of ['A', 'B']) s = ok(s, { type: 'join', playerId: id, name: id });
		s = ok(s, { type: 'start', rand: 0 });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		s = ok(s, { type: 'reveal' });
		s = ok(s, { type: 'backToBoard' });
		const onBoard = s;
		s = ok(s, { type: 'endRound' });
		expect(s.phase.kind).toBe('finalCategory');
		s = ok(s, { type: 'undo' });
		expect(s.phase).toEqual({ kind: 'board' });
		expect(s.played).toEqual(onBoard.played);
		expect(s.played[0]![0]).toBe(true);
		expect(s.played.flat().filter((v) => !v).length).toBeGreaterThan(0);
	});

	test('undo of a judgement still works across finalNext', () => {
		let s = toWagering();
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 100 });
		s = toReveal(toAnswering(s));
		s = ok(s, { type: 'judge', correct: true });
		s = ok(s, { type: 'finalNext' });
		s = ok(s, { type: 'undo' });
		expect(score(s, 'B')).toBe(100);
		expect(s.phase).toEqual({ kind: 'finalReveal', index: 0, judged: false, correct: null });
	});

	test('eligibility is fixed when wagering opens', () => {
		let s = toWagering();
		expect(s.finalPlayers).toEqual(['A', 'B', 'C']);
		s = ok(s, { type: 'adjustScore', playerId: 'B', delta: -100 }); // 0 now
		s = ok(s, { type: 'adjustScore', playerId: 'D', delta: 500 });
		bad(s, { type: 'finalWager', playerId: 'D', amount: 5 }, 'notEligible');
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 0 });
		s = toAnswering(s);
		bad(s, { type: 'finalAnswer', playerId: 'D', text: 'x' }, 'notEligible', 2000);
		s = ok(s, { type: 'finalAnswer', playerId: 'B', text: 'x' }, 2000);
		s = ok(s, { type: 'tick' }, 1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
		expect(s.finalOrder).toEqual(['B', 'C', 'A']);
	});

	test('undo during reveal after an answering-phase entry keeps order and answers', () => {
		let s = createGame('KXTP', board);
		for (const id of ['A', 'B', 'C']) s = ok(s, { type: 'join', playerId: id, name: id });
		s = ok(s, { type: 'start', rand: 0 });
		s = { ...s, players: s.players.map((p) => ({ ...p, score: p.id === 'C' ? 10 : 100 })) };
		s = ok(ok(s, { type: 'endRound' }), { type: 'finalNext' });
		s = ok(s, { type: 'finalNext' }, 1000);
		s = ok(s, { type: 'finalAnswer', playerId: 'A', text: 'a' }, 1100);
		s = ok(s, { type: 'adjustScore', playerId: 'B', delta: -50 });
		s = ok(s, { type: 'finalAnswer', playerId: 'C', text: 'c' }, 1200);
		s = ok(s, { type: 'tick' }, 1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
		expect(s.finalOrder).toEqual(['C', 'B', 'A']);
		const r = ok(s, { type: 'undo' });
		expect(r.phase).toEqual(s.phase);
		expect(r.finalOrder).toEqual(['C', 'B', 'A']);
		expect(r.finalAnswers).toEqual({ A: 'a', C: 'c' });
		expect(score(r, 'B')).toBe(100);
	});

	test('undo of a pre-wager entry after finalNext restores scores only', () => {
		let s = atCategory();
		s = ok(s, { type: 'finalNext' });
		s = ok(s, { type: 'adjustScore', playerId: 'B', delta: 10 });
		s = ok(s, { type: 'finalWager', playerId: 'A', amount: 50 });
		s = ok(s, { type: 'undo' });
		expect(s.phase.kind).toBe('finalWagering');
		expect(s.finalWagers).toEqual({ A: 50 });
		expect(s.finalPlayers).toEqual(['A', 'B', 'C']);
		expect(score(s, 'B')).toBe(100);
	});

	test('finalNext into wagering empties the undo stack', () => {
		const s = atCategory();
		expect(s.undo.length).toBeGreaterThan(0);
		const w = ok(s, { type: 'finalNext' });
		expect(w.undo).toEqual([]);
		bad(w, { type: 'undo' }, 'nothingToUndo');
	});

	test('a finalist pushed below 0 can still wager 0', () => {
		let s = toWagering();
		s = ok(s, { type: 'adjustScore', playerId: 'B', delta: -300 });
		expect(score(s, 'B')).toBe(-200);
		s = ok(s, { type: 'finalWager', playerId: 'B', amount: 0 });
		expect(s.finalWagers.B).toBe(0);
		bad(s, { type: 'finalWager', playerId: 'B', amount: 1 }, 'invalidWager');
	});

	test('removing a player in finished then undoing gives the removed player no reveal step', () => {
		let s = toWagering();
		s = toReveal(toAnswering(s));
		expect(s.finalOrder).toEqual(['B', 'C', 'A']);
		s = ok(s, { type: 'judge', correct: true });
		s = ok(s, { type: 'finalNext' });
		s = ok(s, { type: 'judge', correct: true });
		s = ok(s, { type: 'finalNext' });
		s = ok(s, { type: 'judge', correct: true }); // last step: A
		s = ok(s, { type: 'finalNext' });
		expect(s.phase.kind).toBe('finished');
		s = ok(s, { type: 'remove', playerId: 'A' });
		s = ok(s, { type: 'undo' });
		if (s.phase.kind === 'finalReveal') expect(s.phase.index).toBeLessThan(s.finalOrder.length);
		expect(s.players.some((p) => p.id === 'A')).toBe(false);
		expect(s.phase).toEqual({ kind: 'finished' });
	});

	test('end from finalAnswering records no undo entry', () => {
		const a = toAnswering();
		const before = a.undo.length;
		const s = ok(a, { type: 'end' });
		expect(s.phase.kind).toBe('finished');
		expect(s.undo).toHaveLength(before);
	});

	test('end from finalReveal stays undoable and undo returns to finalReveal', () => {
		const r = toReveal();
		expect(r.phase.kind).toBe('finalReveal');
		const ended = ok(r, { type: 'end' });
		expect(ended.phase.kind).toBe('finished');
		expect(ended.undo.length).toBe(r.undo.length + 1);
		expect(ok(ended, { type: 'undo' }).phase.kind).toBe('finalReveal');
	});
});

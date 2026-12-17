import { describe, expect, test } from 'vitest';
import { FINAL_ANSWER_GRACE_MS, FINAL_ANSWER_MS } from './constants.ts';
import { createGame, reduce } from './machine.ts';
import { sampleBoard } from './sampleBoard.ts';
import { hostView, playerView, tvView } from './view.ts';
import type { Action, GameBoard, GameState } from './types.ts';

const FINAL_Q = 'SLUTFRAGA-ZQ';
const FINAL_A = 'SLUTSVAR-ZQ';
const board: GameBoard = {
	rounds: [sampleBoard],
	final: { category: 'Slutkategori', question: FINAL_Q, answer: FINAL_A }
};
const WAGER_CELL = { category: 1, row: 2 };
const wagerClue = sampleBoard.categories[1]!.clues[2]!;
const clueAnswers = sampleBoard.categories.flatMap((c) => c.clues.map((q) => q.answer));
const ANSWER_A = 'SVAR-ANNA-ZQ';
const ANSWER_B = 'SVAR-BO-ZQ';

const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};

/** Anna 333 / Bo 444 reach the final; wagers 137 and 211 are the secrets. */
function walk(): GameState[] {
	const out: GameState[] = [];
	let s = createGame('KXTP', board);
	s = { ...s, wagerCells: [[WAGER_CELL]] };
	s = ok(s, { type: 'join', playerId: 'a', name: 'Anna' });
	s = ok(s, { type: 'join', playerId: 'b', name: 'Bo' });
	out.push(s);
	s = ok(s, { type: 'start', rand: 0 });
	out.push(s);
	s = ok(s, { type: 'select', cell: WAGER_CELL });
	out.push(s); // wager
	s = ok(s, { type: 'wager', playerId: s.controlId!, amount: 77 });
	out.push(s); // wagerAnswering
	s = ok(s, { type: 'judge', correct: true });
	out.push(s); // revealed
	s = ok(s, { type: 'backToBoard' });
	s = {
		...s,
		players: s.players.map((p) => ({ ...p, score: p.id === 'a' ? 333 : 444 }))
	};
	out.push(s);
	s = ok(s, { type: 'endRound' });
	out.push(s); // finalCategory
	s = ok(s, { type: 'finalNext' });
	out.push(s); // finalWagering
	s = ok(s, { type: 'finalWager', playerId: 'a', amount: 137 });
	out.push(s);
	s = ok(s, { type: 'finalWager', playerId: 'b', amount: 211 });
	out.push(s);
	s = ok(s, { type: 'finalNext' }, 1000);
	out.push(s); // finalAnswering
	s = ok(s, { type: 'finalAnswer', playerId: 'a', text: ANSWER_A }, 1100);
	s = ok(s, { type: 'finalAnswer', playerId: 'b', text: ANSWER_B }, 1200);
	out.push(s);
	s = ok(s, { type: 'tick' }, 1000 + FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS);
	out.push(s); // finalReveal 0 (Anna, lowest)
	s = ok(s, { type: 'judge', correct: true });
	out.push(s);
	s = ok(s, { type: 'finalNext' });
	out.push(s); // reveal 1, unjudged
	s = ok(s, { type: 'judge', correct: false });
	s = ok(s, { type: 'finalNext' });
	out.push(s); // finished
	return out;
}

const json = (v: unknown) => JSON.stringify(v);
const kind = (s: GameState) => s.phase.kind;

describe('view leak guard', () => {
	test('tv and player views never contain wagerCells, finalWagers, finalAnswers or answers before reveal', () => {
		const states = walk();
		const phases = new Set(states.map(kind));
		for (const k of [
			'wager',
			'wagerAnswering',
			'revealed',
			'finalCategory',
			'finalWagering',
			'finalAnswering',
			'finalReveal',
			'finished'
		])
			expect(phases.has(k as never)).toBe(true);
		for (const s of states) {
			const views = [tvView(s, 0), ...s.players.map((p) => playerView(s, p.id, 0))];
			for (const v of views) {
				const text = json(v);
				expect(text).not.toContain('wagerCells');
				expect(text).not.toContain('finalWagers');
				expect(text).not.toContain('finalAnswers');
				expect(text).not.toContain('finalOrder');
				expect(text).not.toContain('finalPlayers');
				if (v.role === 'player') {
					expect(text).not.toContain('"sound"');
					expect(text).not.toContain('"cause"');
				} else {
					expect(text).toContain('"sound"');
					expect(text).toContain('"cause"');
				}
				// clue answers only on the TV, and only in `revealed`
				for (const a of clueAnswers) {
					const allowed = v.role === 'tv' && kind(s) === 'revealed' && a === wagerClue.answer;
					if (!allowed) expect(text, `${v.role} ${kind(s)} leaks ${a}`).not.toContain(a);
				}
			}
		}
	});

	test('wager amount stays hidden in wager and is public in wagerAnswering', () => {
		const states = walk();
		const wager = states.find((s) => kind(s) === 'wager')!;
		const answering = states.find((s) => kind(s) === 'wagerAnswering')!;
		const id = wager.controlId!;
		expect(tvView(wager, 0).wager).toEqual({ playerId: id, amount: null });
		expect(tvView(answering, 0).wager).toEqual({ playerId: id, amount: 77 });
		expect(playerView(answering, 'a', 0).wager).toEqual({ playerId: id, amount: 77 });
		// the question is not shown before the wager is set
		expect(json(tvView(wager, 0))).not.toContain(wagerClue.question);
		expect(json(playerView(wager, id, 0))).not.toContain(wagerClue.question);
		expect(tvView(answering, 0).clue?.question).toBe(wagerClue.question);
		expect(hostView(wager, 0).clue?.question).toBe(wagerClue.question);
	});

	test('revealed keeps the public stake and who set it, after a correct and a wrong answer', () => {
		const answering = walk().find((s) => kind(s) === 'wagerAnswering')!;
		const id = answering.controlId!;
		for (const correct of [true, false]) {
			const s = ok(answering, { type: 'judge', correct });
			expect(kind(s)).toBe('revealed');
			const views = [tvView(s, 0), ...s.players.map((p) => playerView(s, p.id, 0))];
			for (const v of views) expect(v.wager).toEqual({ playerId: id, amount: 77 });
			expect(tvView(s, 0).correctPlayerId).toBe(correct ? id : null);
		}
	});

	test('final playerIds follow the server finalists, not later score changes', () => {
		const states = walk();
		const cat = states.find((s) => kind(s) === 'finalCategory')!;
		expect(tvView(cat, 0).final?.playerIds).toEqual(['a', 'b']);
		const wagering = states.find((s) => kind(s) === 'finalWagering')!;
		const zero = ok(wagering, { type: 'join', playerId: 'c', name: 'Cia' });
		const bumped = ok(zero, { type: 'adjustScore', playerId: 'c', delta: 500 });
		expect(tvView(bumped, 0).final?.playerIds).toEqual(['a', 'b']);
		expect(playerView(bumped, 'a', 0).final?.playerIds).toEqual(['a', 'b']);
	});

	test('final question hidden from tv and players before finalAnswering', () => {
		for (const s of walk()) {
			const early = [
				'lobby',
				'board',
				'wager',
				'wagerAnswering',
				'revealed',
				'finalCategory',
				'finalWagering'
			];
			const views = [tvView(s, 0), ...s.players.map((p) => playerView(s, p.id, 0))];
			for (const v of views) {
				if (early.includes(kind(s))) {
					expect(json(v)).not.toContain(FINAL_Q);
					expect(json(v)).not.toContain(FINAL_A);
				}
				if (kind(s) === 'finalAnswering') expect(v.final?.question).toBe(FINAL_Q);
			}
			if (kind(s) === 'finalCategory') {
				expect(tvView(s, 0).final).toMatchObject({ category: 'Slutkategori', question: null });
			}
			if (['lobby', 'board', 'revealed'].includes(kind(s))) expect(tvView(s, 0).final).toBeNull();
			expect(hostView(s, 0).final?.question).toBe(FINAL_Q);
			expect(hostView(s, 0).final?.answer).toBe(FINAL_A);
		}
	});

	test('final wagers and answers stay secret until their reveal step', () => {
		const states = walk();
		const answering = states.find((s) => kind(s) === 'finalAnswering' && s.finalAnswers.b)!;
		const wagering = states.filter((s) => kind(s) === 'finalWagering').at(-1)!;
		// wagering: only who has wagered, never how much; own amount in own prompt
		expect(tvView(wagering, 0).final?.wageredIds).toEqual(['a', 'b']);
		expect(json(tvView(wagering, 0))).not.toMatch(/137|211/);
		expect(json(playerView(wagering, 'b', 0))).not.toContain('137');
		expect(playerView(wagering, 'a', 0).prompt).toMatchObject({ kind: 'finalWager', current: 137 });
		// answering: who has answered, never the text; own draft only in own prompt
		const tv = tvView(answering, 1300);
		expect(tv.final?.answeredIds).toEqual(['a', 'b']);
		expect(json(tv)).not.toMatch(/SVAR-|137|211/);
		const pb = playerView(answering, 'b', 1300);
		expect(json(pb)).toContain(ANSWER_B);
		expect(json(pb)).not.toContain(ANSWER_A);
		expect(json(pb)).not.toMatch(/137/);
		// host sees all of it
		const h = hostView(answering, 1300);
		expect(h.finalAnswers).toEqual({ a: ANSWER_A, b: ANSWER_B });
		expect(h.finalWagers).toEqual({ a: 137, b: 211 });
		expect(h.wagerCells).toEqual([WAGER_CELL]); // host only
		expect(h.final?.playerIds).toEqual(['a', 'b']);
	});

	test('tv sees a reveal answer at its step and the wager only after judging', () => {
		const states = walk();
		const reveals = states.filter((s) => kind(s) === 'finalReveal');
		const [step0, judged0, step1] = reveals;
		const t0 = tvView(step0!, 0);
		expect(t0.final?.reveal).toEqual({
			playerId: 'a',
			answer: ANSWER_A,
			correct: null,
			wager: null
		});
		expect(t0.final?.answer).toBeNull();
		expect(json(t0)).not.toContain(ANSWER_B);
		expect(json(t0)).not.toContain('137');
		// the player themself already knows their own wager
		expect(playerView(step0!, 'a', 0).final?.reveal?.wager).toBe(137);
		expect(playerView(step0!, 'b', 0).final?.reveal?.wager).toBeNull();
		const t1 = tvView(judged0!, 0);
		expect(t1.final?.reveal).toEqual({
			playerId: 'a',
			answer: ANSWER_A,
			correct: true,
			wager: 137
		});
		expect(t1.final?.answer).toBe(FINAL_A);
		const t2 = tvView(step1!, 0);
		expect(t2.final?.reveal).toEqual({
			playerId: 'b',
			answer: ANSWER_B,
			correct: null,
			wager: null
		});
		expect(t2.final?.answer).toBe(FINAL_A);
		expect(json(t2)).not.toContain('211');
		expect(json(playerView(step1!, 'a', 0))).not.toContain('211');
	});

	test('per-state value scans: final answer and each wager appear only at their step', () => {
		const states = walk();
		const firstJudged = states.findIndex((s) => s.phase.kind === 'finalReveal' && s.phase.judged);
		const secondJudged = states.findIndex(
			(s, i) =>
				i > firstJudged && s.phase.kind === 'finalReveal' && s.phase.index === 1 && s.phase.judged
		);
		const secondStep = states.findIndex(
			(s) => s.phase.kind === 'finalReveal' && s.phase.index === 1 && !s.phase.judged
		);
		expect(firstJudged).toBeGreaterThan(0);
		const answering = states.filter((s) => kind(s) === 'finalAnswering');
		expect(answering.length).toBeGreaterThan(0);
		states.forEach((s, i) => {
			const tv = json(tvView(s, 0));
			// the correct final answer: absent until a reveal step is judged
			if (i < firstJudged) {
				expect(tv, `tv #${i} ${kind(s)} leaks the final answer`).not.toContain(FINAL_A);
				for (const p of s.players)
					expect(json(playerView(s, p.id, 0)), `${p.id} #${i}`).not.toContain(FINAL_A);
			}
			// wager of Anna (137): public to others only once her step is judged
			if (i < firstJudged) {
				expect(tv, `tv #${i} leaks 137`).not.toContain('137');
				expect(json(playerView(s, 'b', 0)), `b #${i} leaks 137`).not.toContain('137');
			}
			// wager of Bo (211): public to others only once his step is judged
			if (secondJudged === -1 || i < secondJudged) {
				expect(tv, `tv #${i} leaks 211`).not.toContain('211');
				expect(json(playerView(s, 'a', 0)), `a #${i} leaks 211`).not.toContain('211');
			}
		});
		// a player's own wager is already visible at the step before judging, never earlier to others
		expect(secondStep).toBeGreaterThan(firstJudged);
	});

	test('the wagering player of a wager tile has status answering', () => {
		const answering = walk().find((s) => kind(s) === 'wagerAnswering')!;
		const id = answering.controlId!;
		const other = answering.players.find((p) => p.id !== id)!.id;
		expect(playerView(answering, id, 0).status).toBe('answering');
		expect(playerView(answering, other, 0).status).toBe('otherAnswering');
	});

	test('player prompt carries bounds and own draft; reconnect view equals pre-disconnect view', () => {
		const states = walk();
		const wager = states.find((s) => kind(s) === 'wager')!;
		const id = wager.controlId!;
		expect(playerView(wager, id, 0).prompt).toEqual({ kind: 'wager', min: 5, max: 500 });
		const other = wager.players.find((p) => p.id !== id)!.id;
		expect(playerView(wager, other, 0).prompt).toBeNull();
		const fin = states.find((s) => kind(s) === 'finalWagering')!;
		expect(playerView(fin, 'a', 0).prompt).toEqual({
			kind: 'finalWager',
			min: 0,
			max: 333,
			current: null
		});
		const ans = states.find((s) => kind(s) === 'finalAnswering' && s.finalAnswers.b)!;
		const before = playerView(ans, 'a', 1500);
		expect(before.prompt).toEqual({
			kind: 'finalAnswer',
			deadline: 1000 + FINAL_ANSWER_MS,
			current: ANSWER_A
		});
		// reconnect: the state is persisted and reloaded, the view is rebuilt from it
		const reloaded = JSON.parse(json(ans)) as GameState;
		expect(playerView(reloaded, 'a', 1500)).toEqual(before);
		// ineligible players get no prompt
		const poor = {
			...ans,
			players: [...ans.players, { id: 'c', name: 'Cia', score: 0, connected: true }]
		};
		expect(playerView(poor, 'c', 0)).toMatchObject({ prompt: null, status: 'idle' });
	});

	test('hasControl and controlId follow the machine', () => {
		let s = ok(ok(createGame('KXTP', board), { type: 'join', playerId: 'a', name: 'Anna' }), {
			type: 'join',
			playerId: 'b',
			name: 'Bo'
		});
		s = ok(s, { type: 'start', rand: 0 });
		const c = s.controlId!;
		const o = c === 'a' ? 'b' : 'a';
		expect(tvView(s, 0)).toMatchObject({ controlId: c, round: 0, roundCount: 1 });
		expect(playerView(s, c, 0).hasControl).toBe(true);
		expect(playerView(s, o, 0).hasControl).toBe(false);
		s = ok(s, { type: 'setControl', playerId: o });
		expect(hostView(s, 0).controlId).toBe(o);
		expect(playerView(s, o, 0).hasControl).toBe(true);
		expect(hostView(s, 0).available).toEqual({ rounds2: false, final: true });
	});
});

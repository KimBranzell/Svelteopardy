import { describe, expect, test } from 'vitest';
import { createGame, currentBoard, reduce } from './machine.ts';
import { sampleBoard, sampleGameBoard } from './sampleBoard.ts';
import { hostView, playerView, tvView } from './view.ts';
import type { Action, GameState, Phase } from './types.ts';

const answers = sampleBoard.categories.flatMap((c) => c.clues.map((q) => q.answer));
const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const lobby = () => {
	let s = createGame('KXTP', sampleGameBoard);
	s = ok(s, { type: 'join', playerId: 'a', name: 'Anna' });
	s = ok(s, { type: 'join', playerId: 'b', name: 'Bo' });
	return s;
};
const leaked = (view: unknown, allowed: string[] = []) =>
	answers.filter((a) => !allowed.includes(a) && JSON.stringify(view).includes(a));

/** Scripted game visiting every phase; yields [state, now] snapshots. */
function script(): GameState[] {
	const out: GameState[] = [];
	let s = lobby();
	out.push(s);
	s = ok(s, { type: 'start' });
	out.push(s);
	s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
	out.push(s);
	s = ok(s, { type: 'openBuzzers' }, 100);
	out.push(s);
	s = ok(s, { type: 'buzz', playerId: 'a' }, 200);
	out.push(s);
	s = ok(s, { type: 'judge', correct: false }, 300);
	out.push(s);
	s = ok(s, { type: 'buzz', playerId: 'b' }, 400);
	s = ok(s, { type: 'judge', correct: true }, 500);
	out.push(s);
	s = ok(s, { type: 'backToBoard' }, 700);
	out.push(s);
	s = ok(s, { type: 'select', cell: { category: 1, row: 1 } });
	s = ok(s, { type: 'reveal' }, 800);
	out.push(s);
	s = ok(s, { type: 'end' });
	out.push(s);
	return out;
}

describe('views', () => {
	test('tv and player views never contain any answer text before reveal', () => {
		const states = script();
		const phases = new Set(states.map((s) => s.phase.kind));
		for (const k of ['lobby', 'board', 'reading', 'open', 'answering', 'revealed', 'finished'])
			expect(phases.has(k as never)).toBe(true);
		for (const s of states) {
			const allowed =
				s.phase.kind === 'revealed'
					? [sampleBoard.categories[s.phase.cell.category]!.clues[s.phase.cell.row]!.answer]
					: [];
			const tv = tvView(s, 1000);
			expect(leaked(tv, allowed)).toEqual([]);
			if (s.phase.kind === 'revealed') expect(JSON.stringify(tv)).toContain(allowed[0]);
			for (const p of s.players) expect(leaked(playerView(s, p.id, 1000))).toEqual([]);
		}
	});

	test('player view never contains answers even when revealed', () => {
		const s = script().find((x) => x.phase.kind === 'revealed')!;
		const v = playerView(s, 'a', 1000);
		expect(leaked(v)).toEqual([]);
		expect(v.clue).toEqual({ category: 'Sverige', value: currentBoard(s).values[0] });
	});

	test('host view contains answers', () => {
		for (const s of script()) {
			const v = hostView(s, 1000);
			expect(answers.every((a) => JSON.stringify(v.board.clues).includes(a))).toBe(true);
			if (v.clue) expect(v.clue.answer).toBeTypeOf('string');
			else expect(s.phase.kind).toMatch(/lobby|board|finished/);
		}
		const h = hostView(script()[5]!, 1);
		expect(h.canUndo).toBe(true);
		expect(h.settings.buzzMs).toBe(10000);
		expect(JSON.stringify(h)).not.toContain('"undo"');
	});

	test('player status mapping', () => {
		const st = script();
		const by = (k: string) => st.filter((s) => s.phase.kind === k);
		expect(playerView(st[1]!, 'a', 0).status).toBe('idle');
		expect(playerView(by('reading')[0]!, 'a', 0).status).toBe('locked');
		const open = by('open')[0]!;
		expect(playerView(open, 'a', 150)).toMatchObject({ status: 'open', canBuzz: true });
		const ans = by('answering')[0]!;
		expect(playerView(ans, 'a', 250)).toMatchObject({ status: 'answering', canBuzz: false });
		expect(playerView(ans, 'b', 250)).toMatchObject({
			status: 'otherAnswering',
			answeringName: 'Anna'
		});
		// after wrong answer: a locked out, b open
		const afterWrong = st[5]!;
		expect(afterWrong.phase.kind).toBe('open');
		expect(playerView(afterWrong, 'a', 350).status).toBe('lockedOut');
		expect(playerView(afterWrong, 'b', 350).status).toBe('open');
	});

	test('penalized status and own penalizedUntil only', () => {
		let s = ok(ok(lobby(), { type: 'start' }), { type: 'select', cell: { category: 0, row: 0 } });
		const r = reduce(s, { type: 'buzz', playerId: 'a' }, 10);
		s = r.state;
		expect(s.penalizedUntil.a).toBeGreaterThan(10);
		const pa = playerView(s, 'a', 10);
		expect(pa.status).toBe('penalized');
		expect(pa.penalizedUntil).toBe(s.penalizedUntil.a);
		const pb = playerView(s, 'b', 10);
		expect(pb.penalizedUntil).toBeNull();
		expect(JSON.stringify(pb)).not.toContain(String(s.penalizedUntil.a));
		expect(playerView(s, 'a', s.penalizedUntil.a! + 1).penalizedUntil).toBeNull();
	});

	test('rank with ties', () => {
		let s = lobby();
		s = ok(s, { type: 'join', playerId: 'c', name: 'Cia' });
		s = ok(s, { type: 'adjustScore', playerId: 'a', delta: 300 });
		s = ok(s, { type: 'adjustScore', playerId: 'b', delta: 300 });
		s = ok(s, { type: 'adjustScore', playerId: 'c', delta: 100 });
		expect(['a', 'b', 'c'].map((id) => playerView(s, id, 0).me.rank)).toEqual([1, 1, 3]);
	});

	test('removed players and unknown ids', () => {
		const s = script().find((x) => x.phase.kind === 'answering')!;
		const gone = { ...s, players: s.players.filter((p) => p.id !== 'a') };
		expect(playerView(gone, 'b', 0).answeringName).toBeNull();
		expect(() => playerView(gone, 'a', 0)).toThrow();
		expect(() => tvView(gone, 0)).not.toThrow();
	});

	test('timedOut is set only when the buzz window ran out (Tiden ute)', () => {
		let s = ok(lobby(), { type: 'start' });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		const o = ok(s, { type: 'openBuzzers' }, 0);
		const timed = ok(o, { type: 'tick' }, 10_000);
		expect(tvView(timed, 0).timedOut).toBe(true);
		expect(playerView(timed, 'a', 0).timedOut).toBe(true);
		expect(hostView(timed, 0).timedOut).toBe(true);
		const byHost = ok(o, { type: 'reveal' });
		expect(tvView(byHost, 0).timedOut).toBe(false);
		expect(tvView(o, 0).timedOut).toBe(false);
	});

	test('a late joiner sees lockedOut from reading on, not a live or locked buzzer', () => {
		let s = ok(lobby(), { type: 'start' });
		s = ok(s, { type: 'select', cell: { category: 0, row: 0 } });
		s = ok(s, { type: 'join', playerId: 'c', name: 'Cia' });
		expect(playerView(s, 'c', 0).status).toBe('lockedOut');
		s = ok(s, { type: 'openBuzzers' }, 0);
		expect(playerView(s, 'c', 0)).toMatchObject({ status: 'lockedOut', canBuzz: false });
		expect(playerView(s, 'a', 0).canBuzz).toBe(true);
	});
});

test('tv, player and host views carry the timers', () => {
	const s = lobby();
	const timing = { buzzMs: s.settings.buzzMs, answerMs: s.settings.answerMs };
	expect(tvView(s, 0).timing).toEqual(timing);
	expect(playerView(s, 'a', 0).timing).toEqual(timing);
	expect(hostView(s, 0).timing).toEqual(timing);
	const custom = { ...s, settings: { ...s.settings, buzzMs: 7000, answerMs: 20000 } };
	expect(tvView(custom, 0).timing).toEqual({ buzzMs: 7000, answerMs: 20000 });
});

describe('hasControl is for round phases only', () => {
	const cell = { category: 0, row: 0 };
	const phases: [Phase, boolean][] = [
		[{ kind: 'lobby' }, false],
		[{ kind: 'board' }, true],
		[{ kind: 'reading', cell }, true],
		[{ kind: 'open', cell, deadline: 1 }, true],
		[{ kind: 'answering', cell, playerId: 'b', deadline: 1 }, true],
		[{ kind: 'wager', cell, playerId: 'a' }, true],
		[{ kind: 'wagerAnswering', cell, playerId: 'a', wager: 10 }, true],
		[{ kind: 'revealed', cell, correctPlayerId: null }, true],
		[{ kind: 'intermission', nextRound: 1 }, false],
		[{ kind: 'finalCategory' }, false],
		[{ kind: 'finalWagering' }, false],
		[{ kind: 'finalAnswering', deadline: 1 }, false],
		[{ kind: 'finalReveal', index: 0, judged: false, correct: null }, false],
		[{ kind: 'finished' }, false]
	];
	test.each(phases)('%j -> %s', (phase, expected) => {
		const s: GameState = { ...lobby(), controlId: 'a', phase };
		expect(playerView(s, 'a', 0).hasControl).toBe(expected);
		expect(playerView(s, 'b', 0).hasControl).toBe(false);
	});
});

describe('sound and cause', () => {
	test('tv and host views carry them, the player view has neither', () => {
		const s = ok(lobby(), { type: 'setSound', volume: 4 });
		for (const v of [tvView(s, 0), hostView(s, 0)]) {
			expect(v.sound.volume).toBe(4);
			expect(v.cause).toBe('setSound');
		}
		expect(tvView(createGame('KXTP', sampleGameBoard), 0).cause).toBeNull();
		const p = playerView(s, 'a', 0) as unknown as Record<string, unknown>;
		expect('sound' in p).toBe(false);
		expect('cause' in p).toBe(false);
	});

	test('the view sound is a copy', () => {
		const s = lobby();
		tvView(s, 0).sound.variants.wrong = 0;
		expect(s.sound.variants.wrong).toBe(1);
	});
});

describe('host wager bounds', () => {
	test('wagerBounds is set in the wager phase only, from the machine rule', () => {
		const s: GameState = {
			...lobby(),
			phase: { kind: 'wager', cell: { category: 0, row: 0 }, playerId: 'a' }
		};
		const bounds = hostView(s, 0).wagerBounds;
		expect(bounds).toEqual({ min: 5, max: Math.max(0, ...s.rounds[s.round]!.values) });
		expect(hostView({ ...s, phase: { kind: 'board' } }, 0).wagerBounds).toBeNull();
	});
});

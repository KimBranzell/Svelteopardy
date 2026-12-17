import { describe, expect, test } from 'vitest';
import { DEFAULT_SOUND } from '../game/constants.ts';
import type { TvView } from '../game/view.ts';
import { cuesFor } from './cues.ts';

function tvFixture(p: Partial<TvView> = {}): TvView {
	return {
		role: 'tv',
		code: 'KXTP',
		version: 5,
		serverNow: 0,
		phase: 'board',
		board: {
			categories: ['A', 'B'],
			values: [100, 200],
			played: [
				[true, false],
				[false, false]
			]
		},
		players: [
			{ id: 'A', name: 'Anna', score: 0, connected: true },
			{ id: 'B', name: 'Bo', score: 0, connected: true }
		],
		clue: null,
		answeringPlayerId: null,
		correctPlayerId: null,
		deadline: null,
		timedOut: false,
		timing: { buzzMs: 10000, answerMs: 15000 },
		sound: DEFAULT_SOUND,
		cause: null,
		round: 0,
		roundCount: 1,
		controlId: null,
		wager: null,
		final: null,
		...p
	};
}
const reveal = (playerId: string, correct: boolean | null) => ({
	category: 'F',
	question: 'q',
	playerIds: ['A', 'B'],
	wageredIds: [],
	answeredIds: [],
	reveal: { playerId, answer: 'x', correct, wager: 0 },
	answer: null
});
/** next follows prev by one version. */
const step = (prev: Partial<TvView>, next: Partial<TvView>) => {
	const a = tvFixture(prev);
	return cuesFor(a, tvFixture({ version: a.version + 1, ...next }));
};
const withScore = (b: number) => [
	{ id: 'A', name: 'Anna', score: 0, connected: true },
	{ id: 'B', name: 'Bo', score: b, connected: true }
];

describe('cuesFor rows', () => {
	test('start and nextRound fill the board with one tone per unplayed tile', () => {
		expect(step({ phase: 'lobby' }, { phase: 'board', cause: 'start' })).toEqual([
			{ kind: 'boardFill', tiles: 3 }
		]);
		expect(step({ phase: 'intermission' }, { phase: 'board', cause: 'nextRound' })).toEqual([
			{ kind: 'boardFill', tiles: 3 }
		]);
	});
	test('select: reading and wager', () => {
		expect(step({ phase: 'board' }, { phase: 'reading', cause: 'select' })).toEqual([
			{ kind: 'select' }
		]);
		expect(step({ phase: 'board' }, { phase: 'wager', cause: 'select' })).toEqual([
			{ kind: 'wager' }
		]);
	});
	test('openBuzzers', () => {
		expect(step({ phase: 'reading' }, { phase: 'open', cause: 'openBuzzers' })).toEqual([
			{ kind: 'buzzOpen' }
		]);
	});
	test('buzz pitch is the player index mod 6', () => {
		const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
		const players = ids.map((id) => ({ id, name: id, score: 0, connected: true }));
		const pitch = (id: string) =>
			step(
				{ phase: 'open', players },
				{ phase: 'answering', cause: 'buzz', players, answeringPlayerId: id }
			);
		expect(pitch('A')).toEqual([{ kind: 'buzz', pitch: 0 }]);
		expect(pitch('F')).toEqual([{ kind: 'buzz', pitch: 5 }]);
		expect(pitch('G')).toEqual([{ kind: 'buzz', pitch: 0 }]);
		expect(pitch('C')).not.toEqual(pitch('D'));
	});
	test('judge correct gives correct then scoreRoll with delay', () => {
		expect(
			step(
				{ phase: 'answering' },
				{ phase: 'revealed', cause: 'judge', correctPlayerId: 'B', players: withScore(100) }
			)
		).toEqual([{ kind: 'correct' }, { kind: 'scoreRoll', delay: 0.35 }]);
	});
	test('judge wrong', () => {
		expect(
			step({ phase: 'answering' }, { phase: 'answering', cause: 'judge', players: withScore(-100) })
		).toEqual([{ kind: 'wrong' }, { kind: 'scoreRoll', delay: 0.35 }]);
	});
	test('wrong in wagerAnswering without a winner', () => {
		const out = step({ phase: 'wagerAnswering' }, { phase: 'revealed', cause: 'judge' });
		expect(out).toEqual([{ kind: 'wrong' }]);
	});
	test('final reveal judge: correct flag', () => {
		const prev = { phase: 'finalReveal' as const, final: reveal('A', null) };
		expect(step(prev, { ...prev, cause: 'judge', final: reveal('A', true) })).toEqual([
			{ kind: 'correct' }
		]);
		expect(step(prev, { ...prev, cause: 'judge', final: reveal('A', false) })).toEqual([
			{ kind: 'wrong' }
		]);
	});
	test('roundJingle on intermission and finalCategory when the phase changed', () => {
		expect(step({ phase: 'revealed' }, { phase: 'intermission', cause: 'endRound' })).toEqual([
			{ kind: 'roundJingle' }
		]);
		expect(step({ phase: 'revealed' }, { phase: 'finalCategory', cause: 'endRound' })).toEqual([
			{ kind: 'roundJingle' }
		]);
		expect(step({ phase: 'intermission' }, { phase: 'intermission', cause: 'setSound' })).toEqual(
			[]
		);
	});
	test('winner when the game ends, not from lobby or finished', () => {
		expect(step({ phase: 'revealed' }, { phase: 'finished', cause: 'end' })).toEqual([
			{ kind: 'winner' }
		]);
		expect(step({ phase: 'lobby' }, { phase: 'finished', cause: 'end' })).toEqual([]);
		expect(step({ phase: 'finished' }, { phase: 'finished', cause: 'adjustScore' })).toEqual([]);
	});
	test('join pling in the lobby only', () => {
		const more = [...withScore(0), { id: 'C', name: 'Cy', score: 0, connected: true }];
		expect(step({ phase: 'lobby' }, { phase: 'lobby', cause: 'join', players: more })).toEqual([
			{ kind: 'join' }
		]);
		expect(step({ phase: 'board' }, { phase: 'board', cause: 'join', players: more })).toEqual([]);
	});
	test('revealRoll on a new reveal step', () => {
		expect(
			step(
				{ phase: 'finalAnswering' },
				{ phase: 'finalReveal', cause: 'tick', final: reveal('A', null) }
			)
		).toEqual([{ kind: 'revealRoll' }]);
		expect(
			step(
				{ phase: 'finalReveal', final: reveal('A', true) },
				{ phase: 'finalReveal', cause: 'finalNext', final: reveal('B', null) }
			)
		).toEqual([{ kind: 'revealRoll' }]);
		expect(
			step(
				{ phase: 'finalReveal', final: reveal('A', null) },
				{ phase: 'finalReveal', cause: 'tick', final: reveal('A', null) }
			)
		).toEqual([]);
	});
	test('adjustScore gives scoreRoll without delay', () => {
		expect(
			step({ phase: 'board' }, { phase: 'board', cause: 'adjustScore', players: withScore(50) })
		).toEqual([{ kind: 'scoreRoll', delay: 0 }]);
	});
});

describe('cuesFor guards', () => {
	test('silent causes', () => {
		for (const cause of [
			'undo',
			'remove',
			'setConnected',
			'setSound',
			'wager',
			'finalWager',
			'finalAnswer',
			'reveal',
			'backToBoard'
		] as const)
			expect(
				step({ phase: 'board' }, { phase: 'board', cause, players: withScore(9) }),
				cause
			).toEqual([]);
	});
	test('undo with a phase change stays silent', () => {
		for (const to of ['intermission', 'finalCategory', 'finished'] as const)
			expect(step({ phase: 'board' }, { phase: to, cause: 'undo' }), to).toEqual([]);
	});
	test('join after the lobby', () => {
		expect(step({ phase: 'board' }, { phase: 'board', cause: 'join' })).toEqual([]);
	});
	test('early-buzz penalty: version bump with cause select', () => {
		expect(step({ phase: 'reading' }, { phase: 'reading', cause: 'select' })).toEqual([]);
	});
	test('baseline after reconnect', () => {
		expect(cuesFor(null, tvFixture({ cause: 'start' }))).toEqual([]);
	});
	test('version gap and same version', () => {
		const prev = tvFixture({ phase: 'lobby' });
		const next = { phase: 'board' as const, cause: 'start' as const };
		expect(cuesFor(prev, tvFixture({ ...next, version: prev.version + 2 }))).toEqual([]);
		expect(cuesFor(prev, tvFixture({ ...next, version: prev.version }))).toEqual([]);
	});
});

import { describe, expect, test } from 'vitest';
import { createGame, reduce } from './machine.ts';
import { sampleBoard, sampleGameBoard } from './sampleBoard.ts';
import { errorText } from '../strings.ts';
import type { Action, ErrorCode, GameState } from './types.ts';

const fresh = () => createGame('KXTP', sampleGameBoard);
const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const join = (s: GameState, id: string, name: string) =>
	ok(s, { type: 'join', playerId: id, name });

describe('lobby', () => {
	test('createGame ignores undefined and non-finite settings', () => {
		const s = createGame('KXTP', sampleGameBoard, {
			buzzMs: undefined,
			answerMs: NaN,
			maxPlayers: 4
		});
		expect(s.settings).toEqual({
			buzzMs: 10000,
			answerMs: 15000,
			earlyPenaltyMs: 500,
			maxPlayers: 4
		});
	});

	test('createGame defaults', () => {
		const s = fresh();
		expect(s.phase).toEqual({ kind: 'lobby' });
		expect(s.settings).toEqual({
			buzzMs: 10000,
			answerMs: 15000,
			earlyPenaltyMs: 500,
			maxPlayers: 6
		});
		expect(s.played).toHaveLength(5);
		expect(s.played.every((r) => r.length === 5 && r.every((v) => v === false))).toBe(true);
		expect(s.version).toBe(0);
	});

	test('join adds player with 0 score, connected', () => {
		const s = join(fresh(), 'p1', '  Anna  ');
		expect(s.players).toEqual([{ id: 'p1', name: 'Anna', score: 0, connected: true }]);
	});

	test('join rejects case-insensitive duplicate name', () => {
		const s = join(fresh(), 'p1', 'Anna');
		const r = reduce(s, { type: 'join', playerId: 'p2', name: 'anna ' }, 0);
		expect(r.error).toBe('nameTaken');
		expect(r.state).toBe(s);
	});

	test('join rejects invalid name', () => {
		const s = fresh();
		const r = reduce(s, { type: 'join', playerId: 'p1', name: '   ' }, 0);
		expect(r.error).toBe('invalidName');
		expect(r.state).toBe(s);
	});

	test('7th player gets gameFull', () => {
		let s = fresh();
		for (let i = 1; i <= 6; i++) s = join(s, `p${i}`, `Spelare ${i}`);
		const r = reduce(s, { type: 'join', playerId: 'p7', name: 'Sjunde' }, 0);
		expect(r.error).toBe('gameFull');
		expect(r.state).toBe(s);
	});

	test('late join allowed after start while < 6', () => {
		let s = join(join(fresh(), 'p1', 'Anna'), 'p2', 'Bo');
		s = ok(s, { type: 'start' });
		s = join(s, 'p3', 'Cia');
		expect(s.players).toHaveLength(3);
		expect(s.phase).toEqual({ kind: 'board' });
	});

	test('start needs 2 players', () => {
		const one = join(fresh(), 'p1', 'Anna');
		const r = reduce(one, { type: 'start' }, 0);
		expect(r.error).toBe('notEnoughPlayers');
		expect(r.state).toBe(one);
		const s = ok(join(one, 'p2', 'Bo'), { type: 'start' });
		expect(s.phase).toEqual({ kind: 'board' });
	});

	test('start only from lobby', () => {
		const s = ok(join(join(fresh(), 'p1', 'Anna'), 'p2', 'Bo'), { type: 'start' });
		const r = reduce(s, { type: 'start' }, 0);
		expect(r.error).toBe('wrongPhase');
		expect(r.state).toBe(s);
	});

	test('version increments on accept only', () => {
		const s0 = fresh();
		const s1 = join(s0, 'p1', 'Anna');
		expect(s1.version).toBe(1);
		const r = reduce(s1, { type: 'join', playerId: 'p2', name: 'ANNA' }, 0);
		expect(r.state.version).toBe(1);
		expect(s0.version).toBe(0);
	});

	test('does not mutate input', () => {
		const s0 = fresh();
		const snapshot = JSON.stringify(s0);
		join(s0, 'p1', 'Anna');
		expect(JSON.stringify(s0)).toBe(snapshot);
	});

	test('remove deletes player', () => {
		const s = join(join(fresh(), 'p1', 'Anna'), 'p2', 'Bo');
		const after = ok(s, { type: 'remove', playerId: 'p1' });
		expect(after.players.map((p) => p.id)).toEqual(['p2']);
		expect(reduce(after, { type: 'remove', playerId: 'nope' }, 0).error).toBe('unknownPlayer');
	});

	test('setConnected toggles flag', () => {
		const s = join(fresh(), 'p1', 'Anna');
		const off = ok(s, { type: 'setConnected', playerId: 'p1', connected: false });
		expect(off.players[0].connected).toBe(false);
		const on = ok(off, { type: 'setConnected', playerId: 'p1', connected: true });
		expect(on.players[0].connected).toBe(true);
	});

	test('undo with empty stack is nothingToUndo', () => {
		const s = fresh();
		const r = reduce(s, { type: 'undo' }, 0);
		expect(r.error).toBe('nothingToUndo');
		expect(r.state).toBe(s);
	});
});

describe('sampleBoard', () => {
	test('shape', () => {
		expect(sampleBoard.values).toEqual([100, 200, 300, 400, 500]);
		expect(sampleBoard.categories).toHaveLength(5);
		for (const c of sampleBoard.categories) expect(c.clues).toHaveLength(5);
	});
	test('answers are unambiguous: >=3 chars, no substring overlap, not in questions/names', () => {
		const clues = sampleBoard.categories.flatMap((c) => c.clues);
		const answers = clues.map((c) => c.answer.toLowerCase());
		for (const [i, a] of answers.entries()) {
			expect(a.length).toBeGreaterThanOrEqual(3);
			answers.forEach((b, j) => {
				if (i !== j) expect(b.includes(a), `${a} in ${b}`).toBe(false);
			});
			for (const c of sampleBoard.categories)
				expect(c.name.toLowerCase().includes(a), `${a} in name`).toBe(false);
			clues.forEach((c) => expect(c.question.toLowerCase().includes(a), `${a} in q`).toBe(false));
		}
	});
});

describe('errorText', () => {
	test('covers every code, verbatim examples', () => {
		const codes: ErrorCode[] = [
			'invalidName',
			'nameTaken',
			'gameFull',
			'notEnoughPlayers',
			'wrongPhase',
			'cellPlayed',
			'unknownPlayer',
			'tooEarly',
			'penalized',
			'lockedOut',
			'someoneAnswering',
			'nothingToUndo',
			'unknownGame',
			'invalidSecret',
			'notAllowed',
			'invalidCode'
		];
		for (const c of codes) expect(errorText(c).length).toBeGreaterThan(5);
		expect(errorText('nameTaken')).toBe('Namnet är redan taget i det här spelet.');
		expect(errorText('gameFull')).toBe('Spelet är fullt (max 6 spelare).');
		expect(errorText('unknownGame')).toBe('Hittade inget spel med den koden.');
	});
});

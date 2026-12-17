import { describe, expect, test } from 'vitest';
import { DEFAULT_SOUND } from './constants.ts';
import { createGame, reduce } from './machine.ts';
import { sampleGameBoard } from './sampleBoard.ts';
import { noTiles } from './testing.ts';
import type { Action, GameState } from './types.ts';

const ok = (s: GameState, a: Action, now = 0) => {
	const r = reduce(s, a, now);
	expect(r.error).toBeUndefined();
	return r.state;
};
const bad = (s: GameState, a: Action) => expect(reduce(s, a, 0).error).toBe('invalidSettings');
const lobby = (): GameState => {
	let s = noTiles(createGame('KXTP', sampleGameBoard));
	s = ok(s, { type: 'join', playerId: 'A', name: 'Anna' });
	return ok(s, { type: 'join', playerId: 'B', name: 'Bo' });
};
const cell = { category: 0, row: 0 };

describe('setSound', () => {
	test('a new game starts with the default sound and no cause', () => {
		const s = createGame('KXTP', sampleGameBoard);
		expect(s.sound).toEqual(DEFAULT_SOUND);
		expect(s.cause).toBeNull();
		const own = createGame('KXTP', sampleGameBoard, undefined, Math.random, {
			...DEFAULT_SOUND,
			volume: 3
		});
		expect(own.sound.volume).toBe(3);
	});

	test('merges the given fields only', () => {
		const s = ok(lobby(), { type: 'setSound', on: false });
		expect(s.sound).toEqual({ ...DEFAULT_SOUND, on: false });
		const v = ok(s, { type: 'setSound', variants: { wrong: 0 }, music: 2 });
		expect(v.sound.variants).toEqual({ ...DEFAULT_SOUND.variants, wrong: 0 });
		expect(v.sound.music).toBe(2);
		expect(v.sound.volume).toBe(DEFAULT_SOUND.volume);
	});

	test('rejects invalid payloads with invalidSettings', () => {
		const s = lobby();
		bad(s, { type: 'setSound' });
		bad(s, { type: 'setSound', volume: 11 });
		bad(s, { type: 'setSound', variants: {} });
		bad(s, { type: 'setSound', variants: [] as never });
		bad(s, { type: 'setSound', volume: -1 });
		bad(s, { type: 'setSound', volume: 2.5 });
		bad(s, { type: 'setSound', on: 'x' as unknown as boolean });
		bad(s, { type: 'setSound', music: 3 });
		bad(s, { type: 'setSound', variants: { wrong: 3 } });
		bad(s, { type: 'setSound', variants: { nope: 1 } as never });
		bad(s, { type: 'setSound', variants: { wrong: 0.5 } });
	});

	test('is accepted in every phase, finished included', () => {
		const s = { ...lobby(), phase: { kind: 'finished' } as const };
		expect(ok(s, { type: 'setSound', volume: 0 }).sound.volume).toBe(0);
	});

	test('records no undo entry and undo never changes the sound', () => {
		let s = ok(lobby(), { type: 'start', rand: 0 });
		s = ok(s, { type: 'adjustScore', playerId: 'A', delta: 100 });
		const entries = s.undo.length;
		s = ok(s, { type: 'setSound', volume: 2, on: false });
		expect(s.undo).toHaveLength(entries);
		s = ok(s, { type: 'undo' });
		expect(s.sound.volume).toBe(2);
		expect(s.sound.on).toBe(false);
		expect(s.players.find((p) => p.id === 'A')!.score).toBe(0);
		expect(s.undo).toHaveLength(entries - 1);
	});
});

describe('cause', () => {
	test('is the type of the last accepted action', () => {
		let s = ok(lobby(), { type: 'start', rand: 0 });
		expect(s.cause).toBe('start');
		s = ok(s, { type: 'select', cell });
		expect(s.cause).toBe('select');
		s = ok(s, { type: 'setSound', volume: 1 });
		expect(s.cause).toBe('setSound');
	});

	test('a rejected action keeps the old cause, also the early-buzz penalty', () => {
		let s = ok(lobby(), { type: 'start', rand: 0 });
		s = ok(s, { type: 'select', cell });
		const r = reduce(s, { type: 'buzz', playerId: 'A' }, 10);
		expect(r.error).toBe('tooEarly');
		expect(r.state.version).toBe(s.version + 1); // the penalty is a changed state
		expect(r.state.penalizedUntil['A']).toBeDefined();
		expect(r.state.cause).toBe('select');
		expect(reduce(s, { type: 'judge', correct: true }, 0).state.cause).toBe('select');
	});

	test('a no-op tick keeps the cause and version', () => {
		let s = ok(lobby(), { type: 'start', rand: 0 });
		s = ok(s, { type: 'select', cell });
		const t = reduce(s, { type: 'tick' }, 0);
		expect(t.state).toBe(s);
		expect(t.state.cause).toBe('select');
	});

	test('a real tick sets the cause tick', () => {
		let s = ok(lobby(), { type: 'start', rand: 0 });
		s = ok(s, { type: 'select', cell });
		s = ok(s, { type: 'openBuzzers' }, 0);
		const d = (s.phase as { deadline: number }).deadline;
		const t = ok(s, { type: 'tick' }, d + 1);
		expect(t.phase.kind).toBe('revealed');
		expect(t.cause).toBe('tick');
	});
});

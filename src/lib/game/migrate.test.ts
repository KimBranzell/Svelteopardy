import { describe, expect, test } from 'vitest';
import { createGame } from './machine.ts';
import { migrateState } from './migrate.ts';
import { sampleBoard, sampleGameBoard } from './sampleBoard.ts';

describe('migrateState', () => {
	test('plan-2 save becomes a one-round game', () => {
		const now = createGame('KXTP', sampleGameBoard);
		const {
			rounds: _r,
			final: _f,
			round: _n,
			options: _o,
			controlId: _c,
			wagerCells: _w,
			...rest
		} = now;
		void [_r, _f, _n, _o, _c, _w];
		const old = {
			...rest,
			board: sampleBoard,
			finalWagers: undefined,
			undo: [
				{
					players: [],
					phase: { kind: 'board' },
					lockedOut: [],
					played: now.played
				}
			]
		};
		delete (old as Record<string, unknown>).finalWagers;
		delete (old as Record<string, unknown>).finalAnswers;
		delete (old as Record<string, unknown>).finalOrder;
		const s = migrateState(JSON.parse(JSON.stringify(old)))!;
		expect(s.rounds).toEqual([sampleBoard]);
		expect(s.round).toBe(0);
		expect(s.final).toBeNull();
		expect(s.options).toEqual({ rounds: 1, final: false });
		expect(s.controlId).toBeNull();
		expect(s.wagerCells).toEqual([[]]);
		expect(s.finalWagers).toEqual({});
		expect(s.finalAnswers).toEqual({});
		expect(s.finalOrder).toEqual([]);
		expect(s.finalPlayers).toEqual([]);
		expect('board' in s).toBe(false);
		expect(s.undo[0]).toMatchObject({
			controlId: null,
			round: 0,
			finalWagers: {},
			finalAnswers: {},
			finalOrder: [],
			finalPlayers: []
		});
	});

	test('current-shape state passes through', () => {
		const s = createGame('KXTP', sampleGameBoard);
		expect(migrateState(JSON.parse(JSON.stringify(s)))).toEqual(s);
	});

	test('garbage → null', () => {
		for (const v of [null, undefined, 5, 'x', [], {}, { code: 'A' }, { board: 1, players: [] }])
			expect(migrateState(v)).toBeNull();
	});

	test('mid-final save without finalPlayers keeps the eligible players', () => {
		const s = createGame('KXTP', sampleGameBoard);
		const raw = JSON.parse(JSON.stringify(s));
		raw.phase = { kind: 'finalWagering' };
		raw.players = [
			{ id: 'A', name: 'A', score: 50, connected: true },
			{ id: 'B', name: 'B', score: 0, connected: true }
		];
		delete raw.finalPlayers;
		expect(migrateState(raw)!.finalPlayers).toEqual(['A']);
		raw.phase = { kind: 'finalReveal', index: 0, judged: false, correct: null };
		raw.finalOrder = ['B', 'A'];
		delete raw.finalPlayers;
		expect(migrateState(raw)!.finalPlayers).toEqual(['B', 'A']);
	});
});

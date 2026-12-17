import { DEFAULT_SETTINGS, MIN_PLAYERS } from './constants.ts';
import { normalizeName } from './code.ts';
import type { Action, Board, GameState, ReduceResult, Settings } from './types.ts';

export function createGame(code: string, board: Board, settings?: Partial<Settings>): GameState {
	return {
		code,
		board,
		played: board.categories.map((c) => c.clues.map(() => false)),
		players: [],
		phase: { kind: 'lobby' },
		lockedOut: [],
		penalizedUntil: {},
		settings: { ...DEFAULT_SETTINGS, ...settings },
		undo: [],
		version: 0
	};
}

function reject(state: GameState, error: NonNullable<ReduceResult['error']>): ReduceResult {
	return { state, error };
}

function accept(state: GameState, patch: Partial<GameState>): ReduceResult {
	return { state: { ...state, ...patch, version: state.version + 1 } };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function reduce(state: GameState, action: Action, now: number): ReduceResult {
	switch (action.type) {
		case 'join': {
			if (state.phase.kind === 'finished') return reject(state, 'wrongPhase');
			const name = normalizeName(action.name);
			if (name === null) return reject(state, 'invalidName');
			const lower = name.toLowerCase();
			if (state.players.some((p) => p.name.toLowerCase() === lower || p.id === action.playerId))
				return reject(state, 'nameTaken');
			if (state.players.length >= state.settings.maxPlayers) return reject(state, 'gameFull');
			return accept(state, {
				players: [...state.players, { id: action.playerId, name, score: 0, connected: true }]
			});
		}
		case 'remove': {
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			return accept(state, { players: state.players.filter((p) => p.id !== action.playerId) });
		}
		case 'setConnected': {
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			return accept(state, {
				players: state.players.map((p) =>
					p.id === action.playerId ? { ...p, connected: action.connected } : p
				)
			});
		}
		case 'start': {
			if (state.phase.kind !== 'lobby') return reject(state, 'wrongPhase');
			if (state.players.length < MIN_PLAYERS) return reject(state, 'notEnoughPlayers');
			return accept(state, { phase: { kind: 'board' } });
		}
		default:
			return reject(state, 'wrongPhase');
	}
}

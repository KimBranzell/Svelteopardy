import { DEFAULT_SETTINGS, MIN_PLAYERS } from './constants.ts';
import { normalizeName } from './code.ts';
import type {
	Action,
	Board,
	CellRef,
	Clue,
	GameState,
	Player,
	ReduceResult,
	Settings,
	UndoEntry
} from './types.ts';

function finiteOnly(settings?: Partial<Settings>): Partial<Settings> {
	const out: Partial<Settings> = {};
	for (const [key, value] of Object.entries(settings ?? {})) {
		if (typeof value === 'number' && Number.isFinite(value)) out[key as keyof Settings] = value;
	}
	return out;
}

export function createGame(code: string, board: Board, settings?: Partial<Settings>): GameState {
	return {
		code,
		board,
		played: board.categories.map((c) => c.clues.map(() => false)),
		players: [],
		phase: { kind: 'lobby' },
		lockedOut: [],
		penalizedUntil: {},
		settings: { ...DEFAULT_SETTINGS, ...finiteOnly(settings) },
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

export function clueAt(state: GameState, cell: CellRef): Clue {
	return state.board.categories[cell.category]!.clues[cell.row]!;
}

export function valueAt(state: GameState, cell: CellRef): number {
	return state.board.values[cell.row]!;
}

function validCell(state: GameState, cell: CellRef): boolean {
	return (
		Number.isInteger(cell.category) &&
		Number.isInteger(cell.row) &&
		state.played[cell.category]?.[cell.row] !== undefined
	);
}

const UNDO_LIMIT = 20;

/** Patch that records the current state as an undo entry (capped at UNDO_LIMIT). */
function withUndo(state: GameState, patch: Partial<GameState>): Partial<GameState> {
	const entry: UndoEntry = {
		players: state.players,
		phase: state.phase,
		lockedOut: state.lockedOut,
		played: state.played
	};
	return { ...patch, undo: [...state.undo, entry].slice(-UNDO_LIMIT) };
}

function canStillBuzz(players: Player[], lockedOut: string[]): boolean {
	return players.some((p) => p.connected && !lockedOut.includes(p.id));
}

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
			const k = state.phase.kind;
			// Spec §4: a late joiner can buzz from the next question, not the one in progress.
			const midQuestion = k === 'reading' || k === 'open' || k === 'answering';
			return accept(state, {
				players: [...state.players, { id: action.playerId, name, score: 0, connected: true }],
				...(midQuestion ? { lockedOut: [...state.lockedOut, action.playerId] } : {})
			});
		}
		case 'remove': {
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			const players = state.players.filter((p) => p.id !== action.playerId);
			const phase = state.phase;
			if (
				phase.kind === 'open' ||
				(phase.kind === 'answering' && phase.playerId === action.playerId)
			) {
				// Ruling R12: re-check whether anyone can still buzz.
				if (!canStillBuzz(players, state.lockedOut))
					return accept(state, {
						players,
						phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: null }
					});
				if (phase.kind === 'answering')
					return accept(state, {
						players,
						phase: { kind: 'open', cell: phase.cell, deadline: now + state.settings.buzzMs }
					});
			}
			return accept(state, { players });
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
		case 'select': {
			if (state.phase.kind !== 'board') return reject(state, 'wrongPhase');
			if (!validCell(state, action.cell)) return reject(state, 'wrongPhase');
			if (state.played[action.cell.category]![action.cell.row]) return reject(state, 'cellPlayed');
			return accept(state, { phase: { kind: 'reading', cell: action.cell }, lockedOut: [] });
		}
		case 'openBuzzers': {
			if (state.phase.kind !== 'reading') return reject(state, 'wrongPhase');
			return accept(state, {
				phase: { kind: 'open', cell: state.phase.cell, deadline: now + state.settings.buzzMs }
			});
		}
		case 'buzz': {
			const phase = state.phase;
			// The question is over (timer or host): the press came too late.
			if (phase.kind === 'revealed') return reject(state, 'tooLate');
			if (phase.kind !== 'reading' && phase.kind !== 'open' && phase.kind !== 'answering')
				return reject(state, 'wrongPhase');
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			if (phase.kind === 'answering') return reject(state, 'someoneAnswering');
			if (phase.kind === 'open' && now >= phase.deadline) return reject(state, 'tooLate');
			// Before the early-buzz penalty: a late joiner waiting for the next question.
			if (state.lockedOut.includes(action.playerId)) return reject(state, 'lockedOut');
			if (phase.kind === 'reading') {
				// Documented exception: rejected, but the penalty is recorded in a new state.
				const next = accept(state, {
					penalizedUntil: {
						...state.penalizedUntil,
						[action.playerId]: now + state.settings.earlyPenaltyMs
					}
				});
				return { state: next.state, error: 'tooEarly' };
			}
			if ((state.penalizedUntil[action.playerId] ?? 0) > now) return reject(state, 'penalized');
			return accept(state, {
				phase: {
					kind: 'answering',
					cell: phase.cell,
					playerId: action.playerId,
					deadline: now + state.settings.answerMs
				}
			});
		}
		case 'judge': {
			const phase = state.phase;
			if (phase.kind !== 'answering') return reject(state, 'wrongPhase');
			if (action.expect !== undefined && action.expect !== phase.playerId)
				return reject(state, 'answererChanged');
			const value = valueAt(state, phase.cell);
			if (action.correct) {
				return accept(
					state,
					withUndo(state, {
						players: state.players.map((p) =>
							p.id === phase.playerId ? { ...p, score: p.score + value } : p
						),
						phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: phase.playerId }
					})
				);
			}
			const lockedOut = [...state.lockedOut, phase.playerId];
			const players = state.players.map((p) =>
				p.id === phase.playerId ? { ...p, score: p.score - value } : p
			);
			return accept(
				state,
				withUndo(state, {
					players,
					lockedOut,
					phase: canStillBuzz(players, lockedOut)
						? { kind: 'open', cell: phase.cell, deadline: now + state.settings.buzzMs }
						: { kind: 'revealed', cell: phase.cell, correctPlayerId: null }
				})
			);
		}
		case 'tick': {
			const phase = state.phase;
			if (phase.kind !== 'open' || now < phase.deadline) return { state };
			return accept(state, {
				phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: null, timedOut: true }
			});
		}
		case 'reveal': {
			const phase = state.phase;
			if (phase.kind !== 'reading' && phase.kind !== 'open' && phase.kind !== 'answering')
				return reject(state, 'wrongPhase');
			return accept(state, {
				phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: null }
			});
		}
		case 'backToBoard': {
			const phase = state.phase;
			if (phase.kind !== 'revealed') return reject(state, 'wrongPhase');
			const played = state.played.map((row, c) =>
				row.map((v, r) => (c === phase.cell.category && r === phase.cell.row ? true : v))
			);
			return accept(
				state,
				withUndo(state, {
					played,
					phase: played.every((row) => row.every(Boolean))
						? { kind: 'finished' }
						: { kind: 'board' }
				})
			);
		}
		case 'adjustScore': {
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			if (!Number.isSafeInteger(action.delta)) return reject(state, 'notAllowed');
			if (action.delta === 0) return { state };
			return accept(
				state,
				withUndo(state, {
					players: state.players.map((p) =>
						p.id === action.playerId ? { ...p, score: p.score + action.delta } : p
					)
				})
			);
		}
		case 'undo': {
			const entry = state.undo[state.undo.length - 1];
			if (!entry) return reject(state, 'nothingToUndo');
			// Ruling R15: never resurrect or delete players; only restore scores of current ones.
			const players = state.players.map((p) => {
				const old = entry.players.find((o) => o.id === p.id);
				return old ? { ...p, score: old.score } : p;
			});
			const lockedOut = entry.lockedOut.filter((id) => players.some((p) => p.id === id));
			let phase = entry.phase;
			if (phase.kind === 'open') {
				phase = { ...phase, deadline: now + state.settings.buzzMs };
			} else if (phase.kind === 'answering') {
				const answeringId = phase.playerId;
				if (players.some((p) => p.id === answeringId))
					phase = { ...phase, deadline: now + state.settings.answerMs };
				else
					phase = canStillBuzz(players, lockedOut)
						? { kind: 'open', cell: phase.cell, deadline: now + state.settings.buzzMs }
						: { kind: 'revealed', cell: phase.cell, correctPlayerId: null };
			}
			return accept(state, {
				players,
				lockedOut,
				phase,
				played: entry.played,
				undo: state.undo.slice(0, -1)
			});
		}
		case 'end':
			if (state.phase.kind === 'finished') return { state };
			return accept(state, { phase: { kind: 'finished' } });
		default:
			return reject(state, 'wrongPhase');
	}
}

import {
	DEFAULT_SETTINGS,
	DEFAULT_SOUND,
	FINAL_ANSWER_MAX,
	FINAL_ANSWER_GRACE_MS,
	FINAL_ANSWER_MS,
	MIN_PLAYERS,
	MIN_WAGER,
	SOUND_IDS,
	SOUND_VARIANTS,
	VOLUME_MAX,
	WAGER_TILES
} from './constants.ts';
import { normalizeName } from './code.ts';
import type {
	Action,
	Board,
	CellRef,
	Clue,
	GameBoard,
	GameState,
	Phase,
	Player,
	PlayerId,
	ReduceResult,
	Settings,
	SoundSetting,
	UndoEntry
} from './types.ts';

function finiteOnly(settings?: Partial<Settings>): Partial<Settings> {
	const out: Partial<Settings> = {};
	for (const [key, value] of Object.entries(settings ?? {})) {
		if (typeof value === 'number' && Number.isFinite(value)) out[key as keyof Settings] = value;
	}
	return out;
}

const emptyGrid = (board: Board): boolean[][] =>
	board.categories.map((c) => c.clues.map(() => false));

/** Hidden wager tiles per round: never row 0, never two in one category. */
export function placeWagerCells(board: GameBoard, random: () => number): CellRef[][] {
	return board.rounds.map((round, i) => {
		const categories = round.categories.map((_, c) => c);
		const rows = Math.max(1, round.values.length - 1);
		const lastRow = round.values.length - 1;
		const pick = (n: number) => Math.min(n - 1, Math.max(0, Math.floor(random() * n)));
		const cells: CellRef[] = [];
		for (let n = 0; n < Math.min(WAGER_TILES[i] ?? 1, categories.length); n++) {
			const [category] = categories.splice(pick(categories.length), 1);
			cells.push({ category: category!, row: Math.min(lastRow, 1 + pick(rows)) });
		}
		return cells;
	});
}

export const copySound = (s: SoundSetting): SoundSetting => ({
	...s,
	variants: { ...s.variants }
});

const variantOk = (v: unknown): v is number =>
	typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < SOUND_VARIANTS;

export function createGame(
	code: string,
	board: GameBoard,
	settings?: Partial<Settings>,
	random: () => number = Math.random,
	sound?: SoundSetting
): GameState {
	return {
		code,
		rounds: board.rounds,
		final: board.final,
		round: 0,
		options: { rounds: board.rounds.length === 2 ? 2 : 1, final: board.final !== null },
		controlId: null,
		wagerCells: placeWagerCells(board, random),
		finalWagers: {},
		finalAnswers: {},
		finalOrder: [],
		finalPlayers: [],
		played: emptyGrid(board.rounds[0]!),
		players: [],
		phase: { kind: 'lobby' },
		lockedOut: [],
		penalizedUntil: {},
		settings: { ...DEFAULT_SETTINGS, ...finiteOnly(settings) },
		undo: [],
		version: 0,
		sound: copySound(sound ?? DEFAULT_SOUND),
		cause: null
	};
}

export function currentBoard(s: GameState): Board {
	return s.rounds[s.round]!;
}

export function availableOptions(s: GameState): { rounds2: boolean; final: boolean } {
	return { rounds2: s.rounds.length === 2, final: s.final !== null };
}

/**
 * The lowest-scoring player. Ties go to the earliest joiner, or, with `rand` in [0, 1),
 * to a random one of the tied players (ruling R2).
 */
function lowestScorer(players: Player[], rand?: number): PlayerId | null {
	if (players.length === 0) return null;
	const min = Math.min(...players.map((p) => p.score));
	const tied = players.filter((p) => p.score === min);
	if (rand === undefined) return tied[0]!.id;
	const i = Math.min(tied.length - 1, Math.max(0, Math.floor(rand * tied.length)));
	return tied[Number.isFinite(i) ? i : 0]!.id;
}

/** Phases in which a round is being played: the host can hand control to someone. */
const ROUND_PHASES: ReadonlySet<Phase['kind']> = new Set([
	'board',
	'reading',
	'open',
	'answering',
	'wager',
	'wagerAnswering',
	'revealed'
]);
export const isRoundPhase = (kind: Phase['kind']): boolean => ROUND_PHASES.has(kind);

/** Where the game goes once the current round has no more clues. */
function afterRound(state: GameState): Phase {
	if (state.options.rounds > state.round + 1)
		return { kind: 'intermission', nextRound: state.round + 1 };
	if (state.options.final && state.final) return { kind: 'finalCategory' };
	return { kind: 'finished' };
}

/** Players who take part in the final: score above 0, in join order. */
export function finalEligible(s: GameState): PlayerId[] {
	return s.players.filter((p) => p.score > 0).map((p) => p.id);
}

/** The one server-owned deadline of a game, or null when no timer is needed. */
export function nextDeadline(s: GameState): number | null {
	const p = s.phase;
	if (p.kind === 'finalAnswering') return p.deadline + FINAL_ANSWER_GRACE_MS;
	return p.kind === 'open' ? p.deadline : null;
}

const without = <T>(rec: Record<PlayerId, T>, id: PlayerId): Record<PlayerId, T> => {
	const rest = { ...rec };
	delete rest[id];
	return rest;
};

export function wagerBounds(s: GameState, playerId: PlayerId): { min: number; max: number } {
	const score = s.players.find((p) => p.id === playerId)?.score ?? 0;
	return { min: MIN_WAGER, max: Math.max(score, ...currentBoard(s).values) };
}

function reject(state: GameState, error: NonNullable<ReduceResult['error']>): ReduceResult {
	return { state, error };
}

function accept(state: GameState, patch: Partial<GameState>): ReduceResult {
	return { state: { ...state, ...patch, version: state.version + 1 } };
}

export function clueAt(state: GameState, cell: CellRef): Clue {
	return currentBoard(state).categories[cell.category]!.clues[cell.row]!;
}

export function valueAt(state: GameState, cell: CellRef): number {
	return currentBoard(state).values[cell.row]!;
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
		played: state.played,
		controlId: state.controlId,
		round: state.round,
		finalWagers: state.finalWagers,
		finalAnswers: state.finalAnswers,
		finalOrder: state.finalOrder,
		finalPlayers: state.finalPlayers
	};
	return { ...patch, undo: [...state.undo, entry].slice(-UNDO_LIMIT) };
}

function canStillBuzz(players: Player[], lockedOut: string[]): boolean {
	return players.some((p) => p.connected && !lockedOut.includes(p.id));
}

/** Every accepted change records what caused it; rejected actions keep the old cause. */
export function reduce(state: GameState, action: Action, now: number): ReduceResult {
	const result = step(state, action, now);
	if (result.error || result.state === state) return result;
	return { state: { ...result.state, cause: action.type } };
}

function step(state: GameState, action: Action, now: number): ReduceResult {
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
			if (state.controlId === action.playerId) state = { ...state, controlId: null };
			if (phase.kind.startsWith('final') || phase.kind === 'finished') {
				const pos = state.finalOrder.indexOf(action.playerId);
				const finalOrder = state.finalOrder.filter((id) => id !== action.playerId);
				const patch: Partial<GameState> = {
					players,
					finalOrder,
					finalPlayers: state.finalPlayers.filter((id) => id !== action.playerId),
					finalWagers: without(state.finalWagers, action.playerId),
					finalAnswers: without(state.finalAnswers, action.playerId)
				};
				if (phase.kind === 'finalReveal' && pos !== -1) {
					if (finalOrder.length === 0 || (pos === phase.index && phase.index >= finalOrder.length))
						return accept(state, { ...patch, phase: { kind: 'finished' } });
					if (pos < phase.index) patch.phase = { ...phase, index: phase.index - 1 };
					else if (pos === phase.index)
						patch.phase = { kind: 'finalReveal', index: phase.index, judged: false, correct: null };
				}
				return accept(state, patch);
			}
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
			if (
				(phase.kind === 'wager' || phase.kind === 'wagerAnswering') &&
				phase.playerId === action.playerId
			)
				return accept(state, {
					players,
					phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: null }
				});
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
			const options = action.options ?? {
				rounds: state.rounds.length === 2 ? 2 : 1,
				final: state.final !== null
			};
			const avail = availableOptions(state);
			if (
				(options.rounds !== 1 && options.rounds !== 2) ||
				typeof options.final !== 'boolean' ||
				(options.rounds === 2 && !avail.rounds2) ||
				(options.final && !avail.final)
			)
				return reject(state, 'optionUnavailable');
			return accept(state, {
				phase: { kind: 'board' },
				options: { rounds: options.rounds, final: options.final },
				controlId: lowestScorer(state.players, action.rand ?? 0)
			});
		}
		case 'setControl': {
			if (!isRoundPhase(state.phase.kind)) return reject(state, 'wrongPhase');
			if (!state.players.some((p) => p.id === action.playerId))
				return reject(state, 'unknownPlayer');
			return accept(state, withUndo(state, { controlId: action.playerId }));
		}
		case 'endRound': {
			if (state.phase.kind !== 'board') return reject(state, 'wrongPhase');
			return accept(state, withUndo(state, { phase: afterRound(state) }));
		}
		case 'nextRound': {
			if (state.phase.kind !== 'intermission') return reject(state, 'wrongPhase');
			const round = state.phase.nextRound;
			return accept(
				state,
				withUndo(state, {
					round,
					played: emptyGrid(state.rounds[round]!),
					lockedOut: [],
					phase: { kind: 'board' },
					controlId: lowestScorer(state.players, action.rand ?? 0)
				})
			);
		}
		case 'select': {
			if (state.phase.kind !== 'board') return reject(state, 'wrongPhase');
			if (!validCell(state, action.cell)) return reject(state, 'wrongPhase');
			if (state.played[action.cell.category]![action.cell.row]) return reject(state, 'cellPlayed');
			const isWager = state.wagerCells[state.round]?.some(
				(c) => c.category === action.cell.category && c.row === action.cell.row
			);
			if (isWager) {
				const holder = state.players.some((p) => p.id === state.controlId)
					? state.controlId
					: lowestScorer(state.players);
				if (holder === null) return reject(state, 'wrongPhase');
				return accept(state, {
					phase: { kind: 'wager', cell: action.cell, playerId: holder },
					lockedOut: []
				});
			}
			return accept(state, { phase: { kind: 'reading', cell: action.cell }, lockedOut: [] });
		}
		case 'wager': {
			const phase = state.phase;
			if (phase.kind !== 'wager') return reject(state, 'wrongPhase');
			if (action.playerId !== phase.playerId) return reject(state, 'notYourTurn');
			const { min, max } = wagerBounds(state, phase.playerId);
			if (!Number.isInteger(action.amount) || action.amount < min || action.amount > max)
				return reject(state, 'invalidWager');
			return accept(state, {
				phase: {
					kind: 'wagerAnswering',
					cell: phase.cell,
					playerId: phase.playerId,
					wager: action.amount
				}
			});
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
			if (phase.kind === 'finalReveal') {
				const id = state.finalOrder[phase.index];
				if (phase.judged || id === undefined) return reject(state, 'wrongPhase');
				if (action.expect !== undefined && action.expect !== id)
					return reject(state, 'answererChanged');
				const wager = state.finalWagers[id] ?? 0;
				return accept(
					state,
					withUndo(state, {
						players: state.players.map((p) =>
							p.id === id ? { ...p, score: p.score + (action.correct ? wager : -wager) } : p
						),
						phase: { ...phase, judged: true, correct: action.correct }
					})
				);
			}
			if (phase.kind === 'wagerAnswering') {
				if (action.expect !== undefined && action.expect !== phase.playerId)
					return reject(state, 'answererChanged');
				const delta = action.correct ? phase.wager : -phase.wager;
				return accept(
					state,
					withUndo(state, {
						players: state.players.map((p) =>
							p.id === phase.playerId ? { ...p, score: p.score + delta } : p
						),
						...(action.correct ? { controlId: phase.playerId } : {}),
						phase: {
							kind: 'revealed',
							cell: phase.cell,
							correctPlayerId: action.correct ? phase.playerId : null,
							wager: phase.wager,
							wagerPlayerId: phase.playerId
						}
					})
				);
			}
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
						controlId: phase.playerId,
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
		case 'finalNext': {
			const phase = state.phase;
			if (phase.kind === 'finalCategory') {
				const finalPlayers = finalEligible(state);
				return accept(state, {
					finalPlayers,
					// R15: from wagering on, undo only restores scores (R8); the rounds are behind us.
					...(finalPlayers.length === 0 ? {} : { undo: [] }),
					phase: finalPlayers.length === 0 ? { kind: 'finished' } : { kind: 'finalWagering' }
				});
			}
			if (phase.kind === 'finalWagering')
				return accept(state, {
					phase: { kind: 'finalAnswering', deadline: now + FINAL_ANSWER_MS }
				});
			if (phase.kind === 'finalReveal' && phase.judged)
				return accept(state, {
					phase:
						phase.index + 1 < state.finalOrder.length
							? { kind: 'finalReveal', index: phase.index + 1, judged: false, correct: null }
							: { kind: 'finished' }
				});
			return reject(state, 'wrongPhase');
		}
		case 'finalWager': {
			if (state.phase.kind !== 'finalWagering') return reject(state, 'wrongPhase');
			const player = state.players.find((p) => p.id === action.playerId);
			if (!player) return reject(state, 'unknownPlayer');
			if (!state.finalPlayers.includes(player.id)) return reject(state, 'notEligible');
			if (
				!Number.isInteger(action.amount) ||
				action.amount < 0 ||
				action.amount > Math.max(0, player.score)
			)
				return reject(state, 'invalidWager');
			return accept(state, {
				finalWagers: { ...state.finalWagers, [action.playerId]: action.amount }
			});
		}
		case 'finalAnswer': {
			const phase = state.phase;
			if (phase.kind !== 'finalAnswering') return reject(state, 'wrongPhase');
			const player = state.players.find((p) => p.id === action.playerId);
			if (!player) return reject(state, 'unknownPlayer');
			if (now >= phase.deadline + FINAL_ANSWER_GRACE_MS) return reject(state, 'tooLate');
			if (!state.finalPlayers.includes(player.id)) return reject(state, 'notEligible');
			const text = String(action.text ?? '')
				.trim()
				.slice(0, FINAL_ANSWER_MAX)
				.trim();
			return accept(state, { finalAnswers: { ...state.finalAnswers, [action.playerId]: text } });
		}
		case 'tick': {
			const phase = state.phase;
			if (phase.kind === 'finalAnswering') {
				if (now < phase.deadline + FINAL_ANSWER_GRACE_MS) return { state };
				const rank = new Map(state.players.map((p, i) => [p.id, i]));
				const score = (id: PlayerId) => state.players[rank.get(id)!]!.score;
				const finalOrder = state.finalPlayers
					.filter((id) => rank.has(id))
					.sort((a, b) => score(a) - score(b) || rank.get(a)! - rank.get(b)!);
				return accept(state, {
					finalOrder,
					phase:
						finalOrder.length === 0
							? { kind: 'finished' }
							: { kind: 'finalReveal', index: 0, judged: false, correct: null }
				});
			}
			if (phase.kind !== 'open' || now < phase.deadline) return { state };
			return accept(state, {
				phase: { kind: 'revealed', cell: phase.cell, correctPlayerId: null, timedOut: true }
			});
		}
		case 'reveal': {
			const phase = state.phase;
			if (
				phase.kind !== 'reading' &&
				phase.kind !== 'open' &&
				phase.kind !== 'answering' &&
				phase.kind !== 'wager' &&
				phase.kind !== 'wagerAnswering'
			)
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
					phase: played.every((row) => row.every(Boolean)) ? afterRound(state) : { kind: 'board' }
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
			// From wagering on (R8/R15): scores, plus the reveal step when the entry was one.
			const late = (k: Phase['kind']) =>
				k === 'finalWagering' || k === 'finalAnswering' || k === 'finalReveal';
			if (late(state.phase.kind) || late(entry.phase.kind)) {
				if (!late(entry.phase.kind)) return reject(state, 'nothingToUndo');
				const scores = state.players.map((p) => {
					const old = entry.players.find((o) => o.id === p.id);
					return old ? { ...p, score: old.score } : p;
				});
				let phase = state.phase;
				const ep = entry.phase;
				if (
					ep.kind === 'finalReveal' &&
					(phase.kind === 'finalReveal' || phase.kind === 'finished')
				) {
					const present = (id: PlayerId) =>
						state.finalOrder.includes(id) && state.players.some((p) => p.id === id);
					const index = entry.finalOrder.slice(0, ep.index).filter(present).length;
					const at = entry.finalOrder[ep.index];
					if (index < state.finalOrder.length)
						phase =
							at !== undefined && present(at)
								? { ...ep, index }
								: { kind: 'finalReveal', index, judged: false, correct: null };
				}
				return accept(state, { players: scores, phase, undo: state.undo.slice(0, -1) });
			}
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
			if (
				(phase.kind === 'wager' || phase.kind === 'wagerAnswering') &&
				!players.some((p) => p.id === (phase as { playerId: PlayerId }).playerId)
			)
				phase = { kind: 'revealed', cell: phase.cell, correctPlayerId: null };
			const here = (id: PlayerId) => players.some((p) => p.id === id);
			const keep = <T>(rec: Record<PlayerId, T>) =>
				Object.fromEntries(Object.entries(rec).filter(([id]) => here(id)));
			return accept(state, {
				players,
				lockedOut,
				phase,
				played: entry.played,
				round: entry.round,
				controlId: players.some((p) => p.id === entry.controlId) ? entry.controlId : null,
				finalWagers: keep(entry.finalWagers),
				finalAnswers: keep(entry.finalAnswers),
				finalOrder: entry.finalOrder.filter(here),
				finalPlayers: entry.finalPlayers.filter(here),
				undo: state.undo.slice(0, -1)
			});
		}
		case 'setSound': {
			const { on, volume, variants, music } = action;
			if (on === undefined && volume === undefined && variants === undefined && music === undefined)
				return reject(state, 'invalidSettings');
			if (on !== undefined && typeof on !== 'boolean') return reject(state, 'invalidSettings');
			if (
				volume !== undefined &&
				!(
					typeof volume === 'number' &&
					Number.isInteger(volume) &&
					volume >= 0 &&
					volume <= VOLUME_MAX
				)
			)
				return reject(state, 'invalidSettings');
			if (music !== undefined && !variantOk(music)) return reject(state, 'invalidSettings');
			if (variants !== undefined) {
				if (typeof variants !== 'object' || variants === null || Array.isArray(variants))
					return reject(state, 'invalidSettings');
				if (Object.keys(variants).length === 0) return reject(state, 'invalidSettings');
				for (const [id, v] of Object.entries(variants))
					if (!(SOUND_IDS as readonly string[]).includes(id) || !variantOk(v))
						return reject(state, 'invalidSettings');
			}
			// No undo entry: undo never touches the sound.
			return accept(state, {
				sound: {
					on: on ?? state.sound.on,
					volume: volume ?? state.sound.volume,
					variants: { ...state.sound.variants, ...variants },
					music: music ?? state.sound.music
				}
			});
		}
		case 'end':
			if (state.phase.kind === 'finished') return { state };
			// R8/R15: from wagering on, undo only restores scores, so ending there is final.
			if (state.phase.kind === 'finalWagering' || state.phase.kind === 'finalAnswering')
				return accept(state, { phase: { kind: 'finished' } });
			return accept(state, withUndo(state, { phase: { kind: 'finished' } }));
		default:
			return reject(state, 'wrongPhase');
	}
}

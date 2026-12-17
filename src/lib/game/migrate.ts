import type { Board, FinalClue, GameState, PlayOptions, UndoEntry } from './types.ts';

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const orObj = <T>(v: unknown, fallback: T): T => (isObj(v) ? (v as T) : fallback);
const orArr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Fills the plan-3 fields of an undo entry saved by an older version. */
function migrateEntry(raw: unknown): UndoEntry | null {
	if (!isObj(raw) || !Array.isArray(raw.players) || !isObj(raw.phase)) return null;
	return {
		...raw,
		lockedOut: orArr(raw.lockedOut),
		played: orArr(raw.played),
		controlId: typeof raw.controlId === 'string' ? raw.controlId : null,
		round: Number.isInteger(raw.round) ? raw.round : 0,
		finalWagers: orObj(raw.finalWagers, {}),
		finalAnswers: orObj(raw.finalAnswers, {}),
		finalOrder: orArr(raw.finalOrder),
		finalPlayers: orArr(raw.finalPlayers)
	} as unknown as UndoEntry;
}

function migrateUndo(raw: unknown): UndoEntry[] | null {
	const undo = (Array.isArray(raw) ? raw : []).map(migrateEntry);
	return undo.some((e) => e === null) ? null : (undo as UndoEntry[]);
}

const usableBoard = (b: unknown): b is Board =>
	isObj(b) &&
	Array.isArray(b.values) &&
	Array.isArray(b.categories) &&
	b.categories.length > 0 &&
	b.categories.every((c) => isObj(c) && Array.isArray(c.clues));

const usableCell = (c: unknown): boolean =>
	isObj(c) && Number.isInteger(c.category) && Number.isInteger(c.row);

/** A current-shape save: validate what the machine indexes into, default what plan 3 added. */
function migrateCurrent(raw: Record<string, unknown>): GameState | null {
	const rounds = raw.rounds;
	if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > 2) return null;
	if (!rounds.every(usableBoard)) return null;
	const round = raw.round ?? 0;
	if (!Number.isInteger(round) || (round as number) < 0 || (round as number) >= rounds.length)
		return null;
	const grid = rounds[round as number]!.categories;
	const played = raw.played as unknown[];
	if (played.length !== grid.length || !played.every(Array.isArray)) return null;
	const undo = migrateUndo(raw.undo);
	if (!undo) return null;

	const final = isObj(raw.final) ? (raw.final as unknown as FinalClue) : null;
	const wanted = isObj(raw.options) ? raw.options : {};
	const options: PlayOptions = {
		rounds: (wanted.rounds ?? rounds.length) === 2 && rounds.length === 2 ? 2 : 1,
		final: (wanted.final ?? true) === true && final !== null
	};
	const cells = orArr<unknown>(raw.wagerCells);
	const wagerCells = rounds.map((_, i) =>
		Array.isArray(cells[i]) ? (cells[i] as unknown[]).filter(usableCell) : []
	);
	const phase = raw.phase as { kind?: unknown };
	if (typeof phase.kind !== 'string') return null;
	const players = raw.players as GameState['players'];
	const state = {
		...raw,
		final,
		round,
		options,
		controlId: typeof raw.controlId === 'string' ? raw.controlId : null,
		wagerCells,
		finalWagers: orObj(raw.finalWagers, {}),
		finalAnswers: orObj(raw.finalAnswers, {}),
		finalOrder: orArr<string>(raw.finalOrder),
		finalPlayers: Array.isArray(raw.finalPlayers)
			? raw.finalPlayers
			: phase.kind.startsWith('final')
				? orArr<string>(raw.finalOrder).length
					? [...orArr<string>(raw.finalOrder)]
					: players.filter((p) => p.score > 0).map((p) => p.id)
				: [],
		lockedOut: orArr(raw.lockedOut),
		penalizedUntil: orObj(raw.penalizedUntil, {}),
		undo
	};
	return state as unknown as GameState;
}

/**
 * Brings a persisted game of any shipped version to the current `GameState`.
 * Plan 1-2 saves (`{ board }`) become a one-round game without wager tiles or final.
 * Returns null when the input is not a usable game.
 */
export function migrateState(raw: unknown): GameState | null {
	if (!isObj(raw)) return null;
	if (
		typeof raw.code !== 'string' ||
		!Array.isArray(raw.players) ||
		!isObj(raw.phase) ||
		!isObj(raw.settings) ||
		!Array.isArray(raw.played)
	)
		return null;
	if (Array.isArray(raw.rounds)) return migrateCurrent(raw);
	if (!isObj(raw.board) || !Array.isArray(raw.board.categories)) return null;
	const { board, ...rest } = raw;
	const undo = migrateUndo(raw.undo);
	if (!undo) return null;
	return {
		...rest,
		rounds: [board as unknown as Board],
		final: null,
		round: 0,
		options: { rounds: 1, final: false },
		controlId: null,
		wagerCells: [[]],
		finalWagers: {},
		finalAnswers: {},
		finalOrder: [],
		finalPlayers: [],
		undo
	} as unknown as GameState;
}

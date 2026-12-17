import type { Board, GameState, UndoEntry } from './types.ts';

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fills the plan-3 fields of an undo entry saved by an older version. */
function migrateEntry(raw: unknown): UndoEntry | null {
	if (!isObj(raw) || !Array.isArray(raw.players) || !isObj(raw.phase)) return null;
	return {
		controlId: null,
		round: 0,
		finalWagers: {},
		finalAnswers: {},
		finalOrder: [],
		finalPlayers: [],
		...raw
	} as unknown as UndoEntry;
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
	if (Array.isArray(raw.rounds)) {
		const s = raw as unknown as GameState;
		if (!Array.isArray(s.finalPlayers) && s.phase.kind.startsWith('final'))
			s.finalPlayers = s.finalOrder?.length
				? [...s.finalOrder]
				: s.players.filter((p) => p.score > 0).map((p) => p.id);
		return s;
	} // current shape
	if (!isObj(raw.board) || !Array.isArray(raw.board.categories)) return null;
	const { board, ...rest } = raw;
	const undo = (Array.isArray(raw.undo) ? raw.undo : []).map(migrateEntry);
	if (undo.some((e) => e === null)) return null;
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

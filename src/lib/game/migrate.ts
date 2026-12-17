import { DEFAULT_SOUND, SOUND_IDS, SOUND_VARIANTS, VOLUME_MAX } from './constants.ts';
import type {
	Action,
	Board,
	FinalClue,
	GameState,
	PlayOptions,
	SoundSetting,
	UndoEntry
} from './types.ts';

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

const isVariant = (v: unknown): v is number =>
	typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < SOUND_VARIANTS;

/** The sound setting of a save, repaired field by field; anything unusable is the default. */
export function migrateSound(raw: unknown): SoundSetting {
	const s = isObj(raw) ? raw : {};
	const v = isObj(s.variants) ? s.variants : {};
	return {
		on: typeof s.on === 'boolean' ? s.on : DEFAULT_SOUND.on,
		volume:
			typeof s.volume === 'number' &&
			Number.isInteger(s.volume) &&
			s.volume >= 0 &&
			s.volume <= VOLUME_MAX
				? s.volume
				: DEFAULT_SOUND.volume,
		variants: Object.fromEntries(
			SOUND_IDS.map((id) => [id, isVariant(v[id]) ? v[id] : DEFAULT_SOUND.variants[id]])
		) as SoundSetting['variants'],
		music: isVariant(s.music) ? s.music : DEFAULT_SOUND.music
	};
}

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
		undo,
		sound: migrateSound(raw.sound),
		cause: typeof raw.cause === 'string' ? (raw.cause as Action['type']) : null
	};
	return state as unknown as GameState;
}

/**
 * Brings a persisted game of any shipped version to the current `GameState`.
 * Plan 1-2 saves (`{ board }`) become a one-round game without wager tiles or final.
 * Returns null when the input is not a usable game.
 */
export function migrateState(raw: unknown): GameState | null {
	try {
		const state = migrateInner(raw);
		return state && playable(state) ? state : null;
	} catch {
		return null;
	}
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown): v is string => typeof v === 'string';

/** Everything the machine and the view builders index into or call methods on. */
function playable(s: GameState): boolean {
	if (!s.players.every((p) => isObj(p) && text(p.id) && text(p.name) && fin(p.score))) return false;
	if (!s.players.every((p) => typeof p.connected === 'boolean')) return false;
	const set = s.settings as unknown as Record<string, unknown>;
	if (!['buzzMs', 'answerMs', 'earlyPenaltyMs', 'maxPlayers'].every((k) => fin(set[k])))
		return false;
	for (const b of s.rounds) {
		if (!b.values.every(fin)) return false;
		for (const c of b.categories)
			if (
				!text(c.name) ||
				c.clues.length !== b.values.length ||
				!c.clues.every((k) => isObj(k) && text(k.question) && text(k.answer))
			)
				return false;
	}
	const f = s.final as unknown;
	if (f !== null && !(isObj(f) && text(f.category) && text(f.question) && text(f.answer)))
		return false;
	const rows = s.rounds[s.round]!.values.length;
	if (!s.played.every((r) => Array.isArray(r) && r.length === rows)) return false;
	const p = s.phase as Record<string, unknown>;
	if (!text(p.kind)) return false;
	if (['reading', 'open', 'answering', 'wager', 'wagerAnswering', 'revealed'].includes(p.kind)) {
		const c = p.cell;
		if (!isObj(c) || s.played[c.category as number]?.[c.row as number] === undefined) return false;
	}
	if (['open', 'answering', 'finalAnswering'].includes(p.kind) && !fin(p.deadline)) return false;
	if (['answering', 'wager', 'wagerAnswering'].includes(p.kind) && !text(p.playerId)) return false;
	if (p.kind === 'wagerAnswering' && !fin(p.wager)) return false;
	if (p.kind === 'finalReveal' && !Number.isInteger(p.index)) return false;
	if (
		p.kind === 'intermission' &&
		!(Number.isInteger(p.nextRound) && s.rounds[p.nextRound as number])
	)
		return false;
	return true;
}

function migrateInner(raw: unknown): GameState | null {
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
		undo,
		sound: migrateSound(raw.sound),
		cause: null
	} as unknown as GameState;
}

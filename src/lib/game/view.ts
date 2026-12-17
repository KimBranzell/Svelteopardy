import { clueAt, currentBoard, valueAt } from './machine.ts';
import type { CellRef, Clue, GameState, Phase, PlayerId, Settings } from './types.ts';

export interface PublicPlayer {
	id: PlayerId;
	name: string;
	score: number;
	connected: boolean;
}
export interface BoardView {
	categories: string[];
	values: number[];
	played: boolean[][];
}
export interface CurrentClueView {
	cell: CellRef;
	category: string;
	value: number;
	question: string;
	answer?: string;
}
export interface Timing {
	buzzMs: number;
	answerMs: number;
}
export interface TvView {
	role: 'tv';
	code: string;
	version: number;
	serverNow: number;
	phase: Phase['kind'];
	board: BoardView;
	players: PublicPlayer[];
	clue: CurrentClueView | null; // answer only when phase === 'revealed'
	answeringPlayerId: PlayerId | null;
	correctPlayerId: PlayerId | null;
	deadline: number | null;
	/** Revealed because the buzz window ran out ("Tiden ute"). */
	timedOut: boolean;
	/** Total length of the buzz and answer windows, for countdowns. */
	timing: Timing;
}
export interface HostView extends Omit<TvView, 'role' | 'board'> {
	role: 'host';
	board: BoardView & { clues: Clue[][] }; // full answers
	lockedOut: PlayerId[];
	canUndo: boolean;
	settings: Settings;
}
export type MyStatus =
	| 'idle'
	| 'locked'
	| 'penalized'
	| 'open'
	| 'answering'
	| 'otherAnswering'
	| 'lockedOut';
export interface PlayerView {
	role: 'player';
	code: string;
	version: number;
	serverNow: number;
	phase: Phase['kind'];
	me: PublicPlayer & { rank: number };
	players: PublicPlayer[];
	status: MyStatus;
	canBuzz: boolean;
	penalizedUntil: number | null;
	clue: { category: string; value: number } | null;
	deadline: number | null;
	timedOut: boolean;
	timing: Timing;
	answeringName: string | null;
}
export type AnyView = HostView | TvView | PlayerView;

function publicPlayers(s: GameState): PublicPlayer[] {
	return s.players.map((p) => ({
		id: p.id,
		name: p.name,
		score: p.score,
		connected: p.connected
	}));
}

function boardView(s: GameState): BoardView {
	return {
		categories: currentBoard(s).categories.map((c) => c.name),
		values: [...currentBoard(s).values],
		played: s.played.map((row) => [...row])
	};
}

function cellOf(phase: Phase): CellRef | null {
	switch (phase.kind) {
		case 'reading':
		case 'open':
		case 'answering':
		case 'wager':
		case 'wagerAnswering':
		case 'revealed':
			return phase.cell;
		default:
			return null;
	}
}

function deadlineOf(phase: Phase): number | null {
	return phase.kind === 'open' || phase.kind === 'answering' || phase.kind === 'finalAnswering'
		? phase.deadline
		: null;
}

function answeringId(phase: Phase): PlayerId | null {
	return phase.kind === 'answering' ? phase.playerId : null;
}

function correctId(phase: Phase): PlayerId | null {
	return phase.kind === 'revealed' ? phase.correctPlayerId : null;
}

function clueView(s: GameState, includeAnswer: boolean): CurrentClueView | null {
	const cell = cellOf(s.phase);
	if (!cell) return null;
	const clue = clueAt(s, cell);
	const view: CurrentClueView = {
		cell: { category: cell.category, row: cell.row },
		category: currentBoard(s).categories[cell.category]!.name,
		value: valueAt(s, cell),
		question: clue.question
	};
	if (includeAnswer) view.answer = clue.answer;
	return view;
}

function common(s: GameState, now: number) {
	return {
		code: s.code,
		version: s.version,
		serverNow: now,
		phase: s.phase.kind,
		players: publicPlayers(s),
		answeringPlayerId: answeringId(s.phase),
		correctPlayerId: correctId(s.phase),
		deadline: deadlineOf(s.phase),
		timedOut: s.phase.kind === 'revealed' && s.phase.timedOut === true,
		timing: { buzzMs: s.settings.buzzMs, answerMs: s.settings.answerMs }
	};
}

export function tvView(s: GameState, now: number): TvView {
	return {
		role: 'tv',
		...common(s, now),
		board: boardView(s),
		clue: clueView(s, s.phase.kind === 'revealed')
	};
}

export function hostView(s: GameState, now: number): HostView {
	return {
		role: 'host',
		...common(s, now),
		board: {
			...boardView(s),
			clues: currentBoard(s).categories.map((c) => c.clues.map((q) => ({ ...q })))
		},
		clue: clueView(s, true),
		lockedOut: [...s.lockedOut],
		canUndo: s.undo.length > 0,
		settings: { ...s.settings }
	};
}

export function playerView(s: GameState, playerId: PlayerId, now: number): PlayerView {
	const me = s.players.find((p) => p.id === playerId);
	if (!me) throw new Error(`Unknown player: ${playerId}`);
	const phase = s.phase;
	const answering = answeringId(phase);
	const penalty = s.penalizedUntil[playerId];
	const penalized = penalty !== undefined && penalty > now;

	let status: MyStatus = 'idle';
	if (phase.kind === 'answering' && answering === playerId) status = 'answering';
	else if (
		(phase.kind === 'reading' || phase.kind === 'open' || phase.kind === 'answering') &&
		s.lockedOut.includes(playerId)
	)
		status = 'lockedOut';
	else if ((phase.kind === 'reading' || phase.kind === 'open') && penalized) status = 'penalized';
	else if (answering !== null) status = 'otherAnswering';
	else if (phase.kind === 'reading') status = 'locked';
	else if (phase.kind === 'open') status = 'open';

	const cell = cellOf(phase);
	const rank = 1 + s.players.filter((p) => p.score > me.score).length;
	const {
		code,
		version,
		serverNow,
		phase: kind,
		players,
		deadline,
		timedOut,
		timing
	} = common(s, now);
	return {
		role: 'player',
		code,
		version,
		serverNow,
		phase: kind,
		me: { id: me.id, name: me.name, score: me.score, connected: me.connected, rank },
		players,
		status,
		canBuzz: status === 'open',
		penalizedUntil: penalized ? penalty : null,
		clue: cell
			? { category: currentBoard(s).categories[cell.category]!.name, value: valueAt(s, cell) }
			: null,
		deadline,
		timedOut,
		timing,
		answeringName: answering ? (s.players.find((p) => p.id === answering)?.name ?? null) : null
	};
}

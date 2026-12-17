import {
	availableOptions,
	clueAt,
	copySound,
	currentBoard,
	finalEligible,
	isRoundPhase,
	valueAt,
	wagerBounds
} from './machine.ts';
import type {
	Action,
	CellRef,
	Clue,
	GameState,
	Phase,
	PlayerId,
	PlayOptions,
	Settings,
	SoundSetting
} from './types.ts';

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
/** The insats of a wager-tile clue; `amount` is null until it is public (wagerAnswering). */
export interface WagerView {
	playerId: PlayerId;
	amount: number | null;
}
export interface FinalReveal {
	playerId: PlayerId;
	answer: string | null;
	correct: boolean | null;
	wager: number | null;
}
export interface FinalView {
	category: string;
	/** From finalAnswering on (host: always). */
	question: string | null;
	/** Who takes part in the final: finalPlayers from wagering on; before that the score > 0 preview. */
	playerIds: PlayerId[];
	wageredIds: PlayerId[];
	answeredIds: PlayerId[];
	reveal: FinalReveal | null;
	/** The correct answer: host always, TV and players once a reveal step is judged. */
	answer: string | null;
}
/** Fields every role gets; 0-based `round` like GameState. */
export interface RoundFields {
	round: number;
	roundCount: number;
	controlId: PlayerId | null;
	wager: WagerView | null;
	final: FinalView | null;
}
export type Prompt =
	| null
	| { kind: 'wager'; min: number; max: number }
	| { kind: 'finalWager'; min: 0; max: number; current: number | null }
	| { kind: 'finalAnswer'; deadline: number; current: string };
export interface TvView extends RoundFields {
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
	sound: SoundSetting;
	/** What caused the last change; the TV derives its sound cues from it. */
	cause: Action['type'] | null;
}
export interface HostView extends Omit<TvView, 'role' | 'board'> {
	role: 'host';
	board: BoardView & { clues: Clue[][] }; // full answers
	lockedOut: PlayerId[];
	canUndo: boolean;
	settings: Settings;
	wagerCells: CellRef[];
	finalWagers: Record<PlayerId, number>;
	finalAnswers: Record<PlayerId, string>;
	finalOrder: PlayerId[];
	/** Bounds for the insats in the `wager` phase (same rule as the server); null otherwise. */
	wagerBounds: { min: number; max: number } | null;
	options: PlayOptions;
	available: { rounds2: boolean; final: boolean };
}
export type MyStatus =
	| 'idle'
	| 'locked'
	| 'penalized'
	| 'open'
	| 'answering'
	| 'otherAnswering'
	| 'lockedOut'
	/** Setting a wager: the phase's player in `wager`, eligible players in `finalWagering`. */
	| 'wagering';
export interface PlayerView extends RoundFields {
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
	hasControl: boolean;
	prompt: Prompt;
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
	return phase.kind === 'answering' || phase.kind === 'wager' || phase.kind === 'wagerAnswering'
		? phase.playerId
		: null;
}

function correctId(phase: Phase): PlayerId | null {
	return phase.kind === 'revealed' ? phase.correctPlayerId : null;
}

function clueView(s: GameState, includeAnswer: boolean, host = false): CurrentClueView | null {
	const cell = cellOf(s.phase);
	if (!cell) return null;
	const hideQuestion = s.phase.kind === 'wager' && !host;
	const clue = clueAt(s, cell);
	const view: CurrentClueView = {
		cell: { category: cell.category, row: cell.row },
		category: currentBoard(s).categories[cell.category]!.name,
		value: valueAt(s, cell),
		question: hideQuestion ? '' : clue.question
	};
	if (includeAnswer) view.answer = clue.answer;
	return view;
}

function wagerView(s: GameState): WagerView | null {
	const p = s.phase;
	if (p.kind === 'wager') return { playerId: p.playerId, amount: null };
	if (p.kind === 'wagerAnswering') return { playerId: p.playerId, amount: p.wager };
	// Still public once judged; a wrong answer leaves no correctPlayerId, so the machine records who.
	if (p.kind === 'revealed' && p.wager !== undefined) {
		const id = p.wagerPlayerId ?? p.correctPlayerId;
		return id ? { playerId: id, amount: p.wager } : null;
	}
	return null;
}

const FINAL_SHOWN: Phase['kind'][] = [
	'finalCategory',
	'finalWagering',
	'finalAnswering',
	'finalReveal'
];

/** Who a final view is for: the host sees everything, a player also sees their own wager. */
type FinalViewer = { host: true } | { host?: false; playerId?: PlayerId };

function finalView(s: GameState, viewer: FinalViewer): FinalView | null {
	const f = s.final;
	if (!f || !s.options.final) return null;
	const host = viewer.host === true;
	const viewerId = viewer.host ? undefined : viewer.playerId;
	const p = s.phase;
	// Finished: only a game that really ran the final (finalOrder is set when answering ends).
	const played = p.kind === 'finished' && s.finalOrder.length > 0;
	if (!host && !FINAL_SHOWN.includes(p.kind) && !played) return null;
	const questionOut = p.kind === 'finalAnswering' || p.kind === 'finalReveal' || played;
	let reveal: FinalReveal | null = null;
	let judged = played;
	if (p.kind === 'finalReveal') {
		const id = s.finalOrder[p.index];
		judged = p.judged || p.index > 0;
		if (id !== undefined)
			reveal = {
				playerId: id,
				answer: s.finalAnswers[id] ?? '',
				correct: p.judged ? p.correct : null,
				wager: p.judged || id === viewerId || host ? (s.finalWagers[id] ?? 0) : null
			};
	}
	return {
		category: f.category,
		question: host || questionOut ? f.question : null,
		playerIds: p.kind === 'finalCategory' ? finalEligible(s) : [...s.finalPlayers],
		wageredIds: s.finalPlayers.filter((id) => id in s.finalWagers),
		answeredIds: s.finalPlayers.filter((id) => (s.finalAnswers[id] ?? '') !== ''),
		reveal,
		answer: host || judged ? f.answer : null
	};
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
		timing: { buzzMs: s.settings.buzzMs, answerMs: s.settings.answerMs },
		round: s.round,
		roundCount: s.options.rounds,
		controlId: s.controlId,
		wager: wagerView(s)
	};
}

export function tvView(s: GameState, now: number): TvView {
	return {
		role: 'tv',
		...common(s, now),
		board: boardView(s),
		sound: copySound(s.sound),
		cause: s.cause,
		clue: clueView(s, s.phase.kind === 'revealed'),
		final: finalView(s, {})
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
		sound: copySound(s.sound),
		cause: s.cause,
		clue: clueView(s, true, true),
		final: finalView(s, { host: true }),
		lockedOut: [...s.lockedOut],
		canUndo: s.undo.length > 0,
		settings: { ...s.settings },
		wagerCells: (s.wagerCells[s.round] ?? []).map((c) => ({ ...c })),
		finalWagers: { ...s.finalWagers },
		finalAnswers: { ...s.finalAnswers },
		finalOrder: [...s.finalOrder],
		wagerBounds: s.phase.kind === 'wager' ? wagerBounds(s, s.phase.playerId) : null,
		options: { ...s.options },
		available: availableOptions(s)
	};
}

export function playerView(s: GameState, playerId: PlayerId, now: number): PlayerView {
	const me = s.players.find((p) => p.id === playerId);
	if (!me) throw new Error(`Unknown player: ${playerId}`);
	const phase = s.phase;
	const answering = answeringId(phase);
	const penalty = s.penalizedUntil[playerId];
	const penalized = penalty !== undefined && penalty > now;

	const inFinal = s.finalPlayers.includes(playerId);
	let status: MyStatus = 'idle';
	if ((phase.kind === 'answering' || phase.kind === 'wagerAnswering') && answering === playerId)
		status = 'answering';
	else if (
		(phase.kind === 'reading' || phase.kind === 'open' || phase.kind === 'answering') &&
		s.lockedOut.includes(playerId)
	)
		status = 'lockedOut';
	else if ((phase.kind === 'reading' || phase.kind === 'open') && penalized) status = 'penalized';
	else if (phase.kind === 'wager' && answering === playerId) status = 'wagering';
	else if (answering !== null) status = 'otherAnswering';
	else if (phase.kind === 'finalWagering' && inFinal) status = 'wagering';
	else if (phase.kind === 'finalAnswering' && inFinal) status = 'answering';
	else if (phase.kind === 'reading') status = 'locked';
	else if (phase.kind === 'open') status = 'open';

	let prompt: Prompt = null;
	if (phase.kind === 'wager' && phase.playerId === playerId)
		prompt = { kind: 'wager', ...wagerBounds(s, playerId) };
	else if (phase.kind === 'finalWagering' && inFinal)
		prompt = {
			kind: 'finalWager',
			min: 0,
			max: Math.max(0, me.score),
			current: s.finalWagers[playerId] ?? null
		};
	else if (phase.kind === 'finalAnswering' && inFinal)
		prompt = {
			kind: 'finalAnswer',
			deadline: phase.deadline,
			current: s.finalAnswers[playerId] ?? ''
		};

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
		timing,
		round,
		roundCount,
		controlId,
		wager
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
		round,
		roundCount,
		controlId,
		wager,
		final: finalView(s, { playerId }),
		hasControl: isRoundPhase(s.phase.kind) && s.controlId === playerId,
		prompt,
		answeringName: answering ? (s.players.find((p) => p.id === answering)?.name ?? null) : null
	};
}

export type PlayerId = string;
export interface Player {
	id: PlayerId;
	name: string;
	score: number;
	connected: boolean;
}
export interface Clue {
	question: string;
	answer: string;
}
export interface Category {
	name: string;
	clues: Clue[];
} // exactly 5, easy → hard
export interface Board {
	categories: Category[];
	values: number[];
} // values.length === 5
export interface FinalClue {
	category: string;
	question: string;
	answer: string;
}
/** What a game is built from: one or two rounds and an optional final. */
export interface GameBoard {
	rounds: Board[];
	final: FinalClue | null;
} // rounds.length 1 | 2
export interface PlayOptions {
	rounds: 1 | 2;
	final: boolean;
}
export interface CellRef {
	category: number;
	row: number;
}
export type Phase =
	| { kind: 'lobby' }
	| { kind: 'board' }
	| { kind: 'reading'; cell: CellRef }
	| { kind: 'open'; cell: CellRef; deadline: number }
	| { kind: 'answering'; cell: CellRef; playerId: PlayerId; deadline: number }
	/** A wager tile (insatsruta) was picked; `playerId` sets the wager. */
	| { kind: 'wager'; cell: CellRef; playerId: PlayerId }
	/** No buzzing and no time limit; the host judges. */
	| { kind: 'wagerAnswering'; cell: CellRef; playerId: PlayerId; wager: number }
	| {
			kind: 'revealed';
			cell: CellRef;
			correctPlayerId: PlayerId | null;
			/** Set when the buzz window ran out (tick), for "Tiden ute". */
			timedOut?: boolean;
			/** Set when the clue came from a wager tile. */
			wager?: number;
			/** Who set that wager (a wrong answer leaves no correctPlayerId). */
			wagerPlayerId?: PlayerId;
	  }
	| { kind: 'intermission'; nextRound: number }
	| { kind: 'finalCategory' }
	| { kind: 'finalWagering' }
	| { kind: 'finalAnswering'; deadline: number }
	/** Reveals `finalOrder[index]`; the host judges, then advances. */
	| { kind: 'finalReveal'; index: number; judged: boolean; correct: boolean | null }
	| { kind: 'finished' };
export type SoundId =
	| 'boardFill'
	| 'select'
	| 'buzzOpen'
	| 'buzz'
	| 'correct'
	| 'wrong'
	| 'tick'
	| 'wager'
	| 'roundJingle'
	| 'winner';
export interface SoundSetting {
	on: boolean;
	/** Integer 0…VOLUME_MAX. */
	volume: number;
	/** Per cue: an integer 0…SOUND_VARIANTS - 1. */
	variants: Record<SoundId, number>;
	music: number;
}
export interface Settings {
	buzzMs: number;
	answerMs: number;
	earlyPenaltyMs: number;
	maxPlayers: number;
}
export interface UndoEntry {
	players: Player[];
	phase: Phase;
	lockedOut: PlayerId[];
	played: boolean[][];
	controlId: PlayerId | null;
	round: number;
	finalWagers: Record<PlayerId, number>;
	finalAnswers: Record<PlayerId, string>;
	finalOrder: PlayerId[];
	finalPlayers: PlayerId[];
}
export interface GameState {
	code: string;
	rounds: Board[];
	final: FinalClue | null;
	/** 0-based index into `rounds`. */
	round: number;
	options: PlayOptions;
	/** The player who picks the next clue. */
	controlId: PlayerId | null;
	/** Wager tile positions per round; host view only. */
	wagerCells: CellRef[][];
	finalWagers: Record<PlayerId, number>;
	finalAnswers: Record<PlayerId, string>;
	finalOrder: PlayerId[];
	/** Who may take part in the final: score > 0 when wagering opened. */
	finalPlayers: PlayerId[];
	/** The current round's grid. */
	played: boolean[][];
	players: Player[];
	phase: Phase;
	lockedOut: PlayerId[];
	penalizedUntil: Record<PlayerId, number>;
	settings: Settings;
	undo: UndoEntry[];
	version: number;
	sound: SoundSetting;
	/** The type of the last accepted action; null in a fresh game. */
	cause: Action['type'] | null;
}
export type Action =
	| { type: 'join'; playerId: PlayerId; name: string }
	| { type: 'remove'; playerId: PlayerId }
	| { type: 'setConnected'; playerId: PlayerId; connected: boolean }
	| { type: 'start'; options?: PlayOptions; rand?: number }
	| { type: 'setControl'; playerId: PlayerId }
	| { type: 'endRound' }
	| { type: 'nextRound'; rand?: number }
	| { type: 'select'; cell: CellRef }
	| { type: 'wager'; playerId: PlayerId; amount: number }
	| { type: 'openBuzzers' }
	| { type: 'buzz'; playerId: PlayerId }
	/** `expect`: the player the host is judging; rejected if someone else answers now. */
	| { type: 'judge'; correct: boolean; expect?: PlayerId }
	| { type: 'reveal' }
	| { type: 'backToBoard' }
	| { type: 'adjustScore'; playerId: PlayerId; delta: number }
	| { type: 'undo' }
	| { type: 'finalNext' }
	| { type: 'finalWager'; playerId: PlayerId; amount: number }
	| { type: 'finalAnswer'; playerId: PlayerId; text: string }
	| { type: 'tick' }
	| {
			type: 'setSound';
			on?: boolean;
			volume?: number;
			variants?: Partial<Record<SoundId, number>>;
			music?: number;
	  }
	| { type: 'end' };
export type ErrorCode =
	| 'invalidName'
	| 'nameTaken'
	| 'gameFull'
	| 'notEnoughPlayers'
	| 'wrongPhase'
	| 'cellPlayed'
	| 'invalidWager'
	| 'notEligible'
	| 'notYourTurn'
	| 'unknownPlayer'
	| 'tooEarly'
	| 'penalized'
	| 'lockedOut'
	| 'someoneAnswering'
	| 'tooLate'
	| 'answererChanged'
	| 'nothingToUndo'
	| 'unknownGame'
	| 'optionUnavailable'
	| 'invalidSecret'
	| 'notAllowed'
	| 'invalidCode'
	| 'timeout'
	| 'invalidImport'
	| 'invalidItem'
	| 'invalidSettings'
	| 'unknownBoard'
	| 'boardNotReady'
	| 'saveFailed'
	| 'aiNoKey'
	| 'aiBadKey'
	| 'aiNoCredit'
	| 'aiBusy'
	| 'aiOffline'
	| 'aiRefused'
	| 'aiFailed';
export interface ReduceResult {
	state: GameState;
	error?: ErrorCode;
}

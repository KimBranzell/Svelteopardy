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
	| {
			kind: 'revealed';
			cell: CellRef;
			correctPlayerId: PlayerId | null;
			/** Set when the buzz window ran out (tick), for "Tiden ute". */
			timedOut?: boolean;
	  }
	| { kind: 'finished' };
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
}
export interface GameState {
	code: string;
	board: Board;
	played: boolean[][];
	players: Player[];
	phase: Phase;
	lockedOut: PlayerId[];
	penalizedUntil: Record<PlayerId, number>;
	settings: Settings;
	undo: UndoEntry[];
	version: number;
}
export type Action =
	| { type: 'join'; playerId: PlayerId; name: string }
	| { type: 'remove'; playerId: PlayerId }
	| { type: 'setConnected'; playerId: PlayerId; connected: boolean }
	| { type: 'start' }
	| { type: 'select'; cell: CellRef }
	| { type: 'openBuzzers' }
	| { type: 'buzz'; playerId: PlayerId }
	/** `expect`: the player the host is judging; rejected if someone else answers now. */
	| { type: 'judge'; correct: boolean; expect?: PlayerId }
	| { type: 'reveal' }
	| { type: 'backToBoard' }
	| { type: 'adjustScore'; playerId: PlayerId; delta: number }
	| { type: 'undo' }
	| { type: 'tick' }
	| { type: 'end' };
export type ErrorCode =
	| 'invalidName'
	| 'nameTaken'
	| 'gameFull'
	| 'notEnoughPlayers'
	| 'wrongPhase'
	| 'cellPlayed'
	| 'unknownPlayer'
	| 'tooEarly'
	| 'penalized'
	| 'lockedOut'
	| 'someoneAnswering'
	| 'tooLate'
	| 'answererChanged'
	| 'nothingToUndo'
	| 'unknownGame'
	| 'invalidSecret'
	| 'notAllowed'
	| 'invalidCode'
	| 'timeout'
	| 'invalidImport'
	| 'invalidItem'
	| 'invalidSettings'
	| 'unknownBoard'
	| 'boardNotReady'
	| 'saveFailed';
export interface ReduceResult {
	state: GameState;
	error?: ErrorCode;
}

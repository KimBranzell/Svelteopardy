export interface BankClue {
	question: string;
	answer: string;
}
export interface BankCategory {
	id: string;
	name: string;
	clues: BankClue[]; // always length 5
	createdAt: number;
	updatedAt: number;
	lastPlayedAt: number | null;
}
export interface BankFinal {
	id: string;
	category: string;
	question: string;
	answer: string;
	createdAt: number;
	updatedAt: number;
	lastPlayedAt: number | null;
}
export interface SavedBoard {
	id: string;
	name: string;
	round1: (string | null)[]; // 3–6 slots, null = empty
	round2: (string | null)[] | null; // null = no round 2, else same length as round1
	finalId: string | null;
	createdAt: number;
	updatedAt: number;
}
export interface Bank {
	version: 1;
	categories: BankCategory[];
	finals: BankFinal[];
	boards: SavedBoard[];
}
export type BoardIssue =
	| { kind: 'emptySlot'; round: 1 | 2; slot: number }
	| { kind: 'missing'; round: 1 | 2; slot: number } // id not in bank
	| { kind: 'incomplete'; round: 1 | 2; slot: number; categoryId: string; rows: number[] } // rows with empty/too-long fields, or name problem → rows []
	| { kind: 'duplicate'; categoryId: string }
	| { kind: 'finalMissing' }
	| { kind: 'finalIncomplete' }
	| { kind: 'name' };
export interface ImportSummary {
	added: number;
	updated: number;
	unchanged: number;
	skipped: number;
}
export interface BankLoadNote {
	kind: 'fromBackup' | 'resetCorrupt' | 'droppedItems';
	count?: number;
	movedTo?: string;
}

import type { BankCategory, BankClue } from '../bank/types.ts';

export interface Suggestion {
	clue: BankClue;
	use: boolean;
}

/** Merges the picked rows into the category as it is now; sets the name if it is empty. */
export function applyClues(current: BankCategory, name: string, picks: Suggestion[]): BankCategory {
	const clues = current.clues.map((c, i) => {
		const pick = picks[i];
		return pick?.use ? { question: pick.clue.question, answer: pick.clue.answer } : c;
	});
	return {
		...current,
		name: current.name.trim().length === 0 ? name.trim() : current.name,
		clues
	};
}

/** Rows with nothing written start ticked; rows with text start unticked. */
export function initialPicks(current: BankCategory, clues: BankClue[]): Suggestion[] {
	return clues.map((clue, i) => {
		const existing = current.clues[i];
		const empty = !existing || (!existing.question.trim() && !existing.answer.trim());
		return { clue, use: empty };
	});
}

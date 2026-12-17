import type { BankCategory, BankClue, BankFinal } from '../bank/types.ts';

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

export type FinalSuggestion = Pick<BankFinal, 'category' | 'question' | 'answer'>;

/** The final as it is now, with the suggestion's three fields written over it. */
export function applyFinal(current: BankFinal, s: FinalSuggestion): BankFinal {
	return { ...current, category: s.category, question: s.question, answer: s.answer };
}

/** Whether anything is written in the final, so applying would replace it. */
export function finalHasText(f: FinalSuggestion): boolean {
	return [f.category, f.question, f.answer].some((v) => v.trim() !== '');
}

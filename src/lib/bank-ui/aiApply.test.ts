import { describe, expect, it } from 'vitest';
import type { BankCategory, BankFinal } from '../bank/types.ts';
import { applyClues, applyFinal, finalHasText, initialPicks, type Suggestion } from './aiApply.ts';

const clue = (n: number) => ({ question: `q${n}`, answer: `a${n}` });
const empty = { question: '', answer: '' };

function cat(name: string, clues = [0, 1, 2, 3, 4].map(clue)): BankCategory {
	return { id: 'c1', name, clues, createdAt: 1, updatedAt: 1, lastPlayedAt: null };
}
const picks = (use: boolean[]): Suggestion[] =>
	use.map((u, i) => ({ clue: { question: `new q${i}`, answer: `new a${i}` }, use: u }));

describe('aiApply', () => {
	it('applyClues uses only picked rows', () => {
		const out = applyClues(cat('Film'), 'Film', picks([true, false, false, true, false]));
		expect(out.clues[0]).toEqual({ question: 'new q0', answer: 'new a0' });
		expect(out.clues[3]).toEqual({ question: 'new q3', answer: 'new a3' });
		expect(out.clues[1]).toEqual(clue(1));
		expect(out.clues[2]).toEqual(clue(2));
		expect(out.clues[4]).toEqual(clue(4));
	});

	it('applyClues merges into the current category', () => {
		const current = cat('Film', [
			clue(0),
			{ question: 'edited', answer: 'later' },
			...[2, 3, 4].map(clue)
		]);
		const out = applyClues(current, 'Film', picks([true, false, false, false, false]));
		expect(out.clues[1]).toEqual({ question: 'edited', answer: 'later' });
		expect(out.id).toBe('c1');
	});

	it('applyClues fills an empty name only', () => {
		const p = picks([false, false, false, false, false]);
		expect(applyClues(cat('  '), '  Djur ', p).name).toBe('Djur');
		expect(applyClues(cat('Film'), 'Djur', p).name).toBe('Film');
	});

	it('initialPicks pre-ticks empty rows', () => {
		const current = cat('X', [empty, clue(1), empty, { question: 'q', answer: '' }, empty]);
		const out = initialPicks(current, [0, 1, 2, 3, 4].map(clue));
		expect(out.map((p) => p.use)).toEqual([true, false, true, false, true]);
	});

	const fin = (category: string, question: string, answer: string): BankFinal => ({
		id: 'f1',
		category,
		question,
		answer,
		createdAt: 1,
		updatedAt: 1,
		lastPlayedAt: null
	});

	it('applyFinal writes the three fields onto the current final', () => {
		const s = { category: 'Rymden', question: 'Vilken planet?', answer: 'Mars' };
		const out = applyFinal(fin('Gammal', 'q', 'a'), { ...s, id: 'evil' } as typeof s);
		expect(out).toEqual({ ...fin('Rymden', 'Vilken planet?', 'Mars') });
	});

	it('finalHasText is true when any field has text', () => {
		expect(finalHasText(fin('', ' ', ''))).toBe(false);
		expect(finalHasText(fin('Rymden', '', ''))).toBe(true);
		expect(finalHasText(fin('', 'q', ''))).toBe(true);
		expect(finalHasText(fin('', '', 'a'))).toBe(true);
	});
});

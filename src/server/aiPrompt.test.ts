import { describe, expect, it } from 'vitest';
import { ANSWER_MAX, NAME_MAX, QUESTION_MAX } from '../lib/bank/limits.ts';
import { categoryPrompt, cluePrompt, finalPrompt, parseClues, parseFinal } from './aiPrompt.ts';

const five = (extra: object = {}) =>
	JSON.stringify({
		clues: [0, 1, 2, 3, 4].map((i) => ({
			question: ` Fråga ${i} `,
			answer: ` Svar ${i} `,
			...extra
		}))
	});

describe('prompts', () => {
	it('category prompt names the category and tone', () => {
		const r = { name: 'Rymden', tone: 'för barn', difficulty: 'mixed' as const };
		expect(categoryPrompt(r).user).toBe('Kategori: Rymden\nÖnskemål: för barn');
		expect(categoryPrompt({ ...r, tone: '' }).user).toBe('Kategori: Rymden');
	});

	it('difficulty adds a line only when not mixed', () => {
		const r = { name: 'X', tone: '' };
		expect(categoryPrompt({ ...r, difficulty: 'easy' }).system).toContain('lättare än vanligt');
		expect(categoryPrompt({ ...r, difficulty: 'hard' }).system).toContain('svårare än vanligt');
		const m = categoryPrompt({ ...r, difficulty: 'mixed' }).system;
		expect(m).not.toContain('lättare än vanligt');
		expect(m).not.toContain('svårare än vanligt');
	});

	it('clue prompt lists the other clues and the row', () => {
		const clues = [
			{ question: 'Q1', answer: 'A1' },
			{ question: '', answer: '' },
			{ question: '', answer: '' },
			{ question: 'Q4', answer: 'A4' },
			{ question: '', answer: '' }
		];
		const u = cluePrompt({ name: 'X', tone: '', difficulty: 'mixed', clues, row: 2 }).user;
		expect(u).toContain('1. (100 poäng) Q1 – A1');
		expect(u).toContain('4. (400 poäng) Q4 – A4');
		expect(u).not.toContain('2. (200');
		expect(u.endsWith('(nivå 3 av 5) som ersätter fråga 3. Den ska inte likna de andra.')).toBe(
			true
		);
	});

	it('final prompt without topic lets Claude choose', () => {
		expect(finalPrompt({ topic: '', tone: '' }).user).toBe(
			'Välj ett ämne som passar en blandad festpublik.'
		);
	});
});

describe('parseClues', () => {
	it('accepts five trimmed clues', () => {
		const c = parseClues(five(), 5);
		expect(c).toHaveLength(5);
		expect(c?.[0]).toEqual({ question: 'Fråga 0', answer: 'Svar 0' });
	});

	it('rejects bad input', () => {
		const withItem = (item: unknown) =>
			JSON.stringify({ clues: [item, ...JSON.parse(five()).clues.slice(1)] });
		expect(parseClues('nope', 5)).toBeNull();
		expect(parseClues(JSON.stringify({ clues: JSON.parse(five()).clues.slice(1) }), 5)).toBeNull();
		expect(parseClues(withItem({ question: 'q', answer: ' ' }), 5)).toBeNull();
		expect(
			parseClues(withItem({ question: 'q'.repeat(QUESTION_MAX + 1), answer: 'a' }), 5)
		).toBeNull();
		expect(
			parseClues(withItem({ question: 'q', answer: 'a'.repeat(ANSWER_MAX + 1) }), 5)
		).toBeNull();
		expect(parseClues(withItem({ question: 1, answer: 'a' }), 5)).toBeNull();
	});
});

describe('parseFinal', () => {
	it('accepts and rejects', () => {
		expect(parseFinal(JSON.stringify({ category: ' K ', question: ' Q ', answer: ' A ' }))).toEqual(
			{
				category: 'K',
				question: 'Q',
				answer: 'A'
			}
		);
		expect(
			parseFinal(JSON.stringify({ category: 'k'.repeat(NAME_MAX + 1), question: 'Q', answer: 'A' }))
		).toBeNull();
		expect(parseFinal(JSON.stringify({ category: 'K', question: 'Q' }))).toBeNull();
	});
});

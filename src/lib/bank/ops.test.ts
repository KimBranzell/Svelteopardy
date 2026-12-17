import { describe, expect, test } from 'vitest';
import { ROUND1_VALUES, ROUND2_VALUES } from '../game/constants.ts';
import {
	boardIssues,
	deleteCategory,
	deleteFinal,
	duplicateCategory,
	fillRest,
	isPlayableCategory,
	isPlayableFinal,
	isStartable,
	markPlayed,
	mergeImport,
	sanitizeBank,
	sanitizeCategory,
	searchCategories,
	searchFinals,
	readyClues,
	seedBank,
	startOptions,
	toGameBoard,
	usage
} from './ops.ts';
import type { Bank, BankCategory, BankFinal, SavedBoard } from './types.ts';

const clues = (q = 'Fråga?', a = 'Svar') =>
	Array.from({ length: 5 }, () => ({ question: q, answer: a }));
const cat = (id: string, o: Partial<BankCategory> = {}): BankCategory => ({
	id,
	name: `Kat ${id}`,
	clues: clues(),
	createdAt: 1,
	updatedAt: 1,
	lastPlayedAt: null,
	...o
});
const fin = (id: string, o: Partial<BankFinal> = {}): BankFinal => ({
	id,
	category: 'Final',
	question: 'F?',
	answer: 'S',
	createdAt: 1,
	updatedAt: 1,
	lastPlayedAt: null,
	...o
});
const board = (o: Partial<SavedBoard> = {}): SavedBoard => ({
	id: 'b1',
	name: 'Bräde',
	round1: ['a', 'b', 'c'],
	round2: null,
	finalId: null,
	createdAt: 1,
	updatedAt: 1,
	...o
});
const bankOf = (o: Partial<Bank> = {}): Bank => ({
	version: 1,
	categories: [cat('a'), cat('b'), cat('c')],
	finals: [fin('f')],
	boards: [board()],
	...o
});

describe('sanitize', () => {
	test('sanitizeBank rejects non-banks', () => {
		for (const raw of [
			{},
			[],
			{ version: 2, categories: [], finals: [], boards: [] },
			[{ code: 'ABCD' }],
			'x',
			null
		]) {
			expect(sanitizeBank(raw)).toBeNull();
		}
		expect(sanitizeBank({ version: 1, categories: [], finals: [] })).toBeNull();
	});

	test('sanitizeBank drops malformed items and counts them', () => {
		const long = cat('long', { clues: clues('x'.repeat(400)) });
		const short = { ...cat('short'), clues: clues().slice(0, 4) };
		const r = sanitizeBank({
			version: 1,
			categories: [long, short, cat('ok')],
			finals: [fin('f'), { id: 'bad' }],
			boards: [board(), { nope: true }]
		})!;
		expect(r.dropped).toBe(3);
		expect(r.bank.categories.map((c) => c.id)).toEqual(['short', 'ok']);
		expect(r.bank.categories[0]!.clues).toHaveLength(5);
		expect(r.bank.categories[0]!.clues[4]).toEqual({ question: '', answer: '' });
		expect(r.bank.finals).toHaveLength(1);
		expect(r.bank.boards).toHaveLength(1);
	});

	test('duplicate ids are deduped and counted', () => {
		const r = sanitizeBank({
			version: 1,
			categories: [cat('a'), cat('a', { name: 'Annan' })],
			finals: [],
			boards: []
		})!;
		expect(r.dropped).toBe(1);
		expect(r.bank.categories.map((c) => c.name)).toEqual(['Kat a']);
	});

	test('board slot bounds, round 2 length and slot-id trimming', () => {
		const mk = (o: Partial<SavedBoard>) =>
			sanitizeBank({ version: 1, categories: [], finals: [], boards: [board(o)] })!;
		expect(mk({ round1: ['a', 'b'] }).dropped).toBe(1);
		expect(mk({ round1: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).dropped).toBe(1);
		expect(mk({ round1: ['a', 'b', 'c', 'd', 'e', 'f'] }).dropped).toBe(0);
		expect(mk({ round2: ['a', 'b'] }).dropped).toBe(1);
		expect(mk({ round1: [' a ', 'b', 'c'] }).bank.boards[0]!.round1).toEqual(['a', 'b', 'c']);
	});

	test('sanitizeCategory trims and cuts to 5 clues', () => {
		const c = sanitizeCategory({ ...cat('a'), name: '  Namn ', clues: [...clues(), ...clues()] })!;
		expect(c.name).toBe('Namn');
		expect(c.clues).toHaveLength(5);
		expect(sanitizeCategory('x')).toBeNull();
		expect(sanitizeCategory({ ...cat('a'), id: '' })).toBeNull();
	});
});

describe('playable', () => {
	test('playable requires name and all 5 clues within limits', () => {
		expect(isPlayableCategory(cat('a'))).toBe(true);
		expect(isPlayableCategory(cat('a', { name: '   ' }))).toBe(false);
		expect(isPlayableCategory(cat('a', { clues: clues('  ') }))).toBe(false);
		expect(isPlayableCategory(cat('a', { clues: clues('x'.repeat(300)) }))).toBe(true);
		expect(isPlayableCategory(cat('a', { clues: clues('x'.repeat(301)) }))).toBe(false);
		expect(isPlayableCategory(cat('a', { clues: clues('q', 'x'.repeat(121)) }))).toBe(false);
		expect(isPlayableCategory(cat('a', { name: 'x'.repeat(41) }))).toBe(false);
		expect(isPlayableCategory(cat('a', { clues: clues().slice(0, 4) }))).toBe(false);
	});

	test('final playable', () => {
		expect(isPlayableFinal(fin('f'))).toBe(true);
		expect(isPlayableFinal(fin('f', { answer: ' ' }))).toBe(false);
		expect(isPlayableFinal(fin('f', { category: 'x'.repeat(41) }))).toBe(false);
	});
});

describe('search', () => {
	test('search is case-insensitive in Swedish and matches clues', () => {
		const cats = [
			cat('1', { name: 'Östen', updatedAt: 1 }),
			cat('2', { name: 'Sverige', updatedAt: 5, clues: clues('Sveriges största sjö.', 'Vänern') }),
			cat('3', { name: 'Osten', updatedAt: 3 })
		];
		expect(searchCategories(cats, 'ÖSTEN').map((c) => c.id)).toEqual(['1']);
		expect(searchCategories(cats, 'vänern').map((c) => c.id)).toEqual(['2']);
		expect(searchCategories(cats, 'VÄNERN').map((c) => c.id)).toEqual(['2']);
		expect(searchCategories(cats, 'största').map((c) => c.id)).toEqual(['2']);
		expect(searchCategories(cats, '  ').map((c) => c.id)).toEqual(['2', '3', '1']);
	});
});

describe('edit operations', () => {
	test('deleteCategory nulls board slots; usage counts boards', () => {
		const b = bankOf({
			boards: [board(), board({ id: 'b2', round1: ['c', 'b', 'a'], round2: ['a', 'b', 'c'] })]
		});
		expect(usage(b, 'a')).toBe(2);
		expect(usage(b, 'zzz')).toBe(0);
		const after = deleteCategory(b, 'a');
		expect(after.categories.map((c) => c.id)).toEqual(['b', 'c']);
		expect(after.boards[0]!.round1).toEqual([null, 'b', 'c']);
		expect(after.boards[1]!.round1).toEqual(['c', 'b', null]);
		expect(after.boards[1]!.round2).toEqual([null, 'b', 'c']);
		expect(b.boards[0]!.round1).toEqual(['a', 'b', 'c']);
		expect(isStartable(after, after.boards[0]!)).toBe(false);
	});

	test('deleteFinal nulls finalId references and usage counts them', () => {
		const b = bankOf({ boards: [board({ finalId: 'f' })] });
		expect(usage(b, 'f')).toBe(1);
		const after = deleteFinal(b, 'f');
		expect(after.finals).toEqual([]);
		expect(after.boards[0]!.finalId).toBeNull();
	});

	test('duplicateCategory copies with suffix cut to 40', () => {
		const b = bankOf({ categories: [cat('a', { name: 'x'.repeat(40), lastPlayedAt: 9 })] });
		const d = duplicateCategory(b, 'a', 'new', 100);
		const copy = d.categories.find((c) => c.id === 'new')!;
		expect(copy.name).toHaveLength(40);
		expect(copy.lastPlayedAt).toBeNull();
		expect(copy.createdAt).toBe(100);
		expect(copy.updatedAt).toBe(100);
		const short = duplicateCategory(bankOf(), 'a', 'n2', 100).categories.find(
			(c) => c.id === 'n2'
		)!;
		expect(short.name).toBe('Kat a (kopia)');
		copy.clues[0]!.question = 'changed';
		expect(b.categories[0]!.clues[0]!.question).toBe('Fråga?');
		expect(duplicateCategory(b, 'missing', 'z', 1)).toBe(b);
	});

	test('markPlayed sets lastPlayedAt only for given ids', () => {
		const b = markPlayed(bankOf(), { categories: ['a', 'c'] }, 500);
		expect(b.categories.map((c) => c.lastPlayedAt)).toEqual([500, null, 500]);
	});
});

describe('boards', () => {
	test('boardIssues lists empty, missing, incomplete rows, duplicates', () => {
		const bad = cat('bad', {
			clues: clues().map((c, i) => (i === 1 || i === 3 ? { ...c, answer: '' } : c))
		});
		const b = bankOf({ categories: [cat('a'), bad], finals: [fin('f', { question: '' })] });
		const issues = boardIssues(
			b,
			board({
				name: ' ',
				round1: ['a', null, 'ghost', 'bad', 'a'],
				round2: ['bad', 'a', null, 'a', 'a'],
				finalId: 'f'
			})
		);
		expect(issues).toContainEqual({ kind: 'name' });
		expect(issues).toContainEqual({ kind: 'emptySlot', round: 1, slot: 1 });
		expect(issues).toContainEqual({ kind: 'missing', round: 1, slot: 2 });
		expect(issues).toContainEqual({
			kind: 'incomplete',
			round: 1,
			slot: 3,
			categoryId: 'bad',
			rows: [1, 3]
		});
		expect(issues).toContainEqual({
			kind: 'incomplete',
			round: 2,
			slot: 0,
			categoryId: 'bad',
			rows: [1, 3]
		});
		expect(issues).toContainEqual({ kind: 'emptySlot', round: 2, slot: 2 });
		expect(issues).toContainEqual({ kind: 'duplicate', categoryId: 'a' });
		expect(issues.filter((i) => i.kind === 'duplicate' && i.categoryId === 'a')).toHaveLength(1);
		expect(issues).toContainEqual({ kind: 'finalIncomplete' });
		expect(boardIssues(b, board({ finalId: 'nope' }))).toContainEqual({ kind: 'finalMissing' });
	});

	test('category with name problem is incomplete with no rows', () => {
		const b = bankOf({ categories: [cat('a', { name: '' }), cat('b'), cat('c')] });
		expect(boardIssues(b, board())).toEqual([
			{ kind: 'incomplete', round: 1, slot: 0, categoryId: 'a', rows: [] }
		]);
	});

	test('same category in round 1 and round 2 warns but stays startable', () => {
		const b = bankOf();
		const dup = board({ round2: ['a', 'b', 'c'] });
		expect(isStartable(b, dup)).toBe(true);
		expect(boardIssues(b, dup)).toContainEqual({ kind: 'duplicate', categoryId: 'a' });
	});

	test('isStartable ignores round 2 and final problems', () => {
		const b = bankOf();
		expect(isStartable(b, board())).toBe(true);
		expect(isStartable(b, board({ round2: [null, null, null], finalId: 'ghost' }))).toBe(true);
		expect(isStartable(b, board({ name: '' }))).toBe(false);
		expect(isStartable(b, board({ round1: ['a', 'a', 'b'] }))).toBe(false);
		expect(isStartable(b, board({ round1: ['a', 'b'] }))).toBe(false);
	});

	test('fillRest picks never-played first, then oldest, skips categories already on board', () => {
		const b = bankOf({
			categories: [
				cat('on'),
				cat('recent', { lastPlayedAt: 900 }),
				cat('old', { lastPlayedAt: 100 }),
				cat('new2', { createdAt: 20 }),
				cat('new1', { createdAt: 10 }),
				cat('draft', { name: '' })
			]
		});
		const filled = fillRest(
			b,
			board({
				round1: ['on', null, null, null, null, null],
				round2: [null, null, null, null, null, null]
			})
		);
		expect(filled.round1).toEqual(['on', 'new1', 'new2', 'old', 'recent', null]);
		expect(filled.round2).toEqual([null, null, null, null, null, null]);
		expect(filled.round1).not.toBe(b.boards[0]!.round1);
	});

	test('fillRest continues into round 2', () => {
		const b = bankOf({
			categories: ['a', 'b', 'c', 'd', 'e'].map((id, i) => cat(id, { createdAt: i }))
		});
		const filled = fillRest(b, board({ round1: ['a', null, null], round2: [null, null, null] }));
		expect(filled.round1).toEqual(['a', 'b', 'c']);
		expect(filled.round2).toEqual(['d', 'e', null]);
	});

	test('toGameBoard snapshots round 1 with ROUND1_VALUES', () => {
		const b = bankOf({ categories: [cat('a', { name: ' A ' }), cat('b'), cat('c')] });
		const g = toGameBoard(b, board());
		expect(g.rounds).toHaveLength(1);
		expect(g.final).toBeNull();
		expect(g.rounds[0]!.values).toEqual(ROUND1_VALUES);
		expect(g.rounds[0]!.categories.map((c) => c.name)).toEqual(['A', 'Kat b', 'Kat c']);
		g.rounds[0]!.categories[0]!.clues[0]!.question = 'changed';
		expect(b.categories[0]!.clues[0]!.question).toBe('Fråga?');
		expect(() => toGameBoard(b, board({ round1: ['a', null, 'c'] }))).toThrow();
	});

	describe('rounds and final', () => {
		const six = () =>
			bankOf({
				categories: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => cat(id)),
				finals: [fin('f1', { category: ' Slut ', question: ' Q ', answer: ' A ' })]
			});
		const full = (o: Partial<SavedBoard> = {}) =>
			board({ round2: ['d', 'e', 'f'], finalId: 'f1', ...o });

		test('startOptions: round 2 and final each need to be complete', () => {
			const b = six();
			expect(startOptions(b, board())).toEqual({ rounds2: false, final: false });
			expect(startOptions(b, full())).toEqual({ rounds2: true, final: true });
			expect(startOptions(b, full({ round2: ['d', 'e', null] }))).toMatchObject({ rounds2: false });
			expect(startOptions(b, full({ round2: ['d', 'e', 'ghost'] }))).toMatchObject({
				rounds2: false
			});
			expect(startOptions(b, full({ round2: ['d', 'e', 'd'] }))).toMatchObject({ rounds2: false });
			// a category shared with round 1 is not allowed in round 2
			expect(startOptions(b, full({ round2: ['a', 'e', 'f'] }))).toMatchObject({ rounds2: false });
			expect(startOptions(b, full({ finalId: 'ghost' }))).toMatchObject({ final: false });
			const bad = { ...b, finals: [fin('f1', { question: '' })] };
			expect(startOptions(bad, full())).toMatchObject({ final: false });
			const half = {
				...b,
				categories: b.categories.map((c) => (c.id === 'e' ? cat('e', { name: '' }) : c))
			};
			expect(startOptions(half, full())).toEqual({ rounds2: false, final: true });
		});

		test('toGameBoard includes round 2 and the final only when available', () => {
			const b = six();
			const g = toGameBoard(b, full());
			expect(g.rounds).toHaveLength(2);
			expect(g.rounds[1]!.values).toEqual(ROUND2_VALUES);
			expect(g.rounds[1]!.categories.map((c) => c.name)).toEqual(['Kat d', 'Kat e', 'Kat f']);
			expect(g.final).toEqual({ category: 'Slut', question: 'Q', answer: 'A' });
			const g2 = toGameBoard(b, full({ round2: ['d', 'e', null] }));
			expect(g2.rounds).toHaveLength(1);
			expect(g2.final).not.toBeNull();
			expect(toGameBoard(b, full({ finalId: 'ghost' })).final).toBeNull();
		});

		test('markPlayed also stamps finals', () => {
			const b = markPlayed(six(), { categories: ['a'], finals: ['f1'] }, 900);
			expect(b.categories.find((c) => c.id === 'a')!.lastPlayedAt).toBe(900);
			expect(b.categories.find((c) => c.id === 'b')!.lastPlayedAt).toBeNull();
			expect(b.finals[0]!.lastPlayedAt).toBe(900);
			expect(markPlayed(six(), {}, 1)).toEqual(six());
		});
	});
});

describe('import and seed', () => {
	test('mergeImport: new ids added, newer wins, identical unchanged, invalid skipped', () => {
		const current = bankOf({
			categories: [
				cat('a'),
				cat('b', { updatedAt: 10, name: 'Lokal' }),
				cat('c', { updatedAt: 5 })
			],
			finals: [],
			boards: []
		});
		const bad = { ...cat('bad'), clues: clues('x'.repeat(400)) };
		const incoming = {
			version: 1,
			categories: [
				cat('a'),
				cat('b', { updatedAt: 3, name: 'Äldre' }),
				cat('c', { updatedAt: 9, name: 'Nyare' }),
				cat('d'),
				bad
			],
			finals: [fin('f')],
			boards: [board()]
		} as Bank;
		const { bank, summary } = mergeImport(current, incoming, 1000, () => 'x');
		expect(summary).toEqual({ added: 3, updated: 1, unchanged: 2, skipped: 1 });
		expect(bank.categories.map((c) => [c.id, c.name])).toEqual([
			['a', 'Kat a'],
			['b', 'Lokal'],
			['c', 'Nyare'],
			['d', 'Kat d']
		]);
		expect(bank.finals).toHaveLength(1);
		expect(bank.boards).toHaveLength(1);
		expect(current.categories).toHaveLength(3);
	});

	test('equal updatedAt but different content: existing wins, unchanged, no aliasing', () => {
		const current = bankOf({ categories: [cat('a', { name: 'Lokal' })], finals: [], boards: [] });
		const incoming = bankOf({
			categories: [cat('a', { name: 'Annan' }), cat('n')],
			finals: [],
			boards: []
		});
		const { bank, summary } = mergeImport(current, incoming, 1, () => 'x');
		expect(summary).toMatchObject({ added: 1, updated: 0, unchanged: 1 });
		expect(bank.categories[0]!.name).toBe('Lokal');
		expect(bank.categories[1]).not.toBe(incoming.categories[1]);
	});

	test('seedBank gives a startable Exempelbräde', () => {
		let n = 0;
		const b = seedBank(42, () => `id${++n}`);
		expect(b.version).toBe(1);
		expect(b.categories).toHaveLength(5);
		expect(b.finals).toHaveLength(1);
		expect(b.boards).toHaveLength(1);
		expect(b.boards[0]!.name).toBe('Exempelbräde');
		expect(b.categories.every(isPlayableCategory)).toBe(true);
		expect(isPlayableFinal(b.finals[0]!)).toBe(true);
		expect(isStartable(b, b.boards[0]!)).toBe(true);
		expect(boardIssues(b, b.boards[0]!)).toEqual([]);
		expect(new Set(b.categories.map((c) => c.id)).size).toBe(5);
		expect(sanitizeBank(b)).toEqual({ bank: b, dropped: 0 });
	});
});

describe('searchFinals and readyClues', () => {
	const fin = (id: string, o: Partial<BankFinal> = {}): BankFinal => ({
		id,
		category: 'Geografi',
		question: 'Vilken är Sveriges största sjö?',
		answer: 'Vänern',
		createdAt: 0,
		updatedAt: 0,
		lastPlayedAt: null,
		...o
	});
	test('matches category, question and answer, case-insensitively', () => {
		const list = [fin('a'), fin('b', { category: 'Film', question: 'Q', answer: 'Å' })];
		expect(searchFinals(list, 'VÄNERN').map((f) => f.id)).toEqual(['a']);
		expect(searchFinals(list, 'film').map((f) => f.id)).toEqual(['b']);
		expect(searchFinals(list, 'å').map((f) => f.id)).toEqual(['b']);
		expect(searchFinals(list, '  ')).toHaveLength(2);
	});
	test('readyClues counts complete rows', () => {
		const c = cat('x');
		expect(readyClues(c)).toBe(5);
		expect(
			readyClues({ ...c, clues: c.clues.map((k, i) => (i < 2 ? { ...k, answer: '' } : k)) })
		).toBe(3);
	});
});

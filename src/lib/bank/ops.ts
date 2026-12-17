import { ROUND1_VALUES, ROUND2_VALUES } from '../game/constants.ts';
import { sampleBoard } from '../game/sampleBoard.ts';
import type { Board, GameBoard } from '../game/types.ts';
import { bank as bankText } from '../strings.ts';
import {
	ANSWER_MAX,
	CLUES_PER_CATEGORY,
	MAX_SLOTS,
	MIN_SLOTS,
	NAME_MAX,
	QUESTION_MAX
} from './limits.ts';
import type {
	Bank,
	BankCategory,
	BankClue,
	BankFinal,
	BoardIssue,
	ImportSummary,
	SavedBoard
} from './types.ts';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v.trim() : null);
const time = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const playedAt = (v: unknown): number | null =>
	typeof v === 'number' && Number.isFinite(v) ? v : null;
const within = (s: string, max: number) => s.length >= 1 && s.length <= max;
const trimmed = (s: string) => s.trim();

// --- sanitising -----------------------------------------------------------

export function sanitizeCategory(raw: unknown): BankCategory | null {
	if (!isRec(raw)) return null;
	const id = str(raw.id);
	const name = str(raw.name);
	if (!id || name === null || name.length > NAME_MAX || !Array.isArray(raw.clues)) return null;
	const clues: BankClue[] = [];
	for (const c of raw.clues.slice(0, CLUES_PER_CATEGORY)) {
		const question = isRec(c) ? str(c.question) : '';
		const answer = isRec(c) ? str(c.answer) : '';
		if (question === null || answer === null) return null;
		if (question.length > QUESTION_MAX || answer.length > ANSWER_MAX) return null;
		clues.push({ question, answer });
	}
	while (clues.length < CLUES_PER_CATEGORY) clues.push({ question: '', answer: '' });
	return {
		id,
		name,
		clues,
		createdAt: time(raw.createdAt),
		updatedAt: time(raw.updatedAt),
		lastPlayedAt: playedAt(raw.lastPlayedAt)
	};
}

export function sanitizeFinal(raw: unknown): BankFinal | null {
	if (!isRec(raw)) return null;
	const id = str(raw.id);
	const category = str(raw.category);
	const question = str(raw.question);
	const answer = str(raw.answer);
	if (!id || category === null || question === null || answer === null) return null;
	if (category.length > NAME_MAX || question.length > QUESTION_MAX || answer.length > ANSWER_MAX)
		return null;
	return {
		id,
		category,
		question,
		answer,
		createdAt: time(raw.createdAt),
		updatedAt: time(raw.updatedAt),
		lastPlayedAt: playedAt(raw.lastPlayedAt)
	};
}

function sanitizeSlots(raw: unknown): (string | null)[] | null {
	if (!Array.isArray(raw)) return null;
	const out: (string | null)[] = [];
	for (const s of raw) {
		if (s === null) out.push(null);
		else if (typeof s === 'string' && s.trim()) out.push(s.trim());
		else return null;
	}
	return out;
}

export function sanitizeBoard(raw: unknown): SavedBoard | null {
	if (!isRec(raw)) return null;
	const id = str(raw.id);
	const name = str(raw.name);
	if (!id || name === null || name.length > NAME_MAX) return null;
	const round1 = sanitizeSlots(raw.round1);
	if (!round1 || round1.length < MIN_SLOTS || round1.length > MAX_SLOTS) return null;
	let round2: (string | null)[] | null = null;
	if (raw.round2 !== null && raw.round2 !== undefined) {
		round2 = sanitizeSlots(raw.round2);
		if (!round2 || round2.length !== round1.length) return null;
	}
	const finalId = typeof raw.finalId === 'string' && raw.finalId ? raw.finalId : null;
	return {
		id,
		name,
		round1,
		round2,
		finalId,
		createdAt: time(raw.createdAt),
		updatedAt: time(raw.updatedAt)
	};
}

function sanitizeList<T extends { id: string }>(
	raw: unknown[],
	one: (item: unknown) => T | null
): { items: T[]; dropped: number } {
	const items: T[] = [];
	const seen = new Set<string>();
	let dropped = 0;
	for (const r of raw) {
		const item = one(r);
		if (!item || seen.has(item.id)) {
			dropped++;
			continue;
		}
		seen.add(item.id);
		items.push(item);
	}
	return { items, dropped };
}

export function sanitizeBank(raw: unknown): { bank: Bank; dropped: number } | null {
	if (
		!isRec(raw) ||
		raw.version !== 1 ||
		!Array.isArray(raw.categories) ||
		!Array.isArray(raw.finals) ||
		!Array.isArray(raw.boards)
	)
		return null;
	const categories = sanitizeList(raw.categories, sanitizeCategory);
	const finals = sanitizeList(raw.finals, sanitizeFinal);
	const boards = sanitizeList(raw.boards, sanitizeBoard);
	return {
		bank: { version: 1, categories: categories.items, finals: finals.items, boards: boards.items },
		dropped: categories.dropped + finals.dropped + boards.dropped
	};
}

// --- playability ----------------------------------------------------------

export function badRows(c: BankCategory): number[] {
	const rows: number[] = [];
	for (let i = 0; i < CLUES_PER_CATEGORY; i++) {
		const clue = c.clues[i];
		if (
			!clue ||
			!within(trimmed(clue.question), QUESTION_MAX) ||
			!within(trimmed(clue.answer), ANSWER_MAX)
		)
			rows.push(i);
	}
	return rows;
}

export function isPlayableCategory(c: BankCategory): boolean {
	return (
		c.clues.length === CLUES_PER_CATEGORY &&
		within(trimmed(c.name), NAME_MAX) &&
		badRows(c).length === 0
	);
}

export function isPlayableFinal(f: BankFinal): boolean {
	return (
		within(trimmed(f.category), NAME_MAX) &&
		within(trimmed(f.question), QUESTION_MAX) &&
		within(trimmed(f.answer), ANSWER_MAX)
	);
}

// --- queries --------------------------------------------------------------

const lower = (s: string) => s.toLocaleLowerCase('sv-SE');

export function searchCategories(cats: BankCategory[], query: string): BankCategory[] {
	const q = lower(query.trim());
	const hits = q
		? cats.filter(
				(c) =>
					lower(c.name).includes(q) ||
					c.clues.some((k) => lower(k.question).includes(q) || lower(k.answer).includes(q))
			)
		: cats;
	return [...hits].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function searchFinals(finals: BankFinal[], query: string): BankFinal[] {
	const q = lower(query.trim());
	const hits = q
		? finals.filter(
				(f) =>
					lower(f.category).includes(q) ||
					lower(f.question).includes(q) ||
					lower(f.answer).includes(q)
			)
		: finals;
	return [...hits].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** How many of the category's clues have a usable question and answer. */
export function readyClues(c: BankCategory): number {
	return Math.max(0, CLUES_PER_CATEGORY - badRows(c).length);
}

export function usage(bank: Bank, id: string): number {
	return bank.boards.filter(
		(b) => b.round1.includes(id) || (b.round2?.includes(id) ?? false) || b.finalId === id
	).length;
}

// --- edits ----------------------------------------------------------------

export function duplicateCategory(bank: Bank, id: string, newId: string, now: number): Bank {
	const src = bank.categories.find((c) => c.id === id);
	if (!src) return bank;
	const copy: BankCategory = {
		id: newId,
		name: (src.name + bankText.copySuffix).slice(0, NAME_MAX),
		clues: src.clues.map((c) => ({ ...c })),
		createdAt: now,
		updatedAt: now,
		lastPlayedAt: null
	};
	return { ...bank, categories: [...bank.categories, copy] };
}

export function deleteCategory(bank: Bank, id: string): Bank {
	const strip = (slots: (string | null)[]) => slots.map((s) => (s === id ? null : s));
	return {
		...bank,
		categories: bank.categories.filter((c) => c.id !== id),
		boards: bank.boards.map((b) => ({
			...b,
			round1: strip(b.round1),
			round2: b.round2 && strip(b.round2)
		}))
	};
}

export function deleteFinal(bank: Bank, id: string): Bank {
	return {
		...bank,
		finals: bank.finals.filter((f) => f.id !== id),
		boards: bank.boards.map((b) => (b.finalId === id ? { ...b, finalId: null } : b))
	};
}

/** Stamps "senast spelad" on the given categories and finals. */
export function markPlayed(
	bank: Bank,
	ids: { categories?: string[]; finals?: string[] },
	now: number
): Bank {
	const categories = new Set(ids.categories);
	const finals = new Set(ids.finals);
	return {
		...bank,
		categories: bank.categories.map((c) =>
			categories.has(c.id) ? { ...c, lastPlayedAt: now } : c
		),
		finals: bank.finals.map((f) => (finals.has(f.id) ? { ...f, lastPlayedAt: now } : f))
	};
}

// --- boards ---------------------------------------------------------------

export function boardIssues(bank: Bank, board: SavedBoard): BoardIssue[] {
	const issues: BoardIssue[] = [];
	if (!within(trimmed(board.name), NAME_MAX)) issues.push({ kind: 'name' });
	const rounds: [1 | 2, (string | null)[]][] = [[1, board.round1]];
	if (board.round2) rounds.push([2, board.round2]);
	const counts = new Map<string, number>();
	for (const [round, slots] of rounds) {
		slots.forEach((id, slot) => {
			if (id === null) return issues.push({ kind: 'emptySlot', round, slot });
			counts.set(id, (counts.get(id) ?? 0) + 1);
			const c = bank.categories.find((x) => x.id === id);
			if (!c) return issues.push({ kind: 'missing', round, slot });
			if (!isPlayableCategory(c))
				issues.push({ kind: 'incomplete', round, slot, categoryId: id, rows: badRows(c) });
		});
	}
	for (const [categoryId, n] of counts) if (n > 1) issues.push({ kind: 'duplicate', categoryId });
	if (board.finalId !== null) {
		const f = bank.finals.find((x) => x.id === board.finalId);
		if (!f) issues.push({ kind: 'finalMissing' });
		else if (!isPlayableFinal(f)) issues.push({ kind: 'finalIncomplete' });
	}
	return issues;
}

export function isStartable(bank: Bank, board: SavedBoard): boolean {
	if (board.round1.length < MIN_SLOTS || board.round1.length > MAX_SLOTS) return false;
	return boardIssues(bank, board).every((i) => {
		if (i.kind === 'name') return false;
		if (i.kind === 'duplicate') return board.round1.filter((id) => id === i.categoryId).length < 2;
		if ('round' in i) return i.round === 2;
		return true;
	});
}

export function fillRest(bank: Bank, board: SavedBoard): SavedBoard {
	const used = new Set([...board.round1, ...(board.round2 ?? [])]);
	const queue = bank.categories
		.filter((c) => isPlayableCategory(c) && !used.has(c.id))
		.sort(
			(a, b) =>
				(a.lastPlayedAt ?? -Infinity) - (b.lastPlayedAt ?? -Infinity) || a.createdAt - b.createdAt
		);
	let next = 0;
	const fill = (slots: (string | null)[]) =>
		slots.map((s) => s ?? (next < queue.length ? queue[next++]!.id : null));
	const round1 = fill(board.round1);
	return { ...board, round1, round2: board.round2 && fill(board.round2) };
}

/** What a game from this board can include besides round 1. */
export function startOptions(bank: Bank, board: SavedBoard): { rounds2: boolean; final: boolean } {
	const issues = boardIssues(bank, board);
	const round2 = board.round2;
	const rounds2 =
		round2 !== null &&
		round2.length === board.round1.length &&
		!issues.some((i) => 'round' in i && i.round === 2) &&
		round2.every((id, i) => id !== null && !board.round1.includes(id) && round2.indexOf(id) === i);
	const final =
		board.finalId !== null &&
		!issues.some((i) => i.kind === 'finalMissing' || i.kind === 'finalIncomplete');
	return { rounds2, final };
}

function snapshotRound(bank: Bank, ids: (string | null)[], values: number[]): Board {
	return {
		values: [...values],
		categories: ids.map((id) => {
			const c = bank.categories.find((x) => x.id === id)!;
			return {
				name: trimmed(c.name),
				clues: c.clues.map((k) => ({ question: trimmed(k.question), answer: trimmed(k.answer) }))
			};
		})
	};
}

export function toGameBoard(bank: Bank, board: SavedBoard): GameBoard {
	if (!isStartable(bank, board)) throw new Error('Board is not startable');
	const options = startOptions(bank, board);
	const rounds = [snapshotRound(bank, board.round1, ROUND1_VALUES)];
	if (options.rounds2) rounds.push(snapshotRound(bank, board.round2!, ROUND2_VALUES));
	const f = options.final ? bank.finals.find((x) => x.id === board.finalId) : undefined;
	return {
		rounds,
		final: f
			? { category: trimmed(f.category), question: trimmed(f.question), answer: trimmed(f.answer) }
			: null
	};
}

// --- import / seed --------------------------------------------------------

/** Fixed timestamp of the built-in examples: untouched seeds are identical on every install. */
export const SEED_AT = Date.UTC(2026, 0, 1);

const isSeedId = (id: string) => id.startsWith('seed-');
const CONTENT_IGNORED = new Set(['id', 'createdAt', 'updatedAt', 'lastPlayedAt']);
const contentOf = (item: object) =>
	JSON.stringify(Object.entries(item).filter(([k]) => !CONTENT_IGNORED.has(k)));
const latest = (a: number | null, b: number | null): number | null =>
	a === null ? b : b === null ? a : Math.max(a, b);

function mergeItems<T extends { id: string; updatedAt: number; lastPlayedAt?: number | null }>(
	existing: T[],
	incoming: T[],
	clean: (item: unknown) => T | null,
	summary: ImportSummary,
	newId: () => string,
	remap: Map<string, string>
): T[] {
	const out = [...existing];
	for (const raw of incoming) {
		const item = clean(raw);
		if (!item) {
			summary.skipped++;
			continue;
		}
		const at = out.findIndex((x) => x.id === item.id);
		if (at < 0) {
			out.push(item);
			summary.added++;
			continue;
		}
		const local = out[at]!;
		if (JSON.stringify(local) === JSON.stringify(item) || item.updatedAt <= local.updatedAt) {
			summary.unchanged++;
		} else if (
			isSeedId(local.id) &&
			local.updatedAt > SEED_AT &&
			contentOf(local) !== contentOf(item)
		) {
			// Both sides edited the same example: keep the local one, add the friend's as a copy.
			const id = newId();
			remap.set(item.id, id);
			out.push({ ...item, id });
			summary.added++;
		} else {
			out[at] = {
				...item,
				...('lastPlayedAt' in local || 'lastPlayedAt' in item
					? { lastPlayedAt: latest(local.lastPlayedAt ?? null, item.lastPlayedAt ?? null) }
					: {})
			};
			summary.updated++;
		}
	}
	return out;
}

export function mergeImport(
	bank: Bank,
	incoming: Bank,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars -- part of the agreed signature
	_now: number,
	newId: () => string
): { bank: Bank; summary: ImportSummary } {
	const summary: ImportSummary = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
	const catMap = new Map<string, string>();
	const finalMap = new Map<string, string>();
	const categories = mergeItems(
		bank.categories,
		incoming.categories,
		sanitizeCategory,
		summary,
		newId,
		catMap
	);
	const finals = mergeItems(bank.finals, incoming.finals, sanitizeFinal, summary, newId, finalMap);
	const slot = (id: string | null) => (id === null ? null : (catMap.get(id) ?? id));
	const remapped = incoming.boards.map((b) =>
		isRec(b)
			? {
					...b,
					round1: Array.isArray(b.round1) ? b.round1.map(slot) : b.round1,
					round2: Array.isArray(b.round2) ? b.round2.map(slot) : b.round2,
					finalId:
						typeof b.finalId === 'string' ? (finalMap.get(b.finalId) ?? b.finalId) : b.finalId
				}
			: b
	) as SavedBoard[];
	const boards = mergeItems(bank.boards, remapped, sanitizeBoard, summary, newId, new Map());
	return { bank: { version: 1, categories, finals, boards }, summary };
}

export function seedBank(now: number, id: () => string): Bank {
	const categories: BankCategory[] = sampleBoard.categories.map((c) => ({
		id: id(),
		name: c.name,
		clues: c.clues.map((k) => ({ ...k })),
		createdAt: now,
		updatedAt: now,
		lastPlayedAt: null
	}));
	const final: BankFinal = {
		id: id(),
		category: bankText.seed.finalCategory,
		question: bankText.seed.finalQuestion,
		answer: bankText.seed.finalAnswer,
		createdAt: now,
		updatedAt: now,
		lastPlayedAt: null
	};
	const board: SavedBoard = {
		id: id(),
		name: bankText.seed.boardName,
		round1: categories.map((c) => c.id),
		round2: null,
		finalId: final.id,
		createdAt: now,
		updatedAt: now
	};
	return { version: 1, categories, finals: [final], boards: [board] };
}

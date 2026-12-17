import type { BankClue } from '../lib/bank/types.ts';
import { ANSWER_MAX, NAME_MAX, QUESTION_MAX } from '../lib/bank/limits.ts';
import { ROUND1_VALUES } from '../lib/game/constants.ts';

export type AiDifficulty = 'easy' | 'mixed' | 'hard';
export interface CategoryReq {
	name: string;
	tone: string;
	difficulty: AiDifficulty;
}
export interface ClueReq extends CategoryReq {
	clues: BankClue[];
	row: number;
}
export interface FinalReq {
	topic: string;
	tone: string;
}
export interface FinalSuggestion {
	category: string;
	question: string;
	answer: string;
}
export interface Prompt {
	system: string;
	user: string;
	schema: Record<string, unknown>;
}

const SYSTEM = `Du skriver frågor till Festquiz, ett frågespel i Jeopardy-stil som spelas på fester i Sverige. En kategori har fem frågor med stigande svårighet, värda 100, 200, 300, 400 och 500 poäng.
- Skriv på svenska.
- Frågan läses upp högt och är en kort fråga eller ledtråd, högst 200 tecken. Svaret är kort, helst ett till fyra ord och högst 60 tecken.
- Varje fråga har ett enda entydigt svar som går att kontrollera. Hitta aldrig på fakta; välj hellre något du är säker på.
- Svaret får inte stå i frågan.
- 100 poäng ska nästan alla klara. 500 poäng ska bara de som kan ämnet klara.
- Frågorna i en kategori handlar om olika saker inom ämnet.`;

const FINAL_SYSTEM = `Du skriver finalfrågan till Festquiz, ett frågespel i Jeopardy-stil som spelas på fester i Sverige. Spelarna ser först bara kategorinamnet och satsar poäng, sedan visas frågan.
- Skriv på svenska.
- Kategorinamnet är kort, högst 40 tecken, och väcker nyfikenhet utan att avslöja svaret.
- Frågan är svårare än en vanlig fråga men går att lista ut, högst 200 tecken. Svaret är kort, högst 60 tecken.
- Frågan har ett enda entydigt svar som går att kontrollera. Hitta aldrig på fakta.
- Svaret får inte stå i frågan.`;

const EASY =
	'Hela kategorin ska vara lättare än vanligt, så att barn och de som inte kan ämnet hänger med.';
const HARD = 'Hela kategorin ska vara svårare än vanligt, för en kunnig publik.';

const str = { type: 'string' };
const clueSchema = {
	type: 'object',
	properties: { question: str, answer: str },
	required: ['question', 'answer'],
	additionalProperties: false
};

function system(d: AiDifficulty): string {
	if (d === 'easy') return `${SYSTEM}\n${EASY}`;
	if (d === 'hard') return `${SYSTEM}\n${HARD}`;
	return SYSTEM;
}

function head(r: CategoryReq): string {
	return `Kategori: ${r.name}${r.tone ? `\nÖnskemål: ${r.tone}` : ''}`;
}

export function categoryPrompt(r: CategoryReq): Prompt {
	return {
		system: system(r.difficulty),
		user: head(r),
		schema: {
			type: 'object',
			properties: { clues: { type: 'array', items: clueSchema } },
			required: ['clues'],
			additionalProperties: false
		}
	};
}

export function cluePrompt(r: ClueReq): Prompt {
	let user = head(r);
	const lines: string[] = [];
	r.clues.forEach((c, i) => {
		if (c.question.trim() || c.answer.trim()) {
			lines.push(`${i + 1}. (${ROUND1_VALUES[i]} poäng) ${c.question} – ${c.answer}`);
		}
	});
	if (lines.length) user += `\n\nKategorins frågor just nu:\n${lines.join('\n')}`;
	user += `\n\nSkriv en ny fråga för ${ROUND1_VALUES[r.row]} poäng (nivå ${r.row + 1} av 5) som ersätter fråga ${r.row + 1}. Den ska inte likna de andra.`;
	return { system: system(r.difficulty), user, schema: clueSchema };
}

export function finalPrompt(r: FinalReq): Prompt {
	let user = r.topic ? `Ämne: ${r.topic}` : 'Välj ett ämne som passar en blandad festpublik.';
	if (r.tone) user += `\nÖnskemål: ${r.tone}`;
	return {
		system: FINAL_SYSTEM,
		user,
		schema: {
			type: 'object',
			properties: { category: str, question: str, answer: str },
			required: ['category', 'question', 'answer'],
			additionalProperties: false
		}
	};
}

function json(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function clue(v: unknown): BankClue | null {
	if (!v || typeof v !== 'object') return null;
	const { question, answer } = v as Record<string, unknown>;
	if (typeof question !== 'string' || typeof answer !== 'string') return null;
	const q = question.trim();
	const a = answer.trim();
	if (!q || !a || q.length > QUESTION_MAX || a.length > ANSWER_MAX) return null;
	return { question: q, answer: a };
}

export function parseClues(text: string, count: number): BankClue[] | null {
	const data = json(text) as { clues?: unknown } | null;
	if (!data || !Array.isArray(data.clues) || data.clues.length !== count) return null;
	const out: BankClue[] = [];
	for (const item of data.clues) {
		const c = clue(item);
		if (!c) return null;
		out.push(c);
	}
	return out;
}

export function parseClue(text: string): BankClue | null {
	return clue(json(text));
}

export function parseFinal(text: string): FinalSuggestion | null {
	const data = json(text) as Record<string, unknown> | null;
	if (!data || typeof data !== 'object') return null;
	const c = clue(data);
	if (!c || typeof data.category !== 'string') return null;
	const category = data.category.trim();
	if (!category || category.length > NAME_MAX) return null;
	return { category, ...c };
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	ANSWER_MS_DEFAULT,
	ANSWER_MS_MAX,
	ANSWER_MS_MIN,
	BUZZ_MS_DEFAULT,
	BUZZ_MS_MAX,
	BUZZ_MS_MIN
} from '../lib/bank/limits.ts';
import { writeJsonAtomic } from './persist.ts';

export const SETTINGS_FILE = 'settings.json';

export interface TimerSettings {
	buzzMs: number;
	answerMs: number;
}

function validate(input: unknown): TimerSettings | null {
	if (typeof input !== 'object' || input === null) return null;
	const { buzzMs, answerMs } = input as Record<string, unknown>;
	const ok = (v: unknown, min: number, max: number): v is number =>
		typeof v === 'number' && Number.isInteger(v) && v % 1000 === 0 && v >= min && v <= max;
	if (!ok(buzzMs, BUZZ_MS_MIN, BUZZ_MS_MAX) || !ok(answerMs, ANSWER_MS_MIN, ANSWER_MS_MAX))
		return null;
	return { buzzMs, answerMs };
}

export class SettingsStore {
	#file: string;
	#current: TimerSettings;

	constructor(opts: { dir: string }) {
		this.#file = join(opts.dir, SETTINGS_FILE);
		let loaded: TimerSettings | null = null;
		try {
			loaded = validate(JSON.parse(readFileSync(this.#file, 'utf8')));
		} catch {
			loaded = null;
		}
		this.#current = loaded ?? { buzzMs: BUZZ_MS_DEFAULT, answerMs: ANSWER_MS_DEFAULT };
	}

	get(): TimerSettings {
		return { ...this.#current };
	}

	save(input: unknown): TimerSettings | null {
		const next = validate(input);
		if (!next) return null;
		writeJsonAtomic(this.#file, next);
		this.#current = next;
		return { ...next };
	}
}

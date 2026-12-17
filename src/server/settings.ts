import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	AI_KEY_MAX,
	ANSWER_MS_DEFAULT,
	ANSWER_MS_MAX,
	ANSWER_MS_MIN,
	BUZZ_MS_DEFAULT,
	BUZZ_MS_MAX,
	BUZZ_MS_MIN
} from '../lib/bank/limits.ts';
import { DEFAULT_SOUND } from '../lib/game/constants.ts';
import { copySound } from '../lib/game/machine.ts';
import { migrateSound } from '../lib/game/migrate.ts';
import type { SoundSetting } from '../lib/game/types.ts';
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

export function isValidAiKey(key: unknown): key is string {
	return (
		typeof key === 'string' && key.length >= 1 && key.length <= AI_KEY_MAX && /^\S+$/.test(key)
	);
}

/** Shows only the last four characters of a key. */
export function aiHint(key: string): string {
	return `…${key.slice(-4)}`;
}

export class SettingsStore {
	#file: string;
	#current: TimerSettings;
	/** Default sound of new games; null until the host saves one. */
	#sound: SoundSetting | null = null;
	#aiKey: string | null = null;

	constructor(opts: { dir: string }) {
		this.#file = join(opts.dir, SETTINGS_FILE);
		let loaded: TimerSettings | null = null;
		try {
			const raw: unknown = JSON.parse(readFileSync(this.#file, 'utf8'));
			loaded = validate(raw);
			// Plan-3 files have no sound; an unusable one is repaired field by field.
			if (typeof raw === 'object' && raw !== null && 'sound' in raw)
				this.#sound = migrateSound((raw as { sound: unknown }).sound);
			const key = (raw as { aiKey?: unknown } | null)?.aiKey;
			if (isValidAiKey(key)) this.#aiKey = key;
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
		this.#write(next, this.#sound);
		this.#current = next;
		return { ...next };
	}

	#write(timers: TimerSettings, sound: SoundSetting | null) {
		writeJsonAtomic(this.#file, {
			...timers,
			...(sound ? { sound } : {}),
			...(this.#aiKey ? { aiKey: this.#aiKey } : {})
		});
	}

	getSound(): SoundSetting {
		return copySound(this.#sound ?? DEFAULT_SOUND);
	}

	/** Saves the default sound of new games; the input is repaired to a valid setting. */
	saveSound(input: unknown): SoundSetting {
		const next = migrateSound(input);
		this.#write(this.#current, next);
		this.#sound = next;
		return copySound(next);
	}

	getAiKey(): string | null {
		return this.#aiKey;
	}

	/** Saves or, with null, removes the Claude API key. Throws if the file cannot be written. */
	saveAiKey(key: string | null): void {
		const prev = this.#aiKey;
		this.#aiKey = key;
		try {
			this.#write(this.#current, this.#sound);
			// The first write moved the old file to .bak; a second pushes the key out of it too.
			if (key === null) this.#write(this.#current, this.#sound);
		} catch (e) {
			this.#aiKey = prev;
			throw e;
		}
	}
}

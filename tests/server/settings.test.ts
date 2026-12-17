import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { SETTINGS_FILE, SettingsStore } from '../../src/server/settings.ts';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'festquiz-settings-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('settings defaults, bounds and whole seconds', () => {
	const s = new SettingsStore({ dir });
	expect(s.get()).toEqual({ buzzMs: 10000, answerMs: 15000 });
	expect(s.save({ buzzMs: 4000, answerMs: 15000 })).toBeNull();
	expect(s.save({ buzzMs: 10500, answerMs: 15000 })).toBeNull();
	expect(s.save({ buzzMs: 31000, answerMs: 15000 })).toBeNull();
	expect(s.save({ buzzMs: 10000, answerMs: 61000 })).toBeNull();
	expect(s.save({ buzzMs: '10000', answerMs: 15000 })).toBeNull();
	expect(s.save(null)).toBeNull();
	expect(s.get()).toEqual({ buzzMs: 10000, answerMs: 15000 });
	expect(s.save({ buzzMs: 30000, answerMs: 60000 })).toEqual({ buzzMs: 30000, answerMs: 60000 });
	expect(s.save({ buzzMs: 5000, answerMs: 5000 })).toEqual({ buzzMs: 5000, answerMs: 5000 });
	expect(JSON.parse(readFileSync(join(dir, SETTINGS_FILE), 'utf8'))).toEqual({
		buzzMs: 5000,
		answerMs: 5000
	});
	expect(new SettingsStore({ dir }).get()).toEqual({ buzzMs: 5000, answerMs: 5000 });
});

test('corrupt or out-of-range file gives defaults', () => {
	writeFileSync(join(dir, SETTINGS_FILE), '{oops');
	expect(new SettingsStore({ dir }).get()).toEqual({ buzzMs: 10000, answerMs: 15000 });
	writeFileSync(join(dir, SETTINGS_FILE), JSON.stringify({ buzzMs: 1, answerMs: 2 }));
	expect(new SettingsStore({ dir }).get()).toEqual({ buzzMs: 10000, answerMs: 15000 });
});

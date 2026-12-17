import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { DEFAULT_SOUND } from '../../src/lib/game/constants.ts';
import { SETTINGS_FILE, SettingsStore, aiHint, isValidAiKey } from '../../src/server/settings.ts';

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

test('stores and reloads the AI key', () => {
	new SettingsStore({ dir }).saveAiKey('sk-ant-abc123');
	expect(new SettingsStore({ dir }).getAiKey()).toBe('sk-ant-abc123');
});

test('timer and sound saves keep the key', () => {
	const s = new SettingsStore({ dir });
	s.saveAiKey('sk-ant-abc123');
	s.save({ buzzMs: 10000, answerMs: 15000 });
	s.saveSound(DEFAULT_SOUND);
	expect(new SettingsStore({ dir }).getAiKey()).toBe('sk-ant-abc123');
});

test('removing the key leaves it in neither file nor backup', () => {
	const s = new SettingsStore({ dir });
	s.saveAiKey('sk-ant-abc123');
	s.saveAiKey(null);
	expect(s.getAiKey()).toBeNull();
	for (const f of [SETTINGS_FILE, `${SETTINGS_FILE}.bak`])
		expect(readFileSync(join(dir, f), 'utf8')).not.toContain('sk-ant-abc123');
});

test('isValidAiKey and aiHint', () => {
	expect(isValidAiKey('sk-ant-api03-x')).toBe(true);
	for (const bad of ['', '   ', 'a b', 'x'.repeat(301), 42]) expect(isValidAiKey(bad)).toBe(false);
	expect(aiHint('sk-ant-abcd1234')).toBe('…1234');
});

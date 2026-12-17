import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { sampleGameBoard } from '../../src/lib/game/sampleBoard.ts';
import { dataDir, GAMES_FILE, readJson, writeJsonAtomic } from '../../src/server/persist.ts';
import { Registry } from '../../src/server/registry.ts';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'festquiz-'));
});
afterEach(() => {
	vi.useRealTimers();
	rmSync(dir, { recursive: true, force: true });
});

test('atomic write + read roundtrip', () => {
	const file = join(dir, 'nested', GAMES_FILE);
	writeJsonAtomic(file, { a: 1 });
	expect(readJson(file)).toEqual({ a: 1 });
	writeJsonAtomic(file, { a: 2 });
	expect(readJson(file)).toEqual({ a: 2 });
	expect(JSON.parse(readFileSync(file + '.bak', 'utf8'))).toEqual({ a: 1 });
});

test('missing file gives null', () => {
	expect(readJson(join(dir, 'nope.json'))).toBeNull();
});

test('corrupt main file falls back to .bak', () => {
	const file = join(dir, GAMES_FILE);
	writeJsonAtomic(file, { v: 1 });
	writeJsonAtomic(file, { v: 2 });
	writeFileSync(file, '{ not json');
	expect(readJson(file)).toEqual({ v: 1 });
});

test('missing main falls back to .bak', () => {
	const file = join(dir, GAMES_FILE);
	writeFileSync(file + '.bak', '{"v":9}');
	expect(readJson(file)).toEqual({ v: 9 });
});

test('a corrupt main is never backed up over a good .bak', () => {
	const file = join(dir, GAMES_FILE);
	writeJsonAtomic(file, { v: 1 });
	writeJsonAtomic(file, { v: 2 });
	writeFileSync(file, 'garbage');
	writeJsonAtomic(file, { v: 3 });
	expect(readJson(file)).toEqual({ v: 3 });
	expect(JSON.parse(readFileSync(file + '.bak', 'utf8'))).toEqual({ v: 1 });
});

test('dataDir honours FESTQUIZ_DATA_DIR', () => {
	const saved = process.env.FESTQUIZ_DATA_DIR;
	try {
		vi.stubEnv('FESTQUIZ_DATA_DIR', '/x/y');
		expect(dataDir()).toBe('/x/y');
		// The default must not depend on what the caller's environment holds.
		delete process.env.FESTQUIZ_DATA_DIR;
		expect(dataDir().endsWith(join('Documents', 'Festquiz'))).toBe(true);
	} finally {
		vi.unstubAllEnvs();
		if (saved === undefined) delete process.env.FESTQUIZ_DATA_DIR;
		else process.env.FESTQUIZ_DATA_DIR = saved;
	}
});

test('load reschedules expired open deadline → revealed on next tick', () => {
	vi.useFakeTimers();
	vi.setSystemTime(1_000_000);
	const a = new Registry({ onChange: () => {} });
	const g = a.create(sampleGameBoard);
	for (const n of ['Anna', 'Bo']) {
		const r = a.addPlayer(g.state.code, n);
		expect('playerId' in r).toBe(true);
	}
	a.dispatch(g.state.code, { type: 'start' });
	a.dispatch(g.state.code, { type: 'select', cell: { category: 0, row: 0 } });
	a.dispatch(g.state.code, { type: 'openBuzzers' });
	a.closeTimers();
	const saved = JSON.parse(JSON.stringify(a.all()));

	vi.setSystemTime(1_000_000 + 60_000); // program was off past the deadline
	const onChange = vi.fn();
	const b = new Registry({ onChange });
	b.load(saved);
	expect(b.get(g.state.code)!.state.phase.kind).toBe('open');
	vi.advanceTimersByTime(1); // re-armed timers wait at least 1 ms
	expect(b.get(g.state.code)!.state.phase.kind).toBe('revealed');
	expect(onChange).toHaveBeenCalledWith(g.state.code);
	b.closeTimers();
});

// POSIX permissions.
test.skipIf(process.platform === 'win32')('R18: data dir 0700 and file 0600', () => {
	const file = join(dir, 'sub', GAMES_FILE);
	writeJsonAtomic(file, { a: 1 });
	expect(statSync(join(dir, 'sub')).mode & 0o777).toBe(0o700);
	expect(statSync(file).mode & 0o777).toBe(0o600);
});

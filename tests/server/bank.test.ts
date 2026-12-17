import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { seedBank } from '../../src/lib/bank/ops.ts';
import { BANK_FILE, BankStore } from '../../src/server/bank.ts';
import { writeJsonAtomic } from '../../src/server/persist.ts';

let dir: string;
let n: number;
const id = () => `id${++n}`;
const T0 = new Date(2026, 11, 17, 10, 0, 0).getTime();
const HOUR = 3600_000;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'festquiz-bank-'));
	n = 0;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = () => join(dir, BANK_FILE);
const backups = () => {
	const d = join(dir, 'backups');
	return existsSync(d) ? readdirSync(d).sort() : [];
};
const corruptFiles = () => readdirSync(dir).filter((f) => f.startsWith('bank.corrupt-'));

test('first start seeds and writes bank.json', () => {
	const s = new BankStore({ dir, now: () => T0, id });
	expect(s.note).toBeNull();
	expect(s.rev).toBe(0);
	expect(s.get().categories.length).toBeGreaterThan(0);
	expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual(s.get());
	expect(s.newId()).toMatch(/^id\d+$/);
});

test('corrupt main falls back to .bak and notes it', () => {
	const good = seedBank(T0, id);
	writeJsonAtomic(file(), good);
	writeJsonAtomic(file(), good); // creates .bak
	writeFileSync(file(), '{ not json');
	const s = new BankStore({ dir, now: () => T0, id });
	expect(s.note).toEqual({ kind: 'fromBackup' });
	expect(s.get()).toEqual(good);
	expect(corruptFiles()).toHaveLength(1);
	expect(readFileSync(join(dir, corruptFiles()[0]), 'utf8')).toBe('{ not json');
	expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual(good);
});

test('both unusable -> moved aside, seeded, note resetCorrupt', () => {
	writeFileSync(file(), '{"version":99,"x":1}');
	writeFileSync(file() + '.bak', 'garbage');
	const s = new BankStore({ dir, now: () => T0, id });
	expect(s.note?.kind).toBe('resetCorrupt');
	const moved = corruptFiles();
	expect(moved).toEqual([s.note?.movedTo]);
	expect(moved[0]).toMatch(/^bank\.corrupt-\d{8}-\d{6}\.json$/);
	expect(readFileSync(join(dir, moved[0]), 'utf8')).toBe('{"version":99,"x":1}');
	expect(s.get().categories.length).toBeGreaterThan(0);
	expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual(s.get());
});

test('malformed items dropped individually with count', () => {
	const good = seedBank(T0, id);
	const raw = { ...good, categories: [...good.categories, { id: 'bad', name: 5 }, 'x'] };
	writeFileSync(file(), JSON.stringify(raw));
	const s = new BankStore({ dir, now: () => T0, id });
	expect(s.note).toEqual({ kind: 'droppedItems', count: 2 });
	expect(s.get().categories).toEqual(good.categories);
	expect(corruptFiles()).toHaveLength(1); // original kept aside before the first rewrite
});

test('update writes atomically and bumps rev', () => {
	const s = new BankStore({ dir, now: () => T0, id });
	const next = s.update((b) => ({ ...b, finals: [] }));
	expect(s.rev).toBe(1);
	expect(s.get()).toBe(next);
	expect(JSON.parse(readFileSync(file(), 'utf8')).finals).toEqual([]);
	expect(existsSync(file() + '.bak')).toBe(true);
	expect(readdirSync(dir).some((f) => f.includes('.tmp-'))).toBe(false);
	expect(new BankStore({ dir, now: () => T0, id }).get()).toEqual(next);
});

test('failed update leaves state and file untouched', () => {
	const s = new BankStore({ dir, now: () => T0, id });
	const before = s.get();
	const text = readFileSync(file(), 'utf8');
	expect(() =>
		s.update(() => {
			throw new Error('boom');
		})
	).toThrow();
	expect(s.rev).toBe(0);
	expect(s.get()).toBe(before);
	expect(readFileSync(file(), 'utf8')).toBe(text);
});

test('a throwing write leaves state and file untouched', () => {
	const s = new BankStore({ dir, now: () => T0, id });
	const before = s.get();
	const text = readFileSync(file(), 'utf8');
	const circular: Record<string, unknown> = {};
	circular.self = circular; // JSON.stringify throws inside the write
	expect(() => s.update((b) => ({ ...b, extra: circular }) as typeof b)).toThrow();
	expect(s.rev).toBe(0);
	expect(s.get()).toBe(before);
	expect(readFileSync(file(), 'utf8')).toBe(text);
	expect(readdirSync(dir).some((f) => f.includes('.tmp-'))).toBe(false);
});

test('a failing backup never blocks the save and is retried', () => {
	const s = new BankStore({ dir, now: () => T0, id });
	writeFileSync(join(dir, 'backups'), 'a file where the directory should be');
	const err = vi.spyOn(console, 'error').mockImplementation(() => {});
	const next = s.update((b) => ({ ...b, finals: [] }));
	expect(err).toHaveBeenCalled();
	err.mockRestore();
	expect(s.get()).toBe(next);
	expect(s.rev).toBe(1);
	expect(JSON.parse(readFileSync(file(), 'utf8')).finals).toEqual([]);
	rmSync(join(dir, 'backups'));
	s.update((b) => b);
	expect(backups()).toEqual(['bank-20261217-1000.json']); // still due, so it retried
});

test('droppedItems keeps a copy of the original file aside', () => {
	const good = seedBank(T0, id);
	const raw = JSON.stringify({ ...good, categories: [...good.categories, 'x'] });
	writeFileSync(file(), raw);
	const s = new BankStore({ dir, now: () => T0, id });
	expect(s.note).toEqual({ kind: 'droppedItems', count: 1 });
	expect(corruptFiles()).toHaveLength(1);
	expect(readFileSync(join(dir, corruptFiles()[0]), 'utf8')).toBe(raw);
	s.update((b) => b);
	expect(readFileSync(join(dir, corruptFiles()[0]), 'utf8')).toBe(raw);
});

test('other read errors throw instead of resetting the bank', () => {
	mkdirSync(file()); // reading a directory -> EISDIR
	expect(() => new BankStore({ dir, now: () => T0, id })).toThrow();
});

test('rotating backup: first write, then hourly, newest 10 kept', () => {
	let t = T0;
	const s = new BankStore({ dir, now: () => t, id });
	expect(backups()).toEqual([]);
	s.update((b) => b);
	expect(backups()).toEqual(['bank-20261217-1000.json']);
	t += 10 * 60_000;
	s.update((b) => b);
	expect(backups()).toHaveLength(1);
	t = T0 + HOUR;
	s.update((b) => b);
	expect(backups()).toEqual(['bank-20261217-1000.json', 'bank-20261217-1100.json']);
	for (let i = 2; i < 15; i++) {
		t = T0 + i * HOUR;
		s.update((b) => b);
	}
	const names = backups();
	expect(names).toHaveLength(10);
	expect(names[0]).toBe('bank-20261217-1500.json');
	expect(names[9]).toBe('bank-20261218-0000.json');
});

test('a new process takes a backup on its first write', () => {
	new BankStore({ dir, now: () => T0, id }).update((b) => b);
	mkdirSync(join(dir, 'backups'), { recursive: true });
	new BankStore({ dir, now: () => T0 + 5 * 60_000, id }).update((b) => b);
	expect(backups()).toEqual(['bank-20261217-1000.json', 'bank-20261217-1005.json']);
});

test('two fresh installs seed the same ids, so importing one into the other adds nothing', async () => {
	const a = new BankStore({ dir, now: () => T0 });
	const dir2 = mkdtempSync(join(tmpdir(), 'festquiz-bank-'));
	try {
		const b = new BankStore({ dir: dir2, now: () => T0 });
		const { mergeImport } = await import('../../src/lib/bank/ops.ts');
		const { summary } = mergeImport(b.get(), a.get(), T0);
		expect(summary).toEqual({ added: 0, updated: 0, unchanged: 7, skipped: 0 });
	} finally {
		rmSync(dir2, { recursive: true, force: true });
	}
});

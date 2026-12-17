import { expect, test } from 'vitest';
import { parseShellFolder, renameWithRetry } from './persist.ts';

const reg = (type: string, value: string) =>
	`\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders\n    Personal    ${type}    ${value}\n\n`;

test('parseShellFolder expands %VAR% case-insensitively', () => {
	const out = reg('REG_EXPAND_SZ', '%USERPROFILE%\\OneDrive\\Documents');
	expect(parseShellFolder(out, { userprofile: 'C:\\Users\\Anna' })).toBe(
		'C:\\Users\\Anna\\OneDrive\\Documents'
	);
});

test('parseShellFolder reads a plain REG_SZ path', () => {
	expect(parseShellFolder(reg('REG_SZ', 'D:\\Mina dokument'), {})).toBe('D:\\Mina dokument');
});

test('parseShellFolder returns null for garbage or unknown variables', () => {
	expect(parseShellFolder('nothing useful here', {})).toBeNull();
	expect(parseShellFolder(reg('REG_EXPAND_SZ', '%NOPE%\\Documents'), {})).toBeNull();
});

const err = (code: string) => Object.assign(new Error(code), { code });

test('renameWithRetry succeeds after two EPERM', () => {
	let calls = 0;
	const sleeps: number[] = [];
	renameWithRetry(
		'a',
		'b',
		() => {
			if (++calls <= 2) throw err('EPERM');
		},
		(ms) => sleeps.push(ms)
	);
	expect(calls).toBe(3);
	expect(sleeps).toEqual([50, 50]);
});

test('renameWithRetry rethrows after 10 attempts', () => {
	let calls = 0;
	expect(() =>
		renameWithRetry(
			'a',
			'b',
			() => {
				calls++;
				throw err('EBUSY');
			},
			() => {}
		)
	).toThrow('EBUSY');
	expect(calls).toBe(10);
});

test('renameWithRetry does not retry ENOENT', () => {
	let calls = 0;
	expect(() =>
		renameWithRetry(
			'a',
			'b',
			() => {
				calls++;
				throw err('ENOENT');
			},
			() => {}
		)
	).toThrow('ENOENT');
	expect(calls).toBe(1);
});

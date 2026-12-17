import { describe, expect, test } from 'vitest';
import { CODE_ALPHABET, generateCode, normalizeCode, normalizeName } from './code.ts';

describe('normalizeCode', () => {
	test('trims and uppercases', () => expect(normalizeCode(' kxtp ')).toBe('KXTP'));
	test('rejects bad chars and length', () => {
		expect(normalizeCode('KXT0')).toBeNull();
		expect(normalizeCode('KXTPQ')).toBeNull();
		expect(normalizeCode('KXT')).toBeNull();
		expect(normalizeCode('KXTI')).toBeNull();
	});
});

describe('normalizeName', () => {
	test('collapses whitespace', () => expect(normalizeName('  Anna   Berg ')).toBe('Anna Berg'));
	test('rejects empty and too long', () => {
		expect(normalizeName('   ')).toBeNull();
		expect(normalizeName('a'.repeat(21))).toBeNull();
		expect(normalizeName('a'.repeat(20))).toBe('a'.repeat(20));
	});
});

describe('generateCode', () => {
	test('avoids taken codes and alphabet-only', () => {
		const first = generateCode(new Set(), () => 0.5);
		const second = generateCode(
			new Set([first]),
			(() => {
				let n = 0;
				// first four draws repeat the taken code, then differ
				return () => (n++ < 4 ? 0.5 : 0.1);
			})()
		);
		expect(first).toMatch(/^[A-HJ-NP-Z]{4}$/);
		expect(second).toMatch(/^[A-HJ-NP-Z]{4}$/);
		expect(second).not.toBe(first);
		expect(CODE_ALPHABET).toHaveLength(24);
	});
	test('random() of 0.999999 stays in range', () => {
		expect(generateCode(new Set(), () => 0.9999999)).toBe('ZZZZ');
	});
});

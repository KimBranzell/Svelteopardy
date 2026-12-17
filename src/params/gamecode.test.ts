import { describe, expect, it } from 'vitest';
import { match } from './gamecode.ts';

describe('gamecode param matcher', () => {
	it('accepts a code in any case, with whitespace', () => {
		expect(match('kxtp')).toBe(true);
		expect(match('KXTP')).toBe(true);
		expect(match(' kxtp ')).toBe(true);
	});
	it('rejects routes and malformed codes', () => {
		expect(match('host')).toBe(false);
		expect(match('tv')).toBe(false);
		expect(match('abc')).toBe(false);
		expect(match('abcde')).toBe(false);
		expect(match('ab1d')).toBe(false);
	});
});

import { describe, expect, it } from 'vitest';
import { clampWager, parseAmount, quickAmounts } from './wager.ts';

describe('clampWager', () => {
	it('clamps into [min, max] and rounds to a whole number', () => {
		expect(clampWager(3, 5, 500)).toBe(5);
		expect(clampWager(900, 5, 500)).toBe(500);
		expect(clampWager(120.6, 5, 500)).toBe(121);
		expect(clampWager(Number.NaN, 5, 500)).toBe(5);
	});
});

describe('quickAmounts', () => {
	it('gives Min, half of max, and Allt = max', () => {
		expect(quickAmounts(5, 500)).toEqual({ min: 5, half: 250, all: 500 });
	});
	it('rounds half and keeps it inside the bounds', () => {
		expect(quickAmounts(5, 501).half).toBe(251);
		expect(quickAmounts(5, 6).half).toBe(5);
		expect(quickAmounts(0, 1)).toEqual({ min: 0, half: 1, all: 1 });
	});
	it('collapses when max is not above min', () => {
		expect(quickAmounts(0, 0)).toEqual({ min: 0, half: 0, all: 0 });
	});
});

describe('parseAmount', () => {
	it('accepts whole numbers only', () => {
		expect(parseAmount('250')).toBe(250);
		expect(parseAmount(' 250 ')).toBe(250);
		expect(parseAmount('2,5')).toBeNull();
		expect(parseAmount('abc')).toBeNull();
		expect(parseAmount('')).toBeNull();
		expect(parseAmount('-5')).toBeNull();
	});
});

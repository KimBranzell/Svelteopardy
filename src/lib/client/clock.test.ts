import { expect, test } from 'vitest';
import { remainingMs } from './clock.ts';

test('remainingMs uses offset and clamps at 0', () => {
	expect(remainingMs(10_000, 500, 9_000)).toBe(500);
	expect(remainingMs(10_000, 0, 12_000)).toBe(0);
	expect(remainingMs(null, 0, 1)).toBeNull();
});

import { describe, expect, test } from 'vitest';
import { lastPlayedText } from './relative.ts';

const DAY = 86_400_000;
const now = new Date(2026, 11, 17, 12, 0).getTime();

describe('lastPlayedText', () => {
	test('boundaries', () => {
		expect(lastPlayedText(null, now)).toBe('aldrig');
		expect(lastPlayedText(now - 3600_000, now)).toBe('i dag');
		expect(lastPlayedText(now - DAY, now)).toBe('i går');
		expect(lastPlayedText(now - 6 * DAY, now)).toBe('för 6 dagar sedan');
		expect(lastPlayedText(now - 14 * DAY, now)).toBe('för 2 veckor sedan');
		expect(lastPlayedText(now - 70 * DAY, now)).toBe('för 2 månader sedan');
		expect(lastPlayedText(now - 400 * DAY, now)).toBe('för över ett år sedan');
	});

	test('uses calendar days, not 24-hour spans', () => {
		const lateLastNight = new Date(2026, 11, 16, 23, 50).getTime();
		const earlyToday = new Date(2026, 11, 17, 0, 10).getTime();
		expect(lastPlayedText(lateLastNight, earlyToday)).toBe('i går');
	});

	test('singular week and month', () => {
		expect(lastPlayedText(now - 7 * DAY, now)).toBe('för 1 vecka sedan');
		expect(lastPlayedText(now - 30 * DAY, now)).toBe('för 1 månad sedan');
	});
});

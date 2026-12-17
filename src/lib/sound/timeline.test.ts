import { describe, expect, test } from 'vitest';
import { FINAL_ANSWER_MS } from '../game/constants.ts';
import type { TvView } from '../game/view.ts';
import { timelineFor, toAudioTime } from './timeline.ts';

const v = (phase: TvView['phase'], deadline: number | null = null) =>
	({ phase, deadline }) as TvView;
const empty = { ticks: [], timeUp: null, music: null, lobby: false };
const d = 100000;

describe('timelineFor', () => {
	test('open and answering: ticks and timeUp', () => {
		for (const p of ['open', 'answering'] as const)
			expect(timelineFor(v(p, d))).toEqual({
				...empty,
				ticks: [d - 3000, d - 2000, d - 1000],
				timeUp: d
			});
	});
	test('finalAnswering: music ending at the deadline', () => {
		expect(timelineFor(v('finalAnswering', d))).toEqual({
			...empty,
			music: { start: d - FINAL_ANSWER_MS, end: d }
		});
	});
	test('music offset mid-phase does not move the start', () => {
		const tl = timelineFor({ ...v('finalAnswering', d), serverNow: d - 12000 } as TvView);
		expect(tl.music!.start).toBe(d - 30000);
	});
	test('lobby and others', () => {
		expect(timelineFor(v('lobby'))).toEqual({ ...empty, lobby: true });
		expect(timelineFor(v('board'))).toEqual(empty);
		expect(timelineFor(v('open', null))).toEqual(empty);
	});
});

test('server-to-audio time with offset', () => {
	expect(toAudioTime(d, d - 5000, 2.0)).toBe(7.0);
	expect(toAudioTime(d - 1000, d, 2.0)).toBe(1.0);
});

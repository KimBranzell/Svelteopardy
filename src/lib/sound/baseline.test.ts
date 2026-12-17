import { describe, expect, it } from 'vitest';
import { createBaseline } from './baseline.ts';

describe('createBaseline', () => {
	it('the first view of an epoch is no baseline, the next real one is', () => {
		const b = createBaseline<number>();
		expect(b.step(1, 10)).toEqual({ prev: null, fresh: true });
		expect(b.step(1, 11)).toEqual({ prev: null, fresh: false });
		expect(b.step(1, 12)).toEqual({ prev: 11, fresh: false });
	});

	it('a stale view seen when the epoch bumps never becomes the baseline', () => {
		const b = createBaseline<number>();
		b.step(1, 10);
		b.step(1, 11);
		expect(b.step(2, 11)).toEqual({ prev: null, fresh: true }); // stale view re-run on reconnect
		expect(b.step(2, 12)).toEqual({ prev: null, fresh: false }); // snapshot V+1: no cue baseline
		expect(b.step(2, 13).prev).toBe(12);
	});
});

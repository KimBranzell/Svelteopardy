import { describe, expect, it } from 'vitest';
import { createBaseline } from './baseline.ts';

describe('createBaseline', () => {
	it('(a) the mount view of the current epoch is a normal baseline', () => {
		const b = createBaseline<number>(1);
		expect(b.step(1, 10)).toEqual({ prev: null, fresh: false });
		expect(b.step(1, 11)).toEqual({ prev: 10, fresh: false }); // V+1 can play a cue
	});

	it('(b) a stale view re-run on an epoch bump is not kept as baseline', () => {
		const b = createBaseline<number>(1);
		b.step(1, 10);
		b.step(1, 11);
		expect(b.step(2, 11)).toEqual({ prev: null, fresh: true }); // stale V
		expect(b.step(2, 12)).toEqual({ prev: null, fresh: false }); // snapshot V+1: no cue
		expect(b.step(2, 13)).toEqual({ prev: 12, fresh: false }); // V+2: cue
	});
});

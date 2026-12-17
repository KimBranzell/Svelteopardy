import { describe, expect, test } from 'vitest';
import { createSoundQueue, mergePatch, type SoundPatch } from './soundQueue.ts';

describe('soundQueue', () => {
	test('merge: last wins, variants merge', () => {
		expect(
			mergePatch(
				{ type: 'setSound', volume: 3, variants: { wrong: 0 } },
				{ type: 'setSound', volume: 5, variants: { select: 2 } }
			)
		).toEqual({ type: 'setSound', volume: 5, variants: { wrong: 0, select: 2 } });
	});

	test('in flight + two changes -> one follow-up with the latest values', async () => {
		const sent: SoundPatch[] = [];
		let release!: () => void;
		let idle = 0;
		const q = createSoundQueue(
			(p) => {
				sent.push(p);
				return sent.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
			},
			() => idle++
		);
		q.push({ type: 'setSound', volume: 1 });
		q.push({ type: 'setSound', volume: 2 });
		q.push({ type: 'setSound', volume: 3, music: 1 });
		expect(sent).toHaveLength(1);
		release();
		await new Promise((r) => setTimeout(r, 0));
		expect(sent).toEqual([
			{ type: 'setSound', volume: 1 },
			{ type: 'setSound', volume: 3, music: 1 }
		]);
		expect(idle).toBe(1);
		expect(q.busy).toBe(false);
	});

	test('latest reflects queued and in-flight changes, null when idle', async () => {
		let release!: () => void;
		const q = createSoundQueue(
			() => new Promise<void>((r) => (release = r)),
			() => {}
		);
		expect(q.latest).toBeNull();
		q.push({ type: 'setSound', variants: { wrong: 1 }, on: false });
		expect(q.latest).toEqual({ type: 'setSound', variants: { wrong: 1 }, on: false });
		q.push({ type: 'setSound', variants: { wrong: 0 }, on: true });
		expect(q.latest).toEqual({ type: 'setSound', variants: { wrong: 0 }, on: true });
		release();
		await new Promise((r) => setTimeout(r, 0));
		release();
		await new Promise((r) => setTimeout(r, 0));
		expect(q.latest).toBeNull();
	});

	test('a rejecting send still sends later changes and reaches idle', async () => {
		const sent: SoundPatch[] = [];
		let idle = 0;
		const q = createSoundQueue(
			(p) => {
				sent.push(p);
				return sent.length === 1 ? Promise.reject(new Error('x')) : Promise.resolve();
			},
			() => idle++
		);
		q.push({ type: 'setSound', volume: 1 });
		q.push({ type: 'setSound', volume: 2 });
		await new Promise((r) => setTimeout(r, 0));
		expect(sent).toHaveLength(2);
		expect(idle).toBe(1);
		expect(q.busy).toBe(false);
	});
});

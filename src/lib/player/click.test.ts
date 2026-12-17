import { describe, expect, it, vi } from 'vitest';
import type { AudioContextLike } from '../sound/engine.ts';
import { createClick } from './click.ts';

function fakeCtx(state = 'running') {
	const log: string[] = [];
	const param = () => ({
		value: 0,
		setValueAtTime: vi.fn(),
		exponentialRampToValueAtTime: vi.fn(),
		linearRampToValueAtTime: vi.fn(),
		cancelScheduledValues: vi.fn()
	});
	const ctx = {
		currentTime: 1,
		state,
		sampleRate: 44100,
		destination: { connect: vi.fn(), disconnect: vi.fn() },
		createOscillator: () => ({
			type: '',
			frequency: param(),
			onended: null,
			connect: vi.fn(),
			disconnect: () => log.push('osc.disconnect'),
			start: () => log.push('start'),
			stop: () => log.push('stop')
		}),
		createGain: () => ({
			gain: param(),
			connect: vi.fn(),
			disconnect: () => log.push('gain.disconnect')
		}),
		createBiquadFilter: vi.fn(),
		createBuffer: vi.fn(),
		createBufferSource: vi.fn(),
		resume: vi.fn(async () => {})
	};
	return { ctx: ctx as unknown as AudioContextLike, raw: ctx, log };
}

describe('createClick', () => {
	it('creates the context lazily, once, and reuses it', () => {
		const { ctx, log } = fakeCtx();
		const make = vi.fn(() => ctx);
		const click = createClick(make);
		expect(make).not.toHaveBeenCalled();
		click.play();
		click.play();
		expect(make).toHaveBeenCalledTimes(1);
		expect(log.filter((l) => l === 'start')).toHaveLength(2);
		expect(log.filter((l) => l === 'stop')).toHaveLength(2);
	});

	it('resumes a suspended context', () => {
		const { ctx, raw } = fakeCtx('suspended');
		createClick(() => ctx).play();
		expect(raw.resume).toHaveBeenCalled();
	});

	it('is silent when there is no Web Audio or the factory throws', () => {
		expect(() => createClick(() => null).play()).not.toThrow();
		const make = vi.fn(() => {
			throw new Error('refused');
		});
		const click = createClick(make);
		expect(() => click.play()).not.toThrow();
		expect(() => click.play()).not.toThrow();
	});

	it('never throws when the nodes fail', () => {
		const { raw } = fakeCtx();
		raw.createOscillator = () => {
			throw new Error('boom');
		};
		expect(() => createClick(() => raw as unknown as AudioContextLike).play()).not.toThrow();
	});
});

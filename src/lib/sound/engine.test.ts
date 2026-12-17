import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOUND_IDS, SOUND_VARIANTS } from '../game/constants.ts';
import type { SoundId } from '../game/types.ts';
import type { Cue } from './cues.ts';
import { createEngine, type AudioContextLike, type Engine } from './engine.ts';

class FakeParam {
	value = 0;
	target: number | null = null;
	setValueAtTime(v: number) {
		this.value = v;
	}
	exponentialRampToValueAtTime() {}
	linearRampToValueAtTime(v: number) {
		this.target = v;
	}
	cancelScheduledValues() {}
}
class FakeNode {
	connected: unknown[] = [];
	disconnected = 0;
	connect(d: unknown) {
		this.connected.push(d);
	}
	disconnect() {
		this.disconnected++;
	}
}
class FakeSource extends FakeNode {
	type = 'sine';
	onended: (() => void) | null = null;
	frequency = new FakeParam();
	buffer: unknown = null;
	startedAt: number | null = null;
	stoppedAt: number | null | undefined = undefined;
	stopCalls = 0;
	start(when?: number) {
		this.startedAt = when ?? 0;
	}
	stop(when?: number) {
		this.stopCalls++;
		this.stoppedAt = when ?? null;
	}
}
class FakeGain extends FakeNode {
	gain = new FakeParam();
}
class FakeFilter extends FakeNode {
	type = 'lowpass';
	frequency = new FakeParam();
	Q = new FakeParam();
}

function makeCtx(state = 'running') {
	const sources: FakeSource[] = [];
	const gains: FakeGain[] = [];
	const ctx = {
		currentTime: 1,
		state,
		sampleRate: 100,
		destination: new FakeNode(),
		createOscillator() {
			const o = new FakeSource();
			sources.push(o);
			return o;
		},
		createBufferSource() {
			const o = new FakeSource();
			sources.push(o);
			return o;
		},
		createGain() {
			const g = new FakeGain();
			gains.push(g);
			return g;
		},
		createBiquadFilter: () => new FakeFilter(),
		createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })
	};
	return { ctx, sources, gains, node: ctx as unknown as AudioContextLike };
}

const ALL_CUES: Cue[] = [
	{ kind: 'boardFill', tiles: 12 },
	{ kind: 'select' },
	{ kind: 'buzzOpen' },
	{ kind: 'buzz', pitch: 3 },
	{ kind: 'correct' },
	{ kind: 'wrong' },
	{ kind: 'wager' },
	{ kind: 'roundJingle' },
	{ kind: 'winner' },
	{ kind: 'join' },
	{ kind: 'revealRoll' },
	{ kind: 'scoreRoll', delay: 0.35 }
];

const choiceOf = (v: number) =>
	Object.fromEntries(SOUND_IDS.map((id) => [id, v])) as Record<SoundId, number>;

let h: ReturnType<typeof makeCtx>;
let engine: Engine;
beforeEach(() => {
	vi.useFakeTimers();
	h = makeCtx();
	engine = createEngine(h.node, { random: () => 0.5 });
});
afterEach(() => vi.useRealTimers());

describe('cues', () => {
	for (let v = 0; v < SOUND_VARIANTS; v++)
		for (const cue of ALL_CUES)
			it(`${cue.kind} variant ${v} makes sources that stop`, () => {
				engine.setChoice(choiceOf(v), 0);
				engine.play(cue);
				expect(h.sources.length).toBeGreaterThan(0);
				for (const s of h.sources) {
					expect(s.startedAt).not.toBeNull();
					expect(s.stoppedAt).toBeGreaterThan(s.startedAt as number);
				}
			});

	it('tick and timeUp make sources for every variant', () => {
		for (let v = 0; v < SOUND_VARIANTS; v++) {
			engine.setChoice(choiceOf(v), 0);
			const before = h.sources.length;
			engine.tick(2);
			const mid = h.sources.length;
			engine.timeUp(5);
			expect(mid).toBeGreaterThan(before);
			expect(h.sources.length).toBeGreaterThan(mid);
		}
	});

	it('boardFill plays one blip per tile', () => {
		engine.setChoice(choiceOf(0), 0);
		engine.play({ kind: 'boardFill', tiles: 5 });
		expect(h.sources).toHaveLength(5);
	});

	it('setChoice selects the recipe', () => {
		const counts = [0, 1, 2].map((v) => {
			const x = makeCtx();
			const e = createEngine(x.node, { random: () => 0.5 });
			e.setChoice(choiceOf(v), 0);
			e.play({ kind: 'correct' });
			return x.sources.length;
		});
		expect(new Set(counts).size).toBe(3);
	});

	it('buzz pitch changes the frequency', () => {
		engine.setChoice(choiceOf(0), 0);
		engine.play({ kind: 'buzz', pitch: 0 }, 2);
		const a = h.sources[0].frequency.value;
		engine.play({ kind: 'buzz', pitch: 4 }, 2);
		const b = h.sources[3].frequency.value;
		expect(b).toBeGreaterThan(a);
	});

	it('scoreRoll starts after its delay', () => {
		engine.play({ kind: 'scoreRoll', delay: 0.5 }, 10);
		expect(Math.min(...h.sources.map((s) => s.startedAt as number))).toBeCloseTo(10.5);
	});

	it('disconnects sources once they end', () => {
		engine.play({ kind: 'select' });
		const s = h.sources[0];
		s.onended?.();
		expect(s.disconnected).toBeGreaterThan(0);
	});

	it('does not throw on a suspended context', () => {
		const x = makeCtx('suspended');
		const e = createEngine(x.node);
		expect(() => e.play({ kind: 'winner' })).not.toThrow();
		expect(() => e.startLobby()).not.toThrow();
	});

	it('is deterministic with an injected random', () => {
		const run = () => {
			const x = makeCtx();
			const e = createEngine(x.node, { random: () => 0.25 });
			e.setChoice(choiceOf(1), 0);
			e.play({ kind: 'boardFill', tiles: 8 }, 3);
			return x.sources.map((s) => s.frequency.value);
		};
		expect(run()).toEqual(run());
	});
});

describe('level', () => {
	it('is silent when off', () => {
		engine.setLevel(false, 8);
		expect(h.gains[0].gain.target).toBe(0);
	});
	it('is (volume/10)**2 when on', () => {
		engine.setLevel(true, 5);
		expect(h.gains[0].gain.target).toBe(0.25);
	});
});

describe('music', () => {
	it('stopMusic stops every music source and the scheduler', () => {
		engine.startMusic(0);
		expect(h.sources.length).toBeGreaterThan(0);
		engine.stopMusic();
		for (const s of h.sources) expect(s.stopCalls).toBeGreaterThan(0);
		const n = h.sources.length;
		h.ctx.currentTime += 5;
		vi.advanceTimersByTime(1000);
		expect(h.sources).toHaveLength(n);
	});

	it('startMusic twice stops the first run and does not double the sources', () => {
		engine.startMusic(0);
		const first = [...h.sources];
		engine.startMusic(0);
		for (const s of first) expect(s.stopCalls).toBeGreaterThan(0);
		const second = h.sources.slice(first.length);
		expect(second).toHaveLength(first.length);
		h.ctx.currentTime += 3;
		vi.advanceTimersByTime(100);
		for (const s of first) expect(s.stopCalls).toBeGreaterThan(0);
	});

	it('startMusic at the end schedules nothing', () => {
		engine.startMusic(30000);
		expect(h.sources).toHaveLength(0);
	});

	it('startMusic(20000) lands its closing hit at currentTime + 10', () => {
		engine.startMusic(20000);
		const starts = h.sources.map((s) => s.startedAt as number);
		expect(starts.some((t) => Math.abs(t - 11) < 1e-9)).toBe(true);
		expect(Math.min(...starts)).toBeGreaterThanOrEqual(1 - 1e-9);
	});

	it('schedules beats with a look-ahead, not all at once', () => {
		engine.startMusic(0);
		const first = h.sources.length;
		const lateBeats = h.sources.filter(
			(s) => (s.startedAt as number) > 5 && (s.startedAt as number) < 30
		);
		expect(lateBeats).toHaveLength(0);
		h.ctx.currentTime += 3;
		vi.advanceTimersByTime(100);
		expect(h.sources.length).toBeGreaterThan(first);
	});

	it('skips beats that fell far behind instead of replaying them as a burst', () => {
		engine.startMusic(0);
		const n = h.sources.length;
		h.ctx.currentTime += 20; // tab was throttled for 20 s
		vi.advanceTimersByTime(100);
		const fresh = h.sources.slice(n);
		expect(fresh.length).toBeGreaterThan(0);
		for (const s of fresh) expect(s.startedAt as number).toBeGreaterThanOrEqual(20 - 0.1 - 1e-9);
	});

	it('preview of music does not change the choice and a new preview stops the old', () => {
		engine.setChoice(choiceOf(0), 2);
		engine.preview('music', 0);
		const first = [...h.sources];
		expect(first.length).toBeGreaterThan(0);
		engine.preview('select', 1);
		for (const s of first) expect(s.stopCalls).toBeGreaterThan(0);
		engine.startMusic(20000);
		// style 2 bells are 3 oscillators; style 0 starts with a triangle bass: just check it runs
		expect(h.sources.length).toBeGreaterThan(first.length);
	});

	it('previews every sound variant', () => {
		for (const id of [...SOUND_IDS, 'music' as const])
			for (let v = 0; v < SOUND_VARIANTS; v++) {
				const before = h.sources.length;
				engine.preview(id, v);
				expect(h.sources.length).toBeGreaterThan(before);
			}
	});
});

describe('lobby', () => {
	it('loops with look-ahead and stopLobby stops sources and scheduler', () => {
		engine.startLobby();
		const first = h.sources.length;
		expect(first).toBeGreaterThan(0);
		h.ctx.currentTime += 4;
		vi.advanceTimersByTime(100);
		expect(h.sources.length).toBeGreaterThan(first);
		engine.stopLobby();
		for (const s of h.sources) expect(s.stopCalls).toBeGreaterThan(0);
		const n = h.sources.length;
		h.ctx.currentTime += 10;
		vi.advanceTimersByTime(1000);
		expect(h.sources).toHaveLength(n);
	});
});

describe('lobby after a stall', () => {
	it('skips missed beats', () => {
		engine.startLobby();
		const n = h.sources.length;
		h.ctx.currentTime += 20;
		vi.advanceTimersByTime(100);
		const fresh = h.sources.slice(n);
		expect(fresh.length).toBeGreaterThan(0);
		for (const s of fresh) expect(s.startedAt as number).toBeGreaterThanOrEqual(20 - 0.1 - 1e-9);
	});
});

describe('close', () => {
	it('stops everything and ignores later cues', () => {
		engine.startLobby();
		engine.close();
		const n = h.sources.length;
		engine.play({ kind: 'winner' });
		expect(h.sources).toHaveLength(n);
		for (const s of h.sources) expect(s.stopCalls).toBeGreaterThan(0);
	});
});

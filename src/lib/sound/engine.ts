import { FINAL_ANSWER_MS, SOUND_VARIANTS, VOLUME_MAX } from '../game/constants.ts';
import type { SoundId } from '../game/types.ts';
import type { Cue } from './cues.ts';
import {
	CUE_RECIPES,
	LOBBY_BEAT_S,
	MUSIC_BEATS,
	MUSIC_BEAT_S,
	MUSIC_LOOP_S,
	join,
	lobbyBeat,
	musicBeat,
	musicClose,
	revealRoll,
	scoreRoll,
	type NoiseOpts,
	type Synth,
	type ToneOpts
} from './recipes.ts';

/* Minimal structural slice of the Web Audio API, so tests can pass a fake. */
export interface ParamLike {
	value: number;
	setValueAtTime(v: number, t: number): unknown;
	exponentialRampToValueAtTime(v: number, t: number): unknown;
	linearRampToValueAtTime(v: number, t: number): unknown;
	cancelScheduledValues(t: number): unknown;
}
export interface NodeLike {
	connect(dest: NodeLike | ParamLike): unknown;
	disconnect(): void;
}
export interface SourceLike extends NodeLike {
	onended: ((ev: Event) => unknown) | null;
	start(when?: number, offset?: number): void;
	stop(when?: number): void;
}
export interface OscillatorLike extends SourceLike {
	type: string;
	frequency: ParamLike;
}
export interface GainLike extends NodeLike {
	gain: ParamLike;
}
export interface FilterLike extends NodeLike {
	type: string;
	frequency: ParamLike;
	Q: ParamLike;
}
export interface BufferLike {
	getChannelData(channel: number): Float32Array;
}
export interface BufferSourceLike extends SourceLike {
	buffer: BufferLike | null;
}
export interface AudioContextLike {
	readonly currentTime: number;
	readonly state: string;
	readonly sampleRate: number;
	readonly destination: NodeLike;
	createOscillator(): OscillatorLike;
	createGain(): GainLike;
	createBiquadFilter(): FilterLike;
	createBuffer(channels: number, length: number, sampleRate: number): BufferLike;
	createBufferSource(): BufferSourceLike;
	/** Used when present, to keep stacked cues from clipping. */
	createDynamicsCompressor?(): NodeLike & {
		threshold: ParamLike;
		ratio: ParamLike;
	};
	resume?(): Promise<void>;
	close?(): Promise<void>;
}

export interface Engine {
	setLevel(on: boolean, volume: number): void;
	setChoice(variants: Record<SoundId, number>, music: number): void;
	play(cue: Cue, at?: number): void;
	preview(id: SoundId | 'music', variant: number): void;
	tick(at: number): void;
	timeUp(at: number): void;
	startMusic(offsetMs: number): void;
	stopMusic(): void;
	startLobby(): void;
	stopLobby(): void;
	close(): void;
}

export interface EngineOptions {
	random?: () => number;
}

const LEAD = 0.03; // start "now" slightly ahead so nothing is scheduled in the past
const RAMP = 0.03; // master gain ramp, under the 50 ms limit
const HORIZON = 0.3; // look-ahead for looping music
const PUMP_MS = 100;
const STALE = 0.1; // beats older than this are skipped, so a throttled tab doesn't replay a burst
const PREVIEW_MUSIC_FROM_MS = FINAL_ANSWER_MS - 10000;

/** Sources of one kind of sound, so they can be stopped together. */
interface Bucket {
	sources: Map<SourceLike, NodeLike[]>;
	timer: ReturnType<typeof setInterval> | null;
}
const newBucket = (): Bucket => ({ sources: new Map(), timer: null });

const clampVariant = (v: number): number =>
	Number.isInteger(v) && v >= 0 && v < SOUND_VARIANTS ? v : 0;

export function createEngine(ctx: AudioContextLike, opts: EngineOptions = {}): Engine {
	const random = opts.random ?? Math.random;
	const oneshot = newBucket();
	const musicBucket = newBucket();
	const lobbyBucket = newBucket();
	const previewBucket = newBucket();
	const buckets = [oneshot, musicBucket, lobbyBucket, previewBucket];
	let closed = false;
	let noiseBuf: BufferLike | null = null;

	const master = ctx.createGain();
	master.gain.value = 0;
	const comp = ctx.createDynamicsCompressor?.();
	if (comp) {
		comp.threshold.value = -14;
		comp.ratio.value = 4;
		master.connect(comp);
		comp.connect(ctx.destination);
	} else master.connect(ctx.destination);

	let choice: Record<SoundId, number> | null = null;
	let musicStyle = 0;
	const variantOf = (id: SoundId): number => clampVariant(choice?.[id] ?? 0);

	function track(src: SourceLike, nodes: NodeLike[], bucket: Bucket) {
		bucket.sources.set(src, nodes);
		src.onended = () => {
			bucket.sources.delete(src);
			for (const n of [src, ...nodes]) {
				try {
					n.disconnect();
				} catch {
					/* already gone */
				}
			}
		};
	}

	function stopBucket(bucket: Bucket) {
		if (bucket.timer !== null) {
			clearInterval(bucket.timer);
			bucket.timer = null;
		}
		for (const [src, nodes] of bucket.sources) {
			try {
				src.stop();
			} catch {
				/* not started or already stopped */
			}
			src.onended = null;
			for (const n of [src, ...nodes]) {
				try {
					n.disconnect();
				} catch {
					/* already gone */
				}
			}
		}
		bucket.sources.clear();
	}

	function env(g: GainLike, t: number, a: number, peak: number, d: number, sus = 0) {
		g.gain.setValueAtTime(0.0001, t);
		g.gain.exponentialRampToValueAtTime(peak, t + a);
		g.gain.exponentialRampToValueAtTime(Math.max(sus, 0.0001), t + a + d);
	}

	function synthFor(bucket: Bucket): Synth {
		const s: Synth = {
			tone(f: number, t: number, d: number, o: ToneOpts = {}) {
				const g = ctx.createGain();
				const osc = ctx.createOscillator();
				osc.type = o.type || 'sine';
				osc.frequency.setValueAtTime(f, t);
				if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || d));
				const nodes: NodeLike[] = [g];
				if (o.vib) {
					const l = ctx.createOscillator();
					const lg = ctx.createGain();
					l.frequency.value = o.vib;
					lg.gain.value = f * 0.015;
					l.connect(lg);
					lg.connect(osc.frequency);
					l.start(t);
					l.stop(t + d + 0.1);
					track(l, [lg], bucket);
				}
				let out: NodeLike = osc;
				if (o.lp) {
					const fl = ctx.createBiquadFilter();
					fl.type = 'lowpass';
					fl.frequency.setValueAtTime(o.lp, t);
					if (o.lpTo) fl.frequency.exponentialRampToValueAtTime(o.lpTo, t + d);
					fl.Q.value = o.q || 1;
					out.connect(fl);
					out = fl;
					nodes.push(fl);
				}
				out.connect(g);
				g.connect(master);
				if (o.hold) {
					g.gain.setValueAtTime(0.0001, t);
					g.gain.exponentialRampToValueAtTime(o.g || 0.2, t + (o.a || 0.01));
					g.gain.setValueAtTime(o.g || 0.2, t + d - 0.08);
					g.gain.exponentialRampToValueAtTime(0.0001, t + d);
				} else env(g, t, o.a || 0.005, o.g || 0.25, d);
				osc.start(t);
				osc.stop(t + d + 0.05);
				track(osc, nodes, bucket);
			},
			bell(f, t, d = 0.7, g = 0.22) {
				s.tone(f, t, d, { g });
				s.tone(f * 2, t, d * 0.6, { g: g * 0.35 });
				s.tone(f * 3.01, t, d * 0.3, { g: g * 0.12 });
			},
			brass(f, t, d, g = 0.13) {
				s.tone(f, t, d, { type: 'sawtooth', g, a: 0.03, lp: 900, lpTo: 2400, hold: true });
				s.tone(f * 1.005, t, d, { type: 'sawtooth', g: g * 0.7, a: 0.03, lp: 1200, hold: true });
			},
			noise(t: number, d: number, o: NoiseOpts = {}) {
				if (!noiseBuf) {
					noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
					const a = noiseBuf.getChannelData(0);
					for (let i = 0; i < a.length; i++) a[i] = random() * 2 - 1;
				}
				const src = ctx.createBufferSource();
				src.buffer = noiseBuf;
				const f = ctx.createBiquadFilter();
				f.type = o.type || 'bandpass';
				f.Q.value = o.q || 1.2;
				f.frequency.setValueAtTime(o.f || 1500, t);
				if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + d);
				const g = ctx.createGain();
				if (o.swell) {
					g.gain.setValueAtTime(0.0001, t);
					g.gain.exponentialRampToValueAtTime(o.g || 0.2, t + d);
					g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.03);
				} else env(g, t, o.a || 0.003, o.g || 0.2, d);
				src.connect(f);
				f.connect(g);
				g.connect(master);
				src.start(t, random());
				src.stop(t + d + 0.05);
				track(src, [f, g], bucket);
			},
			random
		};
		return s;
	}

	const oneshotSynth = synthFor(oneshot);
	const musicSynth = synthFor(musicBucket);
	const lobbySynth = synthFor(lobbyBucket);
	const previewSynth = synthFor(previewBucket);

	function wake() {
		if (ctx.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
	}
	const soon = () => ctx.currentTime + LEAD;

	/** Final music from `offsetMs` into the loop; the closing hit lands at the loop's end. */
	function runMusic(bucket: Bucket, s: Synth, style: number, offsetMs: number, pad: number) {
		stopBucket(bucket);
		const from = offsetMs / 1000;
		if (!(from < MUSIC_LOOP_S)) return;
		const t0 = ctx.currentTime + pad - Math.max(from, 0);
		const at = (sec: number) => t0 + sec;
		let b = Math.ceil(Math.max(from, 0) / MUSIC_BEAT_S - 1e-9);
		musicClose(s, style, t0 + MUSIC_LOOP_S);
		const pump = () => {
			const horizon = ctx.currentTime + HORIZON;
			while (b < MUSIC_BEATS && at(b * MUSIC_BEAT_S) < horizon) {
				if (at(b * MUSIC_BEAT_S) >= ctx.currentTime - STALE) musicBeat(s, style, b, at);
				b++;
			}
			if (b >= MUSIC_BEATS && bucket.timer !== null) {
				clearInterval(bucket.timer);
				bucket.timer = null;
			}
		};
		pump();
		if (b < MUSIC_BEATS) bucket.timer = setInterval(pump, PUMP_MS);
	}

	function playCue(cue: Cue, t: number, s: Synth) {
		switch (cue.kind) {
			case 'boardFill':
				CUE_RECIPES.boardFill[variantOf('boardFill')](s, t, cue.tiles);
				break;
			case 'buzz':
				CUE_RECIPES.buzz[variantOf('buzz')](s, t, cue.pitch);
				break;
			case 'select':
			case 'buzzOpen':
			case 'correct':
			case 'wrong':
			case 'wager':
			case 'roundJingle':
			case 'winner':
				CUE_RECIPES[cue.kind][variantOf(cue.kind)](s, t);
				break;
			case 'join':
				join(s, t);
				break;
			case 'revealRoll':
				revealRoll(s, t);
				break;
			case 'scoreRoll':
				scoreRoll(s, t + cue.delay);
				break;
		}
	}

	return {
		setLevel(on, volume) {
			const target = on ? (Math.min(Math.max(volume, 0), VOLUME_MAX) / VOLUME_MAX) ** 2 : 0;
			const t = ctx.currentTime;
			master.gain.cancelScheduledValues(t);
			master.gain.setValueAtTime(master.gain.value, t);
			master.gain.linearRampToValueAtTime(target, t + RAMP);
		},
		setChoice(variants, music) {
			choice = { ...variants };
			musicStyle = clampVariant(music);
		},
		play(cue, at) {
			if (closed) return;
			wake();
			playCue(cue, at ?? soon(), oneshotSynth);
		},
		preview(id, variant) {
			if (closed) return;
			wake();
			stopBucket(previewBucket);
			const v = clampVariant(variant);
			const t = soon();
			const s = previewSynth;
			if (id === 'music') {
				runMusic(previewBucket, s, v, PREVIEW_MUSIC_FROM_MS, LEAD);
			} else if (id === 'tick') {
				const r = CUE_RECIPES.tick[v];
				for (let k = 0; k < 3; k++) r.tick(s, t + k * 0.5);
				r.timeUp(s, t + 1.5);
			} else if (id === 'boardFill') {
				CUE_RECIPES.boardFill[v](s, t, 30);
			} else if (id === 'buzz') {
				CUE_RECIPES.buzz[v](s, t, 0);
			} else {
				CUE_RECIPES[id][v](s, t);
			}
		},
		tick(at) {
			if (closed) return;
			wake();
			CUE_RECIPES.tick[variantOf('tick')].tick(oneshotSynth, at);
		},
		timeUp(at) {
			if (closed) return;
			wake();
			CUE_RECIPES.tick[variantOf('tick')].timeUp(oneshotSynth, at);
		},
		startMusic(offsetMs) {
			if (closed) return;
			wake();
			runMusic(musicBucket, musicSynth, musicStyle, offsetMs, 0);
		},
		stopMusic() {
			stopBucket(musicBucket);
		},
		startLobby() {
			if (closed) return;
			wake();
			stopBucket(lobbyBucket);
			const t0 = ctx.currentTime + 0.05;
			let b = 0;
			const pump = () => {
				const horizon = ctx.currentTime + HORIZON;
				while (t0 + b * LOBBY_BEAT_S < horizon) {
					const at = t0 + b * LOBBY_BEAT_S;
					if (at >= ctx.currentTime - STALE) lobbyBeat(lobbySynth, b, at);
					b++;
				}
			};
			pump();
			lobbyBucket.timer = setInterval(pump, PUMP_MS);
		},
		stopLobby() {
			stopBucket(lobbyBucket);
		},
		close() {
			if (closed) return;
			closed = true;
			for (const b of buckets) stopBucket(b);
			try {
				master.disconnect();
			} catch {
				/* already gone */
			}
			ctx.close?.()?.catch?.(() => {});
		}
	};
}

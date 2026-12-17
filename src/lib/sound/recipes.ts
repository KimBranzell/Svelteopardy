/**
 * Sound recipes, ported from the owner-approved audition page
 * docs/superpowers/sound/2026-12-17-ljudval.html. Notes, timing and timbre are the file's;
 * the engine supplies the synth primitives and does all scheduling.
 */

import { FINAL_ANSWER_MS } from '../game/constants.ts';

export interface ToneOpts {
	type?: string;
	to?: number;
	glide?: number;
	vib?: number;
	lp?: number;
	lpTo?: number;
	q?: number;
	hold?: boolean;
	g?: number;
	a?: number;
}

export interface NoiseOpts {
	type?: string;
	q?: number;
	f?: number;
	to?: number;
	g?: number;
	a?: number;
	swell?: boolean;
}

export interface Synth {
	tone(f: number, t: number, d: number, o?: ToneOpts): void;
	bell(f: number, t: number, d?: number, g?: number): void;
	brass(f: number, t: number, d: number, g?: number): void;
	noise(t: number, d: number, o?: NoiseOpts): void;
	random(): number;
}

export type Recipe<A extends unknown[] = []> = (s: Synth, t: number, ...a: A) => void;

/** MIDI note number to Hz. */
export const m = (n: number): number => 440 * 2 ** ((n - 69) / 12);

const PENTA = [0, 2, 4, 7, 9];
export const pent = (i: number, base = 72): number =>
	base + PENTA[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5);

export interface TickRecipe {
	tick: Recipe;
	timeUp: Recipe;
}

export interface CueRecipes {
	boardFill: Recipe<[number]>[];
	select: Recipe[];
	buzzOpen: Recipe[];
	buzz: Recipe<[number]>[];
	correct: Recipe[];
	wrong: Recipe[];
	tick: TickRecipe[];
	wager: Recipe[];
	roundJingle: Recipe[];
	winner: Recipe[];
}

export const CUE_RECIPES: CueRecipes = {
	boardFill: [
		(s, t, tiles) => {
			for (let i = 0; i < tiles; i++)
				s.tone(m(pent(i % 15, 67)), t + i * 0.028, 0.07, { type: 'square', g: 0.06, lp: 3000 });
		},
		(s, t, tiles) => {
			for (let i = 0; i < tiles; i++)
				s.tone(m(pent(Math.floor(s.random() * 12), 72)), t + i * 0.024, 0.12, {
					type: 'triangle',
					g: 0.09
				});
			s.bell(m(84), t + 0.78, 0.9, 0.12);
		},
		(s, t, tiles) => {
			for (let i = 0; i < tiles; i++)
				s.tone(m(pent(i % 10, i % 2 ? 76 : 64)), t + i * 0.026, 0.08, {
					type: 'triangle',
					g: 0.08
				});
			[72, 76, 79, 84].forEach((n, k) => s.bell(m(n), t + 0.82 + k * 0.02, 1.0, 0.08));
		}
	],
	select: [
		(s, t) => {
			s.noise(t, 0.32, { f: 400, to: 5000, g: 0.25, swell: true });
			s.tone(600, t + 0.05, 0.3, { to: 1250, g: 0.12 });
		},
		(s, t) => {
			s.tone(220, t, 0.35, { type: 'sawtooth', to: 880, g: 0.12, lp: 500, lpTo: 4000 });
			s.noise(t, 0.25, { f: 2000, to: 6000, g: 0.08 });
		},
		(s, t) => {
			s.noise(t, 0.18, { f: 800, to: 6000, g: 0.22, swell: true });
			s.bell(m(88), t + 0.18, 0.6, 0.14);
		}
	],
	buzzOpen: [
		(s, t) => {
			s.bell(m(76), t, 0.4, 0.13);
			s.bell(m(83), t + 0.09, 0.5, 0.13);
		},
		(s, t) => {
			s.noise(t, 0.03, { f: 3000, g: 0.3, q: 4 });
			s.tone(1760, t + 0.02, 0.06, { type: 'square', g: 0.04 });
		},
		(s, t) => {
			[64, 71, 76].forEach((n) => s.tone(m(n), t, 0.6, { type: 'triangle', g: 0.07, a: 0.2 }));
		}
	],
	buzz: [
		(s, t, p) => s.bell(m(pent(p, 72)), t, 0.8, 0.24),
		(s, t, p) => {
			s.tone(m(pent(p, 72)), t, 0.18, { type: 'square', g: 0.08, vib: 12 });
			s.tone(m(pent(p, 72) + 12), t + 0.06, 0.16, { type: 'square', g: 0.05 });
		},
		(s, t, p) => {
			s.tone(m(pent(p, 69)), t, 1.0, { g: 0.22, vib: 6 });
			s.tone(m(pent(p, 69)) * 4, t, 0.25, { g: 0.04 });
		}
	],
	correct: [
		(s, t) => {
			[
				[60, 64, 67],
				[60, 64, 67],
				[65, 69, 72, 77]
			].forEach((ch, k) =>
				ch.forEach((n) => s.brass(m(n), t + [0, 0.12, 0.26][k], [0.1, 0.12, 0.6][k]))
			);
		},
		(s, t) => {
			[72, 76, 79, 84, 88].forEach((n, k) =>
				s.tone(m(n), t + k * 0.06, 0.35, { type: 'triangle', g: 0.13 })
			);
			s.noise(t + 0.3, 0.3, { f: 8000, g: 0.05, type: 'highpass' });
		},
		(s, t) => {
			[79, 84, 91].forEach((n, k) => s.bell(m(n), t + k * 0.13, 0.7, 0.18));
		}
	],
	wrong: [
		(s, t) => s.tone(220, t, 0.5, { type: 'sawtooth', to: 100, g: 0.18, lp: 700, lpTo: 250 }),
		(s, t) => {
			s.tone(m(58), t, 0.28, { type: 'sawtooth', g: 0.14, lp: 400, lpTo: 1400, vib: 5 });
			s.tone(m(55), t + 0.3, 0.5, {
				type: 'sawtooth',
				to: m(53),
				g: 0.14,
				lp: 1400,
				lpTo: 300,
				vib: 5
			});
		},
		(s, t) => {
			s.tone(m(46), t, 0.16, { type: 'square', g: 0.08, lp: 900 });
			s.tone(m(43), t + 0.18, 0.28, { type: 'square', g: 0.08, lp: 700 });
		}
	],
	// The file plays three ticks 0.5 s apart and then a closing signal 1.5 s after the first.
	tick: [
		{
			tick: (s, t) => s.noise(t, 0.04, { f: 1800, q: 6, g: 0.35 }),
			timeUp: (s, t) => {
				s.tone(m(64), t, 0.25, { type: 'triangle', g: 0.12 });
				s.tone(m(59), t + 0.28, 0.4, { type: 'triangle', g: 0.12 });
			}
		},
		{
			tick: (s, t) => s.tone(2200, t, 0.03, { g: 0.12 }),
			timeUp: (s, t) => s.bell(m(48), t, 1.2, 0.18)
		},
		{
			tick: (s, t) => s.tone(95, t, 0.18, { to: 60, g: 0.4 }),
			timeUp: (s, t) => {
				[67, 64, 60].forEach((n, k) =>
					s.tone(m(n), t + k * 0.1, 0.5, { type: 'triangle', g: 0.09 })
				);
			}
		}
	],
	wager: [
		(s, t) => {
			s.noise(t, 0.9, { f: 300, to: 6000, g: 0.18, swell: true });
			[60, 67, 72].forEach((n) =>
				s.tone(m(n), t, 0.9, { type: 'sawtooth', g: 0.05, lp: 300, lpTo: 3000, a: 0.85 })
			);
			[60, 64, 67, 72].forEach((n) => s.brass(m(n), t + 0.9, 0.7, 0.12));
		},
		(s, t) => {
			let x = 0;
			for (let k = 0; k < 22; k++) {
				x += 0.06 * (1 - k / 30);
				s.noise(t + x, 0.05, { f: 2500, q: 0.8, g: 0.12 + k * 0.006 });
			}
			[58, 62, 65, 70].forEach((n) => s.brass(m(n), t + x + 0.06, 0.8, 0.13));
			s.noise(t + x + 0.06, 0.8, { f: 7000, type: 'highpass', g: 0.08 });
		},
		(s, t) => {
			[57, 64, 69].forEach((n) => {
				s.tone(m(n), t, 0.7, { type: 'sawtooth', g: 0.06, lp: 200, lpTo: 5000 });
				s.tone(m(n + 12), t + 0.7, 0.7, { type: 'sawtooth', g: 0.06, lp: 3000, lpTo: 800 });
			});
		}
	],
	roundJingle: [
		(s, t) => {
			[72, 76, 79, 76, 84].forEach((n, k) =>
				s.tone(m(n), t + k * 0.14, 0.18, { type: 'square', g: 0.06, lp: 2500 })
			);
			[48, 55, 48, 60].forEach((n, k) =>
				s.tone(m(n), t + k * 0.18, 0.2, { type: 'triangle', g: 0.14 })
			);
			[72, 76, 79].forEach((n) => s.brass(m(n), t + 0.72, 0.5, 0.08));
		},
		(s, t) => {
			[84, 79, 76, 72, 76, 79].forEach((n, k) => s.bell(m(n), t + k * 0.1, 0.6, 0.12));
			[60, 64, 67, 72].forEach((n) =>
				s.tone(m(n), t + 0.65, 0.9, { type: 'triangle', g: 0.07, a: 0.05 })
			);
		},
		(s, t) => {
			[76, 79, 84, 83, 79, 84, 88].forEach((n, k) =>
				s.tone(m(n), t + k * 0.08, 0.09, { type: 'square', g: 0.06 })
			);
			s.tone(m(52), t, 0.6, { type: 'triangle', g: 0.12 });
		}
	],
	winner: [
		(s, t) => {
			const mel = [
				[67, 0, 0.15],
				[67, 0.18, 0.15],
				[67, 0.36, 0.15],
				[72, 0.54, 0.6],
				[71, 1.2, 0.2],
				[72, 1.42, 0.2],
				[76, 1.64, 1.2]
			];
			mel.forEach(([n, st, d]) => s.brass(m(n), t + st, d, 0.13));
			[48, 55, 60, 64].forEach((n) => s.brass(m(n), t + 1.64, 1.3, 0.07));
			s.noise(t + 1.64, 1.4, { f: 8000, type: 'highpass', g: 0.08, a: 0.005 });
		},
		(s, t) => {
			let k = 0;
			for (const base of [60, 65, 67, 72])
				for (const n of [0, 4, 7, 12]) {
					s.tone(m(base + n), t + k * 0.07, 0.3, { type: 'triangle', g: 0.1 });
					k++;
				}
			[72, 76, 79, 84].forEach((n) =>
				s.tone(m(n), t + k * 0.07, 1.6, { type: 'triangle', g: 0.07, a: 0.05 })
			);
		},
		(s, t) => {
			[
				[60, 64, 67],
				[65, 69, 72],
				[67, 71, 74, 79]
			].forEach((ch, k) =>
				ch.forEach((n) => s.brass(m(n), t + k * 0.25, k === 2 ? 1.0 : 0.2, 0.11))
			);
			for (let k = 0; k < 70; k++)
				s.noise(t + 0.5 + s.random() * 2.2, 0.02, {
					f: 1500 + s.random() * 2500,
					q: 1.5,
					g: 0.07 + s.random() * 0.06
				});
		}
	]
};

/* ---------- extras ---------- */

export const join: Recipe = (s, t) => {
	s.bell(m(79), t, 0.35, 0.12);
	s.bell(m(86), t + 0.07, 0.4, 0.1);
};

export const revealRoll: Recipe = (s, t) => {
	for (let k = 0; k < 18; k++)
		s.noise(t + k * 0.055, 0.05, { f: 2500, q: 0.8, g: 0.1 + k * 0.005 });
	s.noise(t + 1.0, 0.3, { f: 200, type: 'lowpass', g: 0.5 });
};

export const scoreRoll: Recipe = (s, t) => {
	for (let k = 0; k < 10; k++)
		s.tone(1200 + k * 60, t + k * 0.035, 0.025, { type: 'square', g: 0.03 });
};

/* ---------- final music ---------- */

/** The loop is FINAL_ANSWER_MS long; the closing hit lands exactly at its end. */
export const MUSIC_LOOP_S = FINAL_ANSWER_MS / 1000;
export const MUSIC_BEAT_S = 0.5;
export const MUSIC_BEATS = MUSIC_LOOP_S / MUSIC_BEAT_S;

const BASS_A = [45, 45, 52, 52, 50, 50, 52, 52];
const MEL_A = [76, null, 79, 76, 74, null, 72, 74, 76, null, 79, 81, 79, null, 76, null];
const WALK = [41, 45, 48, 50, 53, 50, 48, 45];
const BOX = [84, 88, 91, 88, 86, 83, 79, 83];

/** One beat `b` (0..MUSIC_BEATS-1) of music style 0..2; `at(sec)` maps loop seconds to context time. */
export function musicBeat(s: Synth, style: number, b: number, at: (sec: number) => number): void {
	const sec = b * MUSIC_BEAT_S;
	const bar = Math.floor(b / 8);
	const urgent = sec > 20;
	if (style === 0) {
		s.tone(m(BASS_A[b % 8] - 12), at(sec), 0.25, { type: 'triangle', g: 0.22 });
		s.noise(at(sec + 0.25), 0.03, { f: 3500, q: 6, g: urgent ? 0.22 : 0.14 });
		const n = MEL_A[(b * 2) % 16];
		const n2 = MEL_A[(b * 2 + 1) % 16];
		if (n) s.tone(m(n + (bar % 2 ? 2 : 0)), at(sec), 0.16, { type: 'triangle', g: 0.09, lp: 2500 });
		if (n2 && urgent) s.tone(m(n2 + 12), at(sec + 0.25), 0.1, { type: 'triangle', g: 0.05 });
	} else if (style === 1) {
		const sw = 0.33;
		s.tone(m(WALK[b % 8]), at(sec), 0.4, { type: 'sine', g: 0.3, lp: 600 });
		s.noise(at(sec + sw), 0.04, { f: 9000, type: 'highpass', g: 0.06 });
		s.noise(at(sec), 0.03, { f: 9000, type: 'highpass', g: 0.03 });
		if (b % 2 === 0)
			[65, 69, 72, 76].forEach((n) =>
				s.tone(m(n + (bar % 2 ? -2 : 0)), at(sec + sw), 0.25, { type: 'triangle', g: 0.03 })
			);
		if (urgent && b % 2) s.bell(m(84 + (b % 4)), at(sec), 0.2, 0.05);
	} else {
		s.bell(m(BOX[b % 8] - (bar % 2 ? 2 : 0)), at(sec), 0.6, 0.09);
		if (b % 2 === 0)
			s.tone(m(48 + (bar % 2 ? 5 : 0)), at(sec), 0.9, { type: 'triangle', g: 0.12, a: 0.03 });
		if (urgent) s.noise(at(sec + 0.25), 0.02, { f: 4000, q: 5, g: 0.1 });
	}
}

/** The closing hit, at time `t` (the loop's end). */
export function musicClose(s: Synth, style: number, t: number): void {
	const chords = [
		[57, 64, 69, 76],
		[53, 60, 65, 72],
		[60, 67, 72, 79]
	][style];
	chords.forEach((n) => s.brass(m(n), t, 0.7, 0.08));
	s.noise(t, 0.5, { f: 6000, type: 'highpass', g: 0.08 });
}

/** Number of music styles in the file. */
export const MUSIC_STYLES = 3;

/* ---------- lobby ---------- */

export const LOBBY_BEAT_S = 0.5;

/** One endless-loop beat of the file's lobby demo. */
export function lobbyBeat(s: Synth, b: number, t: number): void {
	s.tone(m([48, 52, 55, 52][b % 4]), t, 0.45, { type: 'triangle', g: 0.1 });
	if (b % 2 === 0) s.tone(m([72, 76, 74, 71][(b / 2) % 4]), t, 0.8, { g: 0.06, a: 0.05 });
}

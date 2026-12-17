import type { AudioContextLike } from '../sound/engine.ts';

const FREQUENCY_HZ = 2000;
const LENGTH_S = 0.015;
const LEVEL = 0.15;

/** The browser's AudioContext (Safari's prefixed one included), or null without Web Audio. */
function makeBrowserContext(): AudioContextLike | null {
	const w = globalThis as {
		AudioContext?: typeof AudioContext;
		webkitAudioContext?: typeof AudioContext;
	};
	const Ctor = w.AudioContext ?? w.webkitAudioContext;
	return Ctor ? (new Ctor() as unknown as AudioContextLike) : null;
}

let shared: ReturnType<typeof createClick> | null = null;
/** One click per page load, shared by the join form and the buzzer, so one tap unlocks both. */
export function browserClick(): ReturnType<typeof createClick> {
	return (shared ??= createClick(makeBrowserContext));
}

/**
 * The one sound on the phone (Ruling P3): a short, quiet click when the player's
 * own buzz is pressed. The context is created on the first tap (join, or the buzzer's
 * pointerup), which is the user activation iOS requires. Any failure means silence, never an error.
 */
export function createClick(make: () => AudioContextLike | null): {
	play(): void;
	unlock(): void;
} {
	let ctx: AudioContextLike | null = null;
	let failed = false;

	/** Create the context if needed and wake it; false when there is none. Never throws. */
	function ready(): AudioContextLike | null {
		if (failed) return null;
		try {
			ctx ??= make();
			if (!ctx) {
				failed = true;
				return null;
			}
			// 'interrupted' is Safari's state after a call or the lock screen.
			if (ctx.state !== 'running') ctx.resume?.()?.catch?.(() => {});
			return ctx;
		} catch {
			failed = true;
			return null;
		}
	}

	return {
		/** Call from a real user activation (pointerup, click, submit): a touch pointerdown is not one. */
		unlock() {
			ready();
		},
		play() {
			const c = ready();
			if (!c) return;
			try {
				const t = c.currentTime;
				const osc = c.createOscillator();
				const gain = c.createGain();
				osc.type = 'sine';
				osc.frequency.value = FREQUENCY_HZ;
				gain.gain.setValueAtTime(LEVEL, t);
				gain.gain.exponentialRampToValueAtTime(0.001, t + LENGTH_S);
				osc.connect(gain);
				gain.connect(c.destination);
				osc.onended = () => {
					osc.disconnect();
					gain.disconnect();
				};
				osc.start(t);
				osc.stop(t + LENGTH_S);
			} catch {
				// No Web Audio, or the browser refused: stay silent.
			}
		}
	};
}

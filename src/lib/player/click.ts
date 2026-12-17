import type { AudioContextLike } from '../sound/engine.ts';

const FREQUENCY_HZ = 2000;
const LENGTH_S = 0.015;
const LEVEL = 0.15;

/**
 * The one sound on the phone (Ruling P3): a short, quiet click when the player's
 * own buzz is pressed. The context is created on the first press, which is the
 * user gesture iOS requires. Any failure means silence, never an error.
 */
export function createClick(make: () => AudioContextLike | null): { play(): void } {
	let ctx: AudioContextLike | null = null;
	let failed = false;

	return {
		play() {
			if (failed) return;
			try {
				ctx ??= make();
				if (!ctx) {
					failed = true;
					return;
				}
				if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
				const t = ctx.currentTime;
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = 'sine';
				osc.frequency.value = FREQUENCY_HZ;
				gain.gain.setValueAtTime(LEVEL, t);
				gain.gain.exponentialRampToValueAtTime(0.001, t + LENGTH_S);
				osc.connect(gain);
				gain.connect(ctx.destination);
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

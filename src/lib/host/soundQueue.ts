import type { Action } from '../game/types.ts';

export type SoundPatch = Extract<Action, { type: 'setSound' }>;

/** Later changes win; `variants` keys merge. */
export function mergePatch(a: SoundPatch | null, b: SoundPatch): SoundPatch {
	if (!a) return b;
	const out: SoundPatch = { ...a, ...b };
	if (a.variants || b.variants) out.variants = { ...a.variants, ...b.variants };
	return out;
}

/**
 * Sends one change at a time. Changes made while one is in flight are merged
 * and sent as a single follow-up, so the user's last intent always arrives.
 */
export function createSoundQueue(send: (patch: SoundPatch) => Promise<void>, onIdle: () => void) {
	let pending: SoundPatch | null = null;
	let inflight = false;
	let sending: SoundPatch | null = null;

	async function run() {
		inflight = true;
		try {
			while (pending) {
				const p = pending;
				pending = null;
				sending = p;
				try {
					await send(p);
				} catch {
					/* the sender reports its own errors; keep going so we still reach idle */
				}
			}
		} finally {
			inflight = false;
			sending = null;
			onIdle();
		}
	}

	return {
		push(patch: SoundPatch) {
			pending = mergePatch(pending, patch);
			if (!inflight) void run();
		},
		/** What the user last asked for while a change is queued or in flight; null when idle. */
		get latest(): SoundPatch | null {
			if (!sending) return pending;
			return pending ? mergePatch(sending, pending) : sending;
		},
		get busy() {
			return inflight;
		}
	};
}

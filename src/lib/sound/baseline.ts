/**
 * Tracks the view that one-shot cues are measured against. A reconnect bumps the epoch
 * before the server's snapshot arrives, so the view on screen at that moment is stale:
 * it must never become the baseline, or the snapshot one version later would play a cue
 * that spans two connections.
 */
export function createBaseline<V>(initialEpoch: number) {
	let epoch = initialEpoch;
	let prev: V | null = null;
	return {
		/** `fresh` is true on the first call of an epoch: rebuild timelines, play no cues, keep no baseline. */
		step(ep: number, view: V): { prev: V | null; fresh: boolean } {
			if (ep !== epoch) {
				epoch = ep;
				prev = null;
				return { prev: null, fresh: true };
			}
			const before = prev;
			prev = view;
			return { prev: before, fresh: false };
		}
	};
}

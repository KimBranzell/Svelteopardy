/** Whole-number wager helpers shared by the tile and final forms. */

export function clampWager(n: number, min: number, max: number): number {
	if (!Number.isFinite(n)) return min;
	return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Quick buttons. "Hälften" is half of the largest allowed wager (what the field shows
 * as its upper bound), rounded and clamped: it always relates to the visible bounds,
 * and in the final (max = own score) it is exactly half the score.
 */
export function quickAmounts(min: number, max: number) {
	const hi = Math.max(min, max);
	return { min, half: clampWager(hi / 2, min, hi), all: hi };
}

/** Whole non-negative number from a text field, else null. */
export function parseAmount(text: string): number | null {
	const t = text.trim();
	return /^\d{1,9}$/.test(t) ? Number(t) : null;
}

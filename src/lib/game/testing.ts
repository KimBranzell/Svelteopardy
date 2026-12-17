import type { GameState } from './types.ts';

/** Deterministic random() in [0, 1) for tests. */
export function seededRandom(seed: number): () => number {
	return () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
}

/** Removes all wager tiles so a test can script plain clues. */
export const noTiles = (s: GameState): GameState => ({
	...s,
	wagerCells: s.wagerCells.map(() => [])
});

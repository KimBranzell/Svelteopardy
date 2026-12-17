import type { Settings } from './types.ts';

export const MIN_PLAYERS = 2;
export const ROUND1_VALUES = [100, 200, 300, 400, 500];
export const ROUND2_VALUES = [200, 400, 600, 800, 1000];
export const DEFAULT_SETTINGS: Settings = {
	buzzMs: 10000,
	answerMs: 15000,
	earlyPenaltyMs: 500,
	maxPlayers: 6
};
export const MIN_WAGER = 5;
export const WAGER_TILES = [1, 2];
export const FINAL_ANSWER_MS = 30000;
export const FINAL_ANSWER_MAX = 120;
/** Answers that arrive this long after the displayed deadline still count (network latency). */
export const FINAL_ANSWER_GRACE_MS = 750;

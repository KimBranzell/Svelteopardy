import type { Settings } from './types.ts';

export const MIN_PLAYERS = 2;
export const ROUND1_VALUES = [100, 200, 300, 400, 500];
export const DEFAULT_SETTINGS: Settings = {
	buzzMs: 10000,
	answerMs: 15000,
	earlyPenaltyMs: 500,
	maxPlayers: 6
};

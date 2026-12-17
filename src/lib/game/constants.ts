import type { Settings, SoundId, SoundSetting } from './types.ts';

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
/** The first countdown tick lands this long before the deadline; then one per second. */
export const TICK_LEAD_MS = 3000;
export const FINAL_ANSWER_MAX = 120;
/** Answers that arrive this long after the displayed deadline still count (network latency). */
export const FINAL_ANSWER_GRACE_MS = 750;

export const SOUND_IDS: readonly SoundId[] = [
	'boardFill',
	'select',
	'buzzOpen',
	'buzz',
	'correct',
	'wrong',
	'tick',
	'wager',
	'roundJingle',
	'winner'
];
/** Variants per cue (and for the music). */
export const SOUND_VARIANTS = 3;
export const VOLUME_MAX = 10;
export const DEFAULT_SOUND: SoundSetting = {
	on: true,
	volume: 8,
	variants: {
		boardFill: 1,
		select: 1,
		buzzOpen: 1,
		buzz: 2,
		correct: 2,
		wrong: 1,
		tick: 1,
		wager: 0,
		roundJingle: 0,
		winner: 2
	},
	music: 1
};

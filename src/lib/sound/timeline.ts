import { FINAL_ANSWER_MS, TICK_LEAD_MS } from '../game/constants.ts';
import type { TvView } from '../game/view.ts';

export interface Timeline {
	ticks: number[]; // server times
	timeUp: number | null; // server time
	music: { start: number; end: number } | null; // server times, end = deadline
	lobby: boolean; // lobby music plays
}

const TICK_OFFSETS = [TICK_LEAD_MS, TICK_LEAD_MS - 1000, TICK_LEAD_MS - 2000];

/** Timed sound events for a view; the caller drops times already in the past. */
export function timelineFor(view: TvView): Timeline {
	const t: Timeline = { ticks: [], timeUp: null, music: null, lobby: false };
	const d = view.deadline;
	if ((view.phase === 'open' || view.phase === 'answering') && d !== null) {
		t.ticks = TICK_OFFSETS.map((o) => d - o);
		t.timeUp = d;
	} else if (view.phase === 'finalAnswering' && d !== null) {
		t.music = { start: d - FINAL_ANSWER_MS, end: d };
	} else if (view.phase === 'lobby') {
		t.lobby = true;
	}
	return t;
}

/** Seconds on the AudioContext clock for a server time. */
export function toAudioTime(serverT: number, serverNow: number, audioNow: number): number {
	return audioNow + (serverT - serverNow) / 1000;
}

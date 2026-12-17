import type { TvView } from '../game/view.ts';

export type Cue =
	| { kind: 'boardFill'; tiles: number } // one short tone per tile
	| { kind: 'select' }
	| { kind: 'buzzOpen' }
	| { kind: 'buzz'; pitch: number } // 0..5
	| { kind: 'correct' }
	| { kind: 'wrong' }
	| { kind: 'wager' }
	| { kind: 'roundJingle' }
	| { kind: 'winner' }
	| { kind: 'join' } // lobby pling
	| { kind: 'revealRoll' } // drum roll as a final reveal step opens
	| { kind: 'scoreRoll'; delay: number }; // seconds after the other cues of the same change

const SCORE_ROLL_DELAY = 0.35;
const PITCHES = 6;

/** One-shot cues for the step from `prev` to `next`; only for consecutive versions. */
export function cuesFor(prev: TvView | null, next: TvView): Cue[] {
	if (!prev || next.version !== prev.version + 1) return [];
	const cause = next.cause;
	const cues: Cue[] = [];

	if ((cause === 'start' || cause === 'nextRound') && next.phase === 'board') {
		const tiles = next.board.played.flat().filter((p) => !p).length;
		cues.push({ kind: 'boardFill', tiles });
	}
	if (cause === 'select' && prev.phase === 'board') {
		if (next.phase === 'reading') cues.push({ kind: 'select' });
		else if (next.phase === 'wager') cues.push({ kind: 'wager' });
	}
	if (cause === 'openBuzzers' && next.phase === 'open') cues.push({ kind: 'buzzOpen' });
	if (cause === 'buzz' && prev.phase === 'open' && next.phase === 'answering') {
		const i = next.players.findIndex((p) => p.id === next.answeringPlayerId);
		cues.push({ kind: 'buzz', pitch: Math.max(i, 0) % PITCHES });
	}
	let judged = false;
	if (cause === 'judge') {
		const correct = next.correctPlayerId !== null || next.final?.reveal?.correct === true;
		cues.push({ kind: correct ? 'correct' : 'wrong' });
		judged = true;
	}
	if (
		cause !== 'undo' &&
		(next.phase === 'intermission' || next.phase === 'finalCategory') &&
		prev.phase !== next.phase
	)
		cues.push({ kind: 'roundJingle' });
	if (
		cause !== 'undo' &&
		next.phase === 'finished' &&
		prev.phase !== 'finished' &&
		prev.phase !== 'lobby'
	)
		cues.push({ kind: 'winner' });
	if (cause === 'join' && next.phase === 'lobby' && next.players.length > prev.players.length)
		cues.push({ kind: 'join' });
	if (
		(cause === 'tick' || cause === 'finalNext') &&
		next.phase === 'finalReveal' &&
		(prev.phase !== 'finalReveal' || prev.final?.reveal?.playerId !== next.final?.reveal?.playerId)
	)
		cues.push({ kind: 'revealRoll' });
	if ((cause === 'judge' || cause === 'adjustScore') && scoresDiffer(prev, next))
		cues.push({ kind: 'scoreRoll', delay: judged ? SCORE_ROLL_DELAY : 0 });
	return cues;
}

function scoresDiffer(prev: TvView, next: TvView): boolean {
	const before = new Map(prev.players.map((p) => [p.id, p.score]));
	return next.players.some((p) => before.get(p.id) !== p.score);
}

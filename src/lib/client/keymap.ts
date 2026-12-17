import type { Action } from '../game/types.ts';
import type { HostView } from '../game/view.ts';

export const PENDING_MS = 1500;

/** True when key presses belong to a text field and must not drive the game. */
export function isTypingTarget(target: EventTarget | null): boolean {
	if (!target) return false;
	const el = target as { tagName?: string; isContentEditable?: boolean };
	const tag = el.tagName?.toUpperCase();
	return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

/** Judge the player the host sees answering (the server rejects it if that changed). */
export function judge(view: HostView, correct: boolean): Action {
	const id = view.phase === 'finalReveal' ? view.final?.reveal?.playerId : view.answeringPlayerId;
	return id ? { type: 'judge', correct, expect: id } : { type: 'judge', correct };
}

/** R/F judge the player answering, a wager clue, or an unjudged final reveal step. */
export function canJudge(view: HostView): boolean {
	switch (view.phase) {
		case 'answering':
		case 'wagerAnswering':
			return true;
		case 'finalReveal':
			return view.final?.reveal != null && view.final.reveal.correct === null;
		default:
			return false;
	}
}

/**
 * Host keyboard control. Time is injected so behaviour is deterministic:
 * column digit then row digit picks a tile (the column waits 1.5 s), Space opens
 * buzzers, R/F judge, Z undoes, Escape reveals and then returns to the board.
 */
export function createKeymap() {
	let pendingCol: number | null = null;
	let pendingAt = 0;

	function expire(now: number) {
		if (pendingCol !== null && now - pendingAt > PENDING_MS) pendingCol = null;
	}

	function handle(key: string, view: HostView, now: number): Action | null {
		expire(now);
		const phase = view.phase;

		if (/^[1-9]$/.test(key)) {
			if (phase !== 'board') {
				pendingCol = null;
				return null;
			}
			const n = Number(key);
			if (pendingCol === null) {
				if (n <= view.board.categories.length) {
					pendingCol = n;
					pendingAt = now;
				}
				return null;
			}
			const category = pendingCol - 1;
			pendingCol = null;
			if (n > view.board.values.length) return null;
			if (view.board.played[category]?.[n - 1]) return null;
			return { type: 'select', cell: { category, row: n - 1 } };
		}

		if (key === 'Escape') {
			if (pendingCol !== null) {
				pendingCol = null;
				return null;
			}
			if (
				phase === 'reading' ||
				phase === 'open' ||
				phase === 'answering' ||
				phase === 'wager' ||
				phase === 'wagerAnswering'
			)
				return { type: 'reveal' };
			if (phase === 'revealed') return { type: 'backToBoard' };
			return null;
		}

		pendingCol = null;
		switch (key) {
			case ' ':
				return phase === 'reading' ? { type: 'openBuzzers' } : null;
			case 'r':
			case 'R':
				return canJudge(view) ? judge(view, true) : null;
			case 'f':
			case 'F':
				return canJudge(view) ? judge(view, false) : null;
			case 'z':
			case 'Z':
				// Ångra is hidden once the game is over; the key must not undo the ending.
				return view.canUndo && phase !== 'finished' ? { type: 'undo' } : null;
			default:
				return null;
		}
	}

	return {
		handle,
		expire,
		get pending() {
			return pendingCol;
		}
	};
}

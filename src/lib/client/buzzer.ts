import type { PlayerView } from '../game/view.ts';
import { player } from '../strings.ts';

export interface BuzzerFace {
	label: string;
	sub: string;
	enabled: boolean;
}

const b = player.buzzer;

/** The single source for what the buzzer shows. `offset` = server - client clock. */
export function buzzerLabel(
	view: PlayerView,
	sending: boolean,
	now: number,
	offset: number
): BuzzerFace {
	if (sending) return { label: b.sending, sub: '', enabled: false };
	let status = view.status;
	if (
		status === 'penalized' &&
		view.penalizedUntil !== null &&
		now + offset >= view.penalizedUntil
	) {
		// The server pushes no view when a penalty lapses; derive the state under it.
		status = view.phase === 'open' ? 'open' : 'locked';
	}
	switch (status) {
		case 'open':
			return { label: b.open, sub: b.openSub, enabled: true };
		case 'locked':
			return { label: b.locked, sub: b.lockedSub, enabled: false };
		case 'penalized':
			return { label: b.penalized, sub: b.penalizedSub, enabled: false };
		case 'answering':
			return { label: b.mine, sub: b.mineSub, enabled: false };
		case 'otherAnswering':
			return { label: b.other(view.answeringName ?? '?'), sub: b.otherSub, enabled: false };
		case 'lockedOut':
			return { label: b.lockedOut, sub: b.lockedOutSub, enabled: false };
		default:
			if (view.phase === 'finished')
				return { label: b.finished, sub: b.finishedSub, enabled: false };
			return { label: b.idle, sub: b.idleSub, enabled: false };
	}
}

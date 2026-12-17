import type { MyStatus, PlayerView } from '../game/view.ts';
import { player } from '../strings.ts';

export interface BuzzerFace {
	label: string;
	sub: string;
	enabled: boolean;
	/** Server status adjusted for a lapsed penalty; drives the visual state. */
	status: MyStatus;
}

const b = player.buzzer;

/** The single source for what the buzzer shows. `offset` = server - client clock. */
export function buzzerLabel(
	view: PlayerView,
	sending: boolean,
	now: number,
	offset: number
): BuzzerFace {
	let status = view.status;
	if (
		status === 'penalized' &&
		view.penalizedUntil !== null &&
		now + offset >= view.penalizedUntil
	) {
		// The server pushes no view when a penalty lapses; derive the state under it.
		status = view.phase === 'open' ? 'open' : 'locked';
	}
	if (sending) return { label: b.sending, sub: '', enabled: false, status };
	switch (status) {
		case 'open':
			return { label: b.open, sub: b.openSub, enabled: true, status };
		case 'locked':
			return { label: b.locked, sub: b.lockedSub, enabled: false, status };
		case 'penalized':
			return { label: b.penalized, sub: b.penalizedSub, enabled: false, status };
		case 'answering':
			// Spec §1: the answer deadline is only a visual signal; the host still judges.
			if (view.deadline !== null && now + offset >= view.deadline)
				return { label: b.timeUp, sub: b.timeUpSub, enabled: false, status };
			return { label: b.mine, sub: b.mineSub, enabled: false, status };
		case 'otherAnswering':
			return { label: b.other(view.answeringName ?? '?'), sub: b.otherSub, enabled: false, status };
		case 'lockedOut':
			return { label: b.lockedOut, sub: b.lockedOutSub, enabled: false, status };
		default:
			if (view.phase === 'finished')
				return { label: b.finished, sub: b.finishedSub, enabled: false, status };
			if (view.phase === 'revealed' && view.timedOut)
				return { label: b.timeUp, sub: b.timeUpNobody, enabled: false, status };
			return { label: b.idle, sub: b.idleSub, enabled: false, status };
	}
}

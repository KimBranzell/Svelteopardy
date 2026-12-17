import { bank as bankText } from '../strings.ts';

const DAY_MS = 86_400_000;

function startOfDay(ms: number): number {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Calendar days (local time) between `lastPlayedAt` and `now`. */
export function lastPlayedText(lastPlayedAt: number | null, now: number): string {
	const t = bankText.lastPlayed;
	if (lastPlayedAt === null) return t.never;
	const days = Math.round((startOfDay(now) - startOfDay(lastPlayedAt)) / DAY_MS);
	if (days <= 0) return t.today;
	if (days === 1) return t.yesterday;
	if (days < 7) return t.days(days);
	if (days < 30) return t.weeks(Math.floor(days / 7));
	if (days < 365) return t.months(Math.floor(days / 30));
	return t.overYear;
}

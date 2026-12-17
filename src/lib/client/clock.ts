export function remainingMs(
	deadline: number | null,
	offset: number,
	now: number = Date.now()
): number | null {
	if (deadline === null) return null;
	return Math.max(0, deadline - (now + offset));
}

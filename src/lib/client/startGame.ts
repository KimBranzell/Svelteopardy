import type { ErrorCode } from '../game/types.ts';
import type { Session } from './session.svelte.ts';

/** Sends pending bank edits; throws saveFailed when they could not be stored (never start from a stale bank). */
export async function saveBank(
	client: { flush(): Promise<void>; readonly save: string } | undefined
): Promise<void> {
	await client?.flush();
	if (client?.save === 'error') throw 'saveFailed' satisfies ErrorCode;
}

/** Creates a live game from a saved board and remembers the host credentials. */
export async function startBoardGame(
	session: Pick<Session, 'call' | 'remember'>,
	boardId: string,
	beforeStart?: () => Promise<void>
): Promise<void> {
	await beforeStart?.();
	const res = await session.call<{ code: string; secret: string }>('host:create', { boardId });
	session.remember({ code: res.code, role: 'host', secret: res.secret });
}

import type { Session } from './session.svelte.ts';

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

import type { Session } from './session.svelte.ts';

/** Whether AI suggestions are available (an API key is stored). False on any error. */
export async function loadAiEnabled(session: Pick<Session, 'call'>): Promise<boolean> {
	try {
		const res = await session.call<{ enabled: boolean }>('ai:status');
		return res.enabled === true;
	} catch {
		return false;
	}
}

/**
 * Final review #1 (R33): the real client session against a real server across a forced
 * network drop. socket.io-client replays its own send buffer before any 'connect' handler,
 * i.e. before our resume, so a host action issued during the drop used to reach the server
 * on an unauthenticated socket and fail with notAllowed.
 */
import { io } from 'socket.io-client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createSession } from '../../src/lib/client/session.svelte.ts';
import type { HostView } from '../../src/lib/game/view.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

function memStorage(init: Record<string, string> = {}) {
	const m = new Map(Object.entries(init));
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
}

async function waitFor(pred: () => boolean, ms = 3000) {
	const start = Date.now();
	while (!pred()) {
		if (Date.now() - start > ms) throw new Error('timeout waiting for condition');
		await new Promise((r) => setTimeout(r, 5));
	}
}

test('a host action issued while the connection is down succeeds after reconnect', async () => {
	const s = await t.start();
	const h = await t.host(s);
	const a = await t.joinGame(s, h.code, 'Anna');
	await t.joinGame(s, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } });
	await h.c.emit('host:action', { type: 'openBuzzers' });
	expect(await a.c.emit('player:buzz')).toEqual({ ok: true });

	const sock = io(`http://127.0.0.1:${s.port}`, {
		transports: ['websocket'],
		forceNew: true,
		reconnectionDelay: 50,
		reconnectionDelayMax: 100
	});
	try {
		const storage = memStorage({
			'festquiz:creds:host': JSON.stringify({ code: h.code, role: 'host', secret: h.secret })
		});
		const session = createSession(sock, storage);
		session.useRole('host');
		await waitFor(() => session.view?.phase === 'answering');

		// Drop the transport (not a server "kick"), so the client reconnects by itself.
		s.io.sockets.sockets.get(sock.id!)!.conn.close();
		await waitFor(() => session.status === 'offline');
		const res = await session.call('host:action', { type: 'judge', correct: true });
		expect(res).toEqual({ ok: true });
		await waitFor(() => session.view?.phase === 'revealed');
		const v = session.view as HostView;
		expect(v.players.find((p) => p.id === a.playerId)?.score).toBe(100);
	} finally {
		sock.close();
	}
});

/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createSession, type SocketLike } from './session.svelte.ts';

class FakeSocket implements SocketLike {
	connected = false;
	handlers: Record<string, ((...a: any[]) => void)[]> = {};
	sent: { ev: string; args: any[] }[] = [];
	respond: (ev: string, payload: any) => any = () => ({ ok: true });
	silent = false;
	on(ev: string, fn: (...a: any[]) => void) {
		(this.handlers[ev] ??= []).push(fn);
	}
	emit(ev: string, ...a: any[]) {
		this.sent.push({ ev, args: a });
		const ack = a.at(-1);
		if (typeof ack === 'function' && !this.silent) ack(this.respond(ev, a[0]));
	}
	fire(ev: string, ...a: any[]) {
		for (const h of this.handlers[ev] ?? []) h(...a);
	}
	connect() {
		this.connected = true;
		this.fire('connect');
	}
	disconnect() {
		this.connected = false;
		this.fire('disconnect');
	}
	resumes() {
		return this.sent.filter((s) => s.ev === 'resume');
	}
}

function memStorage(init: Record<string, string> = {}) {
	const m = new Map(Object.entries(init));
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k),
		m
	};
}

const KEY = 'festquiz:creds:host';
const creds = { code: 'ABCD', role: 'host', secret: 's1' };
const view = (version: number, code = 'ABCD', serverNow = 1000) =>
	({ code, version, serverNow, role: 'host' }) as any;

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

let sock: FakeSocket;
beforeEach(() => {
	sock = new FakeSocket();
});
afterEach(() => vi.useRealTimers());

test('resumes with stored creds on connect and on every reconnect', () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	const s = createSession(sock, st);
	s.useRole('host');
	expect(s.status).toBe('connecting');
	sock.connect();
	expect(s.status).toBe('online');
	expect(sock.resumes()).toHaveLength(1);
	expect(sock.resumes()[0].args[0]).toEqual({ code: 'ABCD', role: 'host', secret: 's1' });
	sock.disconnect();
	expect(s.status).toBe('offline');
	sock.connect();
	expect(s.status).toBe('online');
	expect(sock.resumes()).toHaveLength(2);
});

test('epoch increments on each connect and not on disconnect', () => {
	const s = createSession(sock, memStorage({ [KEY]: JSON.stringify(creds) }));
	expect(s.epoch).toBe(0);
	sock.connect();
	expect(s.epoch).toBe(1);
	sock.disconnect();
	expect(s.epoch).toBe(1);
	sock.connect();
	expect(s.epoch).toBe(2);
});

test('useRole after connect resumes immediately', () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	const s = createSession(sock, st);
	sock.connect();
	expect(sock.resumes()).toHaveLength(0);
	s.useRole('host');
	expect(sock.resumes()).toHaveLength(1);
});

test('stale creds: unknownGame clears storage and view', async () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	sock.respond = () => ({ ok: false, error: 'unknownGame' });
	const s = createSession(sock, st);
	s.useRole('host');
	sock.fire('view', view(1));
	sock.connect();
	await flush();
	expect(st.m.has(KEY)).toBe(false);
	expect(s.view).toBeNull();
	expect(s.creds).toBeNull();
});

test('invalidSecret also forgets; timeout keeps creds', async () => {
	vi.useFakeTimers();
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	sock.silent = true;
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	await vi.advanceTimersByTimeAsync(8000);
	expect(st.m.has(KEY)).toBe(true);
	expect(s.lastError).toBe('timeout');
	const st2 = memStorage({ [KEY]: JSON.stringify(creds) });
	const sock2 = new FakeSocket();
	sock2.respond = () => ({ ok: false, error: 'invalidSecret' });
	const s2 = createSession(sock2, st2);
	s2.useRole('host');
	sock2.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(st2.m.has(KEY)).toBe(false);
});

test('player resume stores playerId', async () => {
	const key = 'festquiz:creds:player';
	const st = memStorage({
		[key]: JSON.stringify({ code: 'ABCD', role: 'player', secret: 'p' })
	});
	sock.respond = () => ({ ok: true, playerId: 'pl1' });
	const s = createSession(sock, st);
	s.useRole('player');
	sock.connect();
	await flush();
	expect(s.creds?.playerId).toBe('pl1');
});

test('ignores older or equal versions, accepts new code', () => {
	const s = createSession(sock, memStorage());
	sock.fire('view', view(5));
	sock.fire('view', view(5, 'ABCD', 9999));
	sock.fire('view', view(4));
	expect(s.view?.version).toBe(5);
	sock.fire('view', view(6));
	expect(s.view?.version).toBe(6);
	sock.fire('view', view(1, 'WXYZ'));
	expect(s.view?.code).toBe('WXYZ');
});

test('offset = serverNow - Date.now() on accepted view', () => {
	vi.useFakeTimers();
	vi.setSystemTime(1000);
	const s = createSession(sock, memStorage());
	sock.fire('view', view(1, 'ABCD', 3000));
	expect(s.offset()).toBe(2000);
});

test('removed event forgets creds', () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	const s = createSession(sock, st);
	s.useRole('host');
	sock.fire('view', view(1));
	sock.fire('removed');
	expect(st.m.has(KEY)).toBe(false);
	expect(s.removed).toBe(true);
	expect(s.view).toBeNull();
});

test('call resolves with ack, rejects with code and sets/clears lastError', async () => {
	const s = createSession(sock, memStorage());
	sock.connect();
	await flush();
	sock.respond = () => ({ ok: false, error: 'nameTaken' });
	await expect(s.call('player:join', {})).rejects.toBe('nameTaken');
	expect(s.lastError).toBe('nameTaken');
	sock.respond = () => ({ ok: true, x: 1 });
	await expect(s.call('player:join', {})).resolves.toEqual({ ok: true, x: 1 });
	expect(s.lastError).toBeNull();
});

test('call rejects with timeout after 8000 ms without ack', async () => {
	vi.useFakeTimers();
	sock.silent = true;
	const s = createSession(sock, memStorage());
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	const p = s.call('host:action', {});
	const assertion = expect(p).rejects.toBe('timeout');
	await vi.advanceTimersByTimeAsync(8000);
	await assertion;
	expect(s.lastError).toBe('timeout');
});

test('call honours a per-call timeout', async () => {
	vi.useFakeTimers();
	sock.silent = true;
	const s = createSession(sock, memStorage());
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	let settled = false;
	const p = s.call('ai:saveKey', {}, { timeoutMs: 90000 });
	const assertion = expect(p).rejects.toBe('timeout');
	p.catch(() => (settled = true));
	await vi.advanceTimersByTimeAsync(8001);
	expect(settled).toBe(false);
	await vi.advanceTimersByTimeAsync(82000);
	await assertion;
});

test('remember stores creds under role key', () => {
	const st = memStorage();
	const s = createSession(sock, st);
	s.useRole('player');
	s.remember({ code: 'ABCD', role: 'player', secret: 'x', playerId: 'p1' });
	expect(JSON.parse(st.m.get('festquiz:creds:player')!).secret).toBe('x');
	expect(s.creds?.code).toBe('ABCD');
});

test('stale failure after useRole switch does not touch the new role', async () => {
	const tvKey = 'festquiz:creds:tv';
	const st = memStorage({
		[KEY]: JSON.stringify(creds),
		[tvKey]: JSON.stringify({ code: 'ABCD', role: 'tv' })
	});
	let pending: ((r: unknown) => void) | null = null;
	sock.silent = true;
	sock.emit = (ev: string, ...a: any[]) => {
		if (ev === 'resume' && a[0].role === 'host') pending = a.at(-1);
	};
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	s.useRole('tv');
	pending!({ ok: false, error: 'unknownGame' });
	await flush();
	expect(st.m.has(tvKey)).toBe(true);
	expect(st.m.has(KEY)).toBe(true);
	expect(s.creds?.role).toBe('tv');
});

test('stale failure after remember(new) keeps new creds', async () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	let pending: ((r: unknown) => void) | null = null;
	sock.emit = (_ev: string, ...a: any[]) => {
		pending = a.at(-1);
	};
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	s.remember({ code: 'NEWC', role: 'host', secret: 'n' });
	pending!({ ok: false, error: 'invalidSecret' });
	await flush();
	expect(JSON.parse(st.m.get(KEY)!).code).toBe('NEWC');
	expect(s.creds?.code).toBe('NEWC');
});

test('stale success does not overwrite newer creds', async () => {
	const key = 'festquiz:creds:player';
	const old = { code: 'ABCD', role: 'player', secret: 'p' };
	const st = memStorage({ [key]: JSON.stringify(old) });
	let pending: ((r: unknown) => void) | null = null;
	sock.emit = (_ev: string, ...a: any[]) => {
		pending = a.at(-1);
	};
	const s = createSession(sock, st);
	s.useRole('player');
	sock.connect();
	s.remember({ code: 'NEWC', role: 'player', secret: 'n' });
	pending!({ ok: true, playerId: 'pl1' });
	await flush();
	expect(JSON.parse(st.m.get(key)!).code).toBe('NEWC');
	expect(s.creds?.playerId).toBeUndefined();
});

test('useRole switch resets view and ignores late views of other role', () => {
	const s = createSession(sock, memStorage());
	s.useRole('host');
	sock.fire('view', view(1));
	expect(s.view).not.toBeNull();
	s.useRole('tv');
	expect(s.view).toBeNull();
	sock.fire('view', view(2));
	expect(s.view).toBeNull();
});

test('status starts online if socket already connected; remember resets removed', () => {
	sock.connected = true;
	const s = createSession(sock, memStorage());
	expect(s.status).toBe('online');
	s.useRole('host');
	sock.fire('removed');
	expect(s.removed).toBe(true);
	s.remember({ code: 'ABCD', role: 'tv' });
	expect(s.removed).toBe(false);
	expect(s.creds).toBeNull();
});

test('listeners are registered once per socket, however often roles switch (finding #13)', () => {
	const s = createSession(sock, memStorage());
	s.useRole('host');
	s.useRole('tv');
	s.useRole('player');
	sock.connect();
	sock.disconnect();
	sock.connect();
	for (const ev of ['connect', 'disconnect', 'view', 'removed'])
		expect(sock.handlers[ev]?.length).toBe(1);
});

// Final review #1 (R33): socket.io would flush its own buffer before our resume.
test('a call made while offline waits for resume, then is sent once', async () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	let resumeAck: ((r: unknown) => void) | null = null;
	const real = sock.emit.bind(sock);
	sock.emit = (ev: string, ...a: any[]) => {
		if (ev === 'resume') {
			sock.sent.push({ ev, args: a });
			resumeAck = a.at(-1);
			return;
		}
		real(ev, ...a);
	};
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	resumeAck!({ ok: true });
	await flush();
	sock.disconnect();
	const p = s.call('host:action', { type: 'judge', correct: true });
	expect(sock.sent.filter((x) => x.ev === 'host:action')).toHaveLength(0);
	sock.connect();
	// Connected, but the resume has not been answered yet: still held back.
	expect(sock.sent.map((x) => x.ev)).toEqual(['resume', 'resume']);
	resumeAck!({ ok: true });
	await expect(p).resolves.toEqual({ ok: true });
	expect(sock.sent.map((x) => x.ev)).toEqual(['resume', 'resume', 'host:action']);
});

// R39: a resume from a connection that has since dropped must not release the queue.
test('a stale resume settling while offline does not send queued calls', async () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	const acks: ((r: unknown) => void)[] = [];
	const real = sock.emit.bind(sock);
	sock.emit = (ev: string, ...a: any[]) => {
		if (ev === 'resume') {
			sock.sent.push({ ev, args: a });
			acks.push(a.at(-1));
			return;
		}
		real(ev, ...a);
	};
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	sock.disconnect();
	const p = s.call('host:action', { type: 'judge', correct: true });
	acks[0]({ ok: true });
	await flush();
	expect(sock.sent.filter((x) => x.ev === 'host:action')).toHaveLength(0);
	sock.connect();
	await flush();
	// The new connection's resume is still pending: hold back.
	expect(sock.sent.filter((x) => x.ev === 'host:action')).toHaveLength(0);
	acks[1]({ ok: true });
	await expect(p).resolves.toEqual({ ok: true });
	expect(sock.sent.map((x) => x.ev)).toEqual(['resume', 'resume', 'host:action']);
});

test('switching role drops calls queued for the previous role', async () => {
	const s = createSession(sock, memStorage());
	s.useRole('host');
	const p = s.call('host:action', { type: 'undo' });
	const assertion = expect(p).rejects.toBe('notAllowed');
	s.useRole('player');
	await assertion;
	sock.connect();
	await flush();
	expect(sock.sent.filter((x) => x.ev === 'host:action')).toHaveLength(0);
});

test('a queued call whose timeout fired is never sent', async () => {
	vi.useFakeTimers();
	const s = createSession(sock, memStorage());
	const p = s.call('player:join', { code: 'ABCD', name: 'Anna' });
	const assertion = expect(p).rejects.toBe('timeout');
	await vi.advanceTimersByTimeAsync(8000);
	await assertion;
	sock.connect();
	await vi.advanceTimersByTimeAsync(0);
	expect(sock.sent.filter((x) => x.ev === 'player:join')).toHaveLength(0);
});

test('without creds a call made before connect is sent right after connect (claim page)', async () => {
	const s = createSession(sock, memStorage());
	s.useRole('host');
	const p = s.call('host:claim', { token: 't' });
	expect(sock.sent).toHaveLength(0);
	sock.connect();
	await expect(p).resolves.toEqual({ ok: true });
	expect(sock.sent.map((x) => x.ev)).toEqual(['host:claim']);
});

// Final review minor 4: a restarted server may be on an older version.
test('the first view after a resume is accepted even with a lower version', async () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	let serverVersion = 9;
	sock.respond = (ev) => {
		if (ev === 'resume') sock.fire('view', view(serverVersion));
		return { ok: true };
	};
	const s = createSession(sock, st);
	s.useRole('host');
	sock.connect();
	await flush();
	expect(s.view?.version).toBe(9);
	sock.disconnect();
	serverVersion = 3;
	sock.connect();
	await flush();
	expect(s.view?.version).toBe(3);
	sock.fire('view', view(2));
	expect(s.view?.version).toBe(3);
	sock.fire('view', view(4));
	expect(s.view?.version).toBe(4);
});

test('removed does not wipe newer creds another tab stored meanwhile (host:revokeDevices)', () => {
	const st = memStorage({ [KEY]: JSON.stringify(creds) });
	const s = createSession(sock, st);
	s.useRole('host');
	st.setItem(KEY, JSON.stringify({ ...creds, secret: 'rotated' }));
	sock.fire('removed');
	expect(s.removed).toBe(true);
	expect(s.creds).toBeNull();
	expect(JSON.parse(st.m.get(KEY)!).secret).toBe('rotated');
});

test('subscribe fans one socket listener out to subscribers and can unsubscribe', () => {
	const s = createSession(sock, memStorage());
	const a = vi.fn();
	const b = vi.fn();
	const offA = s.subscribe('bank', a);
	s.subscribe('bank', b);
	expect(sock.handlers['bank']).toHaveLength(1);
	sock.fire('bank', { rev: 1 });
	expect(a).toHaveBeenCalledWith({ rev: 1 });
	expect(b).toHaveBeenCalledWith({ rev: 1 });
	offA();
	sock.fire('bank', { rev: 2 });
	expect(a).toHaveBeenCalledTimes(1);
	expect(b).toHaveBeenCalledTimes(2);
});

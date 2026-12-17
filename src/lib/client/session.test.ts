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
	const p = s.call('host:action', {});
	const assertion = expect(p).rejects.toBe('timeout');
	await vi.advanceTimersByTimeAsync(8000);
	await assertion;
	expect(s.lastError).toBe('timeout');
});

test('remember stores creds under role key', () => {
	const st = memStorage();
	const s = createSession(sock, st);
	s.remember({ code: 'ABCD', role: 'player', secret: 'x', playerId: 'p1' });
	expect(JSON.parse(st.m.get('festquiz:creds:player')!).secret).toBe('x');
	expect(s.creds?.code).toBe('ABCD');
});

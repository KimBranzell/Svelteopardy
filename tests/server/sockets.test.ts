import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ServerOptions } from '../../src/server/main.ts';
import type { HostView, PlayerView, TvView } from '../../src/lib/game/view.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
const start = (extra: Partial<ServerOptions> = {}) => t.start(extra);
const client = t.client;
const host = t.host;
const joinGame = t.joinGame;

beforeEach(() => t.setup());
afterEach(() => t.teardown());

test('host:create rejected from non-loopback', async () => {
	const s = await start({ isLocal: () => false });
	const c = await client(s);
	expect(await c.emit('host:create')).toEqual({ ok: false, error: 'notAllowed' });
});

test('full join, start, select, open, buzz, judge flow over sockets', async () => {
	const s = await start();
	const h = await host(s);
	const tv = await client(s);
	expect(await tv.emit('tv:watch', { code: h.code })).toEqual({ ok: true });
	const a = await joinGame(s, h.code, 'Anna');
	const b = await joinGame(s, h.code, 'Bo');
	expect(await h.c.emit('host:action', { type: 'start' })).toEqual({ ok: true });
	expect(await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } })).toEqual({
		ok: true
	});
	expect(await h.c.emit('host:action', { type: 'openBuzzers' })).toEqual({ ok: true });
	const open = await a.c.until<PlayerView>((v) => v.phase === 'open');
	expect(open.role).toBe('player');
	expect(open.me.id).toBe(a.playerId);
	expect(await a.c.emit('player:buzz')).toEqual({ ok: true });
	expect(await b.c.emit('player:buzz')).toEqual({ ok: false, error: 'someoneAnswering' });
	const hv = await h.c.until<HostView>((v) => v.phase === 'answering');
	expect(hv.role).toBe('host');
	expect(hv.board.clues[0]![0]!.answer).toBeTruthy();
	const tvAnswering = await tv.until<TvView>((v) => v.phase === 'answering');
	expect(JSON.stringify(tvAnswering)).not.toContain(hv.board.clues[0]![0]!.answer);
	expect(await h.c.emit('host:action', { type: 'judge', correct: true })).toEqual({ ok: true });
	const revealed = await tv.until<TvView>((v) => v.phase === 'revealed');
	expect(revealed.clue?.answer).toBeTruthy();
	expect(revealed.players.find((p) => p.id === a.playerId)?.score).toBe(100);
});

test('player:join with lowercase padded code works', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, `  ${h.code.toLowerCase()} `, '  Anna ');
	const v = await p.c.until<PlayerView>((x) => x.role === 'player');
	expect(v.me.name).toBe('Anna');
});

test('join errors are acknowledged, not silent', async () => {
	const s = await start();
	const h = await host(s);
	const c = await client(s);
	expect(await c.emit('player:join', { code: 'ZZZZ', name: 'A' })).toEqual({
		ok: false,
		error: 'unknownGame'
	});
	expect(await c.emit('player:join', { code: 'x', name: 'A' })).toEqual({
		ok: false,
		error: 'invalidCode'
	});
	expect(await c.emit('player:join', { code: h.code, name: '   ' })).toEqual({
		ok: false,
		error: 'invalidName'
	});
	expect(await c.emit('player:join', { code: h.code, name: 'x'.repeat(5000) })).toEqual({
		ok: false,
		error: 'invalidName'
	});
	expect(await c.emit('player:join', { code: h.code, name: 42 })).toEqual({
		ok: false,
		error: 'invalidName'
	});
	expect(await c.emit('player:join')).toEqual({ ok: false, error: 'invalidCode' });
	await joinGame(s, h.code, 'Anna');
	expect(await c.emit('player:join', { code: h.code, name: 'anna ' })).toEqual({
		ok: false,
		error: 'nameTaken'
	});
	for (const n of ['B', 'C', 'D', 'E', 'F']) await joinGame(s, h.code, n);
	expect(await c.emit('player:join', { code: h.code, name: 'G' })).toEqual({
		ok: false,
		error: 'gameFull'
	});
});

test('malformed payloads never throw and are acknowledged', async () => {
	const s = await start();
	const h = await host(s);
	for (const payload of [null, 5, 'x', [], { type: 5 }, { type: 'select' }]) {
		const res = await h.c.emit('host:action', payload as never);
		expect(res.ok).toBe(false);
	}
	expect((await h.c.emit('resume', { code: h.code, role: 'wizard' })).ok).toBe(false);
	expect((await h.c.emit('host:claim', { token: 7 })).ok).toBe(false);
	expect((await h.c.emit('host:remove', { playerId: {} })).ok).toBe(false);
});

test('host:action whitelist rejects server-only actions', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	for (const a of [
		{ type: 'buzz', playerId: p.playerId },
		{ type: 'tick' },
		{ type: 'join', playerId: 'x', name: 'Y' },
		{ type: 'remove', playerId: p.playerId },
		{ type: 'setConnected', playerId: p.playerId, connected: false }
	]) {
		expect(await h.c.emit('host:action', a)).toEqual({ ok: false, error: 'notAllowed' });
	}
	const nonHost = await client(s);
	expect(await nonHost.emit('host:action', { type: 'start' })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
});

test('buzz identity comes from socket, payload ignored', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	await joinGame(s, h.code, 'Bo');
	const stranger = await client(s);
	expect(await stranger.emit('player:buzz', { playerId: p.playerId })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	await h.c.emit('host:action', { type: 'start' });
	await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } });
	await h.c.emit('host:action', { type: 'openBuzzers' });
	// Anna's socket claiming to be someone else still buzzes as Anna.
	expect(await p.c.emit('player:buzz', { playerId: 'someone-else' })).toEqual({ ok: true });
	const v = await h.c.until<HostView>((x) => x.phase === 'answering');
	expect(v.answeringPlayerId).toBe(p.playerId);
});

test('reconnect: new socket resumes and gets views again', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	await joinGame(s, h.code, 'Bo');
	p.c.socket.close();
	const again = await client(s);
	expect(await again.emit('resume', { code: h.code, role: 'player', secret: 'wrong' })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
	expect(await again.emit('resume', { code: h.code, role: 'player', secret: p.secret })).toEqual({
		ok: true,
		playerId: p.playerId
	});
	expect(again.last?.role).toBe('player');
	const before = again.views.length;
	await h.c.emit('host:action', { type: 'start' });
	await again.until((v) => v.phase === 'board');
	expect(again.views.length).toBeGreaterThan(before);
	expect(await again.emit('resume', { code: 'ZZZZ', role: 'player', secret: p.secret })).toEqual({
		ok: false,
		error: 'unknownGame'
	});
});

test('host drop during open: timer reveals, host resumes into revealed', async () => {
	const s = await start({ gameSettings: { buzzMs: 150 } });
	const h = await host(s);
	await joinGame(s, h.code, 'Anna');
	await joinGame(s, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } });
	await h.c.emit('host:action', { type: 'openBuzzers' });
	h.c.socket.close();
	await new Promise((r) => setTimeout(r, 400));
	const back = await client(s);
	expect(await back.emit('resume', { code: h.code, role: 'host', secret: h.secret })).toEqual({
		ok: true
	});
	expect(back.last?.role).toBe('host');
	expect(back.last?.phase).toBe('revealed');
	expect(await back.emit('host:action', { type: 'backToBoard' })).toEqual({ ok: true });
});

test('host:claim gives second device host rights; token single-use', async () => {
	const s = await start();
	const h = await host(s);
	const pair = (await h.c.emit('host:pair')) as { ok: true; path: string };
	expect(pair.path).toMatch(/^\/host\/claim\/[\w-]+$/);
	const token = pair.path.split('/').pop();
	const other = await client(s);
	expect(await other.emit('host:pair')).toEqual({ ok: false, error: 'notAllowed' });
	const claimed = (await other.emit('host:claim', { token })) as {
		ok: true;
		code: string;
		secret: string;
	};
	expect(claimed).toMatchObject({ ok: true, code: h.code, secret: h.secret });
	expect(other.last?.role).toBe('host');
	expect(await other.emit('host:action', { type: 'start' })).toEqual({
		ok: false,
		error: 'notEnoughPlayers'
	});
	const third = await client(s);
	expect(await third.emit('host:claim', { token })).toEqual({ ok: false, error: 'invalidSecret' });
});

test('expired pair token is rejected', async () => {
	const s = await start();
	const h = await host(s);
	const pair = (await h.c.emit('host:pair')) as { ok: true; path: string };
	const token = pair.path.split('/').pop()!;
	s.registry.get(h.code)!.secrets.pairTokens.forEach((t) => (t.expiresAt = Date.now() - 1));
	const other = await client(s);
	expect(await other.emit('host:claim', { token })).toEqual({ ok: false, error: 'invalidSecret' });
});

test('removed player socket leaves room and cannot buzz', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	await joinGame(s, h.code, 'Bo');
	expect(await h.c.emit('host:remove', { playerId: p.playerId })).toEqual({ ok: true });
	await expect.poll(() => p.c.removed).toBe(1);
	expect(await p.c.emit('player:buzz')).toEqual({ ok: false, error: 'notAllowed' });
	const n = p.c.views.length;
	await h.c.emit('host:action', { type: 'start' });
	await new Promise((r) => setTimeout(r, 100));
	expect(p.c.views.length).toBe(n);
	const again = await client(s);
	expect(await again.emit('resume', { code: h.code, role: 'player', secret: p.secret })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
	const other = await client(s);
	expect(await other.emit('host:remove', { playerId: p.playerId })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
});

test('disconnect sets connected false; resume sets true', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	p.c.socket.close();
	await h.c.until<HostView>((v) => v.players.find((x) => x.id === p.playerId)?.connected === false);
	const again = await client(s);
	await again.emit('resume', { code: h.code, role: 'player', secret: p.secret });
	await h.c.until<HostView>((v) => v.players.find((x) => x.id === p.playerId)?.connected === true);
});

test('second socket for same player keeps them connected', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	const second = await client(s);
	await second.emit('resume', { code: h.code, role: 'player', secret: p.secret });
	p.c.socket.close();
	await new Promise((r) => setTimeout(r, 150));
	expect(s.registry.get(h.code)!.state.players[0]!.connected).toBe(true);
	second.socket.close();
	await h.c.until<HostView>((v) => v.players[0]?.connected === false);
});

test('rejoin by name after drop reclaims and marks connected', async () => {
	const s = await start();
	const h = await host(s);
	const p = await joinGame(s, h.code, 'Anna');
	p.c.socket.close();
	await h.c.until<HostView>((v) => v.players[0]?.connected === false);
	const again = await joinGame(s, h.code, 'anna');
	expect(again.playerId).toBe(p.playerId);
	await h.c.until<HostView>((v) => v.players[0]?.connected === true);
});

test('restart: new server on same dataDir resumes game and secrets', async () => {
	const s1 = await start();
	const h = await host(s1);
	const p = await joinGame(s1, h.code, 'Anna');
	await joinGame(s1, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	for (const c of t.clients) c.socket.close();
	await s1.close();
	t.servers = [];
	const s2 = await start();
	const hc = await client(s2);
	expect(await hc.emit('resume', { code: h.code, role: 'host', secret: h.secret })).toEqual({
		ok: true
	});
	expect(hc.last?.phase).toBe('board');
	const pc = await client(s2);
	expect(await pc.emit('resume', { code: h.code, role: 'player', secret: p.secret })).toEqual({
		ok: true,
		playerId: p.playerId
	});
});

test('a socket holds one identity: switching games leaves the old room', async () => {
	const s = await start();
	const h1 = await host(s);
	const h2 = await host(s);
	const p = await joinGame(s, h1.code, 'Anna');
	expect(await p.c.emit('player:join', { code: h2.code, name: 'Anna' })).toMatchObject({
		ok: true
	});
	await h1.c.until<HostView>((v) => v.players[0]?.connected === false);
	const n = p.c.views.length;
	await h1.c.emit('host:action', { type: 'start' });
	await new Promise((r) => setTimeout(r, 100));
	expect(p.c.views.filter((v) => v.code === h1.code).length).toBeLessThanOrEqual(n);
	expect(p.c.last?.code).toBe(h2.code);
});

test('host:quit only for local host, then calls onQuit', async () => {
	let quits = 0;
	const s = await start({ onQuit: () => quits++ });
	const h = await host(s);
	const other = await client(s);
	expect(await other.emit('host:quit')).toEqual({ ok: false, error: 'notAllowed' });
	expect(quits).toBe(0);
	expect(await h.c.emit('host:quit')).toEqual({ ok: true });
	expect(quits).toBe(1);
});

test('host:quit refused when host socket is not local', async () => {
	let local = true;
	let quits = 0;
	const s = await start({ isLocal: () => local, onQuit: () => quits++ });
	const h = await host(s);
	local = false;
	expect(await h.c.emit('host:quit')).toEqual({ ok: false, error: 'notAllowed' });
	expect(quits).toBe(0);
});

test('app:quit calls onQuit for a local socket and is notAllowed for a remote one', async () => {
	let local = false;
	let quits = 0;
	const s = await start({ isLocal: () => local, onQuit: () => quits++ });
	const c = await client(s);
	expect(await c.emit('app:quit')).toEqual({ ok: false, error: 'notAllowed' });
	expect(quits).toBe(0);
	local = true;
	expect(await c.emit('app:quit')).toEqual({ ok: true });
	await new Promise((r) => setImmediate(r));
	expect(quits).toBe(1);
});

test('GET /api/info lists LAN urls with port', async () => {
	const s = await start();
	const res = await fetch(`http://127.0.0.1:${s.port}/api/info`);
	expect(res.status).toBe(200);
	const body = (await res.json()) as { lanUrls: string[]; port: number };
	expect(body.port).toBe(s.port);
	expect(Array.isArray(body.lanUrls)).toBe(true);
	for (const u of body.lanUrls) expect(u).toMatch(new RegExp(`^http://[\\d.]+:${s.port}$`));
});

test('close while a question is open leaves no timers and no writes', async () => {
	const s = await start({ gameSettings: { buzzMs: 5000 } });
	const h = await host(s);
	await joinGame(s, h.code, 'Anna');
	await joinGame(s, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } });
	await h.c.emit('host:action', { type: 'openBuzzers' });
	expect(s.registry.pendingTimers).toBe(1);
	const file = join(t.dir, 'live-games.json');
	const before = statSync(file).mtimeMs;
	await s.close();
	t.servers = [];
	expect(s.registry.pendingTimers).toBe(0);
	expect(statSync(file).mtimeMs).toBe(before);
});

test('startup survives a parseable but wrong live-games.json', async () => {
	for (const body of ['{}', '[{"foo":1}]', '[null, 5]']) {
		writeFileSync(join(t.dir, 'live-games.json'), body);
		const s = await start();
		const h = await host(s);
		expect(h.code).toHaveLength(4);
		await s.close();
		t.servers = [];
		t.clients.forEach((c) => c.socket.close());
		t.clients = [];
		rmSync(join(t.dir, 'live-games.json.bak'), { force: true });
	}
});

test('claimed pair token stays consumed across a restart', async () => {
	const s1 = await start();
	const h = await host(s1);
	const pair = (await h.c.emit('host:pair')) as { ok: true; path: string };
	const token = pair.path.split('/').pop();
	// issuing persisted immediately: a restart before claim still honours it
	const peek = JSON.parse(readFileSync(join(t.dir, 'live-games.json'), 'utf8'));
	expect(peek[0].secrets.pairTokens).toHaveLength(1);
	const other = await client(s1);
	expect(await other.emit('host:claim', { token })).toMatchObject({ ok: true });
	t.clients.forEach((c) => c.socket.close());
	await s1.close();
	t.servers = [];
	const s2 = await start();
	const again = await client(s2);
	expect(await again.emit('host:claim', { token })).toEqual({ ok: false, error: 'invalidSecret' });
});

// Final review #3b (R35): the host machine can get back into a game from any browser.
test('host:list and host:reclaim are loopback-only and give host rights', async () => {
	let local = true;
	const s = await start({ isLocal: () => local });
	const h = await host(s);
	await joinGame(s, h.code, 'Anna');
	const other = await client(s);
	const list = (await other.emit('host:list')) as {
		ok: true;
		games: { code: string; phase: string; players: number }[];
	};
	expect(list).toEqual({ ok: true, games: [{ code: h.code, phase: 'lobby', players: 1 }] });
	expect(await other.emit('host:reclaim', { code: 'ZZZZ' })).toEqual({
		ok: false,
		error: 'unknownGame'
	});
	const back = (await other.emit('host:reclaim', { code: h.code.toLowerCase() })) as {
		ok: true;
		code: string;
		secret: string;
	};
	expect(back).toEqual({ ok: true, code: h.code, secret: h.secret });
	expect(other.last?.role).toBe('host');
	expect(await other.emit('host:action', { type: 'start' })).toEqual({
		ok: false,
		error: 'notEnoughPlayers'
	});
	local = false;
	const remote = await client(s);
	expect(await remote.emit('host:list')).toEqual({ ok: false, error: 'notAllowed' });
	expect(await remote.emit('host:reclaim', { code: h.code })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(remote.last).toBeUndefined();
});

// Final review #4 (R36): spec §4 "Värdtoken kan återkallas från datorn".
test('host:revokeDevices rotates the secret and evicts other host devices', async () => {
	let local = true;
	const s = await start({ isLocal: () => local });
	const h = await host(s);
	const pair = (await h.c.emit('host:pair')) as { ok: true; path: string };
	const unused = (await h.c.emit('host:pair')) as { ok: true; path: string };
	const tablet = await client(s);
	await tablet.emit('host:claim', { token: pair.path.split('/').pop() });
	expect(tablet.last?.role).toBe('host');

	local = false;
	expect(await tablet.emit('host:revokeDevices')).toEqual({ ok: false, error: 'notAllowed' });
	local = true;
	const res = (await h.c.emit('host:revokeDevices')) as { ok: true; secret: string };
	expect(res.ok).toBe(true);
	expect(res.secret).not.toBe(h.secret);

	await expect.poll(() => tablet.removed).toBe(1);
	expect(h.c.removed).toBe(0);
	expect(await tablet.emit('host:action', { type: 'end' })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	const n = tablet.views.length;
	expect(await h.c.emit('host:action', { type: 'end' })).toEqual({ ok: true });
	await h.c.until((v) => v.phase === 'finished');
	expect(tablet.views.length).toBe(n);

	const again = await client(s);
	expect(await again.emit('resume', { code: h.code, role: 'host', secret: h.secret })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
	expect(await again.emit('host:claim', { token: unused.path.split('/').pop() })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
	expect(await again.emit('resume', { code: h.code, role: 'host', secret: res.secret })).toEqual({
		ok: true
	});
	const saved = JSON.parse(readFileSync(join(t.dir, 'live-games.json'), 'utf8'));
	expect(saved[0].secrets.host).toBe(res.secret);
});

// Final review minor 6 and cheap minor: judge names the answerer; deltas are safe integers.
test('host:action judge passes expect through; unsafe deltas are refused', async () => {
	const s = await start();
	const h = await host(s);
	const a = await joinGame(s, h.code, 'Anna');
	const b = await joinGame(s, h.code, 'Bo');
	await h.c.emit('host:action', { type: 'start' });
	await h.c.emit('host:action', { type: 'select', cell: { category: 0, row: 0 } });
	await h.c.emit('host:action', { type: 'openBuzzers' });
	await a.c.emit('player:buzz');
	expect(
		await h.c.emit('host:action', { type: 'judge', correct: true, expect: b.playerId })
	).toEqual({ ok: false, error: 'answererChanged' });
	expect(await h.c.emit('host:action', { type: 'judge', correct: true, expect: 42 })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(
		await h.c.emit('host:action', { type: 'judge', correct: true, expect: a.playerId })
	).toEqual({ ok: true });
	expect(
		await h.c.emit('host:action', { type: 'adjustScore', playerId: a.playerId, delta: 2 ** 60 })
	).toEqual({ ok: false, error: 'notAllowed' });
});

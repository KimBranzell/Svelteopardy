/**
 * One scenario per finding in "Bakgrund: fynd i nuvarande kod"
 * (docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md), replayed over real sockets.
 *
 *  #1  reconnect leaves the room          -> scenario 1
 *  #2  buzzer looks live after a wrong    -> scenario 2
 *  #3  B's buzz thrown away after A wrong -> scenario 3
 *  #4  host can judge only once           -> scenario 4
 *  #5  client-local timers, no server time-> scenario 5
 *  #6  host reload loses the game         -> scenario 6
 *  #7  player reload cannot get back in   -> scenario 7
 *  #8  silent join failures               -> scenario 8
 *  #9  client-trusted identity            -> scenario 9
 *  #10 answers sent to everyone           -> scenario 10
 *  #11 name as identity, ghost seats      -> scenario 11
 *  #12 colliding game codes               -> scenario 12
 *  #13 duplicated listeners               -> client only: covered by tests in
 *      src/lib/client/session.test.ts ("listeners are registered once per socket").
 */
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { HostView, PlayerView, TvView } from '../../src/lib/game/view.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

const act = (h: { c: { emit: (e: string, p?: unknown) => Promise<unknown> } }, a: object) =>
	h.c.emit('host:action', a);
const cell = (category: number, row: number) => ({ type: 'select', cell: { category, row } });

async function lobby(names: string[], settings = {}) {
	const s = await t.start({ gameSettings: settings });
	const h = await t.host(s);
	const players = [];
	for (const n of names) players.push(await t.joinGame(s, h.code, n));
	return { s, h, players };
}

async function openQuestion(h: Awaited<ReturnType<typeof t.host>>, c = 0, r = 0) {
	await act(h, { type: 'start' });
	await act(h, cell(c, r));
	await act(h, { type: 'openBuzzers' });
}

test('1. auto-reconnect: a new socket with the secret is back in the room and gets updates', async () => {
	const { s, h, players } = await lobby(['Anna', 'Bo']);
	const [a] = players;
	a!.c.socket.close(); // network drop
	const again = await t.client(s);
	expect(await again.emit('resume', { code: h.code, role: 'player', secret: a!.secret })).toEqual({
		ok: true,
		playerId: a!.playerId
	});
	const n = again.views.length;
	await act(h, { type: 'start' });
	const v = await again.until<PlayerView>((x) => x.phase === 'board');
	expect(again.views.length).toBeGreaterThan(n);
	expect(v.me.id).toBe(a!.playerId);
});

test('2. wrong answer: the player sees lockedOut and cannot buzz, never a live buzzer', async () => {
	const { h, players } = await lobby(['Anna', 'Bo']);
	const [a, b] = players;
	await openQuestion(h);
	await a!.c.emit('player:buzz');
	await act(h, { type: 'judge', correct: false });
	const mine = await a!.c.until<PlayerView>((v) => v.phase === 'open' && v.status === 'lockedOut');
	expect(mine.canBuzz).toBe(false);
	expect(mine.me.score).toBe(-100);
	expect(await a!.c.emit('player:buzz')).toEqual({ ok: false, error: 'lockedOut' });
	const other = await b!.c.until<PlayerView>((v) => v.phase === 'open' && v.status === 'open');
	expect(other.canBuzz).toBe(true);
});

test('3. A and B buzz, A wrong: B is not locked out and can answer', async () => {
	const { h, players } = await lobby(['Anna', 'Bo']);
	const [a, b] = players;
	await openQuestion(h);
	expect(await a!.c.emit('player:buzz')).toEqual({ ok: true });
	expect(await b!.c.emit('player:buzz')).toEqual({ ok: false, error: 'someoneAnswering' });
	await act(h, { type: 'judge', correct: false });
	expect(await b!.c.emit('player:buzz')).toEqual({ ok: true });
	await act(h, { type: 'judge', correct: true });
	const hv = await h.c.until<HostView>((v) => v.phase === 'revealed');
	expect(hv.correctPlayerId).toBe(b!.playerId);
});

test('4. host judges many buzzes on one question: wrong, wrong, right', async () => {
	const { h, players } = await lobby(['Anna', 'Bo', 'Cy']);
	const [a, b, c] = players;
	await openQuestion(h, 0, 0); // 100; row 0 never holds a wager tile
	for (const p of [a!, b!]) {
		expect(await p.c.emit('player:buzz')).toEqual({ ok: true });
		expect(await act(h, { type: 'judge', correct: false })).toEqual({ ok: true });
	}
	expect(await c!.c.emit('player:buzz')).toEqual({ ok: true });
	expect(await act(h, { type: 'judge', correct: true })).toEqual({ ok: true });
	const hv = await h.c.until<HostView>((v) => v.phase === 'revealed');
	const score = (id: string) => hv.players.find((p) => p.id === id)!.score;
	expect([score(a!.playerId), score(b!.playerId), score(c!.playerId)]).toEqual([-100, -100, 100]);
});

test('5. server owns time: views carry serverNow + deadline and the server closes the question', async () => {
	const { h, players } = await lobby(['Anna', 'Bo'], { buzzMs: 200 });
	const [a] = players;
	const before = Date.now();
	await openQuestion(h);
	const open = await a!.c.until<PlayerView>((v) => v.phase === 'open');
	expect(open.deadline).not.toBeNull();
	expect(Math.abs(open.serverNow - before)).toBeLessThan(1000);
	expect(open.deadline! - open.serverNow).toBeLessThanOrEqual(200);
	// nobody buzzes and the host does nothing: the server's own timer reveals
	const revealed = await a!.c.until<PlayerView>((v) => v.phase === 'revealed', 1500);
	expect(revealed.phase).toBe('revealed');
	// and an early buzz in `reading` carries a 500 ms server-side penalty
	await act(h, { type: 'backToBoard' });
	await act(h, cell(1, 0)); // row 0 never holds a wager tile
	expect(await a!.c.emit('player:buzz')).toEqual({ ok: false, error: 'tooEarly' });
	const pen = await a!.c.until<PlayerView>((v) => v.penalizedUntil !== null);
	expect(pen.penalizedUntil! - pen.serverNow).toBeGreaterThan(0);
	expect(pen.penalizedUntil! - pen.serverNow).toBeLessThanOrEqual(500);
});

test('6. host reload mid-answer: resume with the secret lands in the same phase', async () => {
	const { s, h, players } = await lobby(['Anna', 'Bo']);
	await openQuestion(h);
	await players[0]!.c.emit('player:buzz');
	h.c.socket.close(); // page reload
	const back = await t.client(s);
	expect(await back.emit('resume', { code: h.code, role: 'host', secret: h.secret })).toEqual({
		ok: true
	});
	const v = back.last as HostView;
	expect(v.role).toBe('host');
	expect(v.phase).toBe('answering');
	expect(v.answeringPlayerId).toBe(players[0]!.playerId);
	expect(await act({ c: back }, { type: 'judge', correct: true })).toEqual({ ok: true });
});

test('7. player reload: resume restores status; join by name reclaims the seat too', async () => {
	const { s, h, players } = await lobby(['Anna', 'Bo']);
	const [a] = players;
	await openQuestion(h);
	await a!.c.emit('player:buzz');
	await act(h, { type: 'judge', correct: false });
	a!.c.socket.close();
	const reloaded = await t.client(s);
	await reloaded.emit('resume', { code: h.code, role: 'player', secret: a!.secret });
	const v = reloaded.last as PlayerView;
	expect([v.me.id, v.status, v.me.score]).toEqual([a!.playerId, 'lockedOut', -100]);
	// lost the secret (cleared storage): the same name reclaims the same seat
	reloaded.socket.close();
	const rejoin = await t.joinGame(s, h.code, ' anna ');
	expect(rejoin.playerId).toBe(a!.playerId);
});

test('8. every failed join is acknowledged with a specific error', async () => {
	const { s, h } = await lobby(['Anna']);
	const c = await t.client(s);
	const join = (p: unknown) => c.emit('player:join', p);
	expect(await join({ code: 'ZZZZ', name: 'X' })).toEqual({ ok: false, error: 'unknownGame' });
	expect(await join({ code: 'zz', name: 'X' })).toEqual({ ok: false, error: 'invalidCode' });
	expect(await join({ code: h.code, name: '  ' })).toEqual({ ok: false, error: 'invalidName' });
	expect(await join({ code: h.code, name: 'x'.repeat(21) })).toEqual({
		ok: false,
		error: 'invalidName'
	});
	expect(await join({ code: ` ${h.code.toLowerCase()} `, name: 'Bo' })).toMatchObject({ ok: true });
	for (const n of ['C', 'D', 'E', 'F']) await t.joinGame(s, h.code, n);
	expect(await join({ code: h.code, name: 'G' })).toEqual({ ok: false, error: 'gameFull' });
	// joining a running game is allowed (late arrivals); a finished game is closed
	const running = await lobby(['P', 'Q']);
	await act(running.h, { type: 'start' });
	const late = await t.client(running.s);
	expect(await late.emit('player:join', { code: running.h.code, name: 'Sen' })).toMatchObject({
		ok: true
	});
	await act(running.h, { type: 'end' });
	const tooLate = await t.client(running.s);
	expect(await tooLate.emit('player:join', { code: running.h.code, name: 'Alltförsen' })).toEqual({
		ok: false,
		error: 'wrongPhase'
	});
});

test('9. identity is the socket, not the payload; a kicked socket is out of the room', async () => {
	const { s, h, players } = await lobby(['Anna', 'Bo']);
	const [a, b] = players;
	await openQuestion(h);
	const stranger = await t.client(s);
	expect(await stranger.emit('player:buzz', { playerId: a!.playerId })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await stranger.emit('host:action', { type: 'reveal' })).toEqual({
		ok: false,
		error: 'notAllowed'
	});
	expect(await stranger.emit('resume', { code: h.code, role: 'host', secret: 'guess' })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
	// Bo claims to be Anna: still buzzes as Bo
	await b!.c.emit('player:buzz', { playerId: a!.playerId });
	expect(
		((await h.c.until<HostView>((v) => v.phase === 'answering')) as HostView).answeringPlayerId
	).toBe(b!.playerId);
	await act(h, { type: 'judge', correct: false });
	await h.c.emit('host:remove', { playerId: a!.playerId });
	await expect.poll(() => a!.c.removed).toBe(1);
	const seen = a!.c.views.length;
	await act(h, { type: 'reveal' });
	await new Promise((r) => setTimeout(r, 100));
	expect(a!.c.views.length).toBe(seen);
});

test('10. answers reach only the host, and the TV only once revealed', async () => {
	const s = await t.start();
	const h = await t.host(s);
	const tv = await t.client(s);
	await tv.emit('tv:watch', { code: h.code });
	const a = await t.joinGame(s, h.code, 'Anna');
	await t.joinGame(s, h.code, 'Bo');
	await openQuestion(h);
	await a.c.emit('player:buzz');
	const hv = await h.c.until<HostView>((v) => v.phase === 'answering');
	const answer = hv.board.clues[0]![0]!.answer;
	expect(answer.length).toBeGreaterThan(2);
	await tv.until((v) => v.phase === 'answering');
	for (const c of [a.c, tv]) {
		expect(JSON.stringify(c.views)).not.toContain(answer);
	}
	await act(h, { type: 'judge', correct: true });
	const rev = await tv.until<TvView>((v) => v.phase === 'revealed');
	expect(rev.clue?.answer).toBe(answer);
	await a.c.until<PlayerView>((v) => v.phase === 'revealed');
	expect(JSON.stringify(a.c.views)).not.toContain(answer);
});

test('11. seats: name is not identity, ghosts can be removed, scores survive', async () => {
	const { s, h, players } = await lobby(['A', 'B', 'C', 'D', 'E', 'F']);
	const [a] = players;
	a!.c.socket.close();
	await h.c.until<HostView>(
		(v) => v.players.find((p) => p.id === a!.playerId)?.connected === false
	);
	const late = await t.client(s);
	expect(await late.emit('player:join', { code: h.code, name: 'Ny' })).toEqual({
		ok: false,
		error: 'gameFull'
	});
	await h.c.emit('host:remove', { playerId: a!.playerId });
	const fresh = await t.joinGame(s, h.code, 'Ny');
	expect(fresh.playerId).not.toBe(a!.playerId);
	// a stale secret of the removed player is useless
	const ghost = await t.client(s);
	expect(await ghost.emit('resume', { code: h.code, role: 'player', secret: a!.secret })).toEqual({
		ok: false,
		error: 'invalidSecret'
	});
});

test('12. many games: codes are unique and no game overwrites another', async () => {
	const s = await t.start();
	const hosts = [];
	for (let i = 0; i < 40; i++) hosts.push(await t.host(s));
	expect(new Set(hosts.map((h) => h.code)).size).toBe(40);
	for (const h of hosts) expect(h.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
	const p = await t.joinGame(s, hosts[7]!.code, 'Anna');
	await t.joinGame(s, hosts[7]!.code, 'Bo');
	const v = await hosts[7]!.c.until<HostView>((x) => x.players.length === 2);
	expect(v.code).toBe(hosts[7]!.code);
	expect(p.playerId).toBeTruthy();
	const other = await hosts[8]!.c.until<HostView>((x) => x.role === 'host');
	expect(other.players).toHaveLength(0);
});

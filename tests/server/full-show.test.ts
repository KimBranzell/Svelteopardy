/**
 * A whole show over real sockets: two rounds with wager tiles, the final with an
 * ineligible player, a missing wager and a draft-only answer, a server restart
 * between wagering and answering, and the exact scores at the end.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BankCategory, BankFinal, SavedBoard } from '../../src/lib/bank/types.ts';
import { FINAL_ANSWER_GRACE_MS, FINAL_ANSWER_MS } from '../../src/lib/game/constants.ts';
import type { CellRef } from '../../src/lib/game/types.ts';
import type { HostView, PlayerView } from '../../src/lib/game/view.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => {
	vi.restoreAllMocks();
	return t.teardown();
});

type Data<T> = { ok: true } & T;

test('a whole show: two rounds, wager tiles, restart mid-final, hand-computed scores', async () => {
	let s = await t.start();
	const host = await t.client(s);

	// --- bank: six categories (two rounds of three) and a final
	const ids: string[] = [];
	for (const tag of ['A', 'B', 'C', 'D', 'E', 'F']) {
		const r = (await host.emit('bank:saveCategory', {
			category: {
				name: `Kat ${tag}`,
				clues: Array.from({ length: 5 }, (_, i) => ({
					question: `${tag} fråga ${i}`,
					answer: `${tag} svar ${i}`
				}))
			}
		})) as Data<{ category: BankCategory }>;
		ids.push(r.category.id);
	}
	const f = (await host.emit('bank:saveFinal', {
		final: { category: 'Slutkat', question: 'Slutfrågan?', answer: 'Slutsvaret' }
	})) as Data<{ final: BankFinal }>;
	const b = (await host.emit('bank:saveBoard', {
		board: {
			name: 'Hela kvällen',
			round1: ids.slice(0, 3),
			round2: ids.slice(3),
			finalId: f.final.id
		}
	})) as Data<{ board: SavedBoard }>;
	const created = (await host.emit('host:create', { boardId: b.board.id })) as Data<{
		code: string;
		secret: string;
	}>;
	const code = created.code;

	// --- four players join; Dan never scores
	const [anna, bo, cia, dan] = await Promise.all(
		['Anna', 'Bo', 'Cia', 'Dan'].map((n) => t.joinGame(s, code, n))
	);
	const P = { anna: anna!, bo: bo!, cia: cia!, dan: dan! };
	const act = (a: object) => host.emit('host:action', a);
	const live = () => s.registry.get(code)!.state;
	const score = (p: { playerId: string }) => live().players.find((x) => x.id === p.playerId)!.score;
	const scores = () => [P.anna, P.bo, P.cia, P.dan].map(score);

	const lobby = await host.until<HostView>((v) => v.role === 'host' && v.phase === 'lobby');
	expect(lobby.available).toEqual({ rounds2: true, final: true });
	expect(await act({ type: 'start', options: { rounds: 2, final: true } })).toEqual({ ok: true });
	expect(live().rounds).toHaveLength(2);
	expect(live().wagerCells.map((c) => c.length)).toEqual([1, 2]);

	/** First unplayed, non-wager tile in a row (wager tiles are never in row 0). */
	const plain = (row: number): CellRef => {
		const st = live();
		const hidden = st.wagerCells[st.round]!;
		for (let category = 0; category < st.played.length; category++) {
			const isTile = hidden.some((c) => c.category === category && c.row === row);
			if (!isTile && !st.played[category]![row]) return { category, row };
		}
		throw new Error(`no plain tile in row ${row}`);
	};
	/** Select, open the buzzers, let each of `tries` buzz in turn, then back to the board. */
	const ask = async (cell: CellRef, tries: [{ c: typeof anna.c }, boolean][]) => {
		expect(await act({ type: 'select', cell })).toEqual({ ok: true });
		expect(await act({ type: 'openBuzzers' })).toEqual({ ok: true });
		for (const [who, correct] of tries) {
			expect(await who.c.emit('player:buzz')).toEqual({ ok: true });
			expect(await act({ type: 'judge', correct })).toEqual({ ok: true });
		}
		expect(live().phase.kind).toBe('revealed');
		expect(await act({ type: 'backToBoard' })).toEqual({ ok: true });
	};
	/** The wager tile: the player with control wagers, the clue is judged, back to the board. */
	const wagerTile = async (
		tile: CellRef,
		who: typeof anna,
		amount: number,
		correct: boolean,
		bounds: { min: number; max: number }
	) => {
		expect(live().controlId).toBe(who.playerId);
		expect(await act({ type: 'select', cell: tile })).toEqual({ ok: true });
		const v = await who.c.until<PlayerView>(
			(x) => x.role === 'player' && x.phase === 'wager' && x.prompt !== null
		);
		expect(v.prompt).toMatchObject({ kind: 'wager', ...bounds });
		expect(await who.c.emit('player:wager', { amount: bounds.max + 1 })).toEqual({
			ok: false,
			error: 'invalidWager'
		});
		expect(await who.c.emit('player:wager', { amount: amount })).toEqual({ ok: true });
		expect(await act({ type: 'judge', correct })).toEqual({ ok: true });
		expect(await act({ type: 'backToBoard' })).toEqual({ ok: true });
	};

	// --- round 1 (values 100…500)
	await ask(plain(0), [[P.anna, true]]); // Anna +100
	expect(scores()).toEqual([100, 0, 0, 0]);
	await ask(plain(0), [[P.bo, true]]); // Bo +100, control to Bo
	expect(scores()).toEqual([100, 100, 0, 0]);
	// wager tile: max = max(score 100, round's highest 500) = 500; Bo bets 300 and is right
	await wagerTile(live().wagerCells[0]![0]!, P.bo, 300, true, { min: 5, max: 500 });
	expect(scores()).toEqual([100, 400, 0, 0]);
	// Cia is wrong (-200) and Anna takes it (+200)
	await ask(plain(1), [
		[P.cia, false],
		[P.anna, true]
	]);
	expect(scores()).toEqual([300, 400, -200, 0]);
	expect(live().controlId).toBe(P.anna.playerId);

	// --- round break: control goes to the lowest score (Cia)
	expect(await act({ type: 'endRound' })).toEqual({ ok: true });
	expect(live().phase.kind).toBe('intermission');
	expect(await act({ type: 'nextRound', rand: 0 })).toEqual({ ok: true });
	expect(live().round).toBe(1);
	expect(live().controlId).toBe(P.cia.playerId);

	// --- round 2 (values 200…1000), two wager tiles
	await ask(plain(1), [[P.cia, true]]); // Cia +400
	expect(scores()).toEqual([300, 400, 200, 0]);
	const [tile1, tile2] = live().wagerCells[1]! as [CellRef, CellRef];
	await wagerTile(tile1, P.cia, 100, true, { min: 5, max: 1000 }); // Cia +100
	expect(scores()).toEqual([300, 400, 300, 0]);
	await ask(plain(2), [[P.anna, true]]); // Anna +600
	expect(scores()).toEqual([900, 400, 300, 0]);
	// score 900 < round's highest 1000, so the cap is 1000; Anna goes all in above her score
	await wagerTile(tile2, P.anna, 1000, true, { min: 5, max: 1000 });
	expect(scores()).toEqual([1900, 400, 300, 0]);

	// --- the final: Dan (0) is not eligible
	expect(await act({ type: 'endRound' })).toEqual({ ok: true });
	expect(live().phase.kind).toBe('finalCategory');
	expect(await act({ type: 'finalNext' })).toEqual({ ok: true });
	expect(live().finalPlayers).toEqual([P.anna.playerId, P.bo.playerId, P.cia.playerId]);
	expect(await P.dan.c.emit('player:finalWager', { amount: 0 })).toEqual({
		ok: false,
		error: 'notEligible'
	});
	expect(await P.anna.c.emit('player:finalWager', { amount: 1901 })).toEqual({
		ok: false,
		error: 'invalidWager'
	});
	expect(await P.anna.c.emit('player:finalWager', { amount: 1000 })).toEqual({ ok: true });
	expect(await P.bo.c.emit('player:finalWager', { amount: 400 })).toEqual({ ok: true });
	// Cia never wagers: the machine treats a missing wager as 0
	const wagering = await host.until<HostView>(
		(v) => v.role === 'host' && v.phase === 'finalWagering'
	);
	expect(wagering.final?.playerIds).toHaveLength(3);
	expect(wagering.finalWagers).toEqual({ [P.anna.playerId]: 1000, [P.bo.playerId]: 400 });

	// --- restart the server between wagering and answering
	const stored = { host: created.secret, players: [P.anna, P.bo, P.cia, P.dan] };
	for (const c of t.clients) c.socket.close();
	t.clients = [];
	await s.close();
	t.servers = [];
	s = await t.start();
	expect(live().phase.kind).toBe('finalWagering');
	expect(live().finalWagers).toEqual({ [P.anna.playerId]: 1000, [P.bo.playerId]: 400 });
	expect(scores()).toEqual([1900, 400, 300, 0]);
	const host2 = await t.client(s);
	expect(await host2.emit('resume', { code, role: 'host', secret: stored.host })).toEqual({
		ok: true
	});
	type Back = (typeof stored.players)[number] & { c: Awaited<ReturnType<typeof t.client>> };
	const back: Back[] = [];
	for (const p of stored.players) {
		const c = await t.client(s);
		expect(await c.emit('resume', { code, role: 'player', secret: p.secret })).toMatchObject({
			ok: true
		});
		back.push({ ...p, c });
	}
	const [anna2, bo2, cia2, dan2] = back as [Back, Back, Back, Back];
	const act2 = (a: object) => host2.emit('host:action', a);
	const wv = await anna2.c.until<PlayerView>(
		(v) => v.role === 'player' && v.phase === 'finalWagering'
	);
	expect(wv.prompt).toMatchObject({ kind: 'finalWager', max: 1900, current: 1000 });
	expect(await dan2.c.emit('player:finalWager', { amount: 1 })).toEqual({
		ok: false,
		error: 'notEligible'
	});

	// --- answering: entering it arms the registry timer for deadline + grace
	expect(s.registry.pendingTimers).toBe(0);
	const realSetTimeout = globalThis.setTimeout;
	const armed: { fn: () => void; handle: ReturnType<typeof setTimeout> }[] = [];
	vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
		fn: () => void,
		ms?: number,
		...a: unknown[]
	) => {
		const handle = realSetTimeout(fn, ms, ...a) as unknown as ReturnType<typeof setTimeout>;
		if (
			typeof ms === 'number' &&
			ms > FINAL_ANSWER_MS &&
			ms <= FINAL_ANSWER_MS + FINAL_ANSWER_GRACE_MS
		)
			armed.push({ fn, handle });
		return handle;
	}) as typeof setTimeout);
	expect(await act2({ type: 'finalNext' })).toEqual({ ok: true });
	vi.restoreAllMocks();
	expect(live().phase.kind).toBe('finalAnswering');
	expect(s.registry.pendingTimers).toBe(1);
	expect(armed).toHaveLength(1);

	// Anna drafts, then replaces it; Bo's only message is a draft; Cia answers; Dan is out
	expect(await anna2.c.emit('player:finalAnswer', { text: 'Annas första' })).toEqual({ ok: true });
	expect(await anna2.c.emit('player:finalAnswer', { text: 'Annas svar' })).toEqual({ ok: true });
	expect(await bo2.c.emit('player:finalAnswer', { text: 'Bos utkast' })).toEqual({ ok: true });
	expect(await cia2.c.emit('player:finalAnswer', { text: 'Cias svar' })).toEqual({ ok: true });
	expect(await dan2.c.emit('player:finalAnswer', { text: 'nej' })).toEqual({
		ok: false,
		error: 'notEligible'
	});
	expect(live().finalAnswers).toEqual({
		[P.anna.playerId]: 'Annas svar',
		[P.bo.playerId]: 'Bos utkast',
		[P.cia.playerId]: 'Cias svar'
	});

	// Let the deadline pass without waiting 30 s: move it into the past and fire the very
	// timer that entering finalAnswering armed. It, not a later re-arm, must lock the phase.
	const game = s.registry.get(code)!;
	game.state = {
		...game.state,
		phase: { kind: 'finalAnswering', deadline: Date.now() - FINAL_ANSWER_GRACE_MS - 50 }
	};
	armed[0]!.fn();
	clearTimeout(armed[0]!.handle); // the real timer would fire the same callback again
	const reveal = await host2.until<HostView>((v) => v.role === 'host' && v.phase === 'finalReveal');
	// lowest score first: Cia 300, Bo 400, Anna 1900
	expect(reveal.finalOrder).toEqual([P.cia.playerId, P.bo.playerId, P.anna.playerId]);
	expect(await anna2.c.emit('player:finalAnswer', { text: 'för sent' })).toEqual({
		ok: false,
		error: 'wrongPhase'
	});
	// Cia: no wager means 0 at stake, right or wrong. Bo's draft counts and he is right.
	expect(await act2({ type: 'judge', correct: true })).toEqual({ ok: true });
	expect(scores()).toEqual([1900, 400, 300, 0]);
	expect(await act2({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await act2({ type: 'judge', correct: true })).toEqual({ ok: true });
	expect(scores()).toEqual([1900, 800, 300, 0]);
	expect(await act2({ type: 'finalNext' })).toEqual({ ok: true });
	expect(await act2({ type: 'judge', correct: false })).toEqual({ ok: true });
	expect(await act2({ type: 'finalNext' })).toEqual({ ok: true });
	const done = await host2.until<HostView>((v) => v.role === 'host' && v.phase === 'finished');
	expect(done.players.map((p) => p.score)).toEqual([900, 800, 300, 0]);
	expect(live().phase.kind).toBe('finished');
	expect(s.registry.pendingTimers).toBe(0);
});

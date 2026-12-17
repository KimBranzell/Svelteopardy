/**
 * Plan 2 end to end over real sockets: seeded bank -> new category and board -> game from the
 * board -> every clue played -> lastPlayedAt on every board category -> restart on the same dir.
 */
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Bank, BankCategory, SavedBoard } from '../../src/lib/bank/types.ts';
import type { HostView } from '../../src/lib/game/view.ts';
import { createHarness, type Client } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

type Data<T> = { ok: true } & T;

test('bank to finished game, then restart keeps bank, settings and game', async () => {
	const s1 = await t.start();
	const c = await t.client(s1);
	const seeded = ((await c.emit('bank:get')) as Data<{ bank: Bank }>).bank;
	expect(seeded.categories.length).toBeGreaterThanOrEqual(2);

	const mine = (await c.emit('bank:saveCategory', {
		category: {
			name: 'Egen kategori',
			clues: Array.from({ length: 5 }, (_, i) => ({
				question: `Egen fråga ${i}`,
				answer: `Svar ${i}`
			}))
		}
	})) as Data<{ category: BankCategory }>;
	expect(mine.ok).toBe(true);
	const board = (await c.emit('bank:saveBoard', {
		board: {
			name: 'Festens bräde',
			round1: [mine.category.id, seeded.categories[0]!.id, seeded.categories[1]!.id]
		}
	})) as Data<{ board: SavedBoard }>;
	expect(board.ok).toBe(true);
	expect(
		await c.emit('settings:save', { settings: { buzzMs: 6000, answerMs: 20000 } })
	).toMatchObject({ ok: true });

	const created = (await c.emit('host:create', { boardId: board.board.id })) as Data<{
		code: string;
		secret: string;
	}>;
	expect(created.ok).toBe(true);
	const anna = await t.joinGame(s1, created.code, 'Anna');
	await t.joinGame(s1, created.code, 'Bo');
	const act = (a: object) => c.emit('host:action', a);
	expect(await act({ type: 'start' })).toMatchObject({ ok: true });

	// Tile positions are known (seeded server); a tile must show the wager phase and is revealed.
	const tiles = s1.registry.get(created.code)!.state.wagerCells[0]!;
	expect(tiles).toHaveLength(1);
	let expected = 0;
	let hits = 0;
	for (let col = 0; col < 3; col++)
		for (let row = 0; row < 5; row++) {
			expect(await act({ type: 'select', cell: { category: col, row } })).toMatchObject({
				ok: true
			});
			if (tiles.some((x) => x.category === col && x.row === row)) {
				hits++;
				await c.until<HostView>((v) => v.role === 'host' && v.phase === 'wager');
				expect(await act({ type: 'reveal' })).toMatchObject({ ok: true });
			} else {
				expect(await act({ type: 'openBuzzers' })).toMatchObject({ ok: true });
				expect(await anna.c.emit('player:buzz')).toMatchObject({ ok: true });
				expect(await act({ type: 'judge', correct: true })).toMatchObject({ ok: true });
				expected += (row + 1) * 100;
			}
			expect(await act({ type: 'backToBoard' })).toMatchObject({ ok: true });
		}
	expect(hits).toBe(1);
	const done = await c.until<HostView>((v) => v.role === 'host' && v.phase === 'finished');
	expect(done.players.find((p) => p.id === anna.playerId)!.score).toBe(expected);

	const after = ((await c.emit('bank:get')) as Data<{ bank: Bank }>).bank;
	for (const id of board.board.round1)
		expect(after.categories.find((x) => x.id === id)!.lastPlayedAt, id!).toEqual(
			expect.any(Number)
		);

	for (const x of t.clients) x.socket.close();
	await s1.close();
	t.servers = [];

	const s2 = await t.start();
	const c2 = await t.client(s2);
	const bank2 = ((await c2.emit('bank:get')) as Data<{ bank: Bank }>).bank;
	expect(bank2.categories).toEqual(after.categories);
	expect(bank2.boards).toEqual(after.boards);
	expect(await c2.emit('settings:get')).toEqual({
		ok: true,
		settings: { buzzMs: 6000, answerMs: 20000 }
	});
	const host2 = await t.client(s2);
	expect(
		await (host2 as Client).emit('resume', {
			code: created.code,
			role: 'host',
			secret: created.secret
		})
	).toEqual({ ok: true });
	expect(host2.last?.phase).toBe('finished');
});

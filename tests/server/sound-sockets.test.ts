import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { DEFAULT_SOUND } from '../../src/lib/game/constants.ts';
import type { HostView, TvView } from '../../src/lib/game/view.ts';
import { SETTINGS_FILE } from '../../src/server/settings.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

test('host setSound reaches the tv view; a player is not allowed', async () => {
	const s = await t.start();
	const h = await t.host(s);
	const tv = await t.client(s);
	await tv.emit('tv:watch', { code: h.code });
	const p = await t.joinGame(s, h.code, 'Anna');
	expect(await h.c.emit('host:action', { type: 'setSound', volume: 3 })).toEqual({ ok: true });
	const view = await tv.until<TvView>((v) => v.sound?.volume === 3);
	expect(view.cause).toBe('setSound');
	expect(await p.c.emit('host:action', { type: 'setSound', volume: 1 })).toMatchObject({
		ok: false,
		error: 'notAllowed'
	});
	await p.c.until((v) => v.role === 'player');
	const pv = p.c.last as unknown as Record<string, unknown>;
	expect('sound' in pv || 'cause' in pv).toBe(false);
});

test('setSound copies known fields only and rejects bad values', async () => {
	const s = await t.start();
	const h = await t.host(s);
	expect(await h.c.emit('host:action', { type: 'setSound', variants: { nope: 1 } })).toMatchObject({
		ok: false
	});
	expect(await h.c.emit('host:action', { type: 'setSound', volume: 11 })).toMatchObject({
		ok: false,
		error: 'invalidSettings'
	});
	expect(
		await h.c.emit('host:action', {
			type: 'setSound',
			music: 2,
			variants: { wrong: 0 },
			evil: 'x',
			__proto__: { polluted: 1 }
		})
	).toEqual({ ok: true });
	const view = await h.c.until<HostView>((v) => v.sound?.music === 2);
	expect(view.sound).toEqual({
		...DEFAULT_SOUND,
		music: 2,
		variants: { ...DEFAULT_SOUND.variants, wrong: 0 }
	});
	expect(JSON.stringify(view)).not.toContain('evil');
});

test('saveSoundDefault from loopback becomes the next game default', async () => {
	const s = await t.start();
	const h = await t.host(s);
	await h.c.emit('host:action', { type: 'setSound', volume: 2, on: false });
	expect(await h.c.emit('host:saveSoundDefault')).toEqual({ ok: true });
	expect(JSON.parse(readFileSync(join(t.dir, SETTINGS_FILE), 'utf8')).sound).toMatchObject({
		volume: 2,
		on: false
	});
	const h2 = await t.host(s);
	const view = await h2.c.until<HostView>((v) => v.role === 'host');
	expect(view.sound).toMatchObject({ volume: 2, on: false });
	await s.close();
	t.servers = [];
	const s2 = await t.start();
	const h3 = await t.host(s2);
	expect((await h3.c.until<HostView>((v) => v.role === 'host')).sound.volume).toBe(2);
});

test('saveSoundDefault from a non-loopback host is notAllowed and a non-host too', async () => {
	let local = true;
	const s = await t.start({ isLocal: () => local });
	const h = await t.host(s);
	const p = await t.joinGame(s, h.code, 'Anna');
	expect(await p.c.emit('host:saveSoundDefault')).toMatchObject({ ok: false, error: 'notAllowed' });
	local = false;
	expect(await h.c.emit('host:saveSoundDefault')).toMatchObject({ ok: false, error: 'notAllowed' });
});

import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Ai, AiResult } from '../../src/server/ai.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
beforeEach(() => t.setup());
afterEach(() => t.teardown());

const KEY = 'sk-ant-secret9999';
const clue = { question: 'Q?', answer: 'A' };
const five = Array.from({ length: 5 }, () => clue);

function fakeAi() {
	const f = {
		calls: [] as { fn: string; req: unknown }[],
		checkResult: { ok: true, value: true } as AiResult<true>,
		gate: null as Promise<void> | null,
		ai: null as unknown as Ai
	};
	const wait = async () => {
		if (f.gate) await f.gate;
	};
	f.ai = {
		checkKey: async (k) => {
			f.calls.push({ fn: 'checkKey', req: k });
			return f.checkResult;
		},
		suggestCategory: async (r) => {
			f.calls.push({ fn: 'category', req: r });
			await wait();
			return { ok: true, value: five };
		},
		suggestClue: async (r) => {
			f.calls.push({ fn: 'clue', req: r });
			return { ok: true, value: clue };
		},
		suggestFinal: async (r) => {
			f.calls.push({ fn: 'final', req: r });
			return { ok: true, value: { category: 'C', question: 'Q', answer: 'A' } };
		}
	};
	return f;
}

const lan = { lan: true };
const isLocal = (socket: { handshake: { auth: unknown } }) =>
	!(socket.handshake.auth as { lan?: boolean }).lan;

async function setup(f = fakeAi()) {
	const s = await t.start({ ai: f.ai, isLocal });
	const c = await t.client(s);
	return { s, c, f };
}

test('ai events are admin-only', async () => {
	const { s } = await setup();
	const p = await t.client(s, lan);
	for (const ev of [
		'ai:status',
		'ai:saveKey',
		'ai:removeKey',
		'ai:category',
		'ai:clue',
		'ai:final'
	])
		expect(await p.emit(ev, {})).toMatchObject({ ok: false, error: 'notAllowed' });
});

test('status and saveKey never echo the key', async () => {
	const { c } = await setup();
	const saved = await c.emit('ai:saveKey', { key: KEY });
	const status = await c.emit('ai:status');
	expect(saved).toMatchObject({ ok: true, enabled: true, hint: '…9999' });
	expect(status).toMatchObject({ ok: true, enabled: true, hint: '…9999' });
	expect(JSON.stringify([saved, status])).not.toContain(KEY);
	expect(await c.emit('ai:removeKey')).toEqual({ ok: true, enabled: false, hint: null });
	expect(await c.emit('ai:status')).toEqual({ ok: true, enabled: false, hint: null });
});

test('saveKey rejects a key the API refuses', async () => {
	const f = fakeAi();
	f.checkResult = { ok: false, error: 'aiBadKey' };
	const { c } = await setup(f);
	expect(await c.emit('ai:saveKey', { key: KEY })).toMatchObject({ ok: false, error: 'aiBadKey' });
	expect(await c.emit('ai:status')).toMatchObject({ ok: true, enabled: false });
	expect(await c.emit('ai:saveKey', { key: 'has space' })).toMatchObject({
		ok: false,
		error: 'invalidSettings'
	});
});

test('category returns clues and validates input', async () => {
	const { c, f } = await setup();
	await c.emit('ai:saveKey', { key: KEY });
	const res = await c.emit('ai:category', { name: ' Film ' });
	expect(res).toMatchObject({ ok: true });
	expect((res as unknown as { clues: unknown[] }).clues).toHaveLength(5);
	expect(f.calls.at(-1)).toEqual({
		fn: 'category',
		req: { name: 'Film', tone: '', difficulty: 'mixed' }
	});
	const n = f.calls.length;
	for (const bad of [
		{ name: '  ' },
		{ name: 'x', tone: 'a'.repeat(81) },
		{ name: 'x', difficulty: 'wild' }
	])
		expect(await c.emit('ai:category', bad)).toMatchObject({ ok: false, error: 'invalidItem' });
	expect(await c.emit('ai:clue', { name: 'x', clues: five, row: 5 })).toMatchObject({
		ok: false,
		error: 'invalidItem'
	});
	expect(await c.emit('ai:clue', { name: 'x', clues: five.slice(1), row: 1 })).toMatchObject({
		ok: false,
		error: 'invalidItem'
	});
	expect(await c.emit('ai:clue', { name: 'x', clues: five, row: 2 })).toMatchObject({
		ok: true,
		clue
	});
	expect(await c.emit('ai:final', { topic: 'a'.repeat(41) })).toMatchObject({
		error: 'invalidItem'
	});
	expect(await c.emit('ai:final', {})).toMatchObject({ ok: true });
	expect(f.calls.length).toBe(n + 2);
});

test('second concurrent call is aiBusy', async () => {
	const f = fakeAi();
	let open!: () => void;
	f.gate = new Promise<void>((r) => (open = r));
	const { c } = await setup(f);
	await c.emit('ai:saveKey', { key: KEY });
	const first = c.emit('ai:category', { name: 'Film' });
	while (!f.calls.some((x) => x.fn === 'category')) await new Promise((r) => setTimeout(r, 5));
	expect(await c.emit('ai:category', { name: 'Film' })).toMatchObject({
		ok: false,
		error: 'aiBusy'
	});
	open();
	expect(await first).toMatchObject({ ok: true });
	f.gate = null;
	expect(await c.emit('ai:category', { name: 'Film' })).toMatchObject({ ok: true });
});

test('no key gives aiNoKey without calling the API', async () => {
	const { c, f } = await setup();
	expect(await c.emit('ai:final', { topic: 'x' })).toMatchObject({ ok: false, error: 'aiNoKey' });
	expect(f.calls).toEqual([]);
});

test('sync handlers still ack synchronously', async () => {
	const { c } = await setup();
	expect(await c.emit('settings:get')).toMatchObject({ ok: true });
});

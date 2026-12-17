import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAi } from './ai.ts';

const KEY = 'sk-ant-secret-key-123';
const clues = JSON.stringify({
	clues: [1, 2, 3, 4, 5].map((i) => ({ question: `Q${i}`, answer: `A${i}` }))
});

function message(text: string, stop_reason = 'end_turn') {
	return {
		id: 'msg_1',
		type: 'message',
		role: 'assistant',
		model: 'claude-opus-5-5',
		content: [{ type: 'text', text }],
		stop_reason,
		stop_sequence: null,
		usage: { input_tokens: 1, output_tokens: 1 }
	};
}
const respond = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const errBody = (type: string) => ({ type: 'error', error: { type, message: 'x' } });

function setup(make: () => Response | Promise<Response>, key: string | null = KEY) {
	const calls: { url: string; init: RequestInit }[] = [];
	const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(url), init: init ?? {} });
		return make();
	}) as unknown as typeof globalThis.fetch;
	const ai = createAi({ getKey: () => key, fetch, maxRetries: 0 });
	return { ai, calls, fetch };
}
const req = { name: 'Rymden', tone: '', difficulty: 'mixed' as const };
const headerOf = (init: RequestInit, name: string) => new Headers(init.headers).get(name);
// SDK 1.22 sends the key as a bearer token
const keyOf = (init: RequestInit) => headerOf(init, 'authorization')?.replace('Bearer ', '');

afterEach(() => vi.restoreAllMocks());

describe('createAi', () => {
	it('sends the pinned request', async () => {
		const { ai, calls } = setup(() => respond(message(clues)));
		await ai.suggestCategory(req);
		const body = JSON.parse(String(calls[0].init.body));
		expect(body.model).toBe('claude-opus-5-5');
		expect(body.max_tokens).toBe(16000);
		expect(body.fallbacks).toBe('default');
		expect(body.output_config.effort).toBe('medium');
		expect(body.output_config.format.type).toBe('json_schema');
		expect(headerOf(calls[0].init, 'anthropic-beta')).toContain('server-side-fallback-2026-07-01');
		expect(keyOf(calls[0].init)).toBe(KEY);
	});

	it('returns parsed clues', async () => {
		const { ai } = setup(() => respond(message(clues)));
		const r = await ai.suggestCategory(req);
		expect(r.ok && r.value).toHaveLength(5);
	});

	it('maps stop reasons and bad output', async () => {
		const run = async (body: unknown) => await setup(() => respond(body)).ai.suggestCategory(req);
		expect(await run(message('', 'refusal'))).toEqual({ ok: false, error: 'aiRefused' });
		expect(await run(message(clues, 'max_tokens'))).toEqual({ ok: false, error: 'aiFailed' });
		expect(await run(message('not json'))).toEqual({ ok: false, error: 'aiFailed' });
	});

	it('maps http and network failures', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const status = async (s: number, type: string) =>
			await setup(() => respond(errBody(type), s)).ai.suggestCategory(req);
		expect(await status(401, 'authentication_error')).toEqual({ ok: false, error: 'aiBadKey' });
		expect(await status(403, 'permission_error')).toEqual({ ok: false, error: 'aiBadKey' });
		expect(await status(402, 'billing_error')).toEqual({ ok: false, error: 'aiNoCredit' });
		expect(await status(429, 'rate_limit_error')).toEqual({ ok: false, error: 'aiBusy' });
		expect(await status(529, 'overloaded_error')).toEqual({ ok: false, error: 'aiBusy' });
		expect(await status(500, 'api_error')).toEqual({ ok: false, error: 'aiFailed' });
		const offline = setup(() => Promise.reject(new TypeError('fetch failed')));
		expect(await offline.ai.suggestCategory(req)).toEqual({ ok: false, error: 'aiOffline' });
	});

	it('no key gives aiNoKey without a request', async () => {
		const { ai, fetch } = setup(() => respond(message(clues)), null);
		expect(await ai.suggestCategory(req)).toEqual({ ok: false, error: 'aiNoKey' });
		expect(fetch).not.toHaveBeenCalled();
	});

	it('checkKey calls the models endpoint with the given key', async () => {
		const ok = setup(() => respond({ id: 'claude-opus-5-5', type: 'model' }));
		expect(await ok.ai.checkKey('sk-other')).toEqual({ ok: true, value: true });
		expect(ok.calls[0].url.endsWith('/v1/models/claude-opus-5-5')).toBe(true);
		expect(keyOf(ok.calls[0].init)).toBe('sk-other');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const bad = setup(() => respond(errBody('authentication_error'), 401));
		expect(await bad.ai.checkKey('sk-other')).toEqual({ ok: false, error: 'aiBadKey' });
	});

	it('never logs the key', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await setup(() => respond(errBody('authentication_error'), 401)).ai.suggestCategory(req);
		await setup(() => respond(errBody('api_error'), 500)).ai.suggestCategory(req);
		const logged = JSON.stringify([...err.mock.calls, ...warn.mock.calls]);
		expect(logged).not.toContain(KEY);
	});

	it('a call that outlives the deadline gives aiBusy, not aiOffline', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const fetch = vi.fn(
			(_url: string | URL | Request, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
				})
		) as unknown as typeof globalThis.fetch;
		const ai = createAi({ getKey: () => KEY, fetch, maxRetries: 1, deadlineMs: 50 });
		expect(await ai.suggestCategory(req)).toEqual({ ok: false, error: 'aiBusy' });
		expect(await ai.checkKey(KEY)).toEqual({ ok: false, error: 'aiBusy' });
	});

	it('maps SDK timeout (an aborted fetch) to aiBusy', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const aborted = setup(() => Promise.reject(new DOMException('aborted', 'AbortError')));
		expect(await aborted.ai.suggestCategory(req)).toEqual({ ok: false, error: 'aiBusy' });
	});
});

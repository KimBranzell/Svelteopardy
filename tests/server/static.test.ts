import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createStaticHandler } from '../../src/server/static.ts';

const files = new Map<string, Buffer>([
	['index.html', Buffer.from('<!doctype html><title>spa</title>')],
	['_app/x.js', Buffer.from('export {}')],
	['_app/immutable/y.js', Buffer.from('export {}')]
]);

let server: Server;
let base: string;

beforeEach(async () => {
	server = createServer(createStaticHandler((path) => files.get(path) ?? null));
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
	await new Promise((resolve) => server.close(resolve));
});

test('serves file with content type', async () => {
	const res = await fetch(`${base}/_app/x.js`);
	expect(res.status).toBe(200);
	expect(res.headers.get('content-type')).toContain('text/javascript');
	expect(await res.text()).toBe('export {}');
});

test('immutable assets get long cache, index.html gets no-cache', async () => {
	const asset = await fetch(`${base}/_app/immutable/y.js`);
	expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
	const index = await fetch(`${base}/`);
	expect(index.headers.get('cache-control')).toBe('no-cache');
});

test('SPA fallback for extensionless paths', async () => {
	for (const path of ['/KXTP', '/host/claim/abc']) {
		const res = await fetch(`${base}${path}`);
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('text/html');
		expect(await res.text()).toContain('<title>spa</title>');
	}
});

test('404 for missing file with extension', async () => {
	const res = await fetch(`${base}/nope.png`);
	expect(res.status).toBe(404);
});

test('rejects path traversal', async () => {
	const res = await fetch(`${base}/%2e%2e/package.json`);
	expect(res.status).toBe(404);
	const raw = await fetch(`${base}/..%2fpackage.json`);
	expect(raw.status).toBe(404);
});

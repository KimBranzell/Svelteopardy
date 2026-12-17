import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import {
	createServer,
	request as httpRequest,
	type IncomingHttpHeaders,
	type Server
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createStaticHandler, diskAssets, seaAssets } from '../../src/server/static.ts';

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

function rawRequest(
	method: string,
	path: string
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
	return new Promise((resolve, reject) => {
		const { port } = server.address() as AddressInfo;
		const req = httpRequest({ host: '127.0.0.1', port, method, path }, (res) => {
			let body = '';
			res.setEncoding('utf8');
			res.on('data', (c) => (body += c));
			res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
		});
		req.on('error', reject);
		req.end();
	});
}

test('rejects path traversal before touching the reader', async () => {
	const requested: string[] = [];
	await new Promise((resolve) => server.close(resolve));
	server = createServer(
		createStaticHandler((path) => {
			requested.push(path);
			return Buffer.from('secret');
		})
	);
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	for (const path of ['/%2e%2e/x', '/..%2fx.txt', '/..%2fsecret', '/a/../b', '/a%5c..%5cb']) {
		const res = await rawRequest('GET', path);
		expect(res.status, path).toBe(404);
		expect(res.body, path).not.toContain('secret');
	}
	expect(requested).toEqual([]);
});

test('HEAD returns headers without body', async () => {
	const res = await rawRequest('HEAD', '/_app/x.js');
	expect(res.status).toBe(200);
	expect(res.headers['content-length']).toBe('9');
	expect(res.headers['content-type']).toContain('text/javascript');
	expect(res.body).toBe('');
});

test('405 with Allow for other methods', async () => {
	const res = await rawRequest('POST', '/');
	expect(res.status).toBe(405);
	expect(res.headers.allow).toBe('GET, HEAD');
});

test('query string and hash are ignored', async () => {
	const res = await rawRequest('GET', '/_app/x.js?v=1');
	expect(res.status).toBe(200);
	expect(res.body).toBe('export {}');
});

describe('diskAssets', () => {
	let tmp: string;
	beforeEach(() => {
		tmp = mkdtempSync(join(tmpdir(), 'festquiz-'));
		mkdirSync(join(tmp, 'build'));
		mkdirSync(join(tmp, 'build-secret'));
		writeFileSync(join(tmp, 'build', 'a.txt'), 'ok');
		writeFileSync(join(tmp, 'build-secret', 's.txt'), 'secret');
		writeFileSync(join(tmp, 'outside.txt'), 'outside');
	});
	afterEach(() => rmSync(tmp, { recursive: true, force: true }));

	test('reads files inside root, null for missing', () => {
		const read = diskAssets(join(tmp, 'build'));
		expect(read('a.txt')?.toString()).toBe('ok');
		expect(read('nope.txt')).toBeNull();
	});

	test('blocks ../ escape and sibling dirs sharing the root prefix', () => {
		const read = diskAssets(join(tmp, 'build'));
		expect(read('../outside.txt')).toBeNull();
		expect(read('../build-secret/s.txt')).toBeNull();
	});
});

describe('seaAssets', () => {
	test('returns null when not running as a single-executable app', () => {
		expect(seaAssets()).toBeNull();
	});
});

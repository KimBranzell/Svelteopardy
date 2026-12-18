import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { DEFAULT_PORT, launch, portFromEnv } from '../../src/server/main.ts';
import { createHarness } from './helpers.ts';

const t = createHarness();
let dir2 = '';
beforeEach(() => {
	t.setup();
	dir2 = mkdtempSync(join(tmpdir(), 'festquiz-launch-'));
});
afterEach(async () => {
	await t.teardown();
	rmSync(dir2, { recursive: true, force: true });
});

// Final review #3a (R35): a second start must not split the party across two servers.
test('second launch on a port held by Festquiz opens the browser there and exits', async () => {
	const first = await t.start();
	const h = await t.host(first);
	const before = readFileSync(join(t.dir, 'live-games.json'), 'utf8');
	const opened: string[] = [];
	const res = await launch({
		port: first.port,
		host: '127.0.0.1',
		assets: () => null,
		dataDir: () => dir2,
		open: (url) => opened.push(url)
	});
	expect(res).toBeNull();
	expect(opened).toEqual([`http://localhost:${first.port}`]);
	expect(readdirSync(dir2)).toEqual([]);
	expect(readFileSync(join(t.dir, 'live-games.json'), 'utf8')).toBe(before);
	expect(first.registry.get(h.code)).toBeDefined();
});

test('a port held by something else still falls back to a free port', async () => {
	const other = createHttpServer((_req, res) => res.end('nope'));
	await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
	const busy = (other.address() as AddressInfo).port;
	const opened: string[] = [];
	try {
		const server = await launch({
			port: busy,
			host: '127.0.0.1',
			assets: () => null,
			dataDir: () => dir2,
			open: (url) => opened.push(url)
		});
		expect(server).not.toBeNull();
		t.servers.push(server!);
		// Final review m1: the next ports first, so a restart lands where players can find it.
		expect(server!.port).toBeGreaterThan(busy);
		expect(server!.port).toBeLessThanOrEqual(busy + 10);
		expect(opened).toEqual([]);
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
});

test('/api/info identifies the app', async () => {
	const s = await t.start();
	const body = (await (await fetch(`http://127.0.0.1:${s.port}/api/info`)).json()) as {
		app: string;
	};
	expect(body.app).toBe('festquiz');
});

// Final review minor 5: the socket endpoint refuses requests from other origins.
test('socket.io handshake is refused for a foreign Origin, allowed for same or none', async () => {
	const s = await t.start();
	const url = `http://127.0.0.1:${s.port}/socket.io/?EIO=4&transport=polling`;
	const foreign = await fetch(url, { headers: { origin: 'https://evil.example' } });
	expect(foreign.status).toBe(403);
	const same = await fetch(url, { headers: { origin: `http://127.0.0.1:${s.port}` } });
	expect(same.status).toBe(200);
	const none = await fetch(url);
	expect(none.status).toBe(200);
});

test('a WebSocket from a foreign Origin never connects', async () => {
	const s = await t.start();
	const sock = io(`http://127.0.0.1:${s.port}`, {
		transports: ['websocket'],
		forceNew: true,
		reconnection: false,
		extraHeaders: { origin: 'https://evil.example' }
	});
	try {
		const outcome = await new Promise<string>((resolve) => {
			sock.on('connect', () => resolve('connected'));
			sock.on('connect_error', () => resolve('refused'));
		});
		expect(outcome).toBe('refused');
	} finally {
		sock.close();
	}
});

function getWithHost(port: number, path: string, host: string) {
	return new Promise<{ status: number; body: string }>((resolve, reject) => {
		const req = httpRequest({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
			let body = '';
			res.setEncoding('utf8');
			res.on('data', (c: string) => (body += c));
			res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
		});
		req.on('error', reject);
		req.end();
	});
}

test('a hostname Host header is refused on HTTP and on the socket handshake', async () => {
	const s = await t.start();
	const page = await getWithHost(s.port, '/', `evil.example:${s.port}`);
	expect(page.status).toBe(403);
	expect(page.body).toContain('Öppna spelet via');
	expect(page.body).toContain(`http://localhost:${s.port}`);
	const hs = await getWithHost(s.port, '/socket.io/?EIO=4&transport=polling', 'evil.example');
	expect(hs.status).not.toBe(200);
	const ok = await getWithHost(
		s.port,
		'/socket.io/?EIO=4&transport=polling',
		`localhost:${s.port}`
	);
	expect(ok.status).toBe(200);
});

test('/api/info carries instance and version', async () => {
	const s = await t.start();
	const body = (await (await fetch(`http://127.0.0.1:${s.port}/api/info`)).json()) as {
		instance: string;
		version: string;
	};
	expect(body.instance).toMatch(/^[0-9a-f-]{36}$/);
	expect(body.version).toBe('dev');
	expect(s.instance).toBe(body.instance);
});

test('a foreign loopback listener on the port moves Festquiz to a free port', async () => {
	const other = createHttpServer((_req, res) => {
		res.statusCode = 404;
		res.end('nope');
	});
	await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
	const busy = (other.address() as AddressInfo).port;
	try {
		const server = await launch({
			port: busy,
			assets: () => null,
			dataDir: () => dir2,
			open: () => {}
		});
		expect(server).not.toBeNull();
		t.servers.push(server!);
		expect(server!.port).toBeGreaterThan(busy);
		expect(server!.port).toBeLessThanOrEqual(busy + 10);
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
});

async function freePort(): Promise<number> {
	const s = createHttpServer();
	await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
	const port = (s.address() as AddressInfo).port;
	await new Promise((resolve) => s.close(resolve));
	return port;
}

test('two launches at once start one server', async () => {
	// A foreign app holds the preferred port, so both fall back: only the lock stops a second server.
	const other = createHttpServer((_req, res) => res.end('nope'));
	await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
	const busy = (other.address() as AddressInfo).port;
	const opened: string[][] = [[], []];
	try {
		const results = await Promise.all(
			[0, 1].map((i) =>
				launch({
					port: busy,
					host: '127.0.0.1',
					assets: () => null,
					dataDir: () => dir2,
					open: (url) => opened[i]!.push(url)
				})
			)
		);
		const started = results.filter((r) => r !== null);
		t.servers.push(...started);
		expect(started).toHaveLength(1);
		expect(started[0]!.port).not.toBe(busy);
		const loser = results.findIndex((r) => r === null);
		expect(opened[loser]).toEqual([`http://localhost:${started[0]!.port}`]);
		expect(opened[1 - loser]).toEqual([]);
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
});

test('a second launch finds the first through the lock when the port belongs to another app', async () => {
	const other = createHttpServer((_req, res) => res.end('nope'));
	await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
	const busy = (other.address() as AddressInfo).port;
	try {
		const first = await launch({
			port: busy,
			host: '127.0.0.1',
			assets: () => null,
			dataDir: () => dir2,
			open: () => {}
		});
		expect(first).not.toBeNull();
		t.servers.push(first!);
		expect(first!.port).not.toBe(busy);
		const opened: string[] = [];
		const second = await launch({
			port: busy,
			host: '127.0.0.1',
			assets: () => null,
			dataDir: () => dir2,
			open: (url) => opened.push(url)
		});
		expect(second).toBeNull();
		expect(opened).toEqual([`http://localhost:${first!.port}`]);
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
});

test('closing the server releases the lock', async () => {
	const server = await launch({
		port: await freePort(),
		host: '127.0.0.1',
		assets: () => null,
		dataDir: () => dir2,
		open: () => {}
	});
	expect(existsSync(join(dir2, 'festquiz.lock'))).toBe(true);
	await server!.close();
	expect(existsSync(join(dir2, 'festquiz.lock'))).toBe(false);
});

test('FESTQUIZ_PORT accepts 1–65535 and falls back to 4747 otherwise', () => {
	expect(DEFAULT_PORT).toBe(4747);
	expect(portFromEnv('5050')).toBe(5050);
	expect(portFromEnv('1')).toBe(1);
	expect(portFromEnv('65535')).toBe(65535);
	for (const bad of [undefined, '', '0', '65536', '-1', '80.5', '1e3', ' 80', 'abc']) {
		expect(portFromEnv(bad)).toBe(4747);
	}
});

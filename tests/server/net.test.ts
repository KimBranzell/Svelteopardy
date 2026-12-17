import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import {
	isAllowedHost,
	isFestquizAt,
	isLoopback,
	lanAddresses,
	listenWithFallback,
	loopbackShadowed,
	orderLan,
	sameOrigin
} from '../../src/server/net.ts';

test('isLoopback', () => {
	for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) expect(isLoopback(a)).toBe(true);
	expect(isLoopback('192.168.1.5')).toBe(false);
});

test('lanAddresses returns only IPv4 non-loopback addresses', () => {
	for (const a of lanAddresses()) {
		expect(a).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
		expect(isLoopback(a)).toBe(false);
	}
});

test('listenWithFallback uses another port when preferred is busy', async () => {
	const blocker = createServer();
	await new Promise<void>((resolve) => blocker.listen(0, resolve));
	const busy = (blocker.address() as AddressInfo).port;
	const server = createServer();
	try {
		const port = await listenWithFallback(server, busy);
		expect(port).not.toBe(busy);
		expect((server.address() as AddressInfo).port).toBe(port);
	} finally {
		server.close();
		blocker.close();
	}
});

test('listenWithFallback uses the preferred port when free', async () => {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, resolve));
	const free = (probe.address() as AddressInfo).port;
	await new Promise((resolve) => probe.close(resolve));
	const server = createServer();
	try {
		expect(await listenWithFallback(server, free)).toBe(free);
	} finally {
		server.close();
	}
});

// Final review minor 9: phones need the home/office address, not link-local or a VPN.
test('orderLan drops link-local and puts RFC 1918 first, carrier NAT last', () => {
	expect(
		orderLan([
			'100.101.5.6',
			'169.254.10.1',
			'172.20.0.4',
			'8.8.4.4',
			'10.0.0.7',
			'192.168.1.20',
			'172.32.0.1'
		])
	).toEqual(['192.168.1.20', '10.0.0.7', '172.20.0.4', '8.8.4.4', '172.32.0.1', '100.101.5.6']);
});

test('listenWithFallback in strict mode rethrows EADDRINUSE', async () => {
	const blocker = createServer();
	await new Promise<void>((resolve) => blocker.listen(0, resolve));
	const busy = (blocker.address() as AddressInfo).port;
	const server = createServer();
	try {
		await expect(listenWithFallback(server, busy, true)).rejects.toMatchObject({
			code: 'EADDRINUSE'
		});
		expect(server.listening).toBe(false);
	} finally {
		blocker.close();
	}
});

// Final review minor 5: other web pages in the host's browser must not reach the socket.
test('sameOrigin accepts no Origin or the same host, rejects anything else', () => {
	expect(sameOrigin(undefined, 'localhost:4747')).toBe(true);
	expect(sameOrigin('http://localhost:4747', 'localhost:4747')).toBe(true);
	expect(sameOrigin('http://192.168.1.20:4747', '192.168.1.20:4747')).toBe(true);
	expect(sameOrigin('http://[::1]:4747', '[::1]:4747')).toBe(true);
	expect(sameOrigin('http://LOCALHOST:4747', 'localhost:4747')).toBe(true);
	expect(sameOrigin('https://evil.example', 'localhost:4747')).toBe(false);
	expect(sameOrigin('http://localhost:5555', 'localhost:4747')).toBe(false);
	expect(sameOrigin('null', 'localhost:4747')).toBe(false);
	expect(sameOrigin('http://localhost:4747', undefined)).toBe(false);
});

test('isFestquizAt is false for a closed port and for another app', async () => {
	const other = createServer((_req, res) => {
		res.writeHead(200, { 'content-type': 'application/json' });
		res.end('{"app":"something-else"}');
	});
	await new Promise<void>((resolve) => other.listen(0, resolve));
	const port = (other.address() as AddressInfo).port;
	try {
		expect(await isFestquizAt(port)).toBe(false);
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
	expect(await isFestquizAt(port)).toBe(false);
});

test('isFestquizAt with an instance matches only that instance', async () => {
	const fq = createServer((_req, res) => {
		res.writeHead(200, { 'content-type': 'application/json' });
		res.end('{"app":"festquiz","instance":"i-1"}');
	});
	await new Promise<void>((resolve) => fq.listen(0, '127.0.0.1', resolve));
	const port = (fq.address() as AddressInfo).port;
	try {
		expect(await isFestquizAt(port)).toBe(true);
		expect(await isFestquizAt(port, 1500, 'i-1')).toBe(true);
		expect(await isFestquizAt(port, 1500, 'i-2')).toBe(false);
	} finally {
		await new Promise((resolve) => fq.close(resolve));
	}
});

test('isAllowedHost accepts localhost, IPv4 and bracketed IPv6 only', () => {
	const ok = [
		'localhost',
		'localhost:4747',
		'LOCALHOST',
		'127.0.0.1:4747',
		'192.168.1.20:4747',
		'192.168.1.20',
		'[::1]:4747',
		'[fe80::1]'
	];
	const bad = [
		undefined,
		'',
		'evil.example',
		'evil.example:4747',
		'kims-mac.local',
		'localhost.evil.example',
		'1.2.3.4.evil.example'
	];
	for (const h of ok) expect(isAllowedHost(h), String(h)).toBe(true);
	for (const h of bad) expect(isAllowedHost(h), String(h)).toBe(false);
});

test('loopbackShadowed sees nothing on a closed port and ignores our own instance', async () => {
	const own = createServer((_req, res) => {
		res.writeHead(200, { 'content-type': 'application/json' });
		res.end('{"app":"festquiz","instance":"me"}');
	});
	await new Promise<void>((resolve) => own.listen(0, '127.0.0.1', resolve));
	const port = (own.address() as AddressInfo).port;
	try {
		expect(await loopbackShadowed(port, 'me')).toBe('none');
		expect(await loopbackShadowed(port, 'someone-else')).toBe('festquiz');
	} finally {
		await new Promise((resolve) => own.close(resolve));
	}
	expect(await loopbackShadowed(port, 'me')).toBe('none');
});

test('loopbackShadowed reports a non-Festquiz responder as other', async () => {
	const other = createServer((_req, res) => {
		res.statusCode = 404;
		res.end('nope');
	});
	await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
	const port = (other.address() as AddressInfo).port;
	try {
		expect(await loopbackShadowed(port, 'me')).toBe('other');
	} finally {
		await new Promise((resolve) => other.close(resolve));
	}
});

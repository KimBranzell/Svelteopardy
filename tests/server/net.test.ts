import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { isLoopback, lanAddresses, listenWithFallback } from '../../src/server/net.ts';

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

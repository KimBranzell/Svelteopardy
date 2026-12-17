import type { Server } from 'node:http';
import { networkInterfaces } from 'node:os';

/**
 * Rank of an IPv4 address as the one phones should use: RFC 1918 home/office ranges first
 * (192.168, 10, 172.16–31), then anything else, then 100.64/10 (carrier NAT, VPNs such
 * as Tailscale). Link-local 169.254/16 (no DHCP) is never reachable: null.
 */
function lanRank(address: string): number | null {
	const [a, b] = address.split('.').map(Number) as [number, number];
	if (a === 169 && b === 254) return null;
	if (a === 192 && b === 168) return 0;
	if (a === 10) return 1;
	if (a === 172 && b >= 16 && b <= 31) return 2;
	if (a === 100 && b >= 64 && b <= 127) return 4;
	return 3;
}

/** Filters and orders candidate addresses (stable within a rank). */
export function orderLan(addresses: string[]): string[] {
	return addresses
		.map((address) => ({ address, rank: lanRank(address) }))
		.filter((x): x is { address: string; rank: number } => x.rank !== null)
		.sort((x, y) => x.rank - y.rank)
		.map((x) => x.address);
}

export function lanAddresses(): string[] {
	const out: string[] = [];
	for (const infos of Object.values(networkInterfaces())) {
		for (const info of infos ?? []) {
			if (info.family === 'IPv4' && !info.internal) out.push(info.address);
		}
	}
	return orderLan(out);
}

export function isLoopback(address: string): boolean {
	return address === '::1' || address === '127.0.0.1' || address === '::ffff:127.0.0.1';
}

function listenOn(server: Server, port: number, host?: string): Promise<number> {
	return new Promise((resolve, reject) => {
		const onError = (err: Error) => {
			server.off('listening', onListening);
			reject(err);
		};
		const onListening = () => {
			server.off('error', onError);
			const addr = server.address();
			resolve(typeof addr === 'object' && addr ? addr.port : port);
		};
		server.once('error', onError);
		server.once('listening', onListening);
		if (host) server.listen(port, host);
		else server.listen(port);
	});
}

/**
 * Listens on `preferred`; if it is taken, on any free port (unless `strict`, then the
 * EADDRINUSE error is thrown). Resolves with the bound port.
 */
export async function listenWithFallback(
	server: Server,
	preferred: number,
	strict = false,
	host?: string
): Promise<number> {
	try {
		return await listenOn(server, preferred, host);
	} catch (err) {
		if (strict || (err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
		return listenOn(server, 0, host);
	}
}

/**
 * True when the browser Origin (if any) is the page's own host. Browsers always send
 * Origin on WebSocket and cross-site requests; other pages open in the host's browser
 * must not drive the game (e.g. host:quit from loopback).
 */
export function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
	if (origin === undefined) return true;
	if (!host) return false;
	try {
		return new URL(origin).host === new URL(`http://${host}`).host;
	} catch {
		return false;
	}
}

/** True when a Festquiz server answers /api/info on this machine's `port`. */
export async function isFestquizAt(port: number, timeoutMs = 1500): Promise<boolean> {
	try {
		const res = await fetch(`http://127.0.0.1:${port}/api/info`, {
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) return false;
		const body = (await res.json()) as { app?: unknown };
		return body.app === 'festquiz';
	} catch {
		return false;
	}
}

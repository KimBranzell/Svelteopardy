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

/** Ports tried after the preferred one, before any free port: preferred+1 … preferred+10. */
export const FALLBACK_SPAN = 10;

/**
 * True when listen failed because the port cannot be had: in use, or refused (EACCES: a
 * port Windows reserves for Hyper-V/WSL/Docker, or below 1024 on Linux). A denied file is
 * a different problem.
 */
export function portRefused(err: unknown): boolean {
	const e = err as NodeJS.ErrnoException | null;
	return e?.code === 'EADDRINUSE' || (e?.code === 'EACCES' && e.syscall === 'listen');
}

function closeServer(server: Server): Promise<void> {
	server.closeAllConnections?.();
	return new Promise((resolve) => server.close(() => resolve()));
}

/**
 * Listens on `preferred`; if it is refused, or bound but not `usable` (another app holds
 * it on loopback), on preferred+1 … preferred+10 and then any free port. With `strict` only
 * `preferred` is tried and the failure is thrown (an unusable port as EADDRINUSE).
 * Resolves with the bound port.
 */
export async function listenWithFallback(
	server: Server,
	preferred: number,
	strict = false,
	host?: string,
	usable?: (port: number) => Promise<boolean>
): Promise<number> {
	const candidates = [preferred];
	if (!strict) {
		for (let p = preferred + 1; p <= Math.min(preferred + FALLBACK_SPAN, 65535); p++) {
			candidates.push(p);
		}
	}
	for (const candidate of candidates) {
		let port: number;
		try {
			port = await listenOn(server, candidate, host);
		} catch (err) {
			if (strict || !portRefused(err)) throw err;
			continue;
		}
		if (!usable || (await usable(port))) return port;
		await closeServer(server);
		if (strict) {
			throw Object.assign(new Error(`port ${port} is shadowed on loopback`), {
				code: 'EADDRINUSE'
			});
		}
	}
	return listenOn(server, 0, host);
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

/**
 * True when a Festquiz server answers /api/info on this machine's `port` (and, if given,
 * reports that `instance`).
 */
export async function isFestquizAt(
	port: number,
	timeoutMs = 1500,
	instance?: string
): Promise<boolean> {
	try {
		const res = await fetch(`http://127.0.0.1:${port}/api/info`, {
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) return false;
		const body = (await res.json()) as { app?: unknown; instance?: unknown };
		return body.app === 'festquiz' && (instance === undefined || body.instance === instance);
	} catch {
		return false;
	}
}

/**
 * True for the Host headers a player can legitimately use: `localhost` or an IP literal
 * (IPv4, or bracketed IPv6), with or without a port. Any other name is refused, which
 * stops DNS rebinding (an attacker's hostname resolving to this machine).
 */
export function isAllowedHost(host: string | undefined): boolean {
	if (!host) return false;
	const name = host.toLowerCase().replace(/:\d+$/, '');
	return (
		name === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(name) || /^\[[0-9a-f:.]+\]$/.test(name)
	);
}

/**
 * Probes the loopback addresses for a listener on `port` that is not this process
 * (`instance`). A wildcard bind does not stop another app holding 127.0.0.1 or ::1 on the
 * same port, and then the browser on this machine would reach that app instead of us.
 * A refused or silent probe counts as nothing there.
 */
export async function loopbackShadowed(
	port: number,
	instance: string,
	timeoutMs = 800
): Promise<'none' | 'festquiz' | 'other'> {
	const probe = async (host: string): Promise<'none' | 'festquiz' | 'other'> => {
		try {
			const res = await fetch(`http://${host}:${port}/api/info`, {
				signal: AbortSignal.timeout(timeoutMs)
			});
			const body = (await res.json().catch(() => null)) as {
				app?: unknown;
				instance?: unknown;
			} | null;
			if (body?.app === 'festquiz') return body.instance === instance ? 'none' : 'festquiz';
			return 'other';
		} catch {
			return 'none';
		}
	};
	const results = await Promise.all(['127.0.0.1', '[::1]'].map(probe));
	return results.find((r) => r === 'festquiz') ?? results.find((r) => r === 'other') ?? 'none';
}

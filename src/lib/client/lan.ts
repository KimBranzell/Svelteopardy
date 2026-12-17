const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** R8: the machine running the server. */
export function isLocalHostname(hostname: string): boolean {
	return LOOPBACK.has(hostname);
}

export interface LanInfo {
	urls: string[];
	/** The base URL phones should use. */
	base: string;
	/** True when /api/info gave no address and we fell back to the page origin. */
	fallback: boolean;
}

export function resolveLan(urls: string[], stored: string | null, origin: string): LanInfo {
	if (urls.length === 0) return { urls, base: origin, fallback: true };
	const base = stored && urls.includes(stored) ? stored : urls[0]!;
	return { urls, base, fallback: false };
}

export const LAN_KEY = 'festquiz:lan';

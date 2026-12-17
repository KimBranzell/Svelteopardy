import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

/** `path` is the URL path without a leading slash. */
export type AssetReader = (path: string) => Buffer | null;

const TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.mp3': 'audio/mpeg',
	'.wav': 'audio/wav',
	'.txt': 'text/plain; charset=utf-8',
	'.map': 'application/json; charset=utf-8'
};

export function diskAssets(root: string): AssetReader {
	const base = normalize(root);
	return (path) => {
		const full = normalize(join(base, path));
		if (full !== base && !full.startsWith(base + sep)) return null;
		try {
			return readFileSync(full);
		} catch {
			return null;
		}
	};
}

/** Reads assets embedded in a Node single-executable app; null when not running as one. */
export function seaAssets(): AssetReader | null {
	// getBuiltinModule instead of a static import: Vite (vitest) does not know `node:sea`.
	const sea = process.getBuiltinModule?.('node:sea') as typeof import('node:sea') | undefined;
	if (!sea?.isSea()) return null;
	return (path) => {
		try {
			return Buffer.from(sea.getAsset(path));
		} catch {
			return null;
		}
	};
}

function send(
	res: ServerResponse,
	status: number,
	body: Buffer | string,
	headers: Record<string, string>
) {
	res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
	res.end(body);
}

function notFound(res: ServerResponse) {
	send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
}

export function createStaticHandler(read: AssetReader) {
	return (req: IncomingMessage, res: ServerResponse): void => {
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET, HEAD' });
			res.end();
			return;
		}

		let path: string;
		try {
			path = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]);
		} catch {
			return notFound(res);
		}
		const segments = path.split(/[/\\]/).filter(Boolean);
		if (path.includes('\0') || segments.some((s) => s === '..' || s === '.')) {
			return notFound(res);
		}

		let name = segments.join('/');
		let body = name === '' ? null : read(name);
		if (!body) {
			if (extname(name) !== '') return notFound(res);
			name = 'index.html';
			body = read(name);
			if (!body) return notFound(res);
		}

		const headers: Record<string, string> = {
			'Content-Type': TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream'
		};
		if (name === 'index.html') headers['Cache-Control'] = 'no-cache';
		else if (name.startsWith('_app/immutable/')) {
			headers['Cache-Control'] = 'public, max-age=31536000, immutable';
		}
		if (req.method === 'HEAD') {
			res.writeHead(200, { ...headers, 'Content-Length': body.length });
			res.end();
			return;
		}
		send(res, 200, body, headers);
	};
}

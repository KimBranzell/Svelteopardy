import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server, type Socket } from 'socket.io';
import type { Settings } from '../lib/game/types.ts';
import { isLoopback, lanAddresses, listenWithFallback } from './net.ts';
import { dataDir as defaultDataDir, GAMES_FILE, readJson, writeJsonAtomic } from './persist.ts';
import type { Registry, LiveGame } from './registry.ts';
import { attachSockets } from './sockets.ts';
import { createStaticHandler, diskAssets, seaAssets, type AssetReader } from './static.ts';

export interface ServerOptions {
	port: number;
	assets: AssetReader;
	dataDir: string;
	/** True for sockets coming from the host machine itself. Default: loopback address. */
	isLocal?: (socket: Socket) => boolean;
	/** Called after `host:quit` has been acknowledged. Default: exit the process shortly after. */
	onQuit?: () => void;
	/** Overrides game settings for newly created games (tests use short timers). */
	gameSettings?: Partial<Settings>;
}

export interface RunningServer {
	url: string;
	port: number;
	io: Server;
	registry: Registry;
	close(): Promise<void>;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** Minimal shape check of the persisted file; bad entries are logged and skipped. */
function validGames(raw: unknown): LiveGame[] {
	if (raw === null) return [];
	if (!Array.isArray(raw)) {
		console.error('[festquiz] live-games.json is not an array, starting empty');
		return [];
	}
	return raw.filter((g): g is LiveGame => {
		const ok =
			isObj(g) &&
			isObj(g.state) &&
			typeof g.state.code === 'string' &&
			Array.isArray(g.state.players) &&
			isObj(g.state.phase) &&
			isObj(g.state.settings) &&
			isObj(g.state.board) &&
			isObj(g.secrets) &&
			typeof g.secrets.host === 'string' &&
			isObj(g.secrets.players) &&
			Array.isArray(g.secrets.pairTokens) &&
			typeof g.updatedAt === 'number';
		if (!ok) console.error('[festquiz] skipping malformed game in live-games.json');
		return ok;
	});
}

export async function createServer(opts: ServerOptions): Promise<RunningServer> {
	const handleStatic = createStaticHandler(opts.assets);
	let boundPort = opts.port;
	const http = createHttpServer((req, res) => {
		if (req.method === 'GET' && req.url?.split('?')[0] === '/api/info') {
			const body = JSON.stringify({
				lanUrls: lanAddresses().map((ip) => `http://${ip}:${boundPort}`),
				port: boundPort
			});
			res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
			res.end(body);
			return;
		}
		handleStatic(req, res);
	});
	const io = new Server(http);
	const file = join(opts.dataDir, GAMES_FILE);
	const { registry, beginClose } = attachSockets(io, {
		isLocal: opts.isLocal ?? ((socket) => isLoopback(socket.handshake.address)),
		onQuit: opts.onQuit ?? (() => setTimeout(() => process.exit(0), 200)),
		save: (games) => writeJsonAtomic(file, games),
		gameSettings: opts.gameSettings
	});
	registry.load(validGames(readJson<unknown>(file)));
	boundPort = await listenWithFallback(http, opts.port);
	return {
		url: `http://localhost:${boundPort}`,
		port: boundPort,
		io,
		registry,
		close: async () => {
			// Disconnects during io.close() must not dispatch; clear timers once they are done.
			beginClose();
			await io.close();
			registry.closeTimers();
		}
	};
}

function openBrowser(url: string) {
	const [cmd, args] =
		process.platform === 'darwin'
			? ['open', [url]]
			: process.platform === 'win32'
				? ['cmd', ['/c', 'start', '""', url]]
				: ['xdg-open', [url]];
	const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
	child.on('error', () => {});
	child.unref();
}

async function main() {
	let assets = seaAssets();
	if (!assets) {
		// CJS bundle: dist/server.cjs (build/ beside it, or one level up); ESM: src/server/main.ts.
		const root =
			typeof __dirname !== 'undefined'
				? existsSync(join(__dirname, 'build'))
					? __dirname
					: dirname(__dirname)
				: fileURLToPath(new URL('../../', import.meta.url));
		assets = diskAssets(join(root, 'build'));
	}
	const server = await createServer({ port: 4747, assets, dataDir: defaultDataDir() });
	console.log(`Spelet körs på ${server.url}`);
	for (const ip of lanAddresses()) console.log(`  I nätverket: http://${ip}:${server.port}`);
	console.log('Spelet körs. Stäng det här fönstret för att avsluta.');
	if (process.env.FESTQUIZ_NO_OPEN !== '1') openBrowser(server.url);
}

/**
 * True when this file is the program entry: plain `node main.ts` (ESM), the esbuild CJS
 * bundle (`require.main === module`) or a single-executable app.
 */
function isEntry(): boolean {
	if (process.getBuiltinModule?.('node:sea')?.isSea()) return true;
	if (typeof require !== 'undefined' && typeof module !== 'undefined') {
		return require.main === module;
	}
	const entry = process.argv[1];
	return !!entry && import.meta.url === pathToFileURL(entry).href;
}

if (isEntry()) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}

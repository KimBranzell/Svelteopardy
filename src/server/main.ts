import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { BankStore } from './bank.ts';
import { migrateState } from '../lib/game/migrate.ts';
import { createAi, type Ai } from './ai.ts';
import { acquireInstanceLock } from './instanceLock.ts';
import { SettingsStore } from './settings.ts';
import type { Settings } from '../lib/game/types.ts';
import { server as serverText } from '../lib/strings.ts';
import {
	isAllowedHost,
	isFestquizAt,
	isLoopback,
	lanAddresses,
	listenWithFallback,
	loopbackShadowed,
	sameOrigin
} from './net.ts';
import { dataDir as defaultDataDir, GAMES_FILE, readJson, writeJsonAtomic } from './persist.ts';
import type { Registry, LiveGame } from './registry.ts';
import { attachSockets } from './sockets.ts';
import { fatalText, showFatal } from './fatal.ts';
import { createStaticHandler, diskAssets, seaAssets, type AssetReader } from './static.ts';

/** Injected by scripts/build-server.mjs; absent when running the source directly. */
declare const __FESTQUIZ_VERSION__: string | undefined;
const VERSION = typeof __FESTQUIZ_VERSION__ === 'string' ? __FESTQUIZ_VERSION__ : 'dev';

export const DEFAULT_PORT = 4747;

/** FESTQUIZ_PORT: an integer 1–65535; anything else means the default port. */
export function portFromEnv(raw: string | undefined): number {
	const n = raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
	return n >= 1 && n <= 65535 ? n : DEFAULT_PORT;
}

export interface ServerOptions {
	port: number;
	assets: AssetReader;
	dataDir: string;
	/** True for sockets coming from the host machine itself. Default: loopback address. */
	isLocal?: (socket: Socket) => boolean;
	/** Called after `host:quit` or `app:quit` is acknowledged. Default: exit shortly after. */
	onQuit?: () => void;
	/** Overrides game settings for newly created games (tests use short timers). */
	gameSettings?: Partial<Settings>;
	/** Throw EADDRINUSE instead of falling back to a free port. */
	strictPort?: boolean;
	/** Bind address. Default: all interfaces. Tests use 127.0.0.1 so no other app's loopback listener can shadow the port. */
	host?: string;
	/** Randomness for wager tile placement; tests inject a seeded one. */
	random?: () => number;
	/** Replaces the Claude client; tests inject a fake. */
	ai?: Ai;
}

export interface RunningServer {
	url: string;
	port: number;
	/** Random per process; /api/info reports it so a probe can tell us from another Festquiz. */
	instance: string;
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
	const valid = raw.filter((g): g is LiveGame => {
		const ok =
			isObj(g) &&
			isObj(g.state) &&
			typeof g.state.code === 'string' &&
			Array.isArray(g.state.players) &&
			isObj(g.state.phase) &&
			isObj(g.state.settings) &&
			(isObj(g.state.board) || Array.isArray(g.state.rounds)) &&
			isObj(g.secrets) &&
			typeof g.secrets.host === 'string' &&
			isObj(g.secrets.players) &&
			Array.isArray(g.secrets.pairTokens) &&
			typeof g.updatedAt === 'number';
		if (!ok) console.error('[festquiz] skipping malformed game in live-games.json');
		return ok;
	});
	// Plan 1-2 saves have the old single-board shape: bring them to the current model.
	const games = valid.flatMap((g) => {
		let state: ReturnType<typeof migrateState> = null;
		try {
			state = migrateState(g.state);
		} catch (err) {
			console.error('[festquiz] migrating a game failed', err);
		}
		if (!state) console.error('[festquiz] skipping unusable game in live-games.json');
		return state ? [{ ...g, state }] : [];
	});
	// `source` is optional (older files have none); a malformed one is dropped, not the game.
	for (const g of games) {
		const s: unknown = g.source;
		if (s === undefined) continue;
		const ok =
			isObj(s) &&
			typeof s.boardId === 'string' &&
			Array.isArray(s.categoryIds) &&
			s.categoryIds.every((id) => typeof id === 'string') &&
			(s.round2Ids === undefined ||
				(Array.isArray(s.round2Ids) && s.round2Ids.every((id) => typeof id === 'string'))) &&
			(s.finalId === undefined || typeof s.finalId === 'string');
		if (!ok) delete g.source;
	}
	return games;
}

export async function createServer(opts: ServerOptions): Promise<RunningServer> {
	const handleStatic = createStaticHandler(opts.assets);
	let boundPort = opts.port;
	const instance = randomUUID();
	const http = createHttpServer((req, res) => {
		if (!isAllowedHost(req.headers.host)) {
			res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
			res.end(serverText.hostRefused);
			return;
		}
		if (req.method === 'GET' && req.url?.split('?')[0] === '/api/info') {
			const body = JSON.stringify({
				app: 'festquiz',
				instance,
				version: VERSION,
				lanUrls: lanAddresses().map((ip) => `http://${ip}:${boundPort}`),
				port: boundPort
			});
			res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
			res.end(body);
			return;
		}
		handleStatic(req, res);
	});
	// Bind first: a refused port (strictPort) must not read or touch the data dir.
	boundPort = await listenWithFallback(http, opts.port, opts.strictPort, opts.host);
	if (!opts.host && (await loopbackShadowed(boundPort, instance)) !== 'none') {
		// Another app holds 127.0.0.1 or ::1 on this port: this machine's browser would reach
		// it instead of us. Treat it as a busy port.
		http.closeAllConnections();
		await new Promise<void>((resolve) => http.close(() => resolve()));
		if (opts.strictPort) {
			throw Object.assign(new Error(`port ${boundPort} is shadowed on loopback`), {
				code: 'EADDRINUSE'
			});
		}
		boundPort = await listenWithFallback(http, 0);
	}
	const io = new Server(http, {
		maxHttpBufferSize: 6e6, // bank import accepts up to 5 MB
		allowRequest: (req, done) =>
			done(
				null,
				isAllowedHost(req.headers.host) && sameOrigin(req.headers.origin, req.headers.host)
			)
	});
	const file = join(opts.dataDir, GAMES_FILE);
	const settings = new SettingsStore({ dir: opts.dataDir });
	const { registry, beginClose } = attachSockets(io, {
		bank: new BankStore({ dir: opts.dataDir }),
		settings,
		ai: opts.ai ?? createAi({ getKey: () => settings.getAiKey() }),
		isLocal: opts.isLocal ?? ((socket) => isLoopback(socket.handshake.address)),
		onQuit: opts.onQuit ?? (() => setTimeout(() => process.exit(0), 200)),
		save: (games) => writeJsonAtomic(file, games),
		gameSettings: opts.gameSettings,
		...(opts.random ? { random: opts.random } : {})
	});
	registry.load(validGames(readJson<unknown>(file)));
	return {
		url: `http://localhost:${boundPort}`,
		port: boundPort,
		instance,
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

export interface LaunchOptions {
	port: number;
	assets: AssetReader;
	/** Only a path: until this process gets a port, only the lock file there is touched. */
	dataDir: () => string;
	/** Opens a browser tab (on the existing instance when there is one). */
	open: (url: string) => void;
	/** Bind address (tests only); default all interfaces. */
	host?: string;
}

export interface LaunchedServer extends RunningServer {
	/** Synchronous, for process 'exit'; close() also releases. */
	releaseLock(): void;
}

/**
 * Program start: one Festquiz per data folder and per machine (two servers would both
 * rewrite live-games.json). If the data folder's lock names a running Festquiz, or the
 * preferred port is taken by another Festquiz, open the browser there and resolve null
 * without touching the game data. Anything else on the port: fall back to a free port.
 */
export async function launch(o: LaunchOptions): Promise<LaunchedServer | null> {
	const dataDir = o.dataDir();
	const got = await acquireInstanceLock(dataDir);
	if (got.kind === 'running') {
		o.open(`http://localhost:${got.port}`);
		return null;
	}
	const { lock } = got;
	let bound: RunningServer | null;
	try {
		bound = await bindServer(o, dataDir);
	} catch (err) {
		lock.release();
		throw err;
	}
	if (!bound) {
		lock.release();
		return null;
	}
	const server = bound;
	try {
		lock.setPort(server.port, server.instance);
	} catch (err) {
		await server.close();
		lock.release();
		throw err;
	}
	return {
		...server,
		releaseLock: lock.release,
		close: async () => {
			try {
				await server.close();
			} finally {
				lock.release();
			}
		}
	};
}

/** Strict bind on the preferred port; null when another Festquiz holds it. */
async function bindServer(o: LaunchOptions, dataDir: string): Promise<RunningServer | null> {
	try {
		return await createServer({
			port: o.port,
			assets: o.assets,
			dataDir,
			strictPort: true,
			host: o.host
		});
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
	}
	if (await isFestquizAt(o.port)) {
		o.open(`http://localhost:${o.port}`);
		return null;
	}
	return createServer({ port: o.port, assets: o.assets, dataDir, host: o.host });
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
	process.title = 'Festquiz';
	console.log(`Festquiz ${VERSION}`);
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
	const open = (url: string) => {
		if (process.env.FESTQUIZ_NO_OPEN !== '1') openBrowser(url);
	};
	let server: LaunchedServer | null;
	try {
		server = await launch({
			port: portFromEnv(process.env.FESTQUIZ_PORT),
			assets,
			dataDir: defaultDataDir,
			open
		});
	} catch (err) {
		showFatal(fatalText(err, defaultDataDir()));
		process.exit(1);
	}
	if (!server) {
		console.log('Festquiz körs redan på den här datorn. Öppnar det i webbläsaren.');
		return;
	}
	process.once('exit', server.releaseLock);
	// Signals skip 'exit'. Closing the Windows console arrives as SIGHUP.
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
		process.once(signal, () => {
			server.releaseLock();
			process.exit(0);
		});
	}
	console.log(`Spelet körs på ${server.url}`);
	for (const ip of lanAddresses()) console.log(`  I nätverket: http://${ip}:${server.port}`);
	console.log('Spelet körs. Stäng det här fönstret för att avsluta.');
	open(server.url);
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
		showFatal(fatalText(err, defaultDataDir()));
		process.exit(1);
	});
}

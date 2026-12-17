import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { lanAddresses, listenWithFallback } from './net.ts';
import { createStaticHandler, diskAssets, seaAssets, type AssetReader } from './static.ts';

export interface ServerOptions {
	port: number;
	assets: AssetReader;
	dataDir: string;
}

export interface RunningServer {
	url: string;
	port: number;
	io: Server;
	close(): Promise<void>;
}

export async function createServer(opts: ServerOptions): Promise<RunningServer> {
	const http = createHttpServer(createStaticHandler(opts.assets));
	const io = new Server(http);
	const port = await listenWithFallback(http, opts.port);
	return {
		url: `http://localhost:${port}`,
		port,
		io,
		close: () => io.close().then(() => undefined)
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
	let dataDir: string;
	if (assets) {
		dataDir = join(dirname(process.execPath), 'data');
	} else {
		// CJS bundle: dist/server.cjs (build/ beside it, or one level up); ESM: src/server/main.ts.
		const root =
			typeof __dirname !== 'undefined'
				? existsSync(join(__dirname, 'build'))
					? __dirname
					: dirname(__dirname)
				: fileURLToPath(new URL('../../', import.meta.url));
		assets = diskAssets(join(root, 'build'));
		dataDir = join(root, 'data');
	}
	const server = await createServer({ port: 4747, assets, dataDir });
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

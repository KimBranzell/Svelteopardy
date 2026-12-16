import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { lanAddresses, listenWithFallback } from './net.ts';
import { createStaticHandler, diskAssets, type AssetReader } from './static.ts';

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
	const root = fileURLToPath(new URL('../../', import.meta.url));
	const server = await createServer({
		port: 4747,
		assets: diskAssets(join(root, 'build')),
		dataDir: join(root, 'data')
	});
	console.log(`Spelet körs på ${server.url}`);
	for (const ip of lanAddresses()) console.log(`  I nätverket: http://${ip}:${server.port}`);
	if (process.env.FESTQUIZ_NO_OPEN !== '1') openBrowser(server.url);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}

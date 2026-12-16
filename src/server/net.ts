import type { Server } from 'node:http';
import { networkInterfaces } from 'node:os';

export function lanAddresses(): string[] {
	const out: string[] = [];
	for (const infos of Object.values(networkInterfaces())) {
		for (const info of infos ?? []) {
			if (info.family === 'IPv4' && !info.internal) out.push(info.address);
		}
	}
	return out;
}

export function isLoopback(address: string): boolean {
	return address === '::1' || address === '127.0.0.1' || address === '::ffff:127.0.0.1';
}

function listenOn(server: Server, port: number): Promise<number> {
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
		server.listen(port);
	});
}

/** Listens on `preferred`; if it is taken, on any free port. Resolves with the bound port. */
export async function listenWithFallback(server: Server, preferred: number): Promise<number> {
	try {
		return await listenOn(server, preferred);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
		return listenOn(server, 0);
	}
}

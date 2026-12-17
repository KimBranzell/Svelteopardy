import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { expect } from 'vitest';
import { createServer, type RunningServer, type ServerOptions } from '../../src/server/main.ts';
import { seededRandom } from '../../src/lib/game/testing.ts';
import type { AnyView } from '../../src/lib/game/view.ts';

export type Ack = { ok: true; [k: string]: unknown } | { ok: false; error: string };

export class Client {
	socket: Socket;
	views: AnyView[] = [];
	removed = 0;
	constructor(url: string, onCreate: (c: Client) => void, auth?: Record<string, unknown>) {
		this.socket = connect(url, {
			transports: ['websocket'],
			forceNew: true,
			reconnection: false,
			auth
		});
		this.socket.on('view', (v: AnyView) => this.views.push(v));
		this.socket.on('removed', () => this.removed++);
		onCreate(this);
	}
	ready() {
		return new Promise<void>((resolve, reject) => {
			if (this.socket.connected) resolve();
			else {
				this.socket.once('connect', () => resolve());
				this.socket.once('connect_error', (err) => reject(err));
			}
		});
	}
	emit(event: string, payload?: unknown): Promise<Ack> {
		return new Promise((resolve) => {
			if (payload === undefined) this.socket.emit(event, resolve);
			else this.socket.emit(event, payload, resolve);
		});
	}
	get last(): AnyView | undefined {
		return this.views.at(-1);
	}
	async until<T extends AnyView = AnyView>(pred: (v: T) => boolean, ms = 2000): Promise<T> {
		const start = Date.now();
		for (;;) {
			const hit = this.views.findLast((v) => pred(v as T));
			if (hit) return hit as T;
			if (Date.now() - start > ms) throw new Error('timeout waiting for view');
			await new Promise((r) => setTimeout(r, 10));
		}
	}
}

/** Real-server test harness: call setup() in beforeEach and teardown() in afterEach. */
export function createHarness() {
	const h = {
		dir: '',
		servers: [] as RunningServer[],
		clients: [] as Client[],
		setup() {
			h.dir = mkdtempSync(join(tmpdir(), 'festquiz-sock-'));
		},
		async teardown() {
			for (const c of h.clients) c.socket.close();
			h.clients = [];
			for (const s of h.servers) await s.close();
			h.servers = [];
			rmSync(h.dir, { recursive: true, force: true });
		},
		async start(extra: Partial<ServerOptions> = {}): Promise<RunningServer> {
			const server = await createServer({
				port: 0,
				host: '127.0.0.1',
				assets: () => null,
				dataDir: h.dir,
				random: seededRandom(2), // fixed wager tile placement
				...extra
			});
			h.servers.push(server);
			return server;
		},
		async client(server: RunningServer, auth?: Record<string, unknown>): Promise<Client> {
			const c = new Client(`http://127.0.0.1:${server.port}`, (x) => h.clients.push(x), auth);
			await c.ready();
			return c;
		},
		async host(server: RunningServer) {
			const c = await h.client(server);
			const res = (await c.emit('host:create')) as { ok: true; code: string; secret: string };
			expect(res.ok).toBe(true);
			return { c, code: res.code, secret: res.secret };
		},
		async joinGame(server: RunningServer, code: string, name: string) {
			const c = await h.client(server);
			const res = (await c.emit('player:join', { code, name })) as {
				ok: true;
				playerId: string;
				secret: string;
			};
			expect(res.ok).toBe(true);
			return { c, playerId: res.playerId, secret: res.secret };
		}
	};
	return h;
}

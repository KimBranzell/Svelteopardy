import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { isFestquizAt } from './net.ts';
import { writeJsonAtomic } from './persist.ts';

export const LOCK_FILE = 'festquiz.lock';

export type Lock = { setPort(port: number, instance: string): void; release(): void };
export type LockResult = { kind: 'acquired'; lock: Lock } | { kind: 'running'; port: number };

export interface LockDeps {
	/** Default: process.kill(pid, 0); EPERM counts as alive. */
	isAlive?: (pid: number) => boolean;
	/** Default: /api/info on that port answers with that instance. */
	probe?: (port: number, instance: string) => Promise<boolean>;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
	/** How long a live process may take to start answering. Default 10 s. */
	startupGraceMs?: number;
}

type LockData = { pid: number; startedAt: number; port?: number; instance?: string };

const STEP_MS = 250;
/** Takeover rounds before giving up: each lost race to another start costs one. */
const MAX_ROUNDS = 3;

function defaultIsAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === 'EPERM';
	}
}

function readLock(file: string): LockData | null {
	try {
		const data = JSON.parse(readFileSync(file, 'utf8')) as Partial<LockData> | null;
		return typeof data?.pid === 'number' ? (data as LockData) : null;
	} catch {
		return null;
	}
}

/**
 * One Festquiz per data folder: two servers would both rewrite live-games.json. The lock
 * file names the owner's pid and, once it listens, its port and instance, so a second start
 * can open the running game even when it sits on a fallback port.
 */
export async function acquireInstanceLock(dir: string, deps: LockDeps = {}): Promise<LockResult> {
	const isAlive = deps.isAlive ?? defaultIsAlive;
	const probe = deps.probe ?? ((port, instance) => isFestquizAt(port, undefined, instance));
	const now = deps.now ?? Date.now;
	const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
	const grace = deps.startupGraceMs ?? 10_000;
	const file = join(dir, LOCK_FILE);

	/**
	 * Decides about an existing lock: its owner runs (or is starting), or it is stale. A stale
	 * verdict carries the contents judged (null: unreadable).
	 */
	const inspect = async (): Promise<{ running: number } | { stale: LockData | null }> => {
		const deadline = now() + grace;
		let unreadableOnce = false;
		for (;;) {
			const data = readLock(file);
			if (!data) {
				// The owner may be between creating the file and writing it: look once more.
				if (unreadableOnce) return { stale: null };
				unreadableOnce = true;
			} else {
				if (data.port !== undefined && data.instance !== undefined) {
					if (await probe(data.port, data.instance)) return { running: data.port };
				}
				if (!isAlive(data.pid)) return { stale: data };
			}
			if (now() >= deadline) return { stale: data };
			await sleep(STEP_MS);
		}
	};

	/** Deletes the lock only if it still holds what was judged stale (another start may have taken over). */
	const removeIfUnchanged = (judged: LockData | null) => {
		const current = readLock(file);
		const same = judged
			? current?.pid === judged.pid && current.startedAt === judged.startedAt
			: current === null;
		if (same) rmSync(file, { force: true });
	};

	mkdirSync(dir, { recursive: true, mode: 0o700 });
	for (let round = 1; ; round++) {
		const data: LockData = { pid: process.pid, startedAt: now() };
		let fd: number;
		try {
			fd = openSync(file, 'wx', 0o600);
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || round > MAX_ROUNDS) throw err;
			const found = await inspect();
			if ('running' in found) return { kind: 'running', port: found.running };
			removeIfUnchanged(found.stale);
			continue;
		}
		try {
			writeSync(fd, JSON.stringify(data));
		} catch (err) {
			rmSync(file, { force: true });
			throw err;
		} finally {
			closeSync(fd);
		}
		return {
			kind: 'acquired',
			lock: {
				setPort(port, instance) {
					writeJsonAtomic(file, { ...data, port, instance });
				},
				release() {
					if (readLock(file)?.pid !== process.pid) return;
					rmSync(file, { force: true });
					rmSync(`${file}.bak`, { force: true }); // left by writeJsonAtomic
				}
			}
		};
	}
}

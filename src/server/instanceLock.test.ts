import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { acquireInstanceLock, LOCK_FILE, type LockDeps } from './instanceLock.ts';

let dir = '';
let file = '';
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'festquiz-lock-'));
	file = join(dir, LOCK_FILE);
});
afterEach(() => {
	chmodSync(dir, 0o700);
	rmSync(dir, { recursive: true, force: true });
});

const OTHER_PID = 424242;
const writeLock = (data: unknown) => writeFileSync(file, JSON.stringify(data));
const readLock = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;

/** Fake clock: sleep advances now and runs an optional hook per sleep. */
function clock(onSleep?: (n: number) => void) {
	let t = 1_000_000;
	let sleeps = 0;
	const deps: LockDeps = {
		now: () => t,
		sleep: async (ms) => {
			t += ms;
			sleeps++;
			onSleep?.(sleeps);
		}
	};
	return { deps, sleeps: () => sleeps };
}

test('acquires when no lock exists and writes pid and startedAt', async () => {
	const res = await acquireInstanceLock(join(dir, 'sub'), { now: () => 123 });
	expect(res.kind).toBe('acquired');
	const data = JSON.parse(readFileSync(join(dir, 'sub', LOCK_FILE), 'utf8'));
	expect(data).toEqual({ pid: process.pid, startedAt: 123 });
});

test('setPort records port and instance', async () => {
	const res = await acquireInstanceLock(dir);
	if (res.kind !== 'acquired') throw new Error('expected acquired');
	res.lock.setPort(4747, 'abc');
	expect(readLock()).toMatchObject({ pid: process.pid, port: 4747, instance: 'abc' });
	res.lock.release();
	expect(existsSync(file)).toBe(false);
});

test('reports running when the lock names a port that answers with its instance', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 1, port: 5000, instance: 'i-1' });
	const probed: [number, string][] = [];
	const res = await acquireInstanceLock(dir, {
		isAlive: () => true,
		probe: async (port, instance) => {
			probed.push([port, instance]);
			return true;
		}
	});
	expect(res).toEqual({ kind: 'running', port: 5000 });
	expect(probed).toEqual([[5000, 'i-1']]);
	expect(readLock().pid).toBe(OTHER_PID);
});

test('waits for a live starting process, then reports running once it sets its port', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 1 });
	const c = clock((n) => {
		if (n === 2) writeLock({ pid: OTHER_PID, startedAt: 1, port: 5001, instance: 'i-2' });
	});
	const res = await acquireInstanceLock(dir, {
		...c.deps,
		isAlive: (pid) => pid === OTHER_PID,
		probe: async (port, instance) => port === 5001 && instance === 'i-2'
	});
	expect(res).toEqual({ kind: 'running', port: 5001 });
	expect(c.sleeps()).toBe(2);
});

test('takes over a lock whose pid is dead', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 1, port: 5002, instance: 'i-3' });
	const res = await acquireInstanceLock(dir, {
		isAlive: () => false,
		probe: async () => false
	});
	expect(res.kind).toBe('acquired');
	expect(readLock().pid).toBe(process.pid);
});

test('takes over a lock whose live pid never answers within the grace period', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 1, port: 5003, instance: 'i-4' });
	const c = clock();
	const res = await acquireInstanceLock(dir, {
		...c.deps,
		isAlive: () => true,
		probe: async () => false,
		startupGraceMs: 1000
	});
	expect(res.kind).toBe('acquired');
	expect(readLock().pid).toBe(process.pid);
	expect(c.sleeps()).toBe(4);
});

test('takes over an unreadable lock file', async () => {
	writeFileSync(file, '{not json');
	const c = clock();
	const res = await acquireInstanceLock(dir, { ...c.deps, isAlive: () => true });
	expect(res.kind).toBe('acquired');
	expect(readLock().pid).toBe(process.pid);
});

test('reports running when another start wins the takeover of a stale lock', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 1 });
	const WINNER = OTHER_PID + 1;
	let checked = 0;
	const res = await acquireInstanceLock(dir, {
		...clock().deps,
		// While we judge the dead pid stale, the other start takes over and writes its port.
		isAlive: (pid) => {
			if (pid === OTHER_PID && checked++ === 0)
				writeLock({ pid: WINNER, startedAt: 2, port: 5004, instance: 'i-5' });
			return pid === WINNER;
		},
		probe: async (port, instance) => port === 5004 && instance === 'i-5'
	});
	expect(res).toEqual({ kind: 'running', port: 5004 });
	expect(readLock().pid).toBe(WINNER);
});

test('gives up with EEXIST when the lock keeps changing hands', async () => {
	writeLock({ pid: OTHER_PID, startedAt: 0 });
	let n = 0;
	await expect(
		acquireInstanceLock(dir, {
			...clock().deps,
			isAlive: () => {
				writeLock({ pid: OTHER_PID, startedAt: ++n });
				return false;
			}
		})
	).rejects.toMatchObject({ code: 'EEXIST' });
});

test('release leaves a lock written by another pid in place', async () => {
	const res = await acquireInstanceLock(dir);
	if (res.kind !== 'acquired') throw new Error('expected acquired');
	writeLock({ pid: OTHER_PID, startedAt: 1 });
	res.lock.release();
	expect(readLock().pid).toBe(OTHER_PID);
});

// POSIX permissions.
test.skipIf(process.platform === 'win32')('EACCES from the data dir propagates', async () => {
	mkdirSync(join(dir, 'ro'));
	chmodSync(join(dir, 'ro'), 0o500);
	try {
		await expect(acquireInstanceLock(join(dir, 'ro'))).rejects.toMatchObject({ code: 'EACCES' });
	} finally {
		chmodSync(join(dir, 'ro'), 0o700);
	}
});

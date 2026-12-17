import { execFileSync } from 'node:child_process';
import {
	closeSync,
	copyFileSync,
	existsSync,
	fsyncSync,
	mkdirSync,
	openSync,
	readFileSync,
	renameSync,
	rmSync,
	writeSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const GAMES_FILE = 'live-games.json';

/**
 * The Windows Documents folder from `reg query ... /v Personal` output (it may be redirected
 * to OneDrive). Expands %VAR% from env, names case-insensitive. Null when unreadable.
 */
export function parseShellFolder(
	regOutput: string,
	env: Record<string, string | undefined>
): string | null {
	const m = /^\s*Personal\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(regOutput);
	if (!m) return null;
	const lower = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
	let missing = false;
	const out = m[1].replace(/%([^%]+)%/g, (_, name: string) => {
		const v = lower.get(name.toLowerCase());
		if (v === undefined) missing = true;
		return v ?? '';
	});
	return missing || !out ? null : out;
}

let windowsDocuments: string | undefined;

function windowsDocumentsDir(): string {
	if (windowsDocuments !== undefined) return windowsDocuments;
	let found: string | null = null;
	try {
		const out = execFileSync(
			'reg',
			[
				'query',
				'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders',
				'/v',
				'Personal'
			],
			{ encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
		);
		found = parseShellFolder(out, process.env);
	} catch {
		// fall through to the default
	}
	windowsDocuments = found ?? join(homedir(), 'Documents');
	return windowsDocuments;
}

export function dataDir(): string {
	if (process.env.FESTQUIZ_DATA_DIR) return process.env.FESTQUIZ_DATA_DIR;
	const docs = process.platform === 'win32' ? windowsDocumentsDir() : join(homedir(), 'Documents');
	return join(docs, 'Festquiz');
}

const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** Windows briefly locks files that antivirus or a sync client is scanning: retry the rename. */
export function renameWithRetry(
	from: string,
	to: string,
	rename: (from: string, to: string) => void = renameSync,
	sleepMs: (ms: number) => void = (ms) =>
		void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
): void {
	for (let attempt = 1; ; attempt++) {
		try {
			rename(from, to);
			return;
		} catch (e) {
			const code = (e as NodeJS.ErrnoException).code ?? '';
			if (!RETRY_CODES.has(code) || attempt >= 10) throw e;
			sleepMs(50);
		}
	}
}

function parses(file: string): boolean {
	try {
		JSON.parse(readFileSync(file, 'utf8'));
		return true;
	} catch {
		return false;
	}
}

export function writeJsonAtomic(file: string, data: unknown): void {
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.tmp-${process.pid}`;
	const fd = openSync(tmp, 'w', 0o600);
	try {
		writeSync(fd, JSON.stringify(data));
		fsyncSync(fd);
	} catch (e) {
		rmSync(tmp, { force: true });
		throw e;
	} finally {
		closeSync(fd);
	}
	// Keep the previous good version; never overwrite a good .bak with a corrupt main.
	if (existsSync(file) && parses(file)) copyFileSync(file, `${file}.bak`);
	renameWithRetry(tmp, file);
}

function tryRead<T>(file: string): T | null {
	try {
		return JSON.parse(readFileSync(file, 'utf8')) as T;
	} catch {
		return null;
	}
}

export function readJson<T>(file: string): T | null {
	return tryRead<T>(file) ?? tryRead<T>(`${file}.bak`);
}

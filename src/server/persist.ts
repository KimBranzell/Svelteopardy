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

export function dataDir(): string {
	return process.env.FESTQUIZ_DATA_DIR ?? join(homedir(), 'Documents', 'Festquiz');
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
	renameSync(tmp, file);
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

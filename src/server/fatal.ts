import { execFileSync } from 'node:child_process';
import { readSync } from 'node:fs';
import { server } from '../lib/strings.ts';

const DENIED = new Set(['EACCES', 'EPERM', 'EROFS']);

/** Swedish, human-readable explanation of why startup failed. */
export function fatalText(err: unknown, dir: string, platform: string = process.platform): string {
	const e = err as NodeJS.ErrnoException | null;
	// A refused listen (reserved or privileged port) is not about the data folder.
	if (e?.code && DENIED.has(e.code) && e.syscall !== 'listen') {
		return server.dataDenied(dir, platform);
	}
	return server.startFailed(err instanceof Error ? err.message : String(err));
}

export const appleScriptString = (s: string) =>
	`"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Tells the person why Festquiz did not start, where a double-clicked program has no console. */
export function showFatal(text: string): void {
	console.error(text);
	if (process.platform === 'darwin') {
		const script = `display alert ${appleScriptString('Festquiz kunde inte starta')} message ${appleScriptString(text)}`;
		try {
			execFileSync('osascript', ['-e', script], { stdio: 'ignore' });
		} catch {
			// the log above is all we have
		}
	} else if (process.platform === 'win32' && process.stdin.isTTY) {
		console.log(server.pressEnter);
		try {
			readSync(0, Buffer.alloc(1), 0, 1, null); // blocks until Enter
		} catch {
			// closed console
		}
	}
}

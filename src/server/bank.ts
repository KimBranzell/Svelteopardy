import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync
} from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { sanitizeBank, seedBank } from '../lib/bank/ops.ts';
import type { Bank, BankLoadNote } from '../lib/bank/types.ts';
import { writeJsonAtomic } from './persist.ts';

export const BANK_FILE = 'bank.json';

const BACKUP_DIR = 'backups';
const BACKUP_KEEP = 10;
const BACKUP_EVERY_MS = 60 * 60 * 1000;
const BACKUP_NAME = /^bank-\d{8}-\d{4}\.json$/;

const pad = (n: number) => String(n).padStart(2, '0');
function stamp(ms: number, seconds: boolean): string {
	const d = new Date(ms);
	const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
	const time = `${pad(d.getHours())}${pad(d.getMinutes())}`;
	return `${date}-${time}${seconds ? pad(d.getSeconds()) : ''}`;
}

function readSanitized(file: string): { bank: Bank; dropped: number } | null {
	try {
		return sanitizeBank(JSON.parse(readFileSync(file, 'utf8')));
	} catch {
		return null;
	}
}

export class BankStore {
	readonly note: BankLoadNote | null = null;
	#rev = 0;
	#bank: Bank;
	#dir: string;
	#file: string;
	#now: () => number;
	#id: () => string;
	#lastBackupAt: number | null = null;

	constructor(opts: { dir: string; now?: () => number; id?: () => string }) {
		this.#dir = opts.dir;
		this.#file = join(opts.dir, BANK_FILE);
		this.#now = opts.now ?? Date.now;
		this.#id = opts.id ?? randomUUID;

		const main = readSanitized(this.#file);
		if (main) {
			this.#bank = main.bank;
			if (main.dropped > 0) this.note = { kind: 'droppedItems', count: main.dropped };
			return;
		}
		const bak = readSanitized(`${this.#file}.bak`);
		if (bak) {
			this.#bank = bak.bank;
			this.note = { kind: 'fromBackup', ...(bak.dropped > 0 ? { count: bak.dropped } : {}) };
			this.#moveAsideMain(); // keep the unreadable main; the recovered bank is written below
			writeJsonAtomic(this.#file, this.#bank);
			return;
		}
		const movedTo = this.#moveAsideMain();
		this.#bank = seedBank(this.#now(), this.#id);
		if (movedTo) this.note = { kind: 'resetCorrupt', movedTo };
		writeJsonAtomic(this.#file, this.#bank);
	}

	get rev(): number {
		return this.#rev;
	}

	get(): Bank {
		return this.#bank;
	}

	newId(): string {
		return this.#id();
	}

	update(fn: (bank: Bank) => Bank): Bank {
		const next = fn(this.#bank);
		this.#maybeBackup();
		writeJsonAtomic(this.#file, next);
		this.#bank = next;
		this.#rev++;
		return next;
	}

	#moveAsideMain(): string | undefined {
		if (!existsSync(this.#file)) return undefined;
		let name = `bank.corrupt-${stamp(this.#now(), true)}.json`;
		for (let n = 2; existsSync(join(this.#dir, name)); n++)
			name = `bank.corrupt-${stamp(this.#now(), true)}-${n}.json`;
		renameSync(this.#file, join(this.#dir, name));
		return name;
	}

	#maybeBackup(): void {
		const now = this.#now();
		if (this.#lastBackupAt !== null && now - this.#lastBackupAt < BACKUP_EVERY_MS) return;
		if (!existsSync(this.#file)) return;
		const dir = join(this.#dir, BACKUP_DIR);
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const target = join(dir, `bank-${stamp(now, false)}.json`);
		copyFileSync(this.#file, target); // same minute name overwrites
		chmodSync(target, 0o600);
		this.#lastBackupAt = now;
		const names = readdirSync(dir)
			.filter((n) => BACKUP_NAME.test(n))
			.sort();
		for (const old of names.slice(0, Math.max(0, names.length - BACKUP_KEEP)))
			rmSync(join(dir, old), { force: true });
	}
}

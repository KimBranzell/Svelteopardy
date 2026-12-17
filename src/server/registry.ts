import { randomUUID } from 'node:crypto';
import { generateCode, normalizeName } from '../lib/game/code.ts';
import { createGame, nextDeadline, reduce } from '../lib/game/machine.ts';
import { sampleGameBoard } from '../lib/game/sampleBoard.ts';
import type {
	Action,
	GameBoard,
	Settings,
	SoundSetting,
	ErrorCode,
	GameState,
	PlayerId,
	ReduceResult
} from '../lib/game/types.ts';

export interface Secrets {
	host: string;
	players: Record<PlayerId, string>;
	pairTokens: { token: string; expiresAt: number }[];
}
/** Where a game's board came from; categoryIds are the round 1 ids by column. */
export interface GameSource {
	boardId: string;
	categoryIds: string[];
	/** Round 2 ids by column, when the game has a round 2. */
	round2Ids?: string[];
	/** The bank final, when the game has one. */
	finalId?: string;
}
export interface LiveGame {
	state: GameState;
	secrets: Secrets;
	updatedAt: number;
	source?: GameSource;
}

const FINISHED_TTL_MS = 2 * 3_600_000;
const IDLE_TTL_MS = 12 * 3_600_000;

export class Registry {
	#games = new Map<string, LiveGame>();
	#timers = new Map<string, ReturnType<typeof setTimeout>>();
	#now: () => number;
	#onChange: (code: string) => void;
	#save: ((games: LiveGame[]) => void) | undefined;
	#onError: (err: unknown) => void;
	#random: () => number;

	constructor(opts: {
		now?: () => number;
		onChange: (code: string) => void;
		save?: (games: LiveGame[]) => void;
		onError?: (err: unknown) => void;
		/** Source of randomness for wager tile placement. Default: Math.random. */
		random?: () => number;
	}) {
		this.#random = opts.random ?? Math.random;
		this.#now = opts.now ?? Date.now;
		this.#onChange = opts.onChange;
		this.#save = opts.save;
		this.#onError = opts.onError ?? ((err) => console.error('[registry]', err));
	}

	create(
		board: GameBoard = sampleGameBoard,
		source?: GameSource,
		settings?: Partial<Settings>,
		sound?: SoundSetting
	): LiveGame {
		this.#prune();
		const code = generateCode(new Set(this.#games.keys()));
		const game: LiveGame = {
			state: createGame(code, board, settings, this.#random, sound),
			secrets: { host: randomUUID(), players: {}, pairTokens: [] },
			updatedAt: this.#now(),
			...(source ? { source } : {})
		};
		this.#games.set(code, game);
		this.#persist();
		return game;
	}

	get(code: string): LiveGame | undefined {
		return this.#games.get(code);
	}

	all(): LiveGame[] {
		return [...this.#games.values()];
	}

	dispatch(code: string, action: Action): ReduceResult {
		return this.#apply(code, action);
	}

	// `withSecrets` runs after an accepted action and before save/onChange, so state and
	// secrets are persisted together in one write.
	#apply(code: string, action: Action, withSecrets?: (game: LiveGame) => void): ReduceResult {
		const game = this.#games.get(code);
		if (!game) throw new Error(`unknown game ${code}`);
		const now = this.#now();
		const result = reduce(game.state, action, now);
		// R14: a rejected action may still change state (early-buzz penalty).
		if (!result.error) withSecrets?.(game);
		if (result.state.version !== game.state.version) {
			game.state = result.state;
			game.updatedAt = now;
			this.#schedule(code);
			this.#persist();
			this.#notify(code);
		}
		return result;
	}

	addPlayer(
		code: string,
		name: string
	): { playerId: PlayerId; secret: string } | { error: ErrorCode } {
		const game = this.#games.get(code);
		if (!game) return { error: 'unknownGame' };
		const normalized = normalizeName(name);
		if (normalized === null) return { error: 'invalidName' };
		const lower = normalized.toLowerCase();
		const existing = game.state.players.find((p) => p.name.toLowerCase() === lower);
		if (existing && !existing.connected) {
			const secret = randomUUID();
			game.secrets.players[existing.id] = secret;
			this.#persist();
			return { playerId: existing.id, secret };
		}
		const playerId = randomUUID();
		const secret = randomUUID();
		const result = this.#apply(code, { type: 'join', playerId, name: normalized }, (g) => {
			g.secrets.players[playerId] = secret;
		});
		if (result.error) return { error: result.error };
		return { playerId, secret };
	}

	removePlayer(code: string, playerId: PlayerId): ReduceResult {
		return this.#apply(code, { type: 'remove', playerId }, (g) => {
			delete g.secrets.players[playerId];
		});
	}

	load(games: LiveGame[]): void {
		this.closeTimers();
		this.#games = new Map(games.map((g) => [g.state.code, g]));
		this.#prune();
		// R17: after a restart no socket holds anyone, so everybody starts disconnected.
		for (const g of this.#games.values()) {
			for (const p of g.state.players) {
				if (p.connected)
					g.state = reduce(
						g.state,
						{ type: 'setConnected', playerId: p.id, connected: false },
						this.#now()
					).state;
			}
		}
		for (const code of this.#games.keys()) this.#schedule(code);
	}

	/** Runs the guarded save (for secrets changed outside a game action, e.g. pair tokens). */
	persist(): void {
		this.#persist();
	}

	get pendingTimers(): number {
		return this.#timers.size;
	}

	closeTimers(): void {
		for (const t of this.#timers.values()) clearTimeout(t);
		this.#timers.clear();
	}

	// Persistence and broadcast failures must never break game flow or each other.
	#persist(): void {
		try {
			this.#save?.(this.all());
		} catch (err) {
			this.#onError(err);
		}
	}

	#notify(code: string): void {
		try {
			this.#onChange(code);
		} catch (err) {
			this.#onError(err);
		}
	}

	#prune(): void {
		const now = this.#now();
		for (const [code, g] of this.#games) {
			const age = now - g.updatedAt;
			const stale =
				age > IDLE_TTL_MS || (g.state.phase.kind === 'finished' && age > FINISHED_TTL_MS);
			if (!stale) continue;
			this.#games.delete(code);
			const t = this.#timers.get(code);
			if (t) clearTimeout(t);
			this.#timers.delete(code);
		}
	}

	#schedule(code: string): void {
		const existing = this.#timers.get(code);
		if (existing) clearTimeout(existing);
		this.#timers.delete(code);
		const game = this.#games.get(code);
		const deadline = game ? nextDeadline(game.state) : null;
		if (!game || deadline === null) return;
		// At least 1 ms, so a timer that fires early never re-arms into a busy loop.
		const delay = Math.max(1, deadline - this.#now());
		this.#timers.set(
			code,
			setTimeout(() => {
				this.#timers.delete(code);
				if (!this.#games.has(code)) return;
				this.dispatch(code, { type: 'tick' });
				// A timer can fire a hair before the deadline; reduce then ignores the tick.
				const again = this.#games.get(code);
				if (again && !this.#timers.has(code) && nextDeadline(again.state) !== null)
					this.#schedule(code);
			}, delay)
		);
	}
}

# Festquiz Plan 1: Packaging Spike + Never-Stuck Core — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current game with a server-authoritative, reconnect-proof single-round quiz (host on laptop/iPad, TV view, phone buzzers) that can be packaged as a double-click program.

**Architecture:** A pure state machine (`reduce(state, action, now)`) plus role-specific view functions live in `src/lib/game/` and are shared by server and client types. A small Node server (`src/server/`) owns games, timers, persistence, auth and socket.io, and serves the SvelteKit app built with `adapter-static` (SPA, no SSR). Clients are pure renderers of the latest versioned snapshot and resume their role with a secret on every (re)connect.

**Tech Stack:** SvelteKit 2 + Svelte 5 runes, `@sveltejs/adapter-static`, socket.io 4, Node 26 (native TypeScript type stripping for the server in dev), esbuild (server bundle), Node SEA (single executable), Vitest, `qrcode`, `@fontsource/*` (self-hosted fonts).

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md` (Swedish). Read sections 1–5, 7–10 and _Bakgrund_ before starting.

**Out of scope for this plan (later plans):** category bank + editor (spec §6, plan 2), control / two rounds / wager tile / final (§1 rest, plan 3), sound (§11, plan 4), AI suggestions (plan 5), CI + Releases + help page (§10 rest, plan 6). This plan uses a built-in Swedish sample board.

## Global Constraints

- Node 26 locally; server TypeScript must be erasable-only (no `enum`, no parameter properties, no namespaces) and imports between `.ts` files use explicit `.ts` extensions. No top-level `await` in server code (the SEA bundle is CommonJS).
- Formatting per `.prettierrc`: tabs, single quotes, no trailing commas, width 100. Run `pnpm format` before each commit.
- All UI copy is Swedish and lives in `src/lib/strings.ts`. Error codes map to Swedish text there.
- Works fully offline on a LAN: no CDN, no remote fonts, no external requests at runtime.
- Accessibility: WCAG 2.2 AA, visible focus, targets ≥ 44×44 px, colour is never the only signal, `prefers-reduced-motion` respected.
- Game constants (from spec): early-buzz penalty **500 ms**, buzz window **10 000 ms**, answer window **15 000 ms** (visual only), players **2–6** (start needs ≥ 2), round 1 values **100, 200, 300, 400, 500**, default port **4747** (fallback: any free port).
- Game code: 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ`, case-insensitive, trimmed, unique among live games.
- Player names: trimmed, 1–20 characters, unique case-insensitively within a game.
- Answers never appear in TV or player snapshots unless the phase is `revealed` (TV) — players never get answers.
- No AI attribution in commits or PRs.
- Do UI tasks with the `frontend-design` and `building-accessible-ui` skills loaded.

## Review Focus

1. **Stale credentials from an earlier party** (game no longer exists) → the page must drop the saved secret and show the join form, never an endless spinner. Test: Task 9.
2. **The answering player is removed or disconnects mid-answer** → removed: phase returns to `open` (or `revealed` if nobody can buzz); disconnected: phase stays `answering` and the host can still judge. Test: Task 4.
3. **Host device drops during `open`** → the server timer still closes the question at the deadline and the host resumes into the current phase. Test: Task 8.
4. **Two buzzes in the same millisecond** → exactly one wins, the other gets `someoneAnswering`. Test: Task 4.
5. **Messy input**: code `" kxtp "`, names `"   "`, `"Anna"` vs `"anna "`, 21-character names → normalised or rejected with a Swedish message. Test: Task 3.

---

## File Structure

```
src/lib/game/types.ts        Domain types (state, phases, actions, views, error codes)
src/lib/game/constants.ts    Game constants from Global Constraints
src/lib/game/code.ts         Game code generation + normalisation, name normalisation
src/lib/game/machine.ts      Pure reducer: reduce(state, action, now) → ReduceResult
src/lib/game/view.ts         hostView / tvView / playerView
src/lib/game/sampleBoard.ts  Built-in Swedish sample board (5×5)
src/lib/strings.ts           Swedish UI strings + errorText(code)
src/lib/client/session.svelte.ts  Single socket, resume, versioned snapshot store
src/lib/client/clock.ts      Server clock offset + remaining-time helper
src/lib/client/keymap.ts     Host keyboard shortcut parser (pure)
src/lib/ui/*                 Theme tokens + shared components (Task 10)
src/routes/+layout.ts        export const ssr = false; prerender = false
src/routes/+page.svelte      Local: host start · LAN: join form
src/routes/[code=gamecode]/+page.svelte   Player join + buzzer
src/routes/tv/+page.svelte, tv/[code=gamecode]/+page.svelte  TV view
src/routes/host/+page.svelte, host/claim/[token]/+page.svelte Host view + device pairing
src/params/gamecode.ts       Route matcher for game codes
src/server/main.ts           Entry: port, http, static, socket.io, open browser, LAN IPs
src/server/static.ts         Static file serving from disk or SEA assets + SPA fallback
src/server/registry.ts       Live games: dispatch, undo-safe history, timers, broadcast hook
src/server/persist.ts        Data dir + atomic JSON save/load of live games
src/server/sockets.ts        socket.io protocol, auth from socket.data
src/server/net.ts            LAN address discovery, free-port selection, loopback check
scripts/build-server.mjs     esbuild bundle → dist/server.cjs
scripts/build-sea.mjs        SEA config with embedded build/ assets → dist/festquiz[.exe]
tests/server/*.test.ts       Server + socket integration tests
```

Removed: `server.js`, `src/hooks.server.ts`, `src/lib/components/`, `src/lib/data/`, `src/lib/stores/`, `src/lib/utils/`, `src/lib/index.js`, `src/routes/{host,play,audience}/` (old), `src/stories/`, `.storybook/`.

---

### Task 1: Clean slate, static SPA build, server skeleton

**Files:**

- Delete: everything listed under _Removed_ above
- Modify: `package.json`, `svelte.config.js`, `vite.config.js`, `jsconfig.json`
- Create: `src/routes/+layout.ts`, `src/server/main.ts`, `src/server/static.ts`, `src/server/net.ts`
- Test: `tests/server/static.test.ts`, `tests/server/net.test.ts`

**Interfaces:**

- Produces:

  - `type AssetReader = (path: string) => Buffer | null` — `path` is URL path without leading slash.
  - `diskAssets(root: string): AssetReader`
  - `createStaticHandler(read: AssetReader): (req: IncomingMessage, res: ServerResponse) => void` — serves exact file with correct `Content-Type`; unknown non-file paths (no extension) fall back to `index.html`; unknown paths with an extension → 404. `index.html` gets `Cache-Control: no-cache`; `_app/immutable/*` gets `max-age=31536000, immutable`.
  - `createServer(opts: { port: number; assets: AssetReader; dataDir: string }): Promise<{ url: string; port: number; io: Server; close(): Promise<void> }>` in `main.ts` (exported; the file only auto-starts when run as entry, checked via `import.meta.url === pathToFileURL(process.argv[1]).href` or SEA).
  - `lanAddresses(): string[]` (IPv4, non-internal), `isLoopback(address: string): boolean` (handles `127.0.0.1`, `::1`, `::ffff:127.0.0.1`), `listenWithFallback(server, preferred: number): Promise<number>`.

- [ ] **Step 1: Remove old code and dependencies**

Remove the files above. In `package.json`: drop all `@storybook/*`, `storybook`, `@chromatic-com/storybook`, `express`, `@types/express`, `@sveltejs/adapter-auto`, `@sveltejs/adapter-node`; add `@sveltejs/adapter-static`, `vitest`, `esbuild`, `qrcode`, `@types/qrcode`; rename `"name"` to `"festquiz"`. Scripts:

```json
"dev": "node --watch src/server/main.ts & vite dev; kill $! 2>/dev/null",
"build": "vite build",
"build:server": "node scripts/build-server.mjs",
"build:sea": "pnpm build && pnpm build:server && node scripts/build-sea.mjs",
"start": "node src/server/main.ts",
"test": "vitest run",
"check": "svelte-kit sync && svelte-check --tsconfig ./jsconfig.json",
"lint": "eslint . && prettier --check .",
"format": "prettier --write ."
```

`svelte.config.js`: `adapter: adapter({ fallback: 'index.html' })`. `src/routes/+layout.ts`: `export const ssr = false; export const prerender = false;`. `vite.config.js`: proxy `/socket.io` to `http://localhost:4747` (ws), add `test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'], environment: 'node' }`. `jsconfig.json`: add `"allowImportingTsExtensions": true, "erasableSyntaxOnly": true`. Run `pnpm install`.

- [ ] **Step 2: Write failing tests**

```ts
// tests/server/static.test.ts
test('serves file with content type', ...)          // GET /_app/x.js → 200, text/javascript, immutable cache
test('SPA fallback for extensionless paths', ...)   // GET /KXTP and /host/claim/abc → index.html body, text/html
test('404 for missing file with extension', ...)    // GET /nope.png → 404
test('rejects path traversal', ...)                 // GET /../package.json → 404
// tests/server/net.test.ts
test('isLoopback', () => { for (const a of ['127.0.0.1','::1','::ffff:127.0.0.1']) expect(isLoopback(a)).toBe(true); expect(isLoopback('192.168.1.5')).toBe(false); });
test('listenWithFallback uses another port when preferred is busy', ...) // occupy a port, expect different returned port
```

Use an in-memory `AssetReader` (a `Map`) and a real `http.Server` on port 0.

- [ ] **Step 3: Run tests, expect failure** — `pnpm vitest run tests/server` → FAIL (modules missing).

- [ ] **Step 4: Implement** `static.ts`, `net.ts`, and `main.ts` (http server → static handler; socket.io attached with no handlers yet; when run as entry: `listenWithFallback(server, 4747)`, print `Spelet körs på http://localhost:PORT` plus LAN URLs, open the browser unless `FESTQUIZ_NO_OPEN=1` using `open` / `cmd /c start ""` / `xdg-open` via `child_process.spawn` detached). Assets in dev = `diskAssets('build')`.

- [ ] **Step 5: Run tests, expect pass** — `pnpm vitest run tests/server` → PASS. Also `pnpm build && FESTQUIZ_NO_OPEN=1 pnpm start` then `curl -s localhost:4747/ | head -c 100` → HTML.

- [ ] **Step 6: Commit** — `git commit -m "chore: replace old app with static SPA build and node server skeleton"`

---

### Task 2: Packaging spike — single executable on macOS

Spike: prove the double-click path before building on it. Minimal tests; the deliverable is a working binary and a written finding.

**Files:**

- Create: `scripts/build-server.mjs`, `scripts/build-sea.mjs`, `docs/superpowers/notes/packaging-spike.md`
- Modify: `src/server/main.ts` (SEA asset reader), `.gitignore` (`dist/`)

**Interfaces:**

- Produces: `seaAssets(): AssetReader | null` in `static.ts` (uses `node:sea` `isSea()` / `getAsset(key)`; keys are the URL paths of every file under `build/`). `main.ts` uses `seaAssets() ?? diskAssets(...)`.

- [ ] **Step 1: Bundle** — `build-server.mjs` runs esbuild: entry `src/server/main.ts`, `bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: 'dist/server.cjs'`, externals `bufferutil`, `utf-8-validate`. Run `pnpm build:server`, then `FESTQUIZ_NO_OPEN=1 node dist/server.cjs` serves the app (`curl localhost:4747/`).
- [ ] **Step 2: SEA** — `build-sea.mjs` writes `dist/sea-config.json` (`main: dist/server.cjs`, `disableExperimentalSEAWarning: true`, `assets` = every file in `build/`), then builds the executable: use `node --build-sea dist/sea-config.json` if `node --help` lists it, else the documented `--experimental-sea-config` + copy `process.execPath` + `npx postject` flow (on macOS: `codesign --remove-signature` before inject, `codesign --sign -` after).
- [ ] **Step 3: Verify the binary** — move `dist/festquiz` to a temp dir with no `build/` next to it, run it with `FESTQUIZ_NO_OPEN=1`. Expected: `curl -s localhost:4747/ | grep -c '<html'` → `1`; `curl -s 'localhost:4747/socket.io/?EIO=4&transport=polling' | head -c 2` → `0{`. Then run without the env var: the default browser opens on the start page.
- [ ] **Step 4: Double-click path on macOS** — find the simplest wrapper that, on double-click from Finder, shows a visible window with the text `Spelet körs. Stäng det här fönstret för att avsluta.` and stops the server when closed (candidates: `Festquiz.command` next to the binary; `.app` bundle whose executable opens Terminal on the binary). Try it on an unsigned, downloaded-attribute file (`xattr -w com.apple.quarantine "0081;00000000;Safari;" file`) and record exactly what macOS shows and the clicks needed.
- [ ] **Step 5: Write the finding** in `docs/superpowers/notes/packaging-spike.md`: chosen technique, Node version, binary size, macOS wrapper chosen, quarantine/Gatekeeper steps observed, what is still unverified for Windows (to be done in plan 6 CI). If SEA cannot serve the app, document why and fall back to "Node runtime + `dist/server.cjs` + `build/` in a folder with a launcher", proving Step 3 with that layout instead.
- [ ] **Step 6: Commit** — `git commit -m "build: single-executable packaging spike"`

---

### Task 3: Domain types, codes, lobby rules

**Files:**

- Create: `src/lib/game/types.ts`, `src/lib/game/constants.ts`, `src/lib/game/code.ts`, `src/lib/game/sampleBoard.ts`, `src/lib/game/machine.ts`, `src/lib/strings.ts`
- Test: `src/lib/game/code.test.ts`, `src/lib/game/machine.lobby.test.ts`

**Interfaces:**

- Produces (`types.ts`):

```ts
export type PlayerId = string;
export interface Player {
	id: PlayerId;
	name: string;
	score: number;
	connected: boolean;
}
export interface Clue {
	question: string;
	answer: string;
}
export interface Category {
	name: string;
	clues: Clue[];
} // exactly 5, easy → hard
export interface Board {
	categories: Category[];
	values: number[];
} // values.length === 5
export interface CellRef {
	category: number;
	row: number;
}
export type Phase =
	| { kind: 'lobby' }
	| { kind: 'board' }
	| { kind: 'reading'; cell: CellRef }
	| { kind: 'open'; cell: CellRef; deadline: number }
	| { kind: 'answering'; cell: CellRef; playerId: PlayerId; deadline: number }
	| { kind: 'revealed'; cell: CellRef; correctPlayerId: PlayerId | null }
	| { kind: 'finished' };
export interface Settings {
	buzzMs: number;
	answerMs: number;
	earlyPenaltyMs: number;
	maxPlayers: number;
}
export interface UndoEntry {
	players: Player[];
	phase: Phase;
	lockedOut: PlayerId[];
	played: boolean[][];
}
export interface GameState {
	code: string;
	board: Board;
	played: boolean[][];
	players: Player[];
	phase: Phase;
	lockedOut: PlayerId[];
	penalizedUntil: Record<PlayerId, number>;
	settings: Settings;
	undo: UndoEntry[];
	version: number;
}
export type Action =
	| { type: 'join'; playerId: PlayerId; name: string }
	| { type: 'remove'; playerId: PlayerId }
	| { type: 'setConnected'; playerId: PlayerId; connected: boolean }
	| { type: 'start' }
	| { type: 'select'; cell: CellRef }
	| { type: 'openBuzzers' }
	| { type: 'buzz'; playerId: PlayerId }
	| { type: 'judge'; correct: boolean }
	| { type: 'reveal' }
	| { type: 'backToBoard' }
	| { type: 'adjustScore'; playerId: PlayerId; delta: number }
	| { type: 'undo' }
	| { type: 'tick' }
	| { type: 'end' };
export type ErrorCode =
	| 'invalidName'
	| 'nameTaken'
	| 'gameFull'
	| 'notEnoughPlayers'
	| 'wrongPhase'
	| 'cellPlayed'
	| 'unknownPlayer'
	| 'tooEarly'
	| 'penalized'
	| 'lockedOut'
	| 'someoneAnswering'
	| 'nothingToUndo'
	| 'unknownGame'
	| 'invalidSecret'
	| 'notAllowed'
	| 'invalidCode';
export interface ReduceResult {
	state: GameState;
	error?: ErrorCode;
}
```

- `code.ts`: `CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'`; `generateCode(taken: Set<string>, random?: () => number): string`; `normalizeCode(input: string): string | null` (trim, uppercase, must be 4 chars from alphabet); `normalizeName(input: string): string | null` (trim, collapse inner whitespace, 1–20 chars).
- `machine.ts`: `createGame(code: string, board: Board, settings?: Partial<Settings>): GameState` and `reduce(state: GameState, action: Action, now: number): ReduceResult`. Every accepted action returns a new object with `version + 1`; a rejected action returns the same `state` reference plus `error`.
- `strings.ts`: `errorText(code: ErrorCode): string` — Swedish, e.g. `nameTaken` → `Namnet är redan taget i det här spelet.`, `gameFull` → `Spelet är fullt (max 6 spelare).`, `unknownGame` → `Hittade inget spel med den koden.`
- `sampleBoard.ts`: `sampleBoard: Board` — 5 Swedish general-knowledge categories × 5 clues, values `[100, 200, 300, 400, 500]`. Content is the implementer's.

- [ ] **Step 1: Write failing tests**

```ts
// code.test.ts
expect(normalizeCode(' kxtp ')).toBe('KXTP');
expect(normalizeCode('KXT0')).toBeNull(); expect(normalizeCode('KXTPQ')).toBeNull();
expect(normalizeName('  Anna   Berg ')).toBe('Anna Berg');
expect(normalizeName('   ')).toBeNull(); expect(normalizeName('a'.repeat(21))).toBeNull();
test('generateCode avoids taken codes and alphabet-only', ...) // random stub returning same first value → second call differs; /^[A-HJ-NP-Z]{4}$/
// machine.lobby.test.ts
test('join adds player with 0 score, connected', ...)
test('join rejects case-insensitive duplicate name', ...)   // 'Anna' then 'anna ' → nameTaken, same state ref
test('join rejects invalid name', ...)                      // '   ' → invalidName
test('7th player gets gameFull', ...)
test('late join allowed after start while < 6', ...)        // start, then join → ok, phase unchanged
test('start needs 2 players', ...)                          // 1 player → notEnoughPlayers; 2 → phase board
test('start only from lobby', ...)                          // second start → wrongPhase
test('version increments on accept only', ...)
test('remove deletes player', ...)
test('setConnected toggles flag', ...)
```

- [ ] **Step 2: Run, expect failure** — `pnpm vitest run src/lib/game` → FAIL.
- [ ] **Step 3: Implement** types, constants, code, strings, sample board, and `createGame` + lobby actions in `reduce` (other actions return `wrongPhase` for now). `join` stores the normalised name.
- [ ] **Step 4: Run, expect pass** — `pnpm vitest run src/lib/game` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(game): domain types, codes and lobby rules"`

---

### Task 4: Question flow

**Files:**

- Modify: `src/lib/game/machine.ts`
- Test: `src/lib/game/machine.question.test.ts`

**Interfaces:**

- Consumes: Task 3 types.
- Produces: rules below; `clueAt(state, cell): Clue` and `valueAt(state, cell): number` exported helpers.

Rules (from spec §1):

- `select` (phase `board`, cell not played) → `reading`; `lockedOut = []`.
- `buzz` in `reading` → state with `penalizedUntil[id] = now + earlyPenaltyMs`, `error: 'tooEarly'` (state changes, version increments).
- `openBuzzers` (`reading`) → `open` with `deadline = now + buzzMs`.
- `buzz` in `open`: unknown → `unknownPlayer`; in `lockedOut` → `lockedOut`; `penalizedUntil[id] > now` → `penalized`; else → `answering` with `deadline = now + answerMs`.
- `buzz` in `answering` → `someoneAnswering`.
- `judge` (only `answering`): correct → score `+value`, `revealed` with `correctPlayerId`; wrong → score `−value`, add to `lockedOut`, then if no _connected_ player outside `lockedOut` remains → `revealed` (null), else `open` with new `deadline = now + buzzMs`.
- `tick`: in `open` and `now >= deadline` → `revealed` (null); otherwise no change and **no** version bump (return same state, no error).
- `reveal` from `reading` | `open` | `answering` → `revealed` (null), no score change.
- `backToBoard` (`revealed`) → mark cell played; all played → `finished`, else `board`.
- `remove` of the answering player → as if wrong without score change (lockedOut irrelevant since removed): `open` with new deadline or `revealed` if nobody can buzz.
- `end` from any phase → `finished`.

- [ ] **Step 1: Write failing tests** (helper `started()` builds a game with players A, B, C started)

```ts
test('select → reading, played cell rejected', ...)                 // cellPlayed after backToBoard
test('early buzz gives 500 ms penalty', ...)                         // buzz A at t=0 in reading → error tooEarly; open at t=100; buzz A at t=400 → penalized; at t=500 → answering
test('first buzz wins, second same ms gets someoneAnswering', ...)  // A and B at identical now
test('wrong answer: -value, locked out, reopens for others', ...)   // audit #2/#3: B can buzz after A wrong; A gets lockedOut
test('host can judge second buzzer after first was wrong', ...)     // audit #4: A wrong, B buzz, judge correct → B +value
test('all locked out → revealed', ...)
test('disconnected players do not keep question open', ...)         // C disconnected, A and B wrong → revealed
test('open deadline tick → revealed, no score change', ...)          // tick at deadline-1 → same ref; at deadline → revealed
test('answering deadline does not auto-resolve', ...)               // tick long after answering deadline → still answering
test('disconnect while answering keeps answering', ...)
test('removing answering player reopens buzzers', ...)
test('backToBoard marks played; last cell → finished', ...)
test('reveal from reading gives no points', ...)
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run src/lib/game/machine.question.test.ts`
- [ ] **Step 3: Implement** the rules in `reduce`.
- [ ] **Step 4: Run, expect pass** (whole `src/lib/game`).
- [ ] **Step 5: Commit** — `git commit -m "feat(game): server-owned question flow with lockout and deadlines"`

---

### Task 5: Undo and manual score adjust

**Files:**

- Modify: `src/lib/game/machine.ts`
- Test: `src/lib/game/machine.undo.test.ts`

**Interfaces:**

- Produces: `judge`, `adjustScore` and `backToBoard` push an `UndoEntry` (snapshot of `players`, `phase`, `lockedOut`, `played` _before_ the action); stack capped at 20. `undo` pops and restores those fields, keeps `version` increasing. When restoring a phase with a `deadline`, set `deadline = now + buzzMs` (for `open`) or `now + answerMs` (for `answering`) so a restored question is not instantly expired.

- [ ] **Step 1: Failing tests**

```ts
test('undo wrong judgement restores score, lockout and answering phase', ...)
test('undo correct judgement returns to answering', ...)
test('adjustScore changes score and is undoable', ...)            // delta -300 then undo
test('undo after backToBoard returns to revealed and unplays cell', ...)
test('nothing to undo', ...)                                      // → nothingToUndo
test('undo stack capped at 20', ...)
test('version keeps increasing through undo', ...)
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(game): undo and manual score adjustment"`

---

### Task 6: Role views

**Files:**

- Create: `src/lib/game/view.ts`
- Test: `src/lib/game/view.test.ts`

**Interfaces:**

- Produces:

```ts
export interface PublicPlayer {
	id: PlayerId;
	name: string;
	score: number;
	connected: boolean;
}
export interface BoardView {
	categories: string[];
	values: number[];
	played: boolean[][];
}
export interface CurrentClueView {
	cell: CellRef;
	category: string;
	value: number;
	question: string;
	answer?: string;
}
export interface TvView {
	role: 'tv';
	code: string;
	version: number;
	serverNow: number;
	phase: Phase['kind'];
	board: BoardView;
	players: PublicPlayer[];
	clue: CurrentClueView | null; // answer only when phase === 'revealed'
	answeringPlayerId: PlayerId | null;
	correctPlayerId: PlayerId | null;
	deadline: number | null;
}
export interface HostView extends Omit<TvView, 'role' | 'board'> {
	role: 'host';
	board: BoardView & { clues: Clue[][] }; // full answers
	lockedOut: PlayerId[];
	canUndo: boolean;
	settings: Settings;
}
export type MyStatus =
	| 'idle'
	| 'locked'
	| 'penalized'
	| 'open'
	| 'answering'
	| 'otherAnswering'
	| 'lockedOut';
export interface PlayerView {
	role: 'player';
	code: string;
	version: number;
	serverNow: number;
	phase: Phase['kind'];
	me: PublicPlayer & { rank: number };
	players: PublicPlayer[];
	status: MyStatus;
	canBuzz: boolean;
	penalizedUntil: number | null;
	clue: { category: string; value: number } | null;
	deadline: number | null;
	answeringName: string | null;
}
export type AnyView = HostView | TvView | PlayerView;
export function hostView(s: GameState, now: number): HostView;
export function tvView(s: GameState, now: number): TvView;
export function playerView(s: GameState, playerId: PlayerId, now: number): PlayerView;
```

`rank` is 1-based by score descending (ties share rank). `deadline` is the phase deadline or null.

- [ ] **Step 1: Failing tests**

```ts
test('tv and player views never contain any answer text before reveal', ...) // for every phase in a scripted game: JSON.stringify(view) contains none of sampleBoard answers (except tv in revealed: exactly the current answer)
test('player view never contains answers even when revealed', ...)
test('host view contains answers', ...)
test('player status mapping', ...) // reading→locked; penalized→penalized; open→open+canBuzz; lockedOut→lockedOut; me answering→answering; other→otherAnswering with answeringName; board→idle
test('rank with ties', ...)        // scores 300,300,100 → ranks 1,1,3
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(game): role-specific views without answer leaks"`

---

### Task 7: Registry, timers, persistence

**Files:**

- Create: `src/server/registry.ts`, `src/server/persist.ts`
- Test: `tests/server/registry.test.ts`, `tests/server/persist.test.ts`

**Interfaces:**

- Consumes: `createGame`, `reduce`, `generateCode`, `sampleBoard`.
- Produces:

```ts
export interface Secrets {
	host: string;
	players: Record<PlayerId, string>;
	pairTokens: string[];
}
export interface LiveGame {
	state: GameState;
	secrets: Secrets;
}
export class Registry {
	constructor(opts: {
		now?: () => number;
		onChange: (code: string) => void;
		save?: (games: LiveGame[]) => void;
	});
	create(board?: Board): LiveGame; // fresh code, host secret = crypto.randomUUID()
	get(code: string): LiveGame | undefined;
	dispatch(code: string, action: Action): ReduceResult; // reduce, store, reschedule timer, onChange + save when version changed
	addPlayer(
		code: string,
		name: string
	): { playerId: PlayerId; secret: string } | { error: ErrorCode }; // reclaims a *disconnected* player with same normalised name (new secret, old secret invalidated)
	removePlayer(code: string, playerId: PlayerId): ReduceResult; // also deletes secret
	all(): LiveGame[];
	load(games: LiveGame[]): void;
	closeTimers(): void;
}
// persist.ts
export function dataDir(): string; // FESTQUIZ_DATA_DIR ?? join(os.homedir(), 'Documents', 'Festquiz')
export function writeJsonAtomic(file: string, data: unknown): void; // write tmp in same dir, fsync, rename; keep previous as .bak
export function readJson<T>(file: string): T | null; // falls back to .bak if main is corrupt
export const GAMES_FILE = 'live-games.json';
```

Timer: after each dispatch, clear the game's timer; if phase has a `deadline` and phase is `open`, `setTimeout` to `deadline - now()` then `dispatch(code, { type: 'tick' })`. `load()` reschedules too (an `open` phase whose deadline passed while the program was off resolves on the first tick). Finished games are dropped from persistence 2 hours after finishing; games idle (no version change) for 12 hours are dropped.

- [ ] **Step 1: Failing tests** (Vitest fake timers)

```ts
test('open question auto-reveals at deadline via timer', ...)  // advance 10 000 ms → phase revealed, onChange called
test('timer cleared when phase leaves open', ...)
test('addPlayer reclaims disconnected player by name', ...)   // join Anna, setConnected false, addPlayer 'anna' → same playerId, new secret, old secret gone
test('addPlayer rejects name of connected player', ...)       // nameTaken
test('codes unique across live games', ...)
test('save called on every version change', ...)
// persist.test.ts
test('atomic write + read roundtrip', ...)
test('corrupt main file falls back to .bak', ...)
test('load reschedules expired open deadline → revealed on next tick', ...)
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): game registry with server timers and persistence"`

---

### Task 8: Socket protocol and auth

**Files:**

- Create: `src/server/sockets.ts`
- Modify: `src/server/main.ts` (wire registry + persistence + sockets; `createServer` accepts `dataDir`)
- Test: `tests/server/sockets.test.ts` (real server on port 0, `socket.io-client`, temp `FESTQUIZ_DATA_DIR`)

**Interfaces:**

- Consumes: `Registry`, views, `isLoopback`, `normalizeCode`.
- Produces — client → server events, each with an ack `(res: { ok: true; ... } | { ok: false; error: ErrorCode })`:

| Event         | Payload                                           | Allowed                     | Ack data                                                                         |
| ------------- | ------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| `host:create` | —                                                 | loopback socket only        | `{ code, secret }`                                                               |
| `host:pair`   | —                                                 | host                        | `{ path: '/host/claim/<token>' }` (one-time token, valid 10 min)                 |
| `host:claim`  | `{ token }`                                       | anyone                      | `{ code, secret }`                                                               |
| `host:action` | `Action` minus `join`/`buzz`/`tick`               | host                        | `{}`                                                                             |
| `host:remove` | `{ playerId }`                                    | host                        | `{}`                                                                             |
| `host:quit`   | —                                                 | host on loopback            | `{}` then process exits after acks flush                                         |
| `player:join` | `{ code, name }`                                  | anyone                      | `{ playerId, secret }`                                                           |
| `player:buzz` | —                                                 | player (from `socket.data`) | `{}` or error `tooEarly`/`penalized`/`lockedOut`/`someoneAnswering`/`wrongPhase` |
| `tv:watch`    | `{ code }`                                        | anyone                      | `{}`                                                                             |
| `resume`      | `{ code, role: 'host'\|'player'\|'tv', secret? }` | anyone                      | `{ playerId? }`, errors `unknownGame`/`invalidSecret`                            |

HTTP: `GET /api/info` → `{ lanUrls: string[]; port: number }` (handled in `main.ts` before the static handler; `lanUrls` = `http://<ip>:<port>` for each `lanAddresses()` entry).

Server → client: `view` with `HostView | TvView | PlayerView` for that socket. On every registry `onChange(code)` send each socket in room `game:<code>` its own view built from `socket.data` (`{ code, role, playerId? }`). On successful `host:create`/`host:claim`/`player:join`/`tv:watch`/`resume`: set `socket.data`, join room, emit `view` immediately. On `disconnect` of a player socket: if no other socket holds that player, dispatch `setConnected false`; on resume, `setConnected true`. Removing a player: invalidate secret, emit `removed` to their sockets and `socketsLeave` the room. Codes from payloads pass `normalizeCode` first (`invalidCode` otherwise). The TV role needs no secret: its view contains only what the TV shows anyway.

- [ ] **Step 1: Failing tests**

```ts
test('host:create rejected from non-loopback', ...)           // simulate via an injectable isLocal(socket) in createServer opts
test('full join → start → select → open → buzz → judge flow over sockets', ...) // each client receives its own view; tv view has no answer until revealed
test('player:join with lowercase padded code works', ...)
test('join errors are acknowledged, not silent', ...)         // unknownGame, nameTaken, gameFull, invalidName
test('buzz identity comes from socket, payload ignored', ...) // non-joined socket player:buzz → notAllowed
test('reconnect: new socket resumes and gets views again', ...) // audit #1: disconnect player client, new client resume → receives view on next change
test('host drop during open: timer reveals, host resumes into revealed', ...) // Review Focus 3
test('host:claim gives second device host rights; token single-use', ...)
test('removed player socket leaves room and cannot buzz', ...)
test('disconnect sets connected false; resume sets true', ...)
test('restart: new server on same dataDir resumes game and secrets', ...)
test('GET /api/info lists LAN urls with port', ...)
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run tests/server/sockets.test.ts`
- [ ] **Step 3: Implement** `sockets.ts`; wire in `main.ts` with `readJson(GAMES_FILE)` on start and `writeJsonAtomic` as `save`.
- [ ] **Step 4: Run, expect pass** (`pnpm test`).
- [ ] **Step 5: Commit** — `git commit -m "feat(server): socket protocol with secret-based resume and auth"`

---

### Task 9: Client session store

**Files:**

- Create: `src/lib/client/session.svelte.ts`, `src/lib/client/clock.ts`
- Test: `src/lib/client/session.test.ts`, `src/lib/client/clock.test.ts`

**Interfaces:**

- Consumes: protocol from Task 8, `AnyView`.
- Produces:

```ts
export type Role = 'host' | 'player' | 'tv';
export interface Creds {
	code: string;
	role: Role;
	secret?: string;
	playerId?: string;
}
export interface SocketLike {
	on(ev: string, fn: (...a: any[]) => void): void;
	emit(ev: string, ...a: any[]): void;
	connected: boolean;
}
export function createSession(
	socket: SocketLike,
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): {
	readonly view: AnyView | null; // $state
	readonly status: 'connecting' | 'online' | 'offline';
	readonly creds: Creds | null;
	readonly lastError: ErrorCode | null;
	readonly removed: boolean;
	offset(): number; // serverNow − Date.now() at last view
	call<T>(event: string, payload?: unknown): Promise<{ ok: true } & T>; // rejects with ErrorCode, sets lastError
	remember(creds: Creds): void;
	forget(): void;
};
export const session: ReturnType<typeof createSession>; // browser singleton with io() and localStorage, key 'festquiz:creds:<role>'
// clock.ts
export function remainingMs(deadline: number | null, offset: number, now?: number): number | null; // max(0, deadline − (now + offset))
```

Also returns `useRole(role: Role): void` (selects which stored creds to resume; pages call it on mount).

Behaviour: all `socket.on` registrations happen once inside `createSession`. On every `connect`, if creds exist for the page's role, emit `resume`; on `unknownGame`/`invalidSecret` call `forget()` and set `view = null`. Incoming `view` with `version <= current.version` for the same code is ignored. `removed` event → `forget()`, `removed = true`.

- [ ] **Step 1: Failing tests** (fake `SocketLike` built on a tiny emitter; in-memory storage)

```ts
test('resumes with stored creds on connect and on every reconnect', ...)
test('stale creds: unknownGame clears storage and view', ...)   // Review Focus 1
test('ignores older or equal versions', ...)
test('removed event forgets creds', ...)
test('remainingMs uses offset and clamps at 0', ...)
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement** (runes in `.svelte.ts`; Vitest compiles it through the SvelteKit Vite plugin). - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(client): single session store with resume and versioned views"`

---

### Task 10: Visual identity and shared UI

Load `frontend-design`, `building-accessible-ui` and `a11y-house-rules` before starting.

**Files:**

- Create: `src/lib/ui/theme.css`, `src/lib/ui/Button.svelte`, `src/lib/ui/BoardGrid.svelte`, `src/lib/ui/Countdown.svelte`, `src/lib/ui/Scoreline.svelte`, `src/lib/ui/Qr.svelte`, `src/lib/ui/ConnectionBadge.svelte`
- Modify: `src/routes/+layout.svelte` (import theme + fonts), `package.json` (`@fontsource/<chosen>`)

**Interfaces:**

- Produces:
  - `BoardGrid` props: `{ board: BoardView; clues?: Clue[][]; onSelect?: (cell: CellRef) => void; size: 'tv' | 'host' }` — renders category headers + value tiles; played tiles are visibly empty and not focusable; `onSelect` absent → non-interactive.
  - `Countdown` props: `{ deadline: number | null; offset: number; totalMs: number }` — ring/bar + seconds text; text alternative updates at most once per second; animation off under reduced motion.
  - `Scoreline` props: `{ players: PublicPlayer[]; highlightId?: PlayerId; size: 'tv' | 'compact' }` — shows disconnected state with icon + text, not colour only.
  - `Qr` props: `{ text: string; label: string }` — SVG via `qrcode`, plus the text visibly printed below.
  - `ConnectionBadge` props: `{ status: 'connecting' | 'online' | 'offline' }` — Swedish text.
  - `theme.css`: CSS custom properties for colour, type scale (incl. a TV scale readable at 3 m), spacing, radii, shadows/glow, motion durations.

Direction from spec §9: evening TV-studio quiz show — big luminous grid, bold values readable from the sofa, dramatic lighting with glow and depth, scene-change transitions. Own palette and typography; **not** the TV show's blue/gold or its typefaces. Self-hosted fonts only.

- [ ] **Step 1: Build a temporary `/dev/ui` route** rendering every component with sample data (board with played tiles, countdown at 3 s, scoreline with a disconnected player, QR).
- [ ] **Step 2: Verify** with the browser at 1920×1080 (TV), 1180×820 (iPad), 390×844 (phone): screenshots look intentional; keyboard Tab order and focus visible on `BoardGrid` host size; contrast of value text and body text ≥ 4.5:1 (large text ≥ 3:1); reduced motion disables animations. `pnpm check` passes.
- [ ] **Step 3: Delete `/dev/ui`** (or guard it behind `import.meta.env.DEV`), commit — `git commit -m "feat(ui): festquiz visual identity and shared components"`

---

### Task 11: Host view

**Files:**

- Create: `src/routes/host/+page.svelte`, `src/routes/host/claim/[token]/+page.svelte`, `src/lib/client/keymap.ts`
- Modify: `src/routes/+page.svelte` (local start screen)
- Test: `src/lib/client/keymap.test.ts`

**Interfaces:**

- Consumes: `GET /api/info` (Task 8), `session` (role `host`), `HostView`, protocol (`host:create`, `host:pair`, `host:claim`, `host:action`, `host:remove`, `host:quit`), UI components.
- Produces: `createKeymap(): { handle(key: string, view: HostView): Action | null; pending: number | null }` — `1`–`6` then `1`–`5` selects category/row (pending column cleared after 1.5 s or on Esc); `' '` → `openBuzzers` (in reading); `r`/`R` → `judge correct`; `f`/`F` → `judge wrong`; `z`/`Z` → `undo`; `Escape` → `reveal` (reading/open/answering) or `backToBoard` (revealed). Ignored when focus is in a text input.

Behaviour (spec §5): `/` on localhost → `Nytt spel` button (sample board for now) → `/host`. `/host` lobby: player list with remove, TV link + QR (`/tv/<KOD>` on LAN URL), player QR, `Starta` (enabled at ≥ 2). If `/api/info` returns several LAN URLs, the lobby shows a selector (`Vilket nätverk är mobilerna på?`) and the QR codes follow the choice (remembered in `localStorage`). In game: board left (`BoardGrid size="host"` with answers), panel right (category, value, question, answer, buzzing player, `Rätt`/`Fel`/`Öppna buzzers`/`Visa svar`/`Tillbaka till brädet`/`Ångra`, shortcut hints), score row with adjust menu (± value presets and free amount). Phone width: board full screen, panel as bottom sheet. Menu: `Styr från en annan enhet` (QR of `host:pair` path), `Avsluta spelet` (end → finished), `Stäng programmet` (`host:quit`, only shown on localhost, confirm with an in-page dialog, not `window.confirm`). `/host/claim/<token>` claims and redirects to `/host`. The host page must not be openable without host creds: with none, show `Den här sidan är för spelledaren.` and a link to `/`.

- [ ] **Step 1: Failing keymap tests**

```ts
test('2 then 3 selects category 1 row 2', ...)
test('pending column expires after 1.5 s', ...)
test('space opens buzzers only in reading', ...)
test('r/f judge only in answering', ...)
test('escape reveals then returns to board', ...)
test('keys ignored when target is input', ...)
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement** keymap + pages. - [ ] **Step 4: Run tests, expect pass;** manual: complete a game using only the keyboard; pair an iPad-size window via the claim QR and judge from it; refresh the host mid-`answering` and continue. `pnpm check` passes.
- [ ] **Step 5: Commit** — `git commit -m "feat(host): host view with keyboard control and device pairing"`

---

### Task 12: Player pages

**Files:**

- Create: `src/params/gamecode.ts`, `src/routes/[code=gamecode]/+page.svelte`, `src/lib/client/buzzer.ts`
- Modify: `src/routes/+page.svelte`
- Test: `src/lib/client/buzzer.test.ts`, `src/params/gamecode.test.ts`

**Interfaces:**

- Consumes: `session`, `PlayerView`, `remainingMs`, UI components, `errorText`; the host view (Task 11) to drive manual checks.
- Produces:
  - `match(param: string): boolean` in `gamecode.ts` = `normalizeCode(param) !== null`.
  - `buzzerLabel(view: PlayerView, sending: boolean, now: number, offset: number): { label: string; sub: string; enabled: boolean }` — the single source for the buzzer face. Labels (spec §7): `Låst` (reading), `Spärrad` (penalized), `Buzza!` (open), `Skickar…` (sending), `Du svarar!`, `<namn> svarar`, `Utelåst på den här frågan`, and idle `Vänta på nästa fråga`.

Page behaviour: `/` on a non-local hostname shows code + name form; `/<KOD>` shows only the name field (pre-filled from last used name in `localStorage`), then the buzzer screen: top = my score, rank, current category + value; bottom half = buzzer. Buzz on `pointerdown` (not click) and on Space/Enter; while the ack is pending show `Skickar…`; vibrate 50 ms on success when `navigator.vibrate` exists. Errors show `errorText`. Removed → message `Du har tagits bort från spelet.` with a link back. Keep-awake: loop a muted, inline, 1-pixel silent video started on the first user gesture (Wake Lock is unavailable over http on the LAN).

- [ ] **Step 1: Failing tests** for `buzzerLabel` (every status, sending overrides enabled=false) and `gamecode` matcher (`kxtp` true, `host` false, `tv` false).
- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement** helper + pages. - [ ] **Step 4: Run tests, expect pass;** then manual check with dev server: two phones (or two browser profiles at 390×844) join via `/<KOD>`, buzzer states follow host actions, refresh mid-question returns to the same state, airplane-mode for 10 s then back resumes without reload. `pnpm check` passes.
- [ ] **Step 5: Commit** — `git commit -m "feat(player): join and buzzer screens"`

---

### Task 13: TV view

**Files:**

- Create: `src/routes/tv/+page.svelte`, `src/routes/tv/[code=gamecode]/+page.svelte`

**Interfaces:**

- Consumes: `session` (role `tv`), `TvView`, UI components, `GET /api/info` (Task 8).

Behaviour: `/tv` asks for the game code (single field, large); `/tv/<KOD>` watches. Scenes: lobby (big QR to `http://<lan-ip>:<port>/<KOD>`, the code in huge letters, joined players appearing), board (`BoardGrid size="tv"` + `Scoreline size="tv"`), clue (chosen tile zooms to full screen, category + value + question in TV type scale, `Countdown` while `open`, buzzing player's name prominent while `answering`), revealed (answer, and `Rätt!` + name when `correctPlayerId`), finished (rankings). Transitions respect reduced motion. Never shows host UI.

- [ ] **Step 1: Implement** pages.
- [ ] **Step 2: Verify** at 1920×1080 in the browser through a full question cycle; refresh mid-clue restores the same scene; screenshot each scene. `pnpm check` passes.
- [ ] **Step 3: Commit** — `git commit -m "feat(tv): TV view scenes"`

---

### Task 14: Full playtest and docs

**Files:**

- Modify: `README.md`
- Create: `tests/server/scenarios.test.ts`

- [ ] **Step 1: Scenario test** — one socket-level test that replays every _Bakgrund_ finding (#1–#13 that apply to server behaviour) as an end-to-end sequence against a real server and asserts the fixed behaviour. Run `pnpm test` → all PASS.
- [ ] **Step 2: Packaged playtest** — `pnpm build:sea`, start the binary, then in the browser: host on localhost, TV tab at 1920×1080, three player tabs at 390×844 via LAN URL. Play a full board including: early buzz, wrong → other player right, timeout, undo, a player tab closed and reopened mid-question, host tab refreshed, program closed and restarted mid-game (players and TV resume). Record a GIF of the run.
- [ ] **Step 3: README** — what Festquiz is, dev commands (`pnpm install`, `pnpm dev`, `pnpm test`, `pnpm build:sea`), architecture in five lines (machine → registry → sockets → views → session), and a link to the spec. Remove the old caution banner.
- [ ] **Step 4: Final check** — `pnpm lint && pnpm check && pnpm test` all green.
- [ ] **Step 5: Commit** — `git commit -m "docs: README for festquiz core; scenario test"`

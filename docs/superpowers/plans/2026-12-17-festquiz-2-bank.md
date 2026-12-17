# Festquiz Plan 2: Category Bank, Editor and Boards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the host build categories, final questions and boards in a visual editor that looks like the game board, keep them in a reusable bank on disk, and start a game from a saved board instead of the built-in sample.

**Architecture:** Pure bank types and operations live in `src/lib/bank/` (shared by server and client, fully unit-tested). The server owns `bank.json` and `settings.json` in the data dir (`src/server/bank.ts`, `src/server/settings.ts`) and exposes them over the existing socket.io connection to admin sockets only (loopback, or a socket resumed as host of a live game). A client bank store (`src/lib/client/bank.svelte.ts`) loads the bank, autosaves edits per item with debounce, and merges pushes from other admin tabs. New admin pages: `/bank`, `/bank/kategori/[id]`, `/bank/final/[id]`, `/bank/brade/[id]`, `/installningar`; the local start page becomes a board picker.

**Tech Stack:** unchanged from plan 1 (SvelteKit 2 + Svelte 5 runes, adapter-static SPA, socket.io 4, Node 26 type stripping, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md` (Swedish). Read §4 (admin access), §6 (bank, boards, editor, storage) and _Upp till byggaren_ (configurable timers) before starting. Plan 1 (`docs/superpowers/plans/2026-12-16-festquiz-1-core.md`) describes the existing architecture.

**Out of scope (later plans):** playing round 2, the wager tile and the final (plan 3 — this plan stores and edits them, games play round 1 only); sound (plan 4); AI suggestions and the API-key setting (plan 5); CI, releases, Windows, `.app`, signing, DNS-rebinding Host allowlist (plan 6).

## Global Constraints

- Everything in plan 1's Global Constraints still holds (erasable-only TS with `.ts` imports, no top-level await in server code, prettier, Swedish copy only in `src/lib/strings.ts`, offline, WCAG 2.2 AA with targets ≥ 44×44 px and `prefers-reduced-motion`, no AI attribution in commits, `frontend-design` + `building-accessible-ui` skills for UI tasks).
- Category: name 1–40 characters and exactly 5 clues ordered easy → hard; each clue question 1–300 characters and answer 1–120 characters (trimmed). A category is **playable** when all of these hold. Drafts (empty fields) may be saved; they are just not playable.
- Final question: category name 1–40, question 1–300, answer 1–120 characters.
- Board: name 1–40 characters; round 1 has 3–6 category slots; round 2 is absent or has the same number of slots as round 1; final is optional. A category id appears at most once per board. Values come from the row and round: round 1 `100, 200, 300, 400, 500`, round 2 `200, 400, 600, 800, 1000`.
- Storage: `bank.json` in the data dir (`dataDir()` = `FESTQUIZ_DATA_DIR` ?? `~/Documents/Festquiz`), written with `writeJsonAtomic` (keeps `.bak`); additionally a rotating backup copy in `<dataDir>/backups/bank-<YYYYMMDD-HHmm>.json`, taken on the first write after start and then at most once per hour, newest **10** kept. Game timer settings live in `<dataDir>/settings.json`.
- Ids are generated on the server with `crypto.randomUUID()` (`crypto.randomUUID` is unavailable in browsers on plain-http LAN pages).
- Admin access (bank, editor, settings, starting a game from a board): a socket is admin when `opts.isLocal(socket)` **or** it is currently bound as `host` of a live game. Everything else gets `notAllowed`. Player and TV sockets never receive bank data.
- Import accepts at most 5 MB; socket.io `maxHttpBufferSize` is raised to 6 MB.
- Timer settings: buzz window 5 000–30 000 ms, answer window 5 000–60 000 ms, whole seconds; defaults 10 000 / 15 000. Early penalty (500 ms) and max players (6) stay fixed.

## Review Focus

1. **Corrupt or hand-edited `bank.json`** (bad JSON, wrong shape, unknown version, a few malformed items) → load falls back to `.bak`; if both are unusable the bad file is moved aside to `bank.corrupt-<timestamp>.json`, the bank starts from the seed and the bank page says so. Malformed items inside an otherwise valid file are dropped individually and counted, never the whole bank. Never silently overwrite the user's bank. Test: Task 2.
2. **Importing a file that is not a Festquiz bank** (random JSON, a game save, a 6 MB file, items with 400-character questions) → rejected or item-wise skipped with a Swedish summary; the bank is untouched on rejection. Test: Tasks 1 and 3.
3. **Deleting a category or final that a saved board uses** → the board slot becomes empty, the board shows the gap and is not startable until fixed; the delete confirmation says how many boards use it. Test: Task 1.
4. **The bank changes while a game is live** (host edits a category mid-party) → the live game keeps the board it started with. Test: Task 3.
5. **Two admin tabs or devices edit at once** → per-item last-write-wins on the server; a pushed update never overwrites the field the user is currently typing in. Test: Task 4 (pure merge function).

---

## File Structure

```
src/lib/bank/types.ts          BankCategory, BankFinal, SavedBoard, Bank, BoardIssue, ImportSummary
src/lib/bank/limits.ts         Length limits, slot counts, ROUND2_VALUES, timer bounds
src/lib/bank/ops.ts            Pure ops: sanitize, playable checks, search, duplicate, delete, fillRest,
                               boardIssues, toGameBoard, mergeImport, markPlayed, seedBank
src/lib/bank/relative.ts       "Senast spelad" relative Swedish date (pure)
src/server/bank.ts             BankStore: load/seed/save/backups/corrupt handling
src/server/settings.ts         SettingsStore: load/save timer settings
src/server/sockets.ts          + bank:*, settings:*, admin room, host:create { boardId }
src/lib/client/bank.svelte.ts  Client bank store: load, debounced autosave, push merge
src/lib/bank-ui/*              Editor components (BoardEditorGrid, ClueDialog, CategoryPicker, SaveStatus…)
src/routes/bank/+page.svelte                 Bank list (tabs, search, duplicate, delete)
src/routes/bank/kategori/[id]/+page.svelte   Category editor
src/routes/bank/final/[id]/+page.svelte      Final editor
src/routes/bank/brade/[id]/+page.svelte      Board editor
src/routes/installningar/+page.svelte        Timers, export, import
src/routes/+page.svelte                      Local start page → board picker
```

---

### Task 1: Bank domain types and pure operations

**Files:**

- Create: `src/lib/bank/types.ts`, `src/lib/bank/limits.ts`, `src/lib/bank/ops.ts`, `src/lib/bank/relative.ts`
- Modify: `src/lib/game/machine.ts` (`createGame` ignores `undefined`/non-finite settings fields), `src/lib/game/constants.ts` (add `ROUND2_VALUES`)
- Test: `src/lib/bank/ops.test.ts`, `src/lib/bank/relative.test.ts`, `src/lib/game/machine.lobby.test.ts` (settings sanitising)

**Interfaces:**

- Consumes: `Board`, `Category`, `Clue`, `ROUND1_VALUES`, `sampleBoard`.
- Produces:

```ts
// types.ts
export interface BankClue {
	question: string;
	answer: string;
}
export interface BankCategory {
	id: string;
	name: string;
	clues: BankClue[]; // always length 5
	createdAt: number;
	updatedAt: number;
	lastPlayedAt: number | null;
}
export interface BankFinal {
	id: string;
	category: string;
	question: string;
	answer: string;
	createdAt: number;
	updatedAt: number;
	lastPlayedAt: number | null;
}
export interface SavedBoard {
	id: string;
	name: string;
	round1: (string | null)[]; // 3–6 slots, null = empty
	round2: (string | null)[] | null; // null = no round 2, else same length as round1
	finalId: string | null;
	createdAt: number;
	updatedAt: number;
}
export interface Bank {
	version: 1;
	categories: BankCategory[];
	finals: BankFinal[];
	boards: SavedBoard[];
}
export type BoardIssue =
	| { kind: 'emptySlot'; round: 1 | 2; slot: number }
	| { kind: 'missing'; round: 1 | 2; slot: number } // id not in bank
	| { kind: 'incomplete'; round: 1 | 2; slot: number; categoryId: string; rows: number[] } // rows with empty/too-long fields, or name problem → rows []
	| { kind: 'duplicate'; categoryId: string }
	| { kind: 'finalMissing' }
	| { kind: 'finalIncomplete' }
	| { kind: 'name' };
export interface ImportSummary {
	added: number;
	updated: number;
	unchanged: number;
	skipped: number;
}
export interface BankLoadNote {
	kind: 'fromBackup' | 'resetCorrupt' | 'droppedItems';
	count?: number;
	movedTo?: string;
}

// ops.ts (all pure; `now` passed in; never mutate inputs)
export function sanitizeBank(raw: unknown): { bank: Bank; dropped: number } | null; // null = not a Festquiz bank (no version 1 / no arrays)
export function sanitizeCategory(raw: unknown): BankCategory | null; // trims; pads/cuts clues to 5; rejects over-limit text
export function isPlayableCategory(c: BankCategory): boolean;
export function isPlayableFinal(f: BankFinal): boolean;
export function searchCategories(cats: BankCategory[], query: string): BankCategory[]; // sv-SE lower-case, matches name, questions, answers; empty query → all; sorted by updatedAt desc
export function duplicateCategory(bank: Bank, id: string, newId: string, now: number): Bank; // name + " (kopia)" cut to 40, lastPlayedAt null
export function deleteCategory(bank: Bank, id: string): Bank; // also nulls every board slot that referenced it
export function deleteFinal(bank: Bank, id: string): Bank; // also nulls finalId references
export function usage(bank: Bank, id: string): number; // boards referencing a category or final id
export function boardIssues(bank: Bank, board: SavedBoard): BoardIssue[];
export function isStartable(bank: Bank, board: SavedBoard): boolean; // no issues in round 1 + name (round 2/final issues are warnings until plan 3)
export function fillRest(bank: Bank, board: SavedBoard): SavedBoard; // fills null slots of round1 (then round2 if present) with playable categories not on the board, least recently played first (null first), ties by createdAt asc
export function toGameBoard(bank: Bank, board: SavedBoard): Board; // round 1 only, values ROUND1_VALUES; throws if !isStartable
export function mergeImport(
	bank: Bank,
	incoming: Bank,
	now: number
): { bank: Bank; summary: ImportSummary }; // by id; same id → keep the newer updatedAt; identical → unchanged; invalid items → skipped
export function markPlayed(bank: Bank, categoryIds: string[], now: number): Bank;
export function seedBank(now: number, id: () => string): Bank; // sampleBoard's 5 categories + one sample final + board "Exempelbräde"
// relative.ts
export function lastPlayedText(lastPlayedAt: number | null, now: number): string; // aldrig / i dag / i går / för N dagar sedan / för N veckor sedan / för N månader sedan / för över ett år sedan (copy lives in strings.ts)
```

- [ ] **Step 1: Failing tests**

```ts
test('sanitizeBank rejects non-banks', ...)            // null for {}, [], { version: 2 }, a live-games.json array, 'x'
test('sanitizeBank drops malformed items and counts them', ...) // one category with 400-char question + one with 4 clues padded → dropped 1, padded kept
test('playable requires name and all 5 clues within limits', ...) // trims "  " to empty → not playable; 300 chars ok, 301 not
test('search is case-insensitive in Swedish and matches clues', ...) // "östen" finds "Östen"; "vänern" finds the Sverige category; "  " returns all
test('deleteCategory nulls board slots; usage counts boards', ...) // Review Focus 3
test('boardIssues lists empty, missing, incomplete rows, duplicates', ...)
test('isStartable ignores round 2 and final problems', ...)
test('fillRest picks never-played first, then oldest, skips categories already on board', ...)
test('toGameBoard snapshots round 1 with ROUND1_VALUES', ...)
test('mergeImport: new ids added, newer wins, identical unchanged, invalid skipped', ...)
test('markPlayed sets lastPlayedAt only for given ids', ...)
test('seedBank gives a startable Exempelbräde', ...)
test('lastPlayedText boundaries', ...) // null → "aldrig"; same day → "i dag"; 1 day → "i går"; 6 days → "för 6 dagar sedan"; 14 → "för 2 veckor sedan"; 70 → "för 2 månader sedan"; 400 → "för över ett år sedan"
// machine.lobby.test.ts
test('createGame ignores undefined and non-finite settings', ...) // { buzzMs: undefined, answerMs: NaN } → defaults
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run src/lib/bank`
- [ ] **Step 3: Implement.** Swedish copy (`(kopia)`, relative dates) goes in `strings.ts` under a new `bank` section.
- [ ] **Step 4: Run, expect pass** (`pnpm test`).
- [ ] **Step 5: Commit** — `git commit -m "feat(bank): domain types and pure bank operations"`

---

### Task 2: Bank and settings stores on the server

**Files:**

- Create: `src/server/bank.ts`, `src/server/settings.ts`
- Test: `tests/server/bank.test.ts`, `tests/server/settings.test.ts`

**Interfaces:**

- Consumes: `writeJsonAtomic`, `readJson`, `sanitizeBank`, `seedBank`, bank ops, `BankLoadNote` (from `src/lib/bank/types.ts`).
- Produces:

```ts
export const BANK_FILE = 'bank.json';
export class BankStore {
	constructor(opts: { dir: string; now?: () => number; id?: () => string });
	readonly note: BankLoadNote | null; // what happened at load, shown once on the bank page
	readonly rev: number; // increments on every change
	get(): Bank;
	update(fn: (bank: Bank) => Bank): Bank; // applies, bumps rev, writes atomically, takes a rotating backup when due
	newId(): string;
}
export const SETTINGS_FILE = 'settings.json';
export interface TimerSettings {
	buzzMs: number;
	answerMs: number;
}
export class SettingsStore {
	constructor(opts: { dir: string });
	get(): TimerSettings; // defaults when missing/corrupt
	save(input: unknown): TimerSettings | null; // null when out of bounds / not whole seconds
}
```

Load order: `readJson(bank.json)` (already falls back to `.bak`; record `fromBackup` when main was unreadable) → `sanitizeBank`. If nothing usable exists and a file is present, rename it to `bank.corrupt-<YYYYMMDD-HHmmss>.json` (never delete) and seed; if no file exists, seed silently and write. Rotating backups: copy the current `bank.json` into `backups/` before the first write of this process and then at most once per hour; keep the newest 10 by name.

- [ ] **Step 1: Failing tests** (temp dirs, injected `now`/`id`)

```ts
test('first start seeds and writes bank.json', ...)
test('corrupt main falls back to .bak and notes it', ...)
test('both unusable → moved aside, seeded, note resetCorrupt', ...) // Review Focus 1: original bytes preserved in bank.corrupt-*.json
test('malformed items dropped individually with count', ...)
test('update writes atomically and bumps rev', ...)
test('rotating backup: first write, then hourly, newest 10 kept', ...)
test('settings defaults, bounds and whole seconds', ...) // 4 000 → null; 10 500 → null; 30 000 ok; corrupt file → defaults
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(server): bank and settings stores with backups"`

---

### Task 3: Socket protocol for bank, settings and starting from a board

**Files:**

- Modify: `src/server/sockets.ts`, `src/server/main.ts` (create stores from `dataDir`, pass to `attachSockets`, `maxHttpBufferSize: 6e6`), `src/server/registry.ts` (`create(board, source?)`, `LiveGame.source` persisted), `src/lib/game/view.ts` + `types` (TV and player views gain `timing: { buzzMs, answerMs }`), `src/routes/[code=gamecode]/+page.svelte`, `src/lib/tv/TvClue.svelte`, `src/lib/tv/TvLobby.svelte` (use view timing / settings instead of `DEFAULT_SETTINGS`)
- Test: `tests/server/bank-sockets.test.ts`, `src/lib/game/view.test.ts`

**Interfaces:**

- Consumes: `BankStore`, `SettingsStore`, bank ops, `Registry`.
- Produces — all with ack `{ ok: true, ... } | { ok: false, error }`, admin = loopback or bound host of a live game:

| Event                    | Payload                       | Ack data                                           |
| ------------------------ | ----------------------------- | -------------------------------------------------- |
| `admin:hello`            | —                             | `{ rev, note }`; joins room `admin`                |
| `bank:get`               | —                             | `{ rev, bank }`                                    |
| `bank:saveCategory`      | `{ category }` (id optional)  | `{ rev, category }` (server sets id/times)         |
| `bank:deleteCategory`    | `{ id }`                      | `{ rev }`                                          |
| `bank:duplicateCategory` | `{ id }`                      | `{ rev, category }`                                |
| `bank:saveFinal`         | `{ final }`                   | `{ rev, final }`                                   |
| `bank:deleteFinal`       | `{ id }`                      | `{ rev }`                                          |
| `bank:saveBoard`         | `{ board }`                   | `{ rev, board }`                                   |
| `bank:deleteBoard`       | `{ id }`                      | `{ rev }`                                          |
| `bank:import`            | `{ data: unknown }`           | `{ rev, summary }` or `invalidImport`              |
| `bank:export`            | —                             | `{ bank }`                                         |
| `settings:get`           | —                             | `{ settings }`                                     |
| `settings:save`          | `{ settings }`                | `{ settings }` or `invalidSettings`                |
| `host:create`            | `{ boardId }` (loopback only) | `{ code, secret }`; `unknownBoard`/`boardNotReady` |

After every bank change the server emits `bank` `{ rev, bank }` to room `admin` except the sender. Saves validate via `sanitizeCategory`/limits (`invalidItem` on failure) and keep `createdAt`/`lastPlayedAt` from the stored item. `host:create` builds the game with `toGameBoard`, the current `SettingsStore` timers, and `source = { boardId, categoryIds }` (round 1 ids by column). After an accepted `host:action` `select`, call `bank.update(b => markPlayed(b, [source.categoryIds[cell.category]], now))` — "senast spelad" means a clue of it was shown. New `ErrorCode`s with Swedish text: `invalidImport`, `invalidItem`, `invalidSettings`, `unknownBoard`, `boardNotReady`. Keep `gameSettings` as a test override.

- [ ] **Step 1: Failing tests**

```ts
test('player and tv sockets get notAllowed for every bank and settings event', ...)
test('bound host on a LAN socket may use the bank; unbound LAN socket may not', ...) // via injectable isLocal
test('saveCategory assigns id, keeps createdAt and lastPlayedAt', ...)
test('other admin sockets receive bank push, sender does not', ...)
test('import: non-bank rejected and bank untouched; partial file summarised', ...) // Review Focus 2
test('host:create from board uses board categories and saved timers', ...)
test('host:create with incomplete board → boardNotReady', ...)
test('editing the bank during a live game does not change the game', ...) // Review Focus 4
test('select marks the category played', ...)
test('tv and player views carry timing', ...) // view.test.ts
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass** (`pnpm test`).
- [ ] **Step 5: Commit** — `git commit -m "feat(server): bank, settings and board start over sockets"`

---

### Task 4: Client bank store

**Files:**

- Create: `src/lib/client/bank.svelte.ts`
- Test: `src/lib/client/bank.test.ts` (fake socket pattern from `session.test.ts`)

**Interfaces:**

- Consumes: `Session` (`call`, `status`, `useRole`, `view`), bank types.
- Produces:

```ts
export type Access = 'checking' | 'granted' | 'denied';
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export function createBankClient(
	session: Session,
	opts?: { debounceMs?: number }
): {
	readonly access: Access;
	readonly bank: Bank | null;
	readonly rev: number;
	readonly note: BankLoadNote | null;
	readonly save: SaveState;
	open(): Promise<void>; // useRole('host') when not local, admin:hello, bank:get; denied on notAllowed
	editCategory(c: BankCategory): void; // local apply now, debounced bank:saveCategory per id (default 600 ms)
	editFinal(f: BankFinal): void;
	editBoard(b: SavedBoard): void;
	createCategory(partial?: Partial<BankCategory>): Promise<BankCategory>; // immediate save, returns server item
	createFinal(): Promise<BankFinal>;
	createBoard(): Promise<SavedBoard>;
	duplicateCategory(id: string): Promise<BankCategory>;
	remove(kind: 'category' | 'final' | 'board', id: string): Promise<void>;
	focus(id: string | null, field?: string): void; // the item/field being typed in
	flush(): Promise<void>; // send pending saves now (on page leave)
};
export function mergeIncoming(
	local: Bank,
	incoming: Bank,
	pending: Set<string>,
	focused: { id: string; field?: string } | null
): Bank; // pure
```

Pending (unsent or in-flight) items keep their local version; the focused field keeps the local text even if the item is otherwise replaced. Failed saves set `save = 'error'`, stay pending and retry when `session.status` returns to `online`. `beforeunload`/`pagehide` calls `flush()`.

- [ ] **Step 1: Failing tests**

```ts
test('rapid edits to one category send one save after the debounce', ...)
test('push merges other items but keeps pending items and the focused field', ...) // Review Focus 5
test('failed save marks error and retries on reconnect', ...)
test('notAllowed on admin:hello → access denied, no bank:get', ...)
test('createCategory returns the server id', ...)
```

- [ ] **Step 2: Run, expect failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat(client): bank store with debounced autosave and merge"`

---

### Task 5: Bank list page

**Files:**

- Create: `src/routes/bank/+page.svelte`, `src/lib/bank-ui/AdminGate.svelte` (checking / denied message / slot), `src/lib/bank-ui/SaveStatus.svelte`
- Modify: `src/lib/strings.ts`

Tabs **Kategorier · Finalfrågor · Bräden** (real tablist with arrow keys; selected tab in `?flik=` so back/refresh keep it), a search field (filters categories and finals live), and lists:

- Category card: name (or "Namnlös kategori"), completeness ("4/5 klara" or "Klar att spela"), "Senast spelad: …" (`lastPlayedText`), actions **Redigera**, **Duplicera**, **Ta bort** (Confirm text includes "Används i N bräden" when N > 0).
- Final card: category name, question preview, actions **Redigera**, **Ta bort**.
- Board card: name, "N kategorier", "Omgång 2" / "Final" badges when present, status **Klart att spela** or **Behöver fixas** with the first issue, actions **Redigera**, **Ta bort**.
- Primary buttons: **Ny kategori**, **Ny finalfråga**, **Nytt bräde** (create, then go to the editor). A link back to the start page and to **Inställningar**.
- A one-time banner from `note` (e.g. "Banken var skadad. En kopia sparades som bank.corrupt-….json och banken återställdes.").
- Empty states for no results / empty tab.
- Denied (LAN device without host creds): "Banken är bara tillgänglig för spelledaren." with a link to `/`.

- [ ] **Step 1:** Build the page with `AdminGate`; `pnpm check` clean.
- [ ] **Step 2: Browser check** (puppeteer in the scratchpad as in plan 1, `FESTQUIZ_DATA_DIR` scratch dir): seed shows 5 categories + 1 final + Exempelbräde; search "vänern" finds Sverige; duplicate then delete; a LAN-IP visit is denied. Screenshots `bank-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat(bank): bank list page"`

---

### Task 6: Category and final editors

**Files:**

- Create: `src/lib/bank-ui/CategoryColumn.svelte` (header + 5 value tiles, reusable by the board editor), `src/lib/bank-ui/ClueDialog.svelte`, `src/lib/bank-ui/CharCount.svelte`, `src/routes/bank/kategori/[id]/+page.svelte`, `src/routes/bank/final/[id]/+page.svelte`
- Modify: `src/lib/strings.ts`

The category editor looks like one column of the game board in the plan 1 visual identity: the header is an inline text field for the name; five tiles show the round-1 values; a tile with a filled clue shows the start of the question, an empty tile shows "Lägg till fråga". Activating a tile opens `ClueDialog` (question textarea, answer input, character counters that warn at 90 % and stop at the limit, **Föregående/Nästa** to move between rows, Esc closes). Everything autosaves through the bank client; `SaveStatus` shows "Sparar…/Sparat/Kunde inte spara – försöker igen" in a polite live region. A banner lists what is missing for the category to be playable. The final editor is a single card: category, question, answer, same autosave. Unknown id → "Hittades inte" with a link to `/bank`.

- [ ] **Step 1:** Build components and pages; `pnpm check` clean.
- [ ] **Step 2: Browser check:** fill a new category with å/ä/ö and an emoji, reload → text persists; 300-character limit enforced; keyboard-only fill (Tab/Enter/Esc) works; two tabs: typing in one while the other edits a different row keeps both (Review Focus 5). Screenshots `editor-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat(bank): category and final editors with autosave"`

---

### Task 7: Board editor

**Files:**

- Create: `src/lib/bank-ui/BoardEditorGrid.svelte`, `src/lib/bank-ui/CategoryPicker.svelte`, `src/lib/bank-ui/FinalPicker.svelte`, `src/routes/bank/brade/[id]/+page.svelte`
- Modify: `src/lib/strings.ts`

The board editor looks like the game board: a name field, then round 1 as columns of `CategoryColumn`. Editing a header or tile edits that bank category in place (a hint says "Ändringar gäller kategorin i alla bräden"). Each empty slot offers **Välj ur banken** (`CategoryPicker`: searchable list showing completeness and last played, categories already on the board disabled) and **Ny kategori här** (creates in the bank and places it). Each filled column has **Byt** and **Ta bort från brädet** (removes from the board only). Controls: number of columns 3–6 (removing a filled column asks first), **Fyll resten med kategorier jag inte spelat på länge** (`fillRest`), **Lägg till omgång 2** (same columns, values 200–1000; removable), final slot (pick or create). A status panel lists `boardIssues` in plain Swedish, each linking to the offending column/tile, and shows **Klart att spela** when startable; a note says round 2 and the final are saved for a coming version and games currently play round 1. **Starta spel med det här brädet** (loopback only) when startable.

- [ ] **Step 1:** Build; `pnpm check` clean.
- [ ] **Step 2: Browser check:** new board → fill rest picks never-played categories; delete a used category from the bank → board shows the gap (Review Focus 3); add round 2 and a final; start the game from the editor and play one clue on a phone; host page shows the board's categories. Screenshots `board-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat(bank): board editor"`

---

### Task 8: Start page board picker and settings page

**Files:**

- Modify: `src/routes/+page.svelte` (local branch), `src/lib/strings.ts`
- Create: `src/routes/installningar/+page.svelte`

Start page (local): keeps **Fortsätt** and the other-live-games list from plan 1; "Nytt spel" becomes a board list (most recently updated first): name, category count, status, **Starta** (disabled with the reason when not startable). Links **Banken**, **Nytt bräde**, **Inställningar**. With no startable board, a short explanation and a button to open the editor.

Settings page: buzz and answer windows as labelled number fields in seconds (bounds from Global Constraints, server-validated, inline Swedish errors) — applies to new games; **Exportera banken** downloads `festquiz-bank-<YYYY-MM-DD>.json` (Blob from `bank:export`); **Importera** opens a file picker (`.json`, ≤ 5 MB checked client-side too), shows the summary "N nya, N uppdaterade, N oförändrade, N hoppades över" or the Swedish rejection. Admin-gated like the bank.

- [ ] **Step 1:** Build; `pnpm check` clean.
- [ ] **Step 2: Browser check:** set buzz to 5 s → a new game's TV ring runs 5 s; export, delete a category, import → restored with summary; import a `live-games.json` → rejected, bank unchanged (Review Focus 2). Screenshots `start-*.png`, `settings-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat: board picker on start page and settings page"`

---

### Task 9: Playtest and docs

**Files:**

- Create: `tests/server/bank-scenario.test.ts`
- Modify: `README.md`

Scenario test over real sockets: fresh data dir → seeded bank → create a category and a board via `bank:*` → `host:create { boardId }` → two players join → play every clue to `finished` → every board category has `lastPlayedAt` set → restart the server on the same dir → bank, settings and the finished game state survive.

Packaged playtest with `pnpm build:sea` and a scratch `FESTQUIZ_DATA_DIR`: build a board from scratch in the editor (one new category, two from the bank, fill rest), start it, play a few clues on two phones and the TV, edit a category mid-game (live game unchanged), export, import into a second fresh data dir. Record a GIF (ffmpeg from puppeteer screenshots) to the scratchpad; do not commit it. README: how to make categories and boards, where the bank lives, export/import for sharing with friends, timer settings.

- [ ] **Step 1:** Scenario test, red then green.
- [ ] **Step 2:** Packaged playtest with a pass/fail checklist in the report.
- [ ] **Step 3:** README.
- [ ] **Step 4:** `pnpm lint && pnpm check && pnpm test` all green.
- [ ] **Step 5: Commit** — `git commit -m "docs: bank and editor in README; bank scenario test"`

# Festquiz 5: AI-förslag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ✨ button in the category and final editors asks Claude for suggestions that a human reviews before anything is saved; it shows only when an API key is saved in Inställningar.

**Architecture:** The server owns the key (in `settings.json` in the data dir, never sent to a browser) and calls the Claude API through the official SDK. Prompt building and response validation are pure functions. New admin socket events (`ai:*`) return suggestions, and the dispatcher learns to await async handlers. The editors show suggestions in a dialog; "Lägg in" goes through the existing `editCategory`/`editFinal` autosave, so the only write path stays the human one.

**Tech Stack:** SvelteKit 2 + Svelte 5 runes, socket.io 4, Node 26 native TS (erasable only, `.ts` imports), `@anthropic-ai/sdk` (new runtime dependency), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md`, §6 "AI-förslag", §4 "Behörighet för administrativa sidor", Mål 5.

## Global Constraints

- Spec §6: "knappen ✨ i kategorieditorn tar ett kategorinamn, och eventuellt en ton eller svårighet, och ger fem förslag med stigande svårighet. Man kan generera om en enskild fråga. Ingenting sparas förrän en människa har godkänt det. Funktionen syns bara om användaren har klistrat in en API-nyckel för Claude i inställningarna, och nyckeln sparas lokalt. Använd en aktuell Claude-modell."
- Spec §6: "Finalfråga: … Den kan också skapas med AI-förslag."
- Spec §4: settings (where the API key lives) are reachable only from localhost or a device with a valid host token. All `ai:*` events are admin-only (`admin(...)` wrapper).
- Model `claude-opus-5-5`, `output_config.effort: 'medium'`, structured output `{ type: 'json_schema', schema }`, beta `server-side-fallback-2026-07-01` with `fallbacks: 'default'`, `max_tokens: 16000`, non-streaming, on `client.beta.messages.create`.
- The SDK client always gets `apiKey` explicitly (never the env var). It honours `ANTHROPIC_BASE_URL`, which the packaged e2e uses to point at a local mock.
- The key never appears in a socket reply, a log line, the bank or its export. Replies carry at most `hint: '…' + last 4 chars`.
- Copy lives in `src/lib/strings.ts`, Swedish. Limits in `src/lib/bank/limits.ts`. Prettier: tabs, single quotes, width 100. Busy buttons use `aria-disabled` plus a guard.
- No new dependency other than `@anthropic-ai/sdk` (no zod; validate JSON by hand).
- Never add AI attribution to commits.

## Review Focus

1. No internet, wrong key or empty account at the party: a clear Swedish message in the dialog, the editor keeps working, the category is untouched. Pinned by Task 2 error-mapping tests and Task 5 error-state check.
2. Dialog closed or page left while Claude is still thinking: the late result is dropped, nothing is applied, nothing throws. Pinned by Task 5 `closing mid-request drops the result` check.
3. The key never reaches a browser or a log: `ai:status`/`ai:saveKey` replies hold only the hint; a player or TV socket gets `notAllowed`. Pinned by Task 3 `never echoes the key` test.
4. Someone edits the category while suggestions are open: "Lägg in valda" merges into the _current_ category from the bank, not the copy the dialog opened with. Pinned by Task 5 `applyClues` unit test.
5. Double-click on Föreslå or Nytt förslag: one request at a time per socket (server answers `aiBusy`), and the button is `aria-disabled` while busy. Pinned by Task 3 `second concurrent call is aiBusy` test.

---

### Task 1: Key storage and error codes

**Files:**

- Modify: `src/server/settings.ts`
- Modify: `src/lib/game/types.ts:162-191` (ErrorCode)
- Modify: `src/lib/strings.ts` (ERROR_TEXT)
- Modify: `src/lib/bank/limits.ts`
- Test: `tests/server/settings.test.ts`

**Interfaces:**

- Produces: `SettingsStore.getAiKey(): string | null`, `SettingsStore.saveAiKey(key: string | null): void` (throws on write failure), `isValidAiKey(key: unknown): key is string` exported from `src/server/settings.ts`, `aiHint(key: string): string` exported from the same file.
- Produces: ErrorCode members `'aiNoKey' | 'aiBadKey' | 'aiNoCredit' | 'aiBusy' | 'aiOffline' | 'aiRefused' | 'aiFailed'`.
- Produces in limits.ts: `AI_KEY_MAX = 300`, `AI_TONE_MAX = 80`, `AI_TOPIC_MAX = NAME_MAX`, `AI_CALL_TIMEOUT_MS = 90_000`, `AI_SERVER_TIMEOUT_MS = 75_000`.

- [ ] **Step 1: Write failing tests** in `tests/server/settings.test.ts`:
  - `stores and reloads the AI key`: `saveAiKey('sk-ant-abc123')`, new store on same dir → `getAiKey() === 'sk-ant-abc123'`.
  - `timer and sound saves keep the key`: save key, then `save({buzzMs:10000, answerMs:15000})` and `saveSound(DEFAULT_SOUND)`, reload → key still there.
  - `removing the key leaves it in neither file nor backup`: save key, `saveAiKey(null)`, then `readFileSync` of `settings.json` and `settings.json.bak` both not containing `'sk-ant-abc123'`.
  - `isValidAiKey`: true for `'sk-ant-api03-x'`; false for `''`, `'   '`, `'a b'`, `'x'.repeat(301)`, `42`.
  - `aiHint('sk-ant-abcd1234') === '…1234'`.
- [ ] **Step 2: Run** `pnpm vitest run tests/server/settings.test.ts` → FAIL (methods missing).
- [ ] **Step 3: Implement.** Key persisted as field `aiKey` in `settings.json` next to timers and `sound`; `#write` includes it when non-null. Load accepts it only if `isValidAiKey`. `saveAiKey(null)` writes twice so the `.bak` copy no longer holds the key. `isValidAiKey`: string, trimmed equals itself, length 1..`AI_KEY_MAX`, `/^\S+$/`. Add the seven ErrorCodes and their ERROR_TEXT:
  - `aiNoKey`: 'Det finns ingen API-nyckel. Lägg in en under Inställningar.'
  - `aiBadKey`: 'API-nyckeln fungerar inte. Kontrollera den under Inställningar.'
  - `aiNoCredit`: 'Kontot hos Anthropic saknar krediter.'
  - `aiBusy`: 'Claude är upptagen just nu. Vänta en stund och försök igen.'
  - `aiOffline`: 'Kunde inte nå Claude. Kontrollera internetanslutningen.'
  - `aiRefused`: 'Claude ville inte svara på det. Prova ett annat namn eller en annan ton.'
  - `aiFailed`: 'Förslagen blev inte bra den här gången. Försök igen.'
- [ ] **Step 4: Run** the test file → PASS; `pnpm check` → 0 errors.
- [ ] **Step 5: Commit** `feat(settings): store the Claude API key locally`.

### Task 2: Prompts, validation and the Claude client

**Files:**

- Create: `src/server/aiPrompt.ts`, `src/server/aiPrompt.test.ts`
- Create: `src/server/ai.ts`, `src/server/ai.test.ts`
- Modify: `package.json` (`pnpm add @anthropic-ai/sdk`)

Both test files are pure (injected `fetch`, no real server) and run in the `unit` Vitest project, which includes `src/**/*.test.ts`.

**Interfaces:**

- Consumes: `QUESTION_MAX`, `ANSWER_MAX`, `NAME_MAX`, `CLUES_PER_CATEGORY` from limits; `BankClue` from `src/lib/bank/types.ts`; `AI_SERVER_TIMEOUT_MS`.
- Produces (`src/server/aiPrompt.ts`):
  ```ts
  export type AiDifficulty = 'easy' | 'mixed' | 'hard';
  export interface CategoryReq {
  	name: string;
  	tone: string;
  	difficulty: AiDifficulty;
  }
  export interface ClueReq extends CategoryReq {
  	clues: BankClue[];
  	row: number;
  }
  export interface FinalReq {
  	topic: string;
  	tone: string;
  }
  export interface FinalSuggestion {
  	category: string;
  	question: string;
  	answer: string;
  }
  export interface Prompt {
  	system: string;
  	user: string;
  	schema: Record<string, unknown>;
  }
  export function categoryPrompt(r: CategoryReq): Prompt;
  export function cluePrompt(r: ClueReq): Prompt;
  export function finalPrompt(r: FinalReq): Prompt;
  export function parseClues(text: string, count: number): BankClue[] | null;
  export function parseFinal(text: string): FinalSuggestion | null;
  ```
- Produces (`src/server/ai.ts`):
  ```ts
  export const AI_MODEL = 'claude-opus-5-5';
  export type AiResult<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };
  export interface Ai {
  	checkKey(key: string): Promise<AiResult<true>>;
  	suggestCategory(r: CategoryReq): Promise<AiResult<BankClue[]>>;
  	suggestClue(r: ClueReq): Promise<AiResult<BankClue>>;
  	suggestFinal(r: FinalReq): Promise<AiResult<FinalSuggestion>>;
  }
  export function createAi(opts: {
  	getKey: () => string | null;
  	fetch?: typeof fetch;
  	maxRetries?: number;
  }): Ai;
  ```

Exact system prompt (shared by category and clue; Swedish, the output language):

```
Du skriver frågor till Festquiz, ett frågespel i Jeopardy-stil som spelas på fester i Sverige. En kategori har fem frågor med stigande svårighet, värda 100, 200, 300, 400 och 500 poäng.
- Skriv på svenska.
- Frågan läses upp högt och är en kort fråga eller ledtråd, högst 200 tecken. Svaret är kort, helst ett till fyra ord och högst 60 tecken.
- Varje fråga har ett enda entydigt svar som går att kontrollera. Hitta aldrig på fakta; välj hellre något du är säker på.
- Svaret får inte stå i frågan.
- 100 poäng ska nästan alla klara. 500 poäng ska bara de som kan ämnet klara.
- Frågorna i en kategori handlar om olika saker inom ämnet.
```

Difficulty line appended to the system prompt: `easy` → `Hela kategorin ska vara lättare än vanligt, så att barn och de som inte kan ämnet hänger med.`; `hard` → `Hela kategorin ska vara svårare än vanligt, för en kunnig publik.`; `mixed` → nothing.

User messages: category → `Kategori: {name}` plus `\nÖnskemål: {tone}` when tone is non-empty; clue → the same, then `\n\nKategorins frågor just nu:\n{n}. ({value} poäng) {question} – {answer}` for each row with text, then `\n\nSkriv en ny fråga för {value} poäng (nivå {row+1} av 5) som ersätter fråga {row+1}. Den ska inte likna de andra.` (values from `ROUND1_VALUES`). Final system prompt:

```
Du skriver finalfrågan till Festquiz, ett frågespel i Jeopardy-stil som spelas på fester i Sverige. Spelarna ser först bara kategorinamnet och satsar poäng, sedan visas frågan.
- Skriv på svenska.
- Kategorinamnet är kort, högst 40 tecken, och väcker nyfikenhet utan att avslöja svaret.
- Frågan är svårare än en vanlig fråga men går att lista ut, högst 200 tecken. Svaret är kort, högst 60 tecken.
- Frågan har ett enda entydigt svar som går att kontrollera. Hitta aldrig på fakta.
- Svaret får inte stå i frågan.
```

Final user message: `Ämne: {topic}` when non-empty, else `Välj ett ämne som passar en blandad festpublik.`; plus `\nÖnskemål: {tone}` when tone is non-empty.

Schemas (all objects `additionalProperties: false`, every property required): category → `{ clues: [{ question: string, answer: string }] }`; clue → `{ question, answer }`; final → `{ category, question, answer }`.

- [ ] **Step 1: Write failing tests** in `aiPrompt.test.ts`:
  - `category prompt names the category and tone`: `categoryPrompt({name:'Rymden', tone:'för barn', difficulty:'mixed'}).user` equals `'Kategori: Rymden\nÖnskemål: för barn'`; with `tone: ''` equals `'Kategori: Rymden'`.
  - `difficulty adds a line only when not mixed`: `easy` system contains `'lättare än vanligt'`, `hard` contains `'svårare än vanligt'`, `mixed` contains neither.
  - `clue prompt lists the other clues and the row`: row 2 with two filled clues → user contains `'(100 poäng)'` lines for filled rows and ends with `'(nivå 3 av 5) som ersätter fråga 3. Den ska inte likna de andra.'`; empty rows are skipped.
  - `final prompt without topic lets Claude choose`: user equals `'Välj ett ämne som passar en blandad festpublik.'`.
  - `parseClues accepts five trimmed clues`: JSON with 5 items padded with spaces → trimmed `BankClue[]` of length 5.
  - `parseClues rejects` (returns null): non-JSON, 4 items, an empty answer, a question longer than `QUESTION_MAX`, an answer longer than `ANSWER_MAX`, a non-string field.
  - `parseFinal accepts and rejects`: valid → trimmed object; category longer than `NAME_MAX` → null; missing field → null.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `aiPrompt.ts`.**
- [ ] **Step 4: Write failing tests** in `ai.test.ts` with an injected `fetch` that records the request and returns a canned `Response` (use `maxRetries: 0`):
  - `sends the pinned request`: body has `model: 'claude-opus-5-5'`, `max_tokens: 16000`, `fallbacks: 'default'`, `output_config.effort: 'medium'`, `output_config.format.type: 'json_schema'`; header `anthropic-beta` contains `server-side-fallback-2026-07-01`; header `x-api-key` equals the stored key.
  - `returns parsed clues`: message JSON with `stop_reason: 'end_turn'` and one text block holding valid clue JSON → `{ ok: true, value }` of length 5.
  - `maps failures`: `stop_reason: 'refusal'` → `aiRefused`; `stop_reason: 'max_tokens'` → `aiFailed`; invalid JSON text → `aiFailed`; HTTP 401 and 403 → `aiBadKey`; 402 → `aiNoCredit`; 429 and 529 → `aiBusy`; fetch rejecting with `TypeError` → `aiOffline`; 500 → `aiFailed`.
  - `no key → aiNoKey without a request`: `getKey` returns null → `aiNoKey`, fetch never called.
  - `checkKey calls the models endpoint with the given key`: request URL ends in `/v1/models/claude-opus-5-5`, `x-api-key` is the argument (not the stored key); 200 → ok; 401 → `aiBadKey`.
  - `never logs the key`: spy on `console.error`/`console.warn` during a 401 and a 500 → no call argument contains the key.
- [ ] **Step 5: Implement `ai.ts`.** One `new Anthropic({ apiKey, maxRetries: opts.maxRetries ?? 1, timeout: AI_SERVER_TIMEOUT_MS, fetch: opts.fetch })` per call (the key may change). Read `stop_reason` before content; join `text` blocks; parse with `parseClues`/`parseFinal`. Map errors with `instanceof` on the SDK classes (`AuthenticationError`, `PermissionDeniedError`, `RateLimitError`, `APIConnectionError`, `APIError` with `status` 402/529), most specific first; anything else → `aiFailed`. Log only `err.status` and the error class name.
- [ ] **Step 6: Run** both files → PASS. Run `pnpm build:server` → bundle builds.
- [ ] **Step 7: Commit** `feat(ai): prompts and Claude client for suggestions`.

### Task 3: Socket events

**Files:**

- Modify: `src/server/sockets.ts`
- Modify: `src/server/main.ts` (create `createAi({ getKey: () => settings.getAiKey() })` and pass `ai`)
- Test: `tests/server/ai-sockets.test.ts`

**Interfaces:**

- Consumes: Task 1 `SettingsStore` key methods, `isValidAiKey`, `aiHint`; Task 2 `Ai`, request types.
- Produces: `SocketOptions.ai?: Ai` (absent → every generate event fails `aiNoKey`). Admin events and replies:

  - `ai:status` → `{ ok, enabled: boolean, hint: string | null }`
  - `ai:saveKey` `{ key }` → validates (`invalidSettings`), `ai.checkKey(key)`, saves (`saveFailed` on throw) → `{ ok, enabled: true, hint }`
  - `ai:removeKey` → `{ ok, enabled: false, hint: null }`
  - `ai:category` `{ name, tone, difficulty }` → `{ ok, clues: BankClue[] }`
  - `ai:clue` `{ name, tone, difficulty, clues, row }` → `{ ok, clue: BankClue }`
  - `ai:final` `{ topic, tone }` → `{ ok, final: FinalSuggestion }`
    Payload rules (`invalidItem` otherwise): `name` trimmed 1..`NAME_MAX`; `topic` 0..`AI_TOPIC_MAX`; `tone` 0..`AI_TONE_MAX` (missing → `''`); `difficulty` one of the three (missing → `'mixed'`); `row` integer 0..4; `clues` array of exactly 5 `{question, answer}` strings within the bank limits.

- [ ] **Step 1: Write failing tests** with a fake `Ai` (records calls, returns preset results, optionally a deferred promise):
  - `ai events are admin-only`: a non-local player socket gets `notAllowed` for all six events.
  - `status and saveKey never echo the key`: after `ai:saveKey {key:'sk-ant-secret9999'}`, `JSON.stringify` of both replies has no `'sk-ant-secret9999'`; `hint === '…9999'`.
  - `saveKey rejects a key the API refuses`: fake `checkKey` → `aiBadKey` → reply `aiBadKey`, `ai:status` still `enabled: false`.
  - `category returns clues and validates input`: valid payload → `clues` length 5 and fake got `{name, tone:'', difficulty:'mixed'}`; empty name, tone of 81 chars, unknown difficulty, row 5 → `invalidItem`.
  - `second concurrent call is aiBusy`: first `ai:category` pending (deferred), second from the same socket → `aiBusy`; after the first resolves a new call works.
  - `no key → aiNoKey`: store without key → `ai:final` → `aiNoKey`, fake not called.
  - `sync handlers still ack synchronously`: an existing event (e.g. `settings:get`) still answers (regression guard for the dispatcher change).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `type Handler = (socket, payload) => Reply | Promise<Reply>`; the dispatcher acks immediately for a plain `Reply` and with `.then` for a promise, with the same try/catch (a rejection → `fail('aiFailed')`, logged). In-flight guard: a `WeakSet<Socket>` of sockets with an AI call running; cleared in `finally`. The generate handlers check `opts.settings.getAiKey()` first (`aiNoKey`). Also stop answering AI results on a socket that disconnected (ack is a no-op then; nothing else to do).
- [ ] **Step 4: Run** the new file and the whole `server` project → PASS.
- [ ] **Step 5: Commit** `feat(server): admin events for AI suggestions`.

### Task 4: Key in Inställningar, longer call timeout

**Files:**

- Modify: `src/lib/client/session.svelte.ts` (`call(event, payload?, opts?: { timeoutMs?: number })`)
- Modify: `src/lib/client/session.test.ts`
- Modify: `src/routes/installningar/+page.svelte`
- Modify: `src/lib/strings.ts` (`settings.ai*`)

**Interfaces:**

- Produces: `session.call<T>(event: string, payload?: unknown, opts?: { timeoutMs?: number })`; default stays `CALL_TIMEOUT_MS`.

- [ ] **Step 1: Write failing test** `call honours a per-call timeout`: with fake timers, a call with `{ timeoutMs: 90000 }` is still pending at 8 001 ms and rejects `'timeout'` at 90 001 ms.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, run → PASS.
- [ ] **Step 4: Add the section** "AI-förslag" between Tider and Säkerhetskopia. Loads `ai:status` together with the timers. Copy:
  - title `AI-förslag`; lede `Med en egen API-nyckel från Anthropic kan Claude föreslå frågor i kategori- och finaleditorn. Varje förslag dras från ditt konto där, oftast under en krona. Kategorinamnet och frågorna skickas till Anthropic när du ber om förslag.`
  - link `Skapa en nyckel hos Anthropic` → `https://platform.claude.com/settings/keys` (`target="_blank" rel="noopener noreferrer"`, with sr-only `(öppnas i en ny flik)`).
  - without key: label `API-nyckel`, `<input type="password" autocomplete="off" spellcheck="false">`, button `Spara nyckel` (busy: `Kontrollerar…`, `aria-disabled` + guard); success status `Nyckeln fungerar och är sparad.`
  - with key: text `Nyckel sparad ({hint}).` and secondary button `Ta bort nyckel` (busy `Tar bort…`).
  - errors from `errorText` in a `role="alert"` paragraph; the input keeps its value on error and is cleared on success. `ai:saveKey` uses `{ timeoutMs: AI_CALL_TIMEOUT_MS }`.
- [ ] **Step 5: Verify** `pnpm check`, `pnpm lint`, then in the dev server: with a fake key the page shows `aiBadKey` text (expected offline/401 path); `ai:status` reply in the network panel holds no key.
- [ ] **Step 6: Commit** `feat(settings): AI key section and per-call timeout`.

### Task 5: Suggestions in the category editor

**Files:**

- Create: `src/lib/bank-ui/aiApply.ts`, `src/lib/bank-ui/aiApply.test.ts`
- Create: `src/lib/bank-ui/AiCategoryDialog.svelte`
- Create: `src/lib/client/aiStatus.ts` (`loadAiEnabled(session): Promise<boolean>`; false on any error)
- Modify: `src/routes/bank/kategori/[id]/+page.svelte`
- Modify: `src/lib/strings.ts` (`bank.ai.*`)

**Interfaces:**

- Consumes: `ai:status`, `ai:category`, `ai:clue` (Task 3); `session.call` with `timeoutMs` (Task 4); `Dialog` from `src/lib/host/Dialog.svelte`; `client.editCategory`.
- Produces:

  ```ts
  export interface Suggestion {
  	clue: BankClue;
  	use: boolean;
  }
  /** Merges the picked rows into the category as it is now; sets the name if it is empty. */
  export function applyClues(
  	current: BankCategory,
  	name: string,
  	picks: Suggestion[]
  ): BankCategory;
  export function initialPicks(current: BankCategory, clues: BankClue[]): Suggestion[];
  ```

- [ ] **Step 1: Write failing tests** in `aiApply.test.ts`:
  - `applyClues uses only picked rows`: picks with `use` true on rows 0 and 3 → rows 0 and 3 replaced, rows 1, 2, 4 unchanged.
  - `applyClues merges into the current category`: `current` has a row-1 edit made after the dialog opened → that edit survives when row 1 is not picked.
  - `applyClues fills an empty name only`: empty name → becomes the dialog's name (trimmed); a non-empty name is kept.
  - `initialPicks pre-ticks empty rows`: rows with both fields empty → `use: true`; rows with text → `use: false`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `aiApply.ts`, run → PASS.
- [ ] **Step 4: Build the dialog and button.** Button `✨ Föreslå frågor` under the MissingBanner, rendered only when `loadAiEnabled` resolved true (checked once access is granted). Dialog title `Förslag från Claude`. Form: `Kategori` (prefilled with `category.name`, required, `maxlength=NAME_MAX`), `Önskemål (valfritt)` (`maxlength=AI_TONE_MAX`, placeholder `t.ex. för barn, eller 90-talet`), radio group legend `Svårighet`: `Lätt`, `Blandad` (default), `Svår`. Button `Föreslå` → status `Claude tänker… Det brukar ta 10–30 sekunder.` in a `role="status"` region. Result: one row per value with question, answer, a checkbox `Använd` (label includes the value), the note `Ersätter det du skrivit` on rows with existing text, and a button `Nytt förslag` (busy per row: `Tänker…`). Footer: `Lägg in valda` (applies via `client.editCategory(applyClues(liveCategory, name, picks))`, closes, status on page `Förslagen är inlagda.`) and `Avbryt`. Errors: `errorText(code)` in `role="alert"`, the form stays filled.
- [ ] **Step 5: Late results.** Each request carries a token; closing the dialog or leaving the page bumps it, and a reply with an old token is ignored. Check in the dev server with the network throttled: close mid-request → no change to the category, no console error.
- [ ] **Step 6: Verify** `pnpm check`, `pnpm lint`, `pnpm test`; keyboard pass on the dialog (Tab order, Esc closes, focus returns to the ✨ button).
- [ ] **Step 7: Commit** `feat(bank): AI suggestions in the category editor`.

### Task 6: Suggestions in the final editor, README, packaged check

**Files:**

- Create: `src/lib/bank-ui/AiFinalDialog.svelte`
- Modify: `src/routes/bank/final/[id]/+page.svelte`
- Modify: `src/lib/strings.ts`, `README.md`

**Interfaces:**

- Consumes: `ai:final`, `loadAiEnabled`, `client.editFinal`.

- [ ] **Step 1: Build.** Button `✨ Föreslå en finalfråga` (only when enabled). Dialog `Förslag från Claude`: `Ämne (valfritt)` prefilled from `final.category`, `Önskemål (valfritt)`, button `Föreslå`. Result card: category, question, answer; buttons `Nytt förslag`, `Använd` (writes all three fields through `client.editFinal({ ...liveFinal, ...suggestion })`; if the final already has text, the button label is `Ersätt med förslaget`), `Avbryt`. Same late-result token and error handling as Task 5.
- [ ] **Step 2: README** section `AI-förslag (valfritt)`: what it does, where to get a key, that it costs a little per suggestion, what is sent to Anthropic, that nothing is saved until you press Lägg in/Använd, and that it needs internet.
- [ ] **Step 3: Packaged check.** `pnpm build:sea`; run the binary with a scratch `FESTQUIZ_DATA_DIR` and `ANTHROPIC_BASE_URL` pointing to a local mock HTTP server (scratchpad script) that answers `/v1/models/claude-opus-5-5` with 200 and `/v1/messages` with canned clue/final JSON. Drive with puppeteer: save a key in Inställningar, open a category, ✨ → Föreslå → untick one row → Lägg in → the bank holds exactly the ticked rows; Nytt förslag on one row; final ✨ → Använd; mock returning 401 shows the `aiBadKey` text; stop the mock → `aiOffline` text; `settings.json` holds the key, no socket frame does. Stop only the processes you started, by PID.
- [ ] **Step 4: Verify** `pnpm lint`, `pnpm check`, `pnpm test` all clean.
- [ ] **Step 5: Commit** `feat(bank): AI suggestions for the final, README`.

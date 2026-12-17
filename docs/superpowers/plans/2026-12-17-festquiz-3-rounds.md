# Festquiz Plan 3: Control, Two Rounds, Wager Tiles and the Final — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play a whole show: control of who picks next, an optional second round with doubled values, hidden wager tiles ("Insats!") and a final with secret wagers and written answers. The host chooses one or two rounds and whether to include the final.

**Architecture:** The pure state machine (`src/lib/game/machine.ts`) grows new phases and actions; randomness is injected (never `Math.random` inside `reduce`), and every timer goes through one `nextDeadline(state)` helper that the registry schedules. Role views stay the only thing sent to clients, so new hidden data (wager tile positions, wagers, final answers) is host-only until the machine reveals it. The bank side turns a saved board's round 2 and final into the game board. Host, TV and player pages render the new phases.

**Tech Stack:** unchanged (SvelteKit 2 + Svelte 5 runes, adapter-static SPA, socket.io 4, Node 26 type stripping, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md` (Swedish). Read §1 (phase diagram, Kontroll, Omgångar, Insatsruta, Final), §2 (views; answers and wagers only to the host), §5 (host keys), §7 (player forms), §8 (TV) before starting. Plans 1–2 (`docs/superpowers/plans/2026-12-16-festquiz-1-core.md`, `…-2-bank.md`) describe the existing code.

**Out of scope:** sound and the "Tryck för att slå på ljud" prompt (plan 4 — leave clean hooks: TV components get the phase/version they would play on); AI (plan 5); CI/packaging/security (plan 6).

## Global Constraints

- Everything in plans 1–2's Global Constraints still holds (erasable-only TS with `.ts` imports, no top-level await in server code, prettier, Swedish copy only in `src/lib/strings.ts`, offline, WCAG 2.2 AA with targets ≥ 44×44 px and `prefers-reduced-motion`, no AI attribution in commits, `frontend-design` + `building-accessible-ui` skills for UI tasks, scratch `FESTQUIZ_DATA_DIR` for any run, never `~/Documents`).
- Values: round 1 `100, 200, 300, 400, 500`; round 2 `200, 400, 600, 800, 1000` (`ROUND1_VALUES`/`ROUND2_VALUES`).
- Own naming, not the TV show's: the tile is an **insatsruta** and the TV shows **"Insats!"**; the final is **Final**. No "What is …?" phrasing anywhere.
- Wager tiles: placed when the game is created — 1 in round 1, 2 in round 2; never in row 0 (the cheapest row); never two in the same category of a round. Only the host view knows where they are.
- Wager bounds: min **5**, max = max(player's score, highest value of the current round). The host may enter the wager on the player's behalf. `wagerAnswering` has no time limit and no buzzing.
- Final: eligible players are those with score **> 0** when wagering opens; each wagers 0…own score in secret. Answer window **30 000 ms** (`FINAL_ANSWER_MS`), server-locked at the deadline; a player without an answer has an empty one. Answers are at most 120 characters (trimmed, same as clue answers). Reveal goes from lowest to highest score (ties: join order).
- Control: the player who last answered correctly picks next. Unchanged after a clue nobody got and after a wrong wager answer. At the start of each round the lowest score has control (ties broken by an injected random number). The host can move control.
- Hidden data: wager tile positions, a player's wager before `wagerAnswering`, final wagers and final answers go only to the host view until the machine reveals them; the final question reaches TV and players only from `finalAnswering`; the final answer text reaches the TV only when a reveal step is judged. A player always sees their own wager/answer.
- Randomness is injected: `createGame(..., random)` and server-filled `rand` on actions; `reduce` stays pure and deterministic.
- Persisted games from plans 1–2 (old `GameState` shape in `live-games.json`) must load and continue as a one-round game without wager tiles or final.

## Review Focus

1. **A player reloads or their phone sleeps mid-wager or mid-final** → on resume the phone shows the same form with the server-held wager/answer draft and correct bounds and countdown; nothing is lost. Test: Tasks 4 and 5.
2. **A player disconnects or is removed during the final** → wagering can be advanced with "Vidare ändå" (missing = 0), the answer deadline still fires, and the reveal skips removed players without getting stuck. Test: Task 3.
3. **A `live-games.json` written by plan 2 is loaded after the upgrade** → the game continues as one round, no crash, no wager tiles. Test: Task 1 (pure migrate) and Task 5 (restore path).
4. **Negative or zero scores** → a wager tile for a player at −300 in round 1 allows 5…500; final excludes players at ≤ 0; if nobody is eligible the game goes from the final category straight to finished. Test: Tasks 2 and 3.
5. **Undo across the new transitions** → undoing a wager judgement restores score, phase and control; undoing the last `backToBoard` of a round returns to that round's board (not the next round's). Test: Tasks 1–3.

---

## File Structure

```
src/lib/game/types.ts        GameBoard, FinalClue, PlayOptions, new Phase kinds, Actions, ErrorCodes
src/lib/game/constants.ts    WAGER_MIN, FINAL_ANSWER_MS, FINAL_ANSWER_MAX
src/lib/game/machine.ts      rounds/control/wager/final rules, nextDeadline, placeWagerCells
src/lib/game/migrate.ts      migrateState: old persisted shape → current GameState
src/lib/game/view.ts         host/tv/player views for the new state
src/lib/bank/ops.ts          startOptions, toGameBoard → GameBoard, markPlayed(+finals)
src/server/registry.ts       schedule via nextDeadline; create(GameBoard, …)
src/server/sockets.ts        new host actions, player:wager/finalWager/finalAnswer, source ids, markPlayed
src/server/main.ts           restore through migrateState
src/lib/host/*, src/routes/host/+page.svelte        lobby options, control, wager/final panels, keys
src/lib/tv/*                  control line, Insats!, round transition, final screens
src/routes/[code=gamecode]/+page.svelte, src/lib/player/*   control, wager and final forms
```

---

### Task 1: Game model for rounds, final and control

**Files:**

- Modify: `src/lib/game/types.ts`, `src/lib/game/constants.ts`, `src/lib/game/machine.ts`, `src/lib/game/sampleBoard.ts`, every caller of `state.board` (`view.ts`, `src/server/*`, tests)
- Create: `src/lib/game/migrate.ts`
- Test: `src/lib/game/machine.rounds.test.ts`, `src/lib/game/migrate.test.ts`, existing machine tests updated

**Interfaces:**

- Produces:

```ts
export interface FinalClue {
	category: string;
	question: string;
	answer: string;
}
export interface GameBoard {
	rounds: Board[];
	final: FinalClue | null;
} // rounds.length 1 | 2
export interface PlayOptions {
	rounds: 1 | 2;
	final: boolean;
}
// GameState: `board` is replaced by
//   rounds: Board[]; final: FinalClue | null; round: number /* 0-based index into rounds */;
//   options: PlayOptions; controlId: PlayerId | null; wagerCells: CellRef[][] /* per round */;
//   finalWagers: Record<PlayerId, number>; finalAnswers: Record<PlayerId, string>; finalOrder: PlayerId[]
// `played` is the current round's grid.
export function createGame(
	code: string,
	board: GameBoard,
	settings?: Partial<Settings>,
	random?: () => number
): GameState;
export function currentBoard(s: GameState): Board;
export function availableOptions(s: GameState): { rounds2: boolean; final: boolean };
export function migrateState(raw: unknown): GameState | null; // in migrate.ts; null when unusable
// Phase additions (this task): { kind: 'intermission'; nextRound: number }
// Action changes: start gains options?: PlayOptions and rand?: number;
//   new: { type: 'setControl'; playerId }, { type: 'endRound' }, { type: 'nextRound'; rand?: number }
// ErrorCode additions: 'optionUnavailable'
```

Rules: `start` validates options against `availableOptions` (`optionUnavailable`); absent options = `{ rounds: rounds2 ? 2 : 1, final: !!final }`; it sets `controlId` to the lowest score (all 0 at start → index `Math.floor(rand * n)` among the tied, `rand` default 0). `backToBoard` after the last clue of a round → `intermission { nextRound }` if another round is chosen, else `finalCategory` (Task 3 — in this task: `finished`) when the final is chosen, else `finished`. `endRound` (only from `board`) does the same transition early. `nextRound` (only from `intermission`) → `board` of the next round with a fresh `played` grid, cleared `lockedOut`, control to the lowest score. A correct `judge` gives control to that player. `setControl` works in any phase except lobby/finished for a present player. Undo entries snapshot `players, phase, lockedOut, played, controlId, round, finalWagers, finalAnswers, finalOrder`; `setControl`, `endRound`, `nextRound`, `backToBoard`, `judge`, `adjustScore` push undo; R15 (restore scores of current players only) still holds. `migrateState` maps the old `{ board }` shape (and its undo entries) to `rounds: [board]`, `round: 0`, `final: null`, `options: { rounds: 1, final: false }`, `controlId: null`, `wagerCells: [[]]`, empty final maps; current-shape input passes through; anything else → null.

- [ ] **Step 1: Failing tests**

```ts
test('start without options picks two rounds and final when the board has them', ...)
test('start with an unavailable option → optionUnavailable', ...)
test('start gives control to a random lowest-score player via rand', ...) // rand 0.99 with 3 tied → third
test('correct judge moves control; wrong judge and timeout keep it', ...)
test('last clue of round 1 → intermission when two rounds chosen; → finished for one round', ...)
test('endRound only from board; nextRound resets played and gives control to lowest score', ...)
test('undo of the last backToBoard returns to the same round board', ...) // Review Focus 5
test('setControl rejects unknown players', ...)
test('migrateState: plan-2 save becomes a one-round game; garbage → null', ...) // Review Focus 3
```

- [ ] **Step 2:** Run, expect failure. - [ ] **Step 3:** Implement; update existing tests and callers to `rounds`/`currentBoard` without changing their meaning. - [ ] **Step 4:** `pnpm test` and `pnpm check` green.
- [ ] **Step 5: Commit** — `git commit -m "feat(game): rounds, control and migration of saved games"`

---

### Task 2: Wager tiles

**Files:** Modify `src/lib/game/types.ts`, `constants.ts`, `machine.ts`. Test: `src/lib/game/machine.wager.test.ts`.

**Interfaces:**

- Produces:

```ts
export function placeWagerCells(board: GameBoard, random: () => number): CellRef[][]; // used by createGame
export function wagerBounds(s: GameState, playerId: PlayerId): { min: number; max: number };
// Phases: { kind: 'wager'; cell: CellRef; playerId: PlayerId }
//         { kind: 'wagerAnswering'; cell: CellRef; playerId: PlayerId; wager: number }
//         revealed gains wager?: number (set when it came from a wager tile)
// Action: { type: 'wager'; playerId: PlayerId; amount: number }
// ErrorCodes: 'invalidWager', 'notYourTurn'
```

Rules: `select` on a wager cell → `wager` for `controlId` (if control is null or that player is gone: the lowest-score present player). `wager` accepted only for the phase's player (`notYourTurn`), integer within `wagerBounds` (`invalidWager`) → `wagerAnswering`. `judge` in `wagerAnswering` adds/subtracts the wager → `revealed { correctPlayerId | null, wager }`; control moves only on correct. `reveal` allowed in `wager`/`wagerAnswering` (no score change). `buzz` in these phases → `wrongPhase`. Removing the wager player → `revealed` with nobody correct. Undo of a wager judgement restores score, phase (`wagerAnswering` with the same wager) and control.

- [ ] **Step 1: Failing tests**

```ts
test('placeWagerCells: 1 in round 1, 2 in round 2, never row 0, distinct categories, deterministic for a seeded random', ...)
test('select on a wager cell → wager for the player with control', ...)
test('wager bounds: score -300 in round 1 → 5..500; score 1200 in round 2 → 5..1200', ...) // Review Focus 4
test('wager from another player → notYourTurn; 4 or 501 → invalidWager', ...)
test('correct wager adds and takes control; wrong subtracts and keeps control', ...)
test('buzz during wager phases → wrongPhase', ...)
test('removing the wager player reveals the clue', ...)
test('undo after a wager judgement restores score, phase and control', ...) // Review Focus 5
```

- [ ] **Step 2–4:** red → implement → green (`pnpm test`).
- [ ] **Step 5: Commit** — `git commit -m "feat(game): wager tiles"`

---

### Task 3: The final and server-owned deadlines

**Files:** Modify `src/lib/game/types.ts`, `constants.ts`, `machine.ts`. Test: `src/lib/game/machine.final.test.ts`.

**Interfaces:**

- Produces:

```ts
export function nextDeadline(s: GameState): number | null; // open.deadline, finalAnswering.deadline, else null
export function finalEligible(s: GameState): PlayerId[]; // score > 0, join order
// Phases: { kind: 'finalCategory' } | { kind: 'finalWagering' }
//         { kind: 'finalAnswering'; deadline: number }
//         { kind: 'finalReveal'; index: number; judged: boolean; correct: boolean | null }
// Actions: { type: 'finalNext' } (host), { type: 'finalWager'; playerId; amount },
//          { type: 'finalAnswer'; playerId; text }
// judge in finalReveal judges finalOrder[index]; expect works as before
// ErrorCode: 'notEligible'
```

Rules: the round transition from Task 1 now enters `finalCategory` when the final is chosen. `finalNext`: `finalCategory` → `finalWagering` (or `finished` when `finalEligible` is empty); `finalWagering` → `finalAnswering { deadline: now + FINAL_ANSWER_MS }` (missing wagers count as 0; allowed any time — the UI calls it "Vidare ändå" until everyone has wagered); in `finalReveal` with `judged` → next index, or `finished` after the last. `finalWager`: only in `finalWagering`, only eligible players (`notEligible`), integer 0…score (`invalidWager`), may be changed until the phase ends. `finalAnswer`: only in `finalAnswering` before the deadline (`tooLate` after), eligible only, trimmed, cut to `FINAL_ANSWER_MAX` (120), replaces the previous draft. `tick` at the deadline → `finalReveal { index: 0, judged: false, correct: null }` with `finalOrder` = eligible players still present sorted by score ascending, ties by join order. `judge` applies ± that player's wager (0 if none) and sets `judged`/`correct`. `remove` during the final drops the player from wagers/answers/order (adjusting `index`; if the order empties → `finished`). `end` still finishes from anywhere. Undo covers final judgements.

- [ ] **Step 1: Failing tests**

```ts
test('final: category → wagering → answering → reveal → finished', ...)
test('nobody above 0 → finalNext from category goes to finished', ...) // Review Focus 4
test('final wager bounds 0..score; ineligible player → notEligible; change allowed until phase ends', ...)
test('finalNext during wagering counts missing wagers as 0', ...) // Review Focus 2
test('answers replace drafts, are trimmed and cut to 120, rejected after the deadline', ...)
test('tick at the deadline locks answers and orders reveal lowest score first', ...)
test('judge in reveal applies the wager; finalNext advances; removed player is skipped', ...) // Review Focus 2
test('nextDeadline covers open and finalAnswering only', ...)
test('undo of a final judgement restores the score and judged flag', ...)
```

- [ ] **Step 2–4:** red → implement → green.
- [ ] **Step 5: Commit** — `git commit -m "feat(game): final with secret wagers and answers"`

---

### Task 4: Views for rounds, control, wagers and the final

**Files:** Modify `src/lib/game/view.ts`. Test: `src/lib/game/view.test.ts`, new `src/lib/game/view.leak.test.ts`.

**Interfaces:**

- Produces (additions; existing fields keep their meaning, `board` = current round):

```ts
// common to all views
round: number; roundCount: number; controlId: PlayerId | null
wager: { playerId: PlayerId; amount: number | null } | null // amount null for TV/others until wagerAnswering
final: {
  category: string;
  question: string | null;          // from finalAnswering on (host: always)
  wageredIds: PlayerId[];           // who has wagered (no amounts)
  answeredIds: PlayerId[];          // who has an answer draft (no text)
  reveal: { playerId: PlayerId; answer: string | null; correct: boolean | null; wager: number | null } | null;
  answer: string | null;            // correct final answer: host always, TV once any reveal step is judged
} | null                            // null until the game reaches finalCategory (host: always when a final exists)
// host only
wagerCells: CellRef[];              // current round
finalWagers: Record<PlayerId, number>; finalAnswers: Record<PlayerId, string>; finalOrder: PlayerId[]
options: PlayOptions; available: { rounds2: boolean; final: boolean }
// player only
hasControl: boolean
prompt: null
  | { kind: 'wager'; min: number; max: number }
  | { kind: 'finalWager'; min: 0; max: number; current: number | null }
  | { kind: 'finalAnswer'; deadline: number; current: string }
```

TV `clue` shows the question in `wagerAnswering` (not in `wager`) and the answer in `revealed`. In `finalReveal` the reveal's `answer` (the player's written answer) is visible to TV and players at the step, `wager` only once `judged`. A player view's `prompt` is computed from the phase and that player's server-held draft, so a reconnecting phone gets its form back (Review Focus 1).

- [ ] **Step 1: Failing tests**

```ts
test('tv and player views never contain wagerCells, finalWagers, finalAnswers or answers before reveal', ...) // walk a scripted game through every phase and JSON-scan each tv/player view
test('final question hidden from tv and players before finalAnswering', ...)
test('tv sees a reveal answer at its step and the wager only after judging', ...)
test('player prompt carries bounds and own draft; reconnect view equals pre-disconnect view', ...) // Review Focus 1
test('hasControl and controlId follow the machine', ...)
```

- [ ] **Step 2–4:** red → implement → green.
- [ ] **Step 5: Commit** — `git commit -m "feat(game): views for rounds, wagers and the final"`

---

### Task 5: Server: timers, events, boards with round 2 and final

**Files:** Modify `src/server/registry.ts`, `src/server/sockets.ts`, `src/server/main.ts`, `src/lib/bank/ops.ts`, `src/lib/strings.ts` (Swedish `errorText` for new codes), `src/routes/bank/brade/[id]/+page.svelte` + strings (drop the "sparas till en kommande version" note). Test: `tests/server/rounds-sockets.test.ts`, `src/lib/bank/ops.test.ts`, `tests/server/launch.test.ts` or a restore test.

**Interfaces:**

- Consumes: Tasks 1–4.
- Produces:

```ts
export function startOptions(bank: Bank, board: SavedBoard): { rounds2: boolean; final: boolean };
//   rounds2: round2 present and no boardIssues in round 2 and no category shared with round 1
//   final: finalId set and the final is playable
export function toGameBoard(bank: Bank, board: SavedBoard): GameBoard; // round 2 / final only when available
export function markPlayed(
	bank: Bank,
	ids: { categories?: string[]; finals?: string[] },
	now: number
): Bank;
// GameSource gains round2Ids?: string[]; finalId?: string
```

Socket events: `host:action` accepts the new host actions (`setControl {playerId}`, `endRound`, `nextRound`, `finalNext`, `start {options?}`, and `wager {amount}` meaning "on behalf of the phase's player"); the server fills `rand` with `Math.random()` for `start`/`nextRound` and never trusts a client `rand`. New player events with acks: `player:wager {amount}`, `player:finalWager {amount}`, `player:finalAnswer {text}` (string ≤ 500 chars accepted, the machine trims/cuts). The registry schedules every deadline through `nextDeadline` (one timer per game, re-armed after each change). `select` marks round-1 or round-2 categories played via `source`; entering `finalAnswering` marks the final played. `main.ts` restores each persisted game through `migrateState` (unusable games skipped and logged). `sampleBoard` (no-board start) stays one round, no final.

- [ ] **Step 1: Failing tests**

```ts
test('a wager tile, wrong player wager rejected, host wager on behalf accepted', ...)
test('final over sockets: wagers and answers acked; deadline timer fires; reveal to finished', ...)
test('tv and other players receive no final wager or answer before reveal', ...) // socket-level leak check
test('a client-sent rand is ignored', ...)
test('host:create with round 2 and final → lobby options available; incomplete round 2 → only one round', ...)
test('select in round 2 marks round-2 category played; final marked when answering starts', ...)
test('plan-2 live-games.json restores and continues', ...) // Review Focus 3
test('player resumes mid-final and gets the prompt with draft', ...) // Review Focus 1
```

- [ ] **Step 2–4:** red → implement → green (`pnpm test`).
- [ ] **Step 5: Commit** — `git commit -m "feat(server): rounds, wagers and the final over sockets"`

---

### Task 6: Host view

**Files:** Modify `src/routes/host/+page.svelte`, `src/lib/host/{Lobby,Panel,ScoreRow,HostMenu}.svelte`, `src/lib/client/keymap.ts` (+ test), `src/lib/ui/BoardGrid.svelte`, `src/lib/strings.ts`. Create what the panels need (e.g. `src/lib/host/WagerPanel.svelte`, `FinalPanel.svelte`, `RoundBreak.svelte`).

- Lobby: "En omgång" / "Två omgångar" and "Med final", defaulting to everything available; unavailable choices disabled with the reason as visible text (e.g. "Brädet har ingen omgång 2"). Start sends `start { options }`.
- Board: the player with control is shown ("Anna väljer"); "Ge kontrollen till …" in the score row menu; wager tiles marked discreetly on the host board (icon + visually hidden "insatsruta"), never anything the TV could pick up.
- Wager: panel shows who wagers and the bounds, live status, and a number field + "Sätt insats" for entering it on the player's behalf; then question + answer with Rätt/Fel (R/F keys) and the wager amount.
- Round break: `intermission` shows "Omgång 1 klar" with scores and **Starta omgång 2**; HostMenu gets **Avsluta omgången** (Confirm dialog) on the board.
- Final: category step (**Till insatserna**), wagering status per player with amounts for the host and **Vidare** / **Vidare ändå** (named by whether everyone has wagered), answering countdown with incoming answers, reveal step per player (answer, wager, Rätt/Fel, **Nästa spelare**), then finished.
- Keys: R/F judge in `answering`, `wagerAnswering` and `finalReveal`; the shortcut list updates per phase. Focus lands on the primary action of each new panel.
- [ ] **Step 1:** Build; `pnpm check` + keymap tests green.
- [ ] **Step 2: Browser check** (scratch data dir, puppeteer): a two-round board with final, play to a wager tile, round break, final with two phones; keyboard-only judging. Screenshots `host3-*.png` in the scratchpad.
- [ ] **Step 3: Commit** — `git commit -m "feat(host): control, wager tiles, round break and final"`

---

### Task 7: TV view

**Files:** Modify `src/lib/tv/{TvScreen,TvClue,TvFinished}.svelte`, `src/lib/ui/Scoreline.svelte`, `src/lib/strings.ts`; create e.g. `src/lib/tv/TvWager.svelte`, `TvRoundBreak.svelte`, `TvFinal.svelte`.

- "Anna väljer" on the board; "Insats!" reveal with the player's name (no question) in `wager`, then the question in `wagerAnswering`; the round transition ("Omgång 2", board refills with the new values); final: category card, who has wagered (ticks, no amounts), question with a 30 s countdown, reveal one player at a time (answer, then Rätt/Fel, wager and new score), finished screen with placements.
- Readable from the sofa, strong contrast, motion only without `prefers-reduced-motion`; an `aria-live` summary line for screen readers.
- [ ] **Step 1:** Build; `pnpm check` green. - [ ] **Step 2: Browser check** of each new screen at 1920×1080, screenshots `tv3-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat(tv): control, Insats!, round transition and final"`

---

### Task 8: Player phone

**Files:** Modify `src/routes/[code=gamecode]/+page.svelte`, `src/lib/strings.ts`; create e.g. `src/lib/player/WagerForm.svelte`, `FinalAnswerForm.svelte`.

- "Du väljer nästa ruta!" when `hasControl`.
- Wager form (tile and final wager): number field with visible bounds, quick buttons **Min**, **Hälften**, **Allt** (clamped to bounds; "Allt" = max), submit with ack; Swedish inline errors from the ack.
- Final answer: text field (maxlength 120) with countdown; drafts are sent debounced (~500 ms) and once more about 1 s before the deadline, so what is in the field when time runs out is what counts; a sent state ("Skickat — du kan ändra till tiden är ute").
- Forms replace the buzzer while `prompt` is set; on resume the form comes back with the server draft (do not overwrite what the player is typing with an older server copy).
- [ ] **Step 1:** Build; `pnpm check` green. - [ ] **Step 2: Browser check** on a 390×844 viewport over the LAN IP, including a reload mid-final. Screenshots `phone3-*.png`.
- [ ] **Step 3: Commit** — `git commit -m "feat(player): wager and final forms"`

---

### Task 9: Playtest and docs

**Files:** Create `tests/server/full-show.test.ts`; modify `README.md`.

- Scenario test over real sockets: a two-round board with final from the bank → three players → play round 1 including its wager tile → round break → round 2 including both wager tiles → final with one ineligible player, one missing wager, one answer submitted only as a draft → reveal → finished; scores match a hand-computed table; restart the server mid-final (after wagers) and continue.
- Packaged playtest with `pnpm build:sea` and a scratch data dir: host on localhost, TV page, two phones; play a short two-round board with final; record a GIF from puppeteer screenshots to the scratchpad (not committed). Pass/fail checklist in the report.
- README: how a show runs (control, rounds, insatsruta, final), the lobby options, host keys.
- [ ] **Step 1:** Scenario test red → green. - [ ] **Step 2:** Packaged playtest. - [ ] **Step 3:** README. - [ ] **Step 4:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 5: Commit** — `git commit -m "docs: full show in README; full-show scenario test"`

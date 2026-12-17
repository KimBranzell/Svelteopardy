# Festquiz 4: Sound Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The TV plays Festquiz's own synthesized quiz-show sounds, driven by the server's phases. The host turns the sound on or off, sets the volume and can switch any sound to one of its alternative variants. The plan also closes the three small follow-ups parked at the end of plan 3.

**Architecture:**

- The machine records which action caused each state change (`cause`) and holds the sound setting (`sound`). Both reach the TV view.
- A pure module turns two consecutive TV views into one-shot cues. A second pure module turns a view with a deadline into timed events: ticks, the time-up signal and the final music window.
- A Web Audio engine synthesizes every sound in code.
- A TV component unlocks audio after a tap, feeds views to the cue module and schedules everything against the server clock.

**Tech Stack:** SvelteKit 2 and Svelte 5 runes (SPA), socket.io 4, Web Audio API, Vitest. Server on Node 26 with native TS stripping.

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md` (§11 Ljud, plus §8 TV "Tryck för att slå på ljud" and §7 phones).

**Owner's sound choices (2026-12-17):** the owner auditioned every variant in `docs/superpowers/sound/2026-12-17-ljudval.html` and chose there. That file holds the approved synth recipes for every variant: port them, keeping their character, timing and notes.

| Sound                   | Variants (index 0, 1, 2)                     | Default (owner's pick) |
| ----------------------- | -------------------------------------------- | ---------------------- |
| `boardFill`             | Kaskad uppåt, Glitter, Två lager + glans     | 1 Glitter              |
| `select`                | Svisch + ton, Zoom, Svisch + pling           | 1 Zoom                 |
| `buzzOpen`              | Pling, Klick, Mjuk swell                     | 1 Klick                |
| `buzz`                  | Klocka, Arkad, Vibrafon                      | 2 Vibrafon             |
| `correct`               | Fanfar, Arpeggio upp, Ding-ding-ding         | 2 Ding-ding-ding       |
| `wrong`                 | Bwomp, Trombon wah-wah, Kort summer          | 1 Trombon wah-wah      |
| `tick` (ticks + timeUp) | Träkloss, Klocktick, Hjärtslag               | 1 Klocktick            |
| `wager`                 | Stigande sting, Trumvirvel + slag, Synthsvep | 0 Stigande sting       |
| `roundJingle`           | Glad jingel, Klockkaskad, Chip-retro         | 0 Glad jingel          |
| `winner`                | Stor fanfar, Arpeggiovåg, Fanfar + applåd    | 2 Fanfar + applåd      |
| `music` (final)         | Pizzicato-klocka, Lounge-shuffle, Speldosa   | 1 Lounge-shuffle       |

The owner also chose these extras (all yes): a pling when a player joins the lobby, music in the lobby, a drum roll before each final answer is revealed, a short rolling tick when a score changes, the host key M for sound on/off, a small click on the phone at buzz, ticks for the last 3 seconds, per-player buzz pitch, default volume 8.

## Global Constraints

**Where sound plays and what it sounds like**

- All game sound plays on the TV view. The one exception is the owner's choice to override §7 ("Mobilerna spelar inga ljud"): the phone plays a short, quiet click when its own buzz press is sent. The buzz vibration stays.
- The sounds are the project's own. They are "stora, glada och lite retro TV-studio" and are never copies or imitations of the TV show's sounds or music.
- Every sound, including the final's thinking music, is synthesized with Web Audio in code. There are no audio files in the repo.
  - This is Ruling P1. The spec allows a recorded file for the music, but synthesis avoids licensing questions and keeps the SEA small.
- Every variant in the table above ships, so the host can switch between them. The defaults are the owner's picks.

**What drives sound**

- Sound is driven by the server's phases and versions.
- A reconnected or reloaded TV never replays old sounds. It may continue a sound that is still under way: the final music and the last-3-seconds ticks resume, aligned to the deadline.
- One-shot cues play only when `next.version === prev.version + 1` within one socket connection (the TV view's existing `version`).

**TV and host controls**

- The TV shows **"Tryck för att slå på ljud"** until audio is unlocked, with a secondary choice **"Fortsätt utan ljud"**.
- The host view has sound on/off, volume and the variant per sound, and they control the TV.
  - Default: `DEFAULT_SOUND = { on: true, volume: 8, variants: <owner's picks>, music: 1 }`.
  - New games start from the saved default in `settings.json`, which falls back to `DEFAULT_SOUND`. "Spara som standard" (loopback hosts only, like other admin actions) stores the running game's sound setting as that default.
  - The host key **M** toggles sound on/off.
  - Volume is an integer from 0 to `VOLUME_MAX = 10`.
  - Gain is `(volume / VOLUME_MAX) ** 2`.
- No information is carried by sound alone. Screen-reader and keyboard use is unaffected by sound.

**Sound timing**

- Ticks play at deadline −3000, −2000 and −1000 ms (`TICK_LEAD_MS = 3000`) in `open` and `answering`.
- A quiet time-up signal plays at the deadline in `open` and `answering`.
- The final music runs `FINAL_ANSWER_MS` and ends exactly at the displayed deadline. `finalAnswering` has no separate ticks or time-up signal.
- The buzz "ding" has a different pitch per player. There are 6 distinct notes for `maxPlayers` 6, chosen by the player's index in `players`.
- Server time is mapped to audio time with `session.offset()`.

**Repo conventions (unchanged)**

- TypeScript stays erasable-only, imports end in `.ts`, and there is no top-level await.
- All copy lives in `src/lib/strings.ts`. Numbers come from `src/lib/game/constants.ts`.
- Busy buttons use `aria-disabled` plus a guard.
- Test servers bind 127.0.0.1, and every run uses a scratch `FESTQUIZ_DATA_DIR` (never `~/Documents`).
- Commits carry no trailers.

## Review Focus

1. **TV reload or reconnect mid-show** (mid-`open`, mid-`finalAnswering`).
   - Expected: no burst of cues. Ticks and music resume at the right position, never from the start.
   - Test: `cues.test.ts` "baseline after reconnect", and `timeline.test.ts` "music offset mid-phase".
2. **Ångra and other non-forward changes** (undo, setConnected, setSound, remove, an early-buzz penalty, a join after the lobby).
   - Expected: none of these plays a fanfare, bwomp, ding or score roll.
   - Test: `cues.test.ts` "silent causes".
3. **A version gap or a duplicate view in one connection.**
   - Expected: no cue, and no cue played twice.
   - Test: `cues.test.ts` "version gap" and "same version twice".
4. **Sound off, volume 0, or the AudioContext suspended** (laptop sleep, tab in background).
   - Expected: no errors. Turning sound off mid-music silences it at once. The unlock prompt returns when the context is not running and sound is on.
   - Test: `engine.test.ts` "level" and "suspended", plus the Task 5 browser check.
5. **A TV clock that is seconds off the server.**
   - Expected: the music still ends at the server deadline.
   - Test: `timeline.test.ts` "server-to-audio time with offset".

---

### Task 1: Plan-3 follow-ups

**Files:** Modify `src/lib/host/ScoreRow.svelte`, `src/lib/game/machine.ts`, `src/lib/game/machine.final.test.ts`, `vitest.workspace.js`.

Three fixes:

- `ScoreRow` shows "Ge kontrollen till …" only when `isRoundPhase(view.phase)`; the helper is already exported from `machine.ts`.
- `end` from `finalWagering` or `finalAnswering` records no undo entry. Undoing it was a silent no-op, because R8 restores only scores in those phases.
- The server project gets `hookTimeout: 20_000`.

- [ ] **Step 1:** Test in `machine.final.test.ts`: "end during finalWagering is not undoable". After `end`, `state.undo.length === 0`, and `undo` returns `nothingToUndo`. Run it and see it fail.
- [ ] **Step 2:** Implement the `end` change and the ScoreRow and workspace edits.
- [ ] **Step 3:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 4: Commit** `fix: control button only in rounds; end in the final is final`

### Task 2: Cause and sound setting in the machine and views

**Files:**

- Modify `src/lib/game/{types,constants,machine,migrate,view}.ts` and `src/server/sockets.ts`.
- Tests in `src/lib/game/machine.sound.test.ts` (new), `migrate.test.ts`, `view.test.ts` and `view.leak.test.ts`, plus `tests/server/sound-sockets.test.ts` (new).

**Interfaces:**

- **Produces, types and constants:**
  - `type SoundId = 'boardFill' | 'select' | 'buzzOpen' | 'buzz' | 'correct' | 'wrong' | 'tick' | 'wager' | 'roundJingle' | 'winner'`.
  - `interface SoundSetting { on: boolean; volume: number; variants: Record<SoundId, number>; music: number }`. Every variant index is an integer 0…`SOUND_VARIANTS - 1` (`SOUND_VARIANTS = 3`).
  - `GameState.sound: SoundSetting`.
  - `GameState.cause: Action['type'] | null`: the type of the last accepted action, or `null` in a fresh game.
  - `Action` gains `{ type: 'setSound'; on?: boolean; volume?: number; variants?: Partial<Record<SoundId, number>>; music?: number }`.
  - Constants `SOUND_IDS`, `SOUND_VARIANTS`, `DEFAULT_SOUND` and `VOLUME_MAX`.
  - `createGame(code, board, settings, random, sound?)`: the server passes the saved default.
- **Produces, server:** `SettingsStore` (src/server/settings.ts) holds `sound: SoundSetting` beside the timers, validated the same way; a missing or invalid value means `DEFAULT_SOUND`, so plan-3 `settings.json` files load. A new host event `host:saveSoundDefault` (loopback only, acked) copies the game's current `sound` into it.
- **Produces, views:** `TvView` gains `sound: SoundSetting` and `cause: Action['type'] | null`; `HostView` inherits both from it. `PlayerView` gets neither.
- **Consumes:** `accept()` in `machine.ts`, which every accepted change goes through. Set `cause` there by passing the action type in. Rejected actions keep their old `cause`, even when they change state, such as the early-buzz penalty.

**Machine rules:**

- `setSound` is accepted in every phase, including lobby and finished, and from the host only.
- It merges the fields given. It rejects a non-boolean `on`, a `volume` that is not an integer in 0…`VOLUME_MAX`, an unknown `variants` key or a variant or `music` outside 0…`SOUND_VARIANTS - 1`, with `invalidSettings`. A payload with no field is also rejected.
- It records no undo entry, and undo never changes `sound`. `UndoEntry` stays without it.
- `migrateState` defaults a missing or invalid `sound` to `DEFAULT_SOUND` and a missing `cause` to `null`. Plan-3 saves must load.

Steps:

- [ ] **Step 1: Failing tests.** Run them and see them fail.
  - **Machine:**
    - `setSound {on:false}` keeps `volume`.
    - `setSound {volume:11}` is rejected with `invalidSettings`.
    - `setSound` in `finished` is accepted.
    - After `setSound` then `undo`, the sound is unchanged and undo pops the prior gameplay entry.
    - `cause` is `'select'` after a select, and stays unchanged after a rejected `buzz` that penalizes.
  - **Migrate:** a plan-3 save without `sound` or `cause` loads with the defaults; `sound: {on:'x'}` gets the defaults.
  - **Views:**
    - `tvView(...).sound` and `.cause` are present.
    - `playerView` has no `sound` or `cause` key; the leak test asserts this.
  - **Machine:** `setSound {variants:{wrong:0}}` changes only `wrong`; `{variants:{nope:1}}` and `{music:3}` are rejected.
  - **Sockets:** `host:action {type:'setSound', volume:3}` gets `ok` and the TV view shows `volume` 3; from a player socket it gets `notAllowed`. `host:saveSoundDefault` from loopback saves, and the next created game starts with that sound; from a non-loopback host it gets `notAllowed`.
- [ ] **Step 2:** Implement the types, the `accept` change, `setSound`, migrate, the views, the settings store and the new event, and the `parseHostAction` whitelist (strict copy of `on`, `volume`, each known `variants` key and `music`; never pass the client object through).
- [ ] **Step 3:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 4: Commit** `feat(game): sound setting and change cause in the views`

### Task 3: Cues and timeline (pure), session epoch

**Files:**

- Create `src/lib/sound/cues.ts` with `cues.test.ts`, and `src/lib/sound/timeline.ts` with `timeline.test.ts`.
- Modify `src/lib/client/session.svelte.ts` and `session.test.ts`.

**Interfaces (produces):**

```ts
export type Cue =
	| { kind: 'boardFill'; tiles: number } // one short tone per tile
	| { kind: 'select' }
	| { kind: 'buzzOpen' }
	| { kind: 'buzz'; pitch: number } // 0..5
	| { kind: 'correct' }
	| { kind: 'wrong' }
	| { kind: 'wager' }
	| { kind: 'roundJingle' }
	| { kind: 'winner' }
	| { kind: 'join' } // lobby pling
	| { kind: 'revealRoll' } // drum roll as a final reveal step opens
	| { kind: 'scoreRoll'; delay: number }; // rolling tick, `delay` seconds after the other cues of the same change
export function cuesFor(prev: TvView | null, next: TvView): Cue[];

export interface Timeline {
	ticks: number[]; // server times
	timeUp: number | null; // server time
	music: { start: number; end: number } | null; // server times, end = deadline
	lobby: boolean; // lobby music plays
}
export function timelineFor(view: TvView): Timeline;
export function toAudioTime(serverT: number, serverNow: number, audioNow: number): number; // seconds
```

`session` gains `get epoch(): number`. It is reactive and incremented on every `connect`.

**Cue table.** A cue plays only when `prev` is non-null and `next.version === prev.version + 1`. Otherwise the result is `[]`, which is the baseline case. The table is keyed by `next.cause`:

| `next.cause`           | Condition                                                                                                         | Cue                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `start`, `nextRound`   | `next.phase === 'board'`                                                                                          | `boardFill`, with `tiles` = the number of unplayed cells                           |
| `select`               | `prev.phase === 'board'` and `next.phase === 'reading'`                                                           | `select`                                                                           |
| `select`               | `prev.phase === 'board'` and `next.phase === 'wager'`                                                             | `wager`                                                                            |
| `openBuzzers`          | `next.phase === 'open'`                                                                                           | `buzzOpen`                                                                         |
| `buzz`                 | `prev.phase === 'open'` and `next.phase === 'answering'`                                                          | `buzz`; `pitch` = index of `answeringPlayerId` in `players`, mod 6                 |
| `judge`                | the judgement was correct: `next.correctPlayerId` set, or `next.final.reveal.correct === true`                    | `correct`                                                                          |
| `judge`                | otherwise                                                                                                         | `wrong`                                                                            |
| any                    | `next.phase` is `intermission` or `finalCategory`, and `prev.phase` differs                                       | `roundJingle`                                                                      |
| any                    | `next.phase === 'finished'`, and `prev.phase` is neither `finished` nor `lobby`                                   | `winner`                                                                           |
| `join`                 | `next.phase === 'lobby'` and `next.players.length > prev.players.length`                                          | `join`                                                                             |
| `tick`, `finalNext`    | `next.phase === 'finalReveal'`, and it is a new step: `prev.phase !== 'finalReveal'` or the reveal player changed | `revealRoll`                                                                       |
| `judge`, `adjustScore` | some player's score differs between `prev` and `next`                                                             | `scoreRoll`, `delay` 0.35 after a `correct`/`wrong` cue of the same change, else 0 |

Rows are checked in order and every matching row adds its cue (so a correct judgement gives `correct` then `scoreRoll`). Every other cause plays nothing. That covers `undo`, `remove`, `setConnected`, `setSound`, `wager`, `finalWager`, `finalAnswer`, `reveal` and `backToBoard`, except where a phase row applies.

**Timeline.**

- `open` and `answering` with a deadline `d`:
  - `ticks = [d-3000, d-2000, d-1000]`
  - `timeUp = d`
  - `music = null`
- `finalAnswering` with deadline `d`:
  - `ticks = []`
  - `timeUp = null`
  - `music = { start: d - FINAL_ANSWER_MS, end: d }`
- `lobby`: `lobby = true`, everything else empty.
- Any other phase: everything empty, null or false.
- The caller drops times that are already in the past.

Steps:

- [ ] **Step 1:** Failing tests, run red. All view fixtures go through a small `tvFixture(partial)` builder in the test file.
  - **Cues:**
    - One test per table row.
    - "silent causes": each listed cause gives `[]`, including `undo` that changes a score.
    - "join after the lobby" gives `[]`.
    - "early-buzz penalty": a rejected buzz in `reading` bumps `version` but keeps `cause` `select`; it gives `[]`.
    - "correct then scoreRoll": a correct judge gives `[correct, scoreRoll(0.35)]`.
    - "baseline after reconnect": `prev` is null and gives `[]`.
    - "version gap": version jumps by 2 and gives `[]`.
    - "same version twice": gives `[]`.
    - The buzz pitch differs for 6 players.
    - "wrong in wagerAnswering": wagerAnswering → revealed with `correctPlayerId` null gives `wrong`.
  - **Timeline:**
    - The `open` ticks and timeUp values.
    - "music offset mid-phase": for `finalAnswering` with `serverNow = d - 12000`, music `start` is `d - 30000`.
    - "server-to-audio time with offset": `toAudioTime(d, d - 5000, 2.0) === 7.0`.
  - **Session:** `epoch` increments on each connect and is unchanged on a disconnect.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** `pnpm test` green.
- [ ] **Step 4: Commit** `feat(sound): cues and timeline from TV views`

### Task 4: Synth engine

**Files:**

- Create `src/lib/sound/engine.ts`, `src/lib/sound/recipes.ts` (one function per variant, ported from the approved audition file) and `engine.test.ts`.

**Interfaces:**

- **Produces:**
  ```ts
  export interface Engine {
  	setLevel(on: boolean, volume: number): void; // master gain = on ? (volume / VOLUME_MAX) ** 2 : 0, ramped ≤ 50 ms
  	setChoice(variants: Record<SoundId, number>, music: number): void;
  	play(cue: Cue, at?: number): void; // at = AudioContext time, default now; uses the chosen variant
  	preview(id: SoundId | 'music', variant: number): void; // for the host dialog: plays that variant now (music: its last 10 s)
  	tick(at: number): void;
  	timeUp(at: number): void;
  	startMusic(offsetMs: number): void; // plays the rest of the FINAL_ANSWER_MS loop, so its last note lands at offset FINAL_ANSWER_MS
  	stopMusic(): void;
  	startLobby(): void; // gentle endless loop, look-ahead scheduled
  	stopLobby(): void;
  	close(): void;
  }
  export function createEngine(ctx: AudioContextLike): Engine;
  ```
- **Uses** a minimal `AudioContextLike` interface with `currentTime`, `state`, `destination`, `createOscillator`, `createGain`, `createBiquadFilter`, `createBuffer` and `createBufferSource`, so tests can pass a fake.

**Sound design:** port every variant of every sound, the three final-music styles and the extras (join pling, lobby loop, drum roll, score roll) from `docs/superpowers/sound/2026-12-17-ljudval.html`. Its `CUES`, `MUSIC` and `EXTRAS` tables are the recipes; the owner approved how they sound, so keep notes, timing and timbre. Changes from the file:

- `boardFill` plays `tiles` blips (the file always plays 30).
- `tick` variants split into `tick(at)` (one tick) and `timeUp(at)` (the closing signal) from the same recipe.
- The buzz pitch comes from `cue.pitch` (the file's player 1–6).
- The final music is scheduled with a look-ahead (about 100 ms timer, 0.3 s horizon) instead of all at once, starts at `offsetMs` into the 30 s loop, and its closing hit lands at exactly `FINAL_ANSWER_MS`.
- The lobby loop is the file's lobby demo made endless, also look-ahead scheduled.
- Random variation (the Glitter order, the applause) uses an injectable `random` so tests are deterministic.
- Every source is stopped and disconnected after its envelope ends.

Steps:

- [ ] **Step 1:** Failing tests with a fake context that records nodes, `start` and `stop`, and gain values. Run them red.
  - Every `Cue` kind in every variant creates at least one source and schedules its stop.
  - `setChoice` changes which recipe `play` uses (the fake can tell variants apart by node count or frequency).
  - "level": `setLevel(false, 8)` sets the master gain target to 0, and `setLevel(true, 5)` sets it to 0.25.
  - `stopMusic()` stops every music source.
  - `startMusic(30000)` schedules nothing; `startMusic(20000)` schedules the closing hit at `currentTime + 10`.
  - `stopLobby()` stops the loop and its scheduler.
  - "suspended": `play` on a context whose `state` is `'suspended'` does not throw.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Browser smoke check: a throwaway page in the scratchpad (not committed) or the Task 6 dialog later; call `preview` for every variant in a real Chrome and check there are no console errors.
- [ ] **Step 4:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 5: Commit** `feat(sound): synthesized quiz-show sounds`

### Task 5: TV sound

**Files:**

- Create `src/lib/sound/TvSound.svelte`.
- Modify `src/lib/tv/TvScreen.svelte` and `src/lib/strings.ts`.

**Interfaces:**

- **Consumes:**
  - `cuesFor`, `timelineFor` and `toAudioTime` from Task 3.
  - `createEngine` from Task 4.
  - `session.epoch` and `session.offset()`.
  - `view.sound` and `view.cause` from Task 2, and the existing `view.version`.

**Behaviour:**

- **Unlock overlay:**
  - It shows while `view.sound.on` is true and audio is not running.
  - It is a real `<button>` ("Tryck för att slå på ljud") plus "Fortsätt utan ljud". It does not trap focus, and it sits above the screen without hiding the board for screen readers (`aria-live` text stays).
  - A tap creates or resumes the AudioContext.
  - "Fortsätt utan ljud" hides it until the next page load.
  - It reappears when the context is found suspended while sound is on.
- **Baseline:** `prev` resets to null when `session.epoch` changes and on mount. The first view after that plays no cues (Task 3 already guarantees this).
- **On every view:**
  1. Call `engine.setLevel(view.sound.on, view.sound.volume)` and `engine.setChoice(view.sound.variants, view.sound.music)`.
  2. Play `cuesFor(prev, view)`.
  3. Rebuild the timeline schedule, but only when the phase or deadline changed:
     - cancel pending ticks and timeUp;
     - schedule future ticks and timeUp with `toAudioTime`;
     - when music is non-null and running, `startMusic(serverNow - music.start)`;
     - stop the music when the phase leaves `finalAnswering`;
     - `startLobby()` while `lobby` is true, `stopLobby()` when it turns false.
  4. Set `prev = view`.
- **Sound off:** `setLevel` silences sound at once. Scheduling continues, so turning it back on mid-music is in sync.
- **Teardown:** unmounting closes the engine and context.

Steps:

- [ ] **Step 1:** Build. `pnpm check` green.
- [ ] **Step 2: Browser check** at 1920×1080, with a scratch data dir and FESTQUIZ_NO_OPEN=1. Drive the host and players over sockets.
  - Check that the overlay appears and the tap unlocks audio.
  - Hook `AudioContext` in the page through `page.evaluateOnNewDocument`, to log which `Engine` calls happen. Assert the call log for a scripted show: lobby loop and a join pling, start (lobby loop stops), select, open, buzz, wrong, buzz, correct with score roll, wager tile, round break, final music, reveal rolls, winner.
  - Reload the TV mid-`open` and mid-`finalAnswering`. Assert there is no cue burst and the music resumes with an offset above 0.
  - Turn sound off from the host. The gain target goes to 0.
  - Take screenshots `sound-*.png` of the overlay.
- [ ] **Step 3:** `pnpm lint && pnpm test` green.
- [ ] **Step 4: Commit** `feat(tv): play sounds from the server's phases`

### Task 6: Host sound dialog and the M key

**Files:**

- Create `src/lib/host/SoundDialog.svelte`.
- Modify `src/lib/host/HostMenu.svelte` (a "Ljud…" entry, reachable in every phase including the lobby), `src/routes/host/+page.svelte`, `src/lib/client/keymap.ts` (+ test) and `src/lib/strings.ts`.

**Behaviour:**

- A toggle button: `aria-pressed`, label "Ljud på TV:n", with the state shown as text.
- A labelled range input: "Volym", 0–`VOLUME_MAX`, step 1, with the value shown as text.
- "Ljudval": one radio group per sound and one for the final music, with the variant names from the table, each with a ▶ button that previews that variant **on the host's own device** (its own lazily created `Engine`; the first ▶ press unlocks audio there).
- It sends `host:action {type:'setSound', …}` on the toggle, on the range's `change` event (not every `input`) and on a variant change.
- "Spara som standard för nya spel" sends `host:saveSoundDefault`; shown only to loopback hosts (the page already knows `local`).
- It reads its state from `view.sound`, so it is the server's value after a reload.
- Busy state uses `aria-disabled` plus a guard. An error shows `errorText`.
- Key **M** (not while typing or with a dialog open, like the other keys) sends `setSound {on: !view.sound.on}`; the headline status announces "Ljud på" / "Ljud av".

Steps:

- [ ] **Step 1:** Keymap test: M maps to the sound toggle in every phase, and does nothing while typing. Run red, implement, green.
- [ ] **Step 2:** Build the dialog. `pnpm check` green.
- [ ] **Step 3: Browser check:** toggle, change the volume and a variant from the host, preview a variant, and confirm the TV log from Task 5 follows; save as default and start a new game that uses it. Use the keyboard only, check focus is visible, and take a screenshot `host-sound.png`.
- [ ] **Step 4: Commit** `feat(host): sound dialog, variants and the M key`

### Task 7: Phone buzz click

**Files:** Create `src/lib/player/click.ts` (+ test); modify `src/routes/[code=gamecode]/+page.svelte`.

- `createClick(make: () => AudioContextLike | null): { play(): void }`: creates the context lazily inside the first call (a user gesture), plays one short quiet click (about 15 ms filtered noise or a 2 kHz blip, gain about 0.15), and never throws: no Web Audio, or a refused context, means silence.
- The buzz handler calls `click.play()` next to the existing `navigator.vibrate?.(50)`, on the press itself (the tap is the gesture), not on the server's ack.
- [ ] **Step 1:** Test with a fake context: the first `play` creates the context once, a second reuses it, and a throwing factory is silent. Red, then green.
- [ ] **Step 2:** Wire it in. Browser check at 390×844 that a buzz press creates exactly one AudioContext and logs no errors.
- [ ] **Step 3:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 4: Commit** `feat(player): small click on buzz`

### Task 8: Playtest and docs

**Files:** Modify `README.md`.

- **Packaged playtest:** `pnpm build:sea` with a scratch data dir. Use the host, the TV with audio unlocked, and two phones. Play a short two-round board with a final, and log the Engine calls on the TV. Report a pass/fail checklist against the §11 table and the owner's extras. The phones make audio calls only for the buzz click.
- **README (Swedish):**
  - "Ljud" covers the TV tap to turn on sound, the host's sound dialog (on/off, volume, variants, save as default), the M key and the phone click.
  - All sounds are synthesized, with no files.
- [ ] **Step 1:** Playtest. **Step 2:** README. **Step 3:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 4: Commit** `docs: sound in README`

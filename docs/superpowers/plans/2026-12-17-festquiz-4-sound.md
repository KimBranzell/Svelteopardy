# Festquiz 4: Sound Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The TV plays Festquiz's own synthesized quiz-show sounds, driven by the server's phases. The host turns the sound on or off and sets the volume. The plan also closes the three small follow-ups parked at the end of plan 3.

**Architecture:**
- The machine records which action caused each state change (`cause`) and holds the sound setting (`sound`). Both reach the TV view.
- A pure module turns two consecutive TV views into one-shot cues. A second pure module turns a view with a deadline into timed events: ticks, the time-up signal and the final music window.
- A Web Audio engine synthesizes every sound in code.
- A TV component unlocks audio after a tap, feeds views to the cue module and schedules everything against the server clock.

**Tech Stack:** SvelteKit 2 and Svelte 5 runes (SPA), socket.io 4, Web Audio API, Vitest. Server on Node 26 with native TS stripping.

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md` (§11 Ljud, plus §8 TV "Tryck för att slå på ljud" and §7 phones).

## Global Constraints

**Where sound plays and what it sounds like**
- All sound plays on the TV view. Phones play no sounds; the existing buzz vibration stays.
- The sounds are the project's own. They are "stora, glada och lite retro TV-studio" and are never copies or imitations of the TV show's sounds or music.
- Every sound, including the final's thinking music, is synthesized with Web Audio in code. There are no audio files in the repo.
  - This is Ruling P1. The spec allows a recorded file for the music, but synthesis avoids licensing questions and keeps the SEA small.

**What drives sound**
- Sound is driven by the server's phases and versions.
- A reconnected or reloaded TV never replays old sounds. It may continue a sound that is still under way: the final music and the last-3-seconds ticks resume, aligned to the deadline.
- One-shot cues play only when `next.version === prev.version + 1` within one socket connection (the TV view's existing `version`).

**TV and host controls**
- The TV shows **"Tryck för att slå på ljud"** until audio is unlocked, with a secondary choice **"Fortsätt utan ljud"**.
- The host view has sound on/off and volume, and they control the TV.
  - Default: `DEFAULT_SOUND = { on: true, volume: 8 }`.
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
2. **Ångra and other non-forward changes** (undo, adjustScore, setConnected, setSound, join, an early-buzz penalty).
   - Expected: none of these plays a fanfare, bwomp or ding.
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
  - `interface SoundSetting { on: boolean; volume: number }`.
  - `GameState.sound: SoundSetting`.
  - `GameState.cause: Action['type'] | null`: the type of the last accepted action, or `null` in a fresh game.
  - `Action` gains `{ type: 'setSound'; on?: boolean; volume?: number }`.
  - Constants `DEFAULT_SOUND` and `VOLUME_MAX`.
- **Produces, views:** `TvView` gains `sound: SoundSetting` and `cause: Action['type'] | null`; `HostView` inherits both from it. `PlayerView` gets neither.
- **Consumes:** `accept()` in `machine.ts`, which every accepted change goes through. Set `cause` there by passing the action type in. Rejected actions keep their old `cause`, even when they change state, such as the early-buzz penalty.

**Machine rules:**
- `setSound` is accepted in every phase, including lobby and finished, and from the host only.
- It rejects a non-boolean `on`, or a `volume` that is not an integer in 0…`VOLUME_MAX`, with `invalidSettings`. A payload with neither field is also rejected.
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
  - **Sockets:** `host:action {type:'setSound', volume:3}` gets `ok` and the TV view shows `volume` 3; from a player socket it gets `notAllowed`.
- [ ] **Step 2:** Implement the types, the `accept` change, `setSound`, migrate, the views, and the `parseHostAction` whitelist (strict copy of `on` and `volume`).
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
	| { kind: 'winner' };
export function cuesFor(prev: TvView | null, next: TvView): Cue[];

export interface Timeline {
	ticks: number[]; // server times
	timeUp: number | null; // server time
	music: { start: number; end: number } | null; // server times, end = deadline
}
export function timelineFor(view: TvView): Timeline;
export function toAudioTime(serverT: number, serverNow: number, audioNow: number): number; // seconds
```
`session` gains `get epoch(): number`. It is reactive and incremented on every `connect`.

**Cue table.** A cue plays only when `prev` is non-null and `next.version === prev.version + 1`. Otherwise the result is `[]`, which is the baseline case. The table is keyed by `next.cause`:

| `next.cause` | Condition | Cue |
| --- | --- | --- |
| `start`, `nextRound` | `next.phase === 'board'` | `boardFill`, with `tiles` = the number of unplayed cells |
| `select` | `next.phase === 'reading'` | `select` |
| `select` | `next.phase === 'wager'` | `wager` |
| `openBuzzers` | `next.phase === 'open'` | `buzzOpen` |
| `buzz` | `prev.phase === 'open'` and `next.phase === 'answering'` | `buzz`; `pitch` = index of `answeringPlayerId` in `players`, mod 6 |
| `judge` | the judgement was correct: `next.correctPlayerId` set, or `next.final.reveal.correct === true` | `correct` |
| `judge` | otherwise | `wrong` |
| any | `next.phase` is `intermission` or `finalCategory`, and `prev.phase` differs | `roundJingle` |
| any | `next.phase === 'finished'`, and `prev.phase` is neither `finished` nor `lobby` | `winner` |

Every other cause plays nothing. That covers `undo`, `adjustScore`, `join`, `remove`, `setConnected`, `setSound`, `wager`, `finalWager`, `finalAnswer`, `tick`, `reveal` and `backToBoard`, except where the last two rows apply.

**Timeline.**
- `open` and `answering` with a deadline `d`:
  - `ticks = [d-3000, d-2000, d-1000]`
  - `timeUp = d`
  - `music = null`
- `finalAnswering` with deadline `d`:
  - `ticks = []`
  - `timeUp = null`
  - `music = { start: d - FINAL_ANSWER_MS, end: d }`
- Any other phase: everything empty or null.
- The caller drops times that are already in the past.

Steps:
- [ ] **Step 1:** Failing tests, run red. All view fixtures go through a small `tvFixture(partial)` builder in the test file.
  - **Cues:**
    - One test per table row.
    - "silent causes": each listed cause gives `[]`.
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

### Task 4: Synth engine and audition page

**Files:**
- Create `src/lib/sound/engine.ts` and `engine.test.ts`.
- Create `src/routes/ljud/+page.svelte`, the audition page "Provlyssna ljuden".
- Modify `src/routes/installningar/+page.svelte` (add a link) and `src/lib/strings.ts`.

**Interfaces:**
- **Produces:**
  ```ts
  export interface Engine {
  	setLevel(on: boolean, volume: number): void; // master gain = on ? (volume / VOLUME_MAX) ** 2 : 0, ramped ≤ 50 ms
  	play(cue: Cue, at?: number): void; // at = AudioContext time, default now
  	tick(at: number): void;
  	timeUp(at: number): void;
  	startMusic(offsetMs: number): void; // plays the rest of the FINAL_ANSWER_MS loop, so its last note lands at offset FINAL_ANSWER_MS
  	stopMusic(): void;
  	close(): void;
  }
  export function createEngine(ctx: AudioContextLike): Engine;
  ```
- **Uses** a minimal `AudioContextLike` interface with `currentTime`, `state`, `destination`, `createOscillator`, `createGain`, `createBiquadFilter`, `createBuffer` and `createBufferSource`, so tests can pass a fake.

**Sound design** (spec table, own character):
- **boardFill:** a cascade of short square/triangle blips. One per tile, about 25 ms apart, rising through a pentatonic scale.
- **select:** a noise "whoosh" with a band-pass sweep up plus a rising sine.
- **buzzOpen:** a soft two-note pling.
- **buzz:** a bright bell-like "ding" (sine plus an octave partial, fast decay). The pitch comes from a 6-note scale.
- **correct:** a short major-chord fanfare, two quick hits and then a held chord, about 0.8 s.
- **wrong:** a descending "bwomp" (saw with a low-pass, pitch falling), about 0.5 s.
- **tick:** a soft woodblock click.
- **timeUp:** a low, quiet two-tone signal.
- **wager:** a rising "sting" (swelling chord plus a riser), about 1.2 s.
- **roundJingle:** a 4–6 note jingle.
- **winner:** a longer fanfare, about 3 s.
- **Final music:** a playful, ticking 30 s loop at 120 bpm. It has a bass ostinato, a pizzicato-like melody and a clock tick on the off-beats, and ends with a final hit at exactly 30 s. It is scheduled with a look-ahead (about 100 ms timer, 0.3 s horizon) so it survives timer jitter.
- Every source is stopped and disconnected after its envelope ends.

Steps:
- [ ] **Step 1:** Failing tests with a fake context that records nodes, `start` and `stop`, and gain values. Run them red.
  - Every `Cue` kind creates at least one source and schedules its stop.
  - "level": `setLevel(false, 8)` sets the master gain target to 0, and `setLevel(true, 5)` sets it to 0.25.
  - `stopMusic()` stops every music source.
  - `startMusic(30000)` schedules nothing.
  - "suspended": `play` on a context whose `state` is `'suspended'` does not throw.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Build the audition page.
  - One button per cue, a 6-player buzz row, ticks with timeUp, and "Tänkmusik (sista 10 s)" via `startMusic(20000)`.
  - It creates the AudioContext on the first tap.
  - Copy lives in `strings.ts`.
  - Add a link from /installningar: "Provlyssna ljuden".
- [ ] **Step 4:** Browser check: open `/ljud` and play every button. Check there are no console errors, and listen-test the loop end. Record a short screen capture or note in the report.
- [ ] **Step 5:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 6: Commit** `feat(sound): synthesized quiz-show sounds and audition page`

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
  1. Call `engine.setLevel(view.sound.on, view.sound.volume)`.
  2. Play `cuesFor(prev, view)`.
  3. Rebuild the timeline schedule, but only when the phase or deadline changed:
     - cancel pending ticks and timeUp;
     - schedule future ticks and timeUp with `toAudioTime`;
     - when music is non-null and running, `startMusic(serverNow - music.start)`;
     - stop the music when the phase leaves `finalAnswering`.
  4. Set `prev = view`.
- **Sound off:** `setLevel` silences sound at once. Scheduling continues, so turning it back on mid-music is in sync.
- **Teardown:** unmounting closes the engine and context.

Steps:
- [ ] **Step 1:** Build. `pnpm check` green.
- [ ] **Step 2: Browser check** at 1920×1080, with a scratch data dir and FESTQUIZ_NO_OPEN=1. Drive the host and players over sockets.
  - Check that the overlay appears and the tap unlocks audio.
  - Hook `AudioContext` in the page through `page.evaluateOnNewDocument`, to log which `Engine` calls happen. Assert the call log for a scripted show: start, select, open, buzz, wrong, buzz, correct, wager tile, round break, final music, winner.
  - Reload the TV mid-`open` and mid-`finalAnswering`. Assert there is no cue burst and the music resumes with an offset above 0.
  - Turn sound off from the host. The gain target goes to 0.
  - Take screenshots `sound-*.png` of the overlay.
- [ ] **Step 3:** `pnpm lint && pnpm test` green.
- [ ] **Step 4: Commit** `feat(tv): play sounds from the server's phases`

### Task 6: Host sound control

**Files:**
- Create `src/lib/host/SoundControl.svelte`.
- Modify `src/lib/host/HostMenu.svelte` (or the host header, whichever is reachable in every phase including the lobby) and `src/lib/strings.ts`.

**Behaviour:**
- A toggle button: `aria-pressed`, label "Ljud på TV:n", with the state shown as text.
- A labelled range input: "Volym", 0–`VOLUME_MAX`, step 1, with the value shown as text.
- It sends `host:action {type:'setSound', …}` on the toggle, and on the range's `change` event (not every `input`).
- It reads its state from `view.sound`, so it is the server's value after a reload.
- Busy state uses `aria-disabled` plus a guard.
- An error shows `errorText`.

Steps:
- [ ] **Step 1:** Build. `pnpm check` green.
- [ ] **Step 2: Browser check:** toggle and change the volume from the host, and confirm the TV log from Task 5 follows. Use the keyboard only, check focus is visible, and take a screenshot `host-sound.png`.
- [ ] **Step 3: Commit** `feat(host): sound on/off and volume for the TV`

### Task 7: Playtest and docs

**Files:** Modify `README.md`.

- **Packaged playtest:** `pnpm build:sea` with a scratch data dir. Use the host, the TV with audio unlocked, and two phones. Play a short two-round board with a final, and log the Engine calls on the TV. Report a pass/fail checklist against the §11 table. The phones must make no audio calls.
- **README (Swedish):**
  - "Ljud" covers the TV tap to turn on sound, the host on/off and volume, and the `/ljud` audition page.
  - All sounds are synthesized, with no files.
- [ ] **Step 1:** Playtest. **Step 2:** README. **Step 3:** `pnpm lint && pnpm check && pnpm test` green.
- [ ] **Step 4: Commit** `docs: sound in README`

# Festquiz 6: Releaser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone can download Festquiz from GitHub Releases for macOS (arm64, Intel), Windows x64 or Linux x64, double-click it and play. GitHub Actions builds and tests every push and publishes a release when a version tag is pushed. The plan also clears the carry-overs: dependency advisories, DNS rebinding, a second instance on the same data, wildcard port sharing on macOS, and an accessibility pass.

**Architecture:** The program stays one Node SEA binary per OS. On macOS it ships inside an ad-hoc-signed `Festquiz.app` with no window: Finder starts it, it re-launches itself detached and exits, so a second double-click starts a fresh process that finds the running game and opens the browser. A lock file in the data dir makes "one Festquiz per data folder" hold even when port 4747 belongs to another app. The HTTP and socket layers accept only `localhost` and IP-literal `Host` headers. `scripts/package.mjs` builds the release files and `scripts/smoke.mjs` starts a built binary and checks it answers. Both run locally and in CI.

**Tech Stack:** SvelteKit 2 + Svelte 5 runes, socket.io 4, Node 26 SEA (`node --build-sea`), pnpm 12, GitHub Actions, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md`, §10 "Distribution", Mål 6, the "Osignerat" risk row, §4 "Behörighet för administrativa sidor".

## Global Constraints

- Spec §10: "GitHub Actions bygger paketen för macOS arm64, macOS x64 och Windows x64 när en versionstagg pushas, och lägger upp dem under **Releases** i det publika repot. Vem som helst kan ladda ner utan GitHub-konto. README länkar till den senaste releasen. Linux byggs bara om det inte kostar något extra."
- Spec §10: "Programmet startar servern på en fast standardport (till exempel 4747) och faller tillbaka på en ledig port om standardporten är upptagen."
- Spec §10: "En kort hjälpsida, både i programmet och i README, med skärmbilder. Den förklarar varningen för okänd utvecklare, brandväggsfrågan och vad man gör om mobilerna inte hittar spelet."
- Owner decisions 2026-12-17: unsigned (ad-hoc on macOS only, no paid certificates); the macOS app has no window and is quit from the "Stäng Festquiz" button on the start page; double-clicking again opens the running game.
- Bundle id `io.github.kimbranzell.festquiz`, display name `Festquiz`. Repo `KimBranzell/Svelteopardy`. Latest-release URL `https://github.com/KimBranzell/Svelteopardy/releases/latest`.
- Release files, `<v>` being `package.json` version without a `v`: `Festquiz-<v>-mac-arm64.zip`, `Festquiz-<v>-mac-intel.zip` (each holds `Festquiz.app`), `Festquiz-<v>-windows-x64.exe`, `Festquiz-<v>-linux-x64.tar.gz` (holds `festquiz`).
- Runners: `macos-15` (arm64), `macos-15-intel` (x64), `windows-latest`, `ubuntu-latest`. Node `26`. Actions at their current majors: `actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`, `actions/upload-artifact@v7`, `actions/download-artifact@v8`.
- Copy in `src/lib/strings.ts`, Swedish. Prettier: tabs, single quotes, width 100. Node 26 native TS: erasable only, `.ts` imports, no top-level await.
- Tests never touch `~/Documents`; they use a temp data dir. Checks never call the real Anthropic API.
- Never add AI attribution to commits. Pushing to GitHub and creating a release happen only with the owner's explicit OK.

## Review Focus

1. Another app already owns 127.0.0.1:4747 or [::1]:4747 on a Mac: Festquiz must not bind the wildcard beside it and open the browser on the other app. It moves to a free port, and the browser opens Festquiz. Pinned by Task 2 `a foreign loopback listener on the port moves Festquiz to a free port`.
2. Double-clicking twice quickly, or once more while a game runs and 4747 belongs to another app: one server, one data writer, the browser opens the running game. Pinned by Task 3 lock tests and `two launches at once start one server`.
3. A web page in the host's browser whose domain resolves to 127.0.0.1 (DNS rebinding) must not reach the admin sockets or the API. Pinned by Task 2 `a hostname Host header is refused on HTTP and on the socket handshake`.
4. The macOS privacy prompt for Dokument denied, or the data folder not writable: a readable Swedish message in a dialog (macOS) or a console that stays open (Windows), never a silent exit. Pinned by Task 4 `fatalText maps EACCES/EPERM to the Dokument text` and Task 5's manual check.
5. Windows: Documents redirected to OneDrive, or an indexer briefly holding `bank.json` during rename: the bank lands in the folder Explorer shows as Dokument, and saving retries instead of failing. Pinned by Task 4 `parseShellFolder` and `renameWithRetry` tests and Task 6's Windows test run.

---

### Task 1: Dependency triage

**Files:**

- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `docs/superpowers/notes/2026-12-17-dependency-audit.md`

**Interfaces:** none new.

- [ ] **Step 1: Record the baseline**

Run: `pnpm audit --prod` and `pnpm audit`. Expected: 10 prod advisories, all through `socket.io` (engine.io, ws, socket.io-parser). Write the counts per severity to the note.

- [ ] **Step 2: Upgrade the runtime chain**

`socket.io` and `socket.io-client` to `^4.8.4`. Run: `pnpm audit --prod`. Expected: 0 advisories. If one remains, add a `pnpm.overrides` entry to the lowest patched version within the same major, and record it in the note.

- [ ] **Step 3: In-range dev updates**

Run: `pnpm update` (respects the existing ranges; no new majors). Then `pnpm audit`. For each remaining critical or high advisory: apply a same-major override if one exists. Otherwise record package, path, advisory id, and why it is dev-only (dev server, build tool, test runner) in the note. Majors (Kit 3, Vite 8, Vitest 5, ESLint 10, TypeScript 7) are out of scope; the note names them as a later upgrade.

- [ ] **Step 4: Verify**

Run: `pnpm lint && pnpm check && pnpm test && pnpm build:sea`. Expected: all pass; `dist/festquiz` starts (`FESTQUIZ_NO_OPEN=1 FESTQUIZ_DATA_DIR=<tmp> dist/festquiz`, prints `Spelet körs på`). Stop it by PID.

- [ ] **Step 5: Commit** `chore(deps): socket.io 4.8.4 and in-range updates, audit note`

---

### Task 2: Host allowlist and loopback self-check

**Files:**

- Modify: `src/server/net.ts`, `src/server/main.ts`
- Test: `src/server/net.test.ts`, `tests/server/launch.test.ts`

**Interfaces:**

- Produces: `isAllowedHost(host: string | undefined): boolean` in `net.ts`. True for `localhost`, any IPv4 literal, any bracketed IPv6 literal, each with or without `:port`. False for `undefined`, empty, and any other hostname (`evil.example`, `kims-mac.local`, `localhost.evil.example`).
- Produces: `/api/info` body gains `instance: string` (one `crypto.randomUUID()` per process) and `version: string` (see Task 4; until then `'dev'`).
- Produces: `loopbackShadowed(port: number, instance: string, timeoutMs = 800): Promise<'none' | 'festquiz' | 'other'>` in `net.ts`. It probes `http://127.0.0.1:<port>/api/info` and `http://[::1]:<port>/api/info`. A refused or timed-out probe counts as nothing there. `'festquiz'` means another Festquiz answered (different `instance`), and `'other'` means a non-Festquiz responder answered. Our own instance counts as nothing.
- `RunningServer` gains `instance: string`.

- [ ] **Step 1: Write the failing tests**

`net.test.ts`: a table of `isAllowedHost` cases (the ones above plus `127.0.0.1:4747`, `192.168.1.20:4747`, `[::1]:4747`, `[fe80::1]`, `LOCALHOST` → true, since host comparison is case-insensitive).

`launch.test.ts`:

- `a hostname Host header is refused on HTTP and on the socket handshake`. A GET `/` with `Host: evil.example:<port>` gets 403 and a body containing `Öppna spelet via`. A socket.io client with `extraHeaders: { host: 'evil.example' }` fails to connect (`connect_error`).
- `/api/info carries instance and version`.
- `a foreign loopback listener on the port moves Festquiz to a free port`. Bind a plain http server on `127.0.0.1:<p>` that answers 404. Then `launch` (no `host`, so wildcard) with `port: p`. Expect a running server whose `port !== p`. If the OS refuses the wildcard bind outright (Linux), the existing EADDRINUSE fallback gives the same result, so the test holds on both.

- [ ] **Step 2: Run, expect FAIL**

Run: `pnpm vitest run src/server/net.test.ts tests/server/launch.test.ts`

- [ ] **Step 3: Implement**

- The HTTP handler checks `isAllowedHost(req.headers.host)` first. On failure it returns 403 `text/plain; charset=utf-8` with `Öppna spelet via adressen som Festquiz visar, till exempel http://localhost:4747.`, a new string under a `server` group in `strings.ts`.
- `allowRequest` requires both `isAllowedHost` and `sameOrigin`.
- In `createServer`, when `opts.host` is unset: after binding, run `loopbackShadowed(boundPort, instance)`. On `'other'`, close and listen on port 0 (or, with `strictPort`, throw an error with `code: 'EADDRINUSE'` so `launch` handles it the usual way). On `'festquiz'`, throw `EADDRINUSE` the same way.

- [ ] **Step 4: Run, expect PASS**, then `pnpm test`.

- [ ] **Step 5: Commit** `fix(net): allow only localhost and IP hosts, detect a shadowed loopback port`

---

### Task 3: One Festquiz per data folder

**Files:**

- Create: `src/server/instanceLock.ts`
- Modify: `src/server/main.ts` (`launch`)
- Test: `src/server/instanceLock.test.ts`, `tests/server/launch.test.ts`

**Interfaces:**

- Produces, in `instanceLock.ts`:

```ts
export const LOCK_FILE = 'festquiz.lock';
export type Lock = { setPort(port: number, instance: string): void; release(): void };
export type LockResult = { kind: 'acquired'; lock: Lock } | { kind: 'running'; port: number };
export interface LockDeps {
	isAlive?: (pid: number) => boolean; // default: process.kill(pid, 0), EPERM counts as alive
	probe?: (port: number, instance: string) => Promise<boolean>; // default: /api/info answers with that instance
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
	startupGraceMs?: number; // default 10_000
}
export function acquireInstanceLock(dir: string, deps?: LockDeps): Promise<LockResult>;
```

- Lock file JSON: `{ pid, startedAt, port?, instance? }`, created with `openSync(path, 'wx', 0o600)` after `mkdirSync(dir, { recursive: true })`.
- On `EEXIST`, read the file. It reports `running` if `port` and `instance` are set and `probe` answers. It waits (250 ms steps, up to `startupGraceMs`) while `pid` is alive and the port is not set yet or does not answer, so another start is in progress. Otherwise the lock is stale: delete it and try once more. Unreadable JSON also counts as stale.
- `setPort` rewrites the file atomically, using `writeJsonAtomic` from `persist.ts`. `release` deletes it only when the file still holds our `pid`. Errors other than `EEXIST` (EACCES, EPERM, EROFS) propagate; Task 4 turns them into the Dokument message.
- `launch()` order: acquire the lock (`running` → `open(http://localhost:<port>)`, return null). Then the existing strict bind and `isFestquizAt` path (on `null` it releases the lock). Then `lock.setPort(server.port, server.instance)`. Register `process.once('exit', lock.release)`. Also release in `RunningServer.close`.

- [ ] **Step 1: Write the failing tests** (`instanceLock.test.ts`, temp dir, injected deps):

- `acquires when no lock exists and writes pid and startedAt`
- `reports running when the lock names a port that answers with its instance`
- `waits for a live starting process, then reports running once it sets its port` (fake `sleep` advances `now`; the other "process" writes the port after two sleeps)
- `takes over a lock whose pid is dead`
- `takes over a lock whose live pid never answers within the grace period`
- `takes over an unreadable lock file`
- `release leaves a lock written by another pid in place`
- `EACCES from the data dir propagates`

`launch.test.ts`:

- `two launches at once start one server`. Use `Promise.all` on two `launch` calls with the same temp data dir, the same free preferred port (found beforehand) on 127.0.0.1, and `open` spies. Exactly one returns a server, and the other's `open` was called with its URL.
- `a second launch finds the first through the lock when the port belongs to another app`. Occupy the preferred port with a foreign server. The first launch falls back to a free port, and the second launch opens that port.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**, then `pnpm test`.
- [ ] **Step 5: Commit** `feat(server): one Festquiz per data folder via a lock file`

---

### Task 4: Start robustly on any OS

**Files:**

- Modify: `src/server/persist.ts`, `src/server/main.ts`, `scripts/build-server.mjs`, `src/lib/strings.ts`
- Test: `src/server/persist.test.ts`, `src/server/fatal.test.ts`
- Create: `src/server/fatal.ts`

**Interfaces:**

- `persist.ts`: `parseShellFolder(regOutput: string, env: Record<string, string | undefined>): string | null` parses the `Personal` value from `reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders" /v Personal` output (`REG_EXPAND_SZ` or `REG_SZ`) and expands `%VAR%` from `env` (case-insensitive names). `dataDir()` on `win32` (no `FESTQUIZ_DATA_DIR`) uses it via `execFileSync('reg', …)`, falling back to `homedir()/Documents`, and appends `Festquiz`. The result is cached per process.
- `persist.ts`: `renameWithRetry(from: string, to: string, rename = renameSync, sleepMs = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)): void`. It retries `EPERM`, `EACCES` and `EBUSY` up to 10 times, 50 ms apart, and rethrows the last error. `writeJsonAtomic` uses it.
- `fatal.ts`: `fatalText(err: unknown, dir: string): string` (Swedish). EACCES, EPERM and EROFS map to `server.dataDenied(dir)`. Anything else maps to `server.startFailed(message)`. Also `showFatal(text: string): void`. On `darwin` it runs `osascript -e 'display alert "Festquiz kunde inte starta" message <text>'` (text escaped for AppleScript) and also logs. On `win32` it logs, then waits for Enter when `process.stdin.isTTY`. Otherwise it logs.
- Strings (`server` group): `dataDenied: (dir) => \`Festquiz får inte spara i ${dir}. På Mac: öppna Systeminställningar → Integritet och säkerhet → Filer och mappar, ge Festquiz tillgång till Dokument och starta igen.\``, `startFailed: (msg) => \`Festquiz kunde inte starta: ${msg}\``, `pressEnter: 'Tryck Enter för att stänga.'`
- Version: `build-server.mjs` defines `__FESTQUIZ_VERSION__` from `package.json`. `main.ts` reads it with `typeof __FESTQUIZ_VERSION__ === 'string' ? … : 'dev'`, uses it for `/api/info`'s `version` and prints `Festquiz <version>` first on start. `process.title = 'Festquiz'`.
- `main()` wraps `launch` in try/catch → `showFatal(fatalText(err, dataDir()))`, exit code 1.

- [ ] **Step 1: Write the failing tests**

- `parseShellFolder` covers three cases: a `%USERPROFILE%\OneDrive\Documents` expansion, a plain `REG_SZ` path, and garbage input → null.
- `renameWithRetry` covers three cases: succeeds after two EPERM, rethrows after 10, and does not retry ENOENT.
- `fatalText` covers EACCES → the Dokument text naming the dir, and a generic Error → `startFailed`.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**, then `pnpm test && pnpm build:server` (the bundle contains the version string).
- [ ] **Step 5: Commit** `feat(server): Windows Documents, save retries, readable start errors, version`

---

### Task 5: Mac app, icon, quit button, packaging and smoke test

**Files:**

- Create: `static/icon.svg`, `assets/icon-1024.png`, `scripts/package.mjs`, `scripts/smoke.mjs`
- Modify: `static/favicon.png`, `src/app.html` (favicon + `apple-touch-icon`), `scripts/build-sea.mjs`, `package.json` (scripts `package`, `smoke`, field `version` stays), `src/server/main.ts`, `src/server/sockets.ts`, `src/routes/+page.svelte`, `src/lib/strings.ts`
- Test: `tests/server/quit.test.ts` (or the existing quit test file)

**Interfaces:**

- Icon: an original mark, not a TV show logo. A rounded velvet square (`#3e0b1d` → `#6b1530`, edge `#a8325a`) holds a 3×3 grid of tiles in `#170910`. One tile is lit in tungsten `#ffe9cf` with a soft rose glow (`#ff5c7a`). Rendered once to `assets/icon-1024.png` (Chrome headless screenshot of the SVG, any local tool), to `static/favicon.png` (64 px) and to `static/apple-touch-icon.png` (180 px).
- `build-sea.mjs` on `darwin` builds `dist/Festquiz.app`. The bundle holds `Contents/MacOS/festquiz` (the SEA binary), `Contents/Resources/Festquiz.icns`, made from `assets/icon-1024.png` with `sips` + `iconutil` (sizes 16–1024 incl. @2x), and `Contents/Info.plist`. The plist keys are:

  - `CFBundleName` and `CFBundleDisplayName`: `Festquiz`
  - `CFBundleIdentifier`: the bundle id
  - `CFBundleExecutable`: `festquiz`
  - `CFBundleIconFile`: `Festquiz`
  - `CFBundlePackageType`: `APPL`
  - `CFBundleShortVersionString` and `CFBundleVersion`: the version
  - `LSUIElement`: true
  - `LSMinimumSystemVersion`: `13.5`
  - `NSDocumentsFolderUsageDescription`: `Festquiz sparar frågebanken och pågående spel i mappen Dokument.`

  Sign it last with `codesign --force --sign - dist/Festquiz.app`. The script no longer writes `Festquiz.command`, but `dist/festquiz` (bare binary) stays.

- Detach on Finder launch: at the top of `main()`, the process checks three things: `process.platform === 'darwin'`, `process.env.__CFBundleIdentifier === BUNDLE_ID`, and `process.env.FESTQUIZ_DETACHED` not set. When all three hold, it spawns `process.execPath` with the same argv, `{ detached: true, stdio: 'ignore', env: { ...process.env, FESTQUIZ_DETACHED: '1' } }`, unrefs it and exits 0. **Verify the env var on this Mac** (`open dist/Festquiz.app` with a temporary log line written to the scratch dir) before relying on it. If LaunchServices does not set it, use a `Contents/MacOS/festquiz` shell launcher (`nohup "$(dirname "$0")/festquiz-server" >/dev/null 2>&1 &`) instead, and record the switch in the report.
- Quit from the start page: a new admin socket event `app:quit`, allowed only when `opts.isLocal(socket)` (otherwise `notAllowed`), calls `opts.onQuit` like `host:quit`. On the start page, a "Stäng Festquiz" button opens `Confirm` (text `home.quitConfirm: 'Stänga Festquiz? Pågående spel sparas och du fortsätter nästa gång du startar.'`). The button shows only when `local`. After the ack the page shows `home.quitDone: 'Festquiz är stängt. Du kan stänga fliken.'`
- `scripts/package.mjs`: runs `pnpm build:sea`, then writes `dist/release/` with the platform's file named as in Global Constraints. On macOS it uses `ditto -c -k --sequesterRsrc --keepParent dist/Festquiz.app <zip>`, with arch from `process.arch` (`arm64` → `mac-arm64`, `x64` → `mac-intel`). On Windows it copies `dist/festquiz.exe`. On Linux it runs `tar -czf … -C dist festquiz`.
- `scripts/smoke.mjs <binary>`: starts the binary with `FESTQUIZ_NO_OPEN=1`, a fresh temp `FESTQUIZ_DATA_DIR`, no detaching (no `__CFBundleIdentifier` match). It reads stdout until `Spelet körs på http://localhost:<port>`, GETs `/api/info` (expects `app: 'festquiz'` and `version` equal to `package.json`'s), GETs `/` (expects 200 HTML), then kills the child by PID. It has a 30 s overall timeout and exits non-zero with the reason on failure. On macOS the binary is `dist/Festquiz.app/Contents/MacOS/festquiz`.

- [ ] **Step 1: Write the failing test** `app:quit calls onQuit for a local socket and is notAllowed for a remote one`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the icon, the bundle, detaching, quit, `package.mjs` and `smoke.mjs`.
- [ ] **Step 4: Verify**

Run: `pnpm test && pnpm lint && pnpm check && node scripts/package.mjs && node scripts/smoke.mjs dist/Festquiz.app/Contents/MacOS/festquiz`. Expected: all pass, `dist/release/Festquiz-<v>-mac-arm64.zip` exists, `codesign --verify --deep --strict dist/Festquiz.app` passes.

Manual check on this Mac, with a scratch data dir via `launchctl setenv FESTQUIZ_DATA_DIR <scratch>` and unset afterwards:

- `open dist/Festquiz.app` opens the browser and shows no Dock icon.
- A second `open` opens the browser on the same port, and `pgrep -f Festquiz.app` shows one server.
- "Stäng Festquiz" ends the process.

Record the PIDs and output in the report.

- [ ] **Step 5: Commit** `feat(release): Festquiz.app, icon, quit from the start page, package and smoke scripts`

---

### Task 6: CI and release workflows

**Files:**

- Create: `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/release-notes.md`
- Modify: `package.json` (`"packageManager": "pnpm@12.16.1"`, `"engines": { "node": ">=26" }`, `"version": "1.0.0"`)

**Interfaces:**

- `ci.yml`: runs on `push` (all branches) and `pull_request`. It has two jobs:

  - `check` on `ubuntu-latest`: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm check`, `pnpm test`, `node scripts/package.mjs`, `node scripts/smoke.mjs dist/festquiz`.
  - `windows` on `windows-latest`: install, `pnpm test`, package, `node scripts/smoke.mjs dist/festquiz.exe`.

  Both use `pnpm/action-setup` (reads `packageManager`) and `actions/setup-node` with `node-version: 26` and `cache: pnpm`. Permissions: `contents: read`.

- `release.yml`: runs on `push: tags: ['v*']` and `workflow_dispatch`. It has two jobs:

  - `build`: a matrix over the four runners. Each runs install, `pnpm test`, package and smoke, then uploads `dist/release/*` as an artifact named after the runner.
  - `publish`: needs `build`, runs only on tag pushes, with `permissions: contents: write`. It first fails if `${GITHUB_REF_NAME#v}` ≠ `package.json` version. Then it downloads all artifacts and runs `gh release create "$GITHUB_REF_NAME" <files> --draft --title "Festquiz $V" --notes-file .github/release-notes.md` with `GH_TOKEN: ${{ github.token }}`. (Final review: a draft, so the owner can try the downloaded files before publishing.)

  A `workflow_dispatch` run builds and uploads artifacts but publishes nothing.

- `.github/release-notes.md` (Swedish): which file to pick per OS, "första gången" in one line per OS, and a link to the help section in README.

- [ ] **Step 1: Write the workflows and notes.** Validate the YAML locally (`node -e` with a YAML parse via `pnpm dlx yaml` or `actionlint` if installed).
- [ ] **Step 2: Commit** `ci: test on Linux and Windows, build releases on version tags`
- [ ] **Step 3: Remote verification (controller, only with the owner's OK to push the branch)**

Push `festquiz-release`, watch `ci.yml` (`gh run watch`), then trigger `release.yml` with `gh workflow run release.yml --ref festquiz-release` and watch it.

Expected: all jobs green, and four artifacts, each holding one file named per Global Constraints. Download the mac-arm64 artifact into the scratch dir and check `codesign --verify --deep --strict` on the unzipped app.

Windows or CI failures go back to the Task 4 and 5 code with a fix commit on this branch.

---

### Task 7: Help page and README

**Files:**

- Create: `src/routes/hjalp/+page.svelte`, `static/help/start.png`, `static/help/tv.png`, `static/help/mobil.png`
- Modify: `src/routes/+page.svelte` (a "Hjälp" link), `src/lib/strings.ts` (`help` group), `README.md`

**Interfaces:**

- `/hjalp` is reachable from any device, with no admin check. It shows the version from `/api/info`. Its sections, in this order:

  1. **Ladda ner och starta**, per OS:
     - Mac: unzip, move to Program if you like, double-click.
     - Windows: double-click the `.exe`.
  2. **Första gången: varningen**:
     - macOS 15+: "Apple kunde inte kontrollera…" → Klar → Systeminställningar → Integritet och säkerhet → **Öppna ändå** → enter the password.
     - Windows: "Windows skyddade datorn" → **Mer information** → **Kör ändå**.
     - Why: the program isn't signed by a paid developer account.
  3. **Brandväggen**:
     - Windows: "Tillåt åtkomst" for private networks.
     - macOS: **Tillåt** on "acceptera inkommande nätverksanslutningar".
     - Without it, phones can't connect.
  4. **Mobilerna hittar inte spelet**, as a checklist:
     - same wifi, not a guest network
     - VPN off on the computer
     - type the address shown under the QR code by hand
     - check the firewall
     - restart Festquiz
  5. **Stänga Festquiz**:
     - Mac: the button on the start page.
     - Windows: the button, or close the window.
  6. **Var sparas allt**: `Dokument/Festquiz`, and the Dokument permission prompt on Mac.

  Copy lives in `strings.ts`. The screenshots are of the game itself (start page with a board, TV lobby with the QR code, phone join form at 390 px width), captured with headless Chrome from a running scratch instance, each under 200 KB. Each has alt text.

- README: the top gets a **Ladda ner** section linking the latest-release URL, with one line per OS on which file to pick. Replace the `Festquiz.command`/`xattr` instructions with the same first-start text as `/hjalp` (shortened), and add a link to the help page. Add the three screenshots. Remove `dist/Festquiz.command` from "Utveckling", and add `pnpm package` and `node scripts/smoke.mjs`.

- [ ] **Step 1: Write the page, copy and README.**
- [ ] **Step 2: Capture the screenshots.**
- [ ] **Step 3: Verify:** `pnpm lint && pnpm check && pnpm test`, and open `/hjalp` in the built app.
- [ ] **Step 4: Commit** `docs: help page and README for downloads, first start and troubleshooting`

---

### Task 8: Accessibility pass

**Files:**

- Modify: whatever the pass finds, under `src/routes/**` and `src/lib/**`
- Create: `docs/superpowers/notes/2026-12-17-a11y-pass.md`

**Interfaces:** none new. Use the `building-accessible-ui` skill's rules (WCAG 2.2 AA).

- [ ] **Step 1: Scan**

Start the built app with a scratch data dir holding one startable board. In headless Chrome (puppeteer-core with the system Chrome, run from the scratch dir, not added to the repo), inject `axe-core` and run it on each view:

- the start page
- `/bank`, a category editor, a board editor, the final editor
- `/installningar`, `/hjalp`
- the host view in lobby, on the board, on a clue with buzzers open, and on the final
- the TV in lobby and on the board
- the phone join form, and the phone in play: waiting, buzz enabled, wager

Record every violation per view in the note.

- [ ] **Step 2: Keyboard walk**

On the same views, Tab through every control. Each one gets a visible focus indicator (contrast ≥ 3:1 against its neighbours) and a logical order. No focus traps outside open dialogs, and Esc closes dialogs with focus returned to the opener. Record findings.

- [ ] **Step 3: Fix**

Fix every critical and serious axe violation and every keyboard finding. Fix moderate ones when the fix is local to one component, and record the rest in the note with a reason. Add unit tests where a fix changes logic (not for pure markup).

- [ ] **Step 4: Re-scan**

Expected: zero critical or serious violations, all keyboard findings fixed. Then `pnpm lint && pnpm check && pnpm test`.

- [ ] **Step 5: Commit** per area, e.g. `fix(a11y): …`.

---

## After the plan

Ask the owner before tagging. Once they agree: `git tag v1.0.0 && git push origin v1.0.0`, watch `release.yml`, and check the draft release lists the four files. The owner tries the downloaded arm64 zip, then publishes the draft.

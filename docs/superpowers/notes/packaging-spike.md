# Packaging spike: single executable on macOS

Date: 2026-12-17. Result: **works**. The SEA serves the whole SPA and socket.io; no fallback layout was needed.

## Technique

- `pnpm build` produces `build/` (adapter-static).
- `pnpm build:server` bundles `src/server/main.ts` with esbuild to `dist/server.cjs` (CJS, target node22, `bufferutil` and `utf-8-validate` external; they are optional ws accelerators and are not needed). 665 kB.
- `node scripts/build-sea.mjs` (or `pnpm build:sea` for all three steps) writes `dist/sea-config.json` with every file in `build/` as an asset (key = URL path, e.g. `_app/immutable/...`), then builds `dist/festquiz`.
- Node v26.12.1 has `node --build-sea`, which is used when `node --help` lists it. Otherwise the script falls back to `--experimental-sea-config` + copy of `process.execPath` + `npx postject` (with `codesign --remove-signature` before and the `NODE_SEA` Mach-O segment). The fallback branch is **untested** here (Node 26 only).
- On macOS the result is ad-hoc signed (`codesign --sign -`); `codesign --verify` passes.
- `seaAssets()` in `static.ts` reads `node:sea` `getAsset(path)` when `isSea()`; `main.ts` uses `seaAssets() ?? diskAssets(...)`. Data dir (SEA and plain node alike): `~/Documents/Festquiz`, overridable with `FESTQUIZ_DATA_DIR` (see `dataDir()` in `persist.ts`).
- Entry detection (R3): `isSea()`, or `require.main === module` in the CJS bundle, or the `import.meta.url` check for `node src/server/main.ts`. `createServer` stays importable without auto-start. The esbuild build defines `import.meta.url` as `undefined`.
- Plain `node dist/server.cjs` (no SEA) finds `build/` beside it or one level up.

## Size

`dist/festquiz`: **146.4 MB** (the whole Node 26 binary plus the app; the app itself is about 1 MB). Download size will be roughly 40-50 MB zipped (not measured). A smaller or older Node would shrink it.

## Verified (macOS 27.2, arm64)

- `FESTQUIZ_NO_OPEN=1 node dist/server.cjs`: `curl localhost:4747/ | grep -c '<html'` -> 1.
- `node src/server/main.ts` still serves (1).
- Binary copied to an empty temp dir (no `build/`): `<html` count 1, `/socket.io/?EIO=4&transport=polling` starts with `0{`, `favicon.png` 200 `image/png`.
- Without `FESTQUIZ_NO_OPEN`: the default browser opened the start page.
- Runtime prints a `DEP0169 url.parse()` deprecation warning (from a dependency, harmless).

## macOS double-click wrapper

Chosen: `Festquiz.command` next to the binary (written to `dist/` by `build-sea.mjs`):

```
#!/bin/bash
cd "$(dirname "$0")"
clear
exec ./festquiz
```

`exec` makes the server the terminal's foreground process, so closing the window (SIGHUP) ends it. The server prints `Spelet körs. Stäng det här fönstret för att avsluta.` after the URLs.

Observed from the shell:

- `open Festquiz.command` (what Finder does) opened Terminal, ran the binary (parent = login zsh on a tty, port 4747 listening), and the browser opened. Not quarantined.
- SIGHUP to the server (what closing the window sends) stopped it and freed the port. The Terminal window itself stays showing "[Process completed]" until closed, unless the user's Terminal profile closes on exit; this was not verified.
- I could not read the Terminal window text (Automation permission prompt for osascript, no screen-capture access), so the visible text is **unverified by eye**.

Quarantine (`xattr -w com.apple.quarantine "0081;00000000;Safari;"` on both files):

- `spctl --assess -vv`: both `rejected`; the `.command` also says `source=no usable signature`.
- `open Festquiz.command` on the quarantined file: the server did **not** start; `open` hung and CoreServicesUIAgent held a Gatekeeper dialog (not read, but this is the standard "cannot be opened / Apple could not verify" prompt). I killed the `open` process.
- Running the quarantined, ad-hoc-signed `./festquiz` directly from a shell works (Gatekeeper is not consulted for shell launches).

## Still needs a human

- Finder double-click on a Safari/Chrome-downloaded zip: exact dialog wording and clicks. Expected on current macOS: first double-click is refused, then System Settings > Privacy & Security > "Open Anyway" (the old right-click > Open bypass no longer works since macOS 15). Needs a real download to confirm.
- Whether the Terminal window text renders as expected and the window closes cleanly.
- Fix that avoids all of this: Developer ID signing + notarization (paid Apple account); `xattr -cr` instructions are the free workaround.
- Unzip by Finder keeps the exec bit? Zip made with `ditto -c -k` or `zip -y` preserves it; test with the real release artifact.

## Windows (plan 6 CI)

Unverified: `festquiz.exe` via `--build-sea` on a Windows runner, SmartScreen behaviour for an unsigned exe, a console window with the same text, `start` browser opening, firewall prompt on first listen.

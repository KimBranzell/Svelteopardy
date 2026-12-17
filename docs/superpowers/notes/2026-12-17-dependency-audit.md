# Dependency audit, 2026-12-17

## Baseline (`pnpm audit`)

| Scope    | Total | Critical | High | Moderate | Low |
| -------- | ----- | -------- | ---- | -------- | --- |
| `--prod` | 10    | 0        | 9    | 1        | 0   |
| all      | 102   | 5        | 38   | 46       | 13  |

All 10 prod advisories came through `socket.io` (engine.io 6.6.2, ws 8.17.1, socket.io-parser 4.2.4).

## What changed

- `socket.io` and `socket.io-client` to `^4.8.4`; a deep `pnpm update` of engine.io, ws, socket.io-parser, engine.io-client and socket.io-adapter pulled the patched transitive versions. No `pnpm.overrides` were needed.
- `pnpm update` in range for dev dependencies (svelte 5.3 to 5.61, Kit 2.9 to 2.70, vite 5.4.11 to 5.4.21, eslint 9.16 to 9.39, prettier 3.4 to 3.10, svelte-check, and others). pnpm 12 rewrote the ranges in `package.json` to the resolved versions.
- Fallout: svelte `custom_element_props_identifier` lint error in `Button.svelte` (ignored inline, the app does not use custom elements); Prettier 3.10 reformats multi-layer CSS `background` values (formatting only).

## Result

| Scope    | Total | Critical | High | Moderate | Low |
| -------- | ----- | -------- | ---- | -------- | --- |
| `--prod` | 0     | 0        | 0    | 0        | 0   |
| all      | 21    | 4        | 2    | 11       | 4   |

## Residual critical and high advisories (all dev-only)

No same-major patched version exists for any of them (the fixes are in the next major), so no override applies.

| Package              | Path                                         | Advisory                                 | Severity | Why dev-only                                                                                   |
| -------------------- | -------------------------------------------- | ---------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| vitest 2.1.9         | vitest                                       | GHSA-5xrq-8626-4rwp                      | critical | Test runner, not shipped                                                                       |
| tinypool 1.1.1       | vitest > tinypool                            | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr | critical | Test runner worker pool                                                                        |
| vite 5.4.21          | @sveltejs/vite-plugin-svelte > vitefu > vite | GHSA-p4f5-76q4-ffq7                      | critical | Dev server and build tool; output is static files                                              |
| vite 5.4.21          | same                                         | GHSA-587h-7wmj-h5pm                      | high     | Dev server and build tool                                                                      |
| @sveltejs/kit 2.70.4 | @sveltejs/kit                                | GHSA-3r8g-jcqq-3p5j                      | high     | Build-time only: `adapter-static` prerenders the UI; Kit's server runtime is not in the binary |

The remaining 11 moderate and 4 low are the same packages (vite, vitest, @vitest/mocker, esbuild, kit, cookie via kit).

## Majors deferred

SvelteKit 3, Vite 8 (or 6.4.6+), Vitest 3.2.6+ / 5, ESLint 10, TypeScript 7. Upgrade later as one separate task; it clears the residual advisories above.

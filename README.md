# Festquiz

Ett svenskt festquiz i Jeopardy-stil. En person är värd och styr spelet, en TV visar spelplanen och 2–6 spelare buzzar in från sina mobiler. Allt går via det lokala nätverket, så det fungerar utan internet.

## Så spelar du

1. Starta programmet (dubbelklicka på `Festquiz.command` eller `festquiz`). Startsidan öppnas i webbläsaren.
2. Välj **Nytt spel**. Öppna TV-vyn på TV:n eller en andra skärm.
3. Spelarna skannar QR-koden på TV:n med mobilen och skriver sitt namn. Det går också att öppna adressen som visas och skriva in den fyrtecknade spelkoden.
4. När minst två har gått med trycker värden på **Starta**. Värden styr med tangentbordet: kolumnsiffra och radsiffra väljer ruta, mellanslag öppnar buzzers, `R` är rätt, `F` är fel, `Z` ångrar och `Esc` visar svaret och går tillbaka till spelplanen.

Stänger du programmet och startar det igen fortsätter pågående spel där de var, och spelare och TV hittar tillbaka av sig själva.

### macOS och Gatekeeper

Programmet är inte signerat av en registrerad utvecklare. Första gången: försök öppna det, gå sedan till Systeminställningar → Integritet och säkerhet och välj **Öppna ändå**. Alternativt, i Terminal:

```bash
xattr -cr /sökväg/till/festquiz /sökväg/till/Festquiz.command
```

Spelen sparas i `~/Documents/Festquiz` (ändra med miljövariabeln `FESTQUIZ_DATA_DIR`).

Startar du programmet en gång till medan det redan körs öppnas det pågående spelet i webbläsaren i stället för ett nytt program.

## Utveckling

```bash
pnpm install
pnpm dev          # servern på :4747 och Vite med proxy
pnpm test         # Vitest: tillståndsmaskin, register, sockets, klient
pnpm lint && pnpm check
pnpm build:sea    # dist/festquiz + dist/Festquiz.command (en enda körbar fil)
```

Node 26. Serverkoden är TypeScript som kan köras direkt av Node (inga `enum`, importer med `.ts`).

## Arkitektur

1. **Tillståndsmaskin** (`src/lib/game/machine.ts`): ren, deterministisk `reduce(state, action, now)`, inklusive Ångra.
2. **Register** (`src/server/registry.ts`): alla levande spel, hemligheter, servertimers och sparning till disk.
3. **Sockets** (`src/server/sockets.ts`): protokollet. Identiteten kommer från hemligheten, aldrig från klienten, och återanslutning går via `resume`.
4. **Vyer** (`src/lib/game/view.ts`): servern räknar fram en egen vy för värd, TV och spelare. Svar skickas bara till värden (till TV:n först när de visas).
5. **Session** (`src/lib/client/session.svelte.ts`): en enda klientsession per flik som återupptar sig själv och driver sidorna under `src/routes/`.

Mer: [designspecen](docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md) och [paketeringsanteckningen](docs/superpowers/notes/packaging-spike.md).

## Status

Plan 1 (kärnan) är klar: ett spelbart spel med en omgång, värd, TV och mobil, som aldrig fastnar. Nästa steg: frågebank och editor, flera omgångar med insatsruta och final, ljud, AI-förslag på frågor och släppta versioner.

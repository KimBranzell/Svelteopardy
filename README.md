# Festquiz

Ett svenskt festquiz i Jeopardy-stil. En person är värd och styr spelet, en TV visar spelplanen och 2–6 spelare buzzar in från sina mobiler. Allt går via det lokala nätverket, så det fungerar utan internet.

## Så spelar du

1. Starta programmet (dubbelklicka på `Festquiz.command` eller `festquiz`). Startsidan öppnas i webbläsaren.
2. Välj ett bräde på startsidan och tryck **Starta**. Öppna TV-vyn på TV:n eller en andra skärm.
3. Spelarna skannar QR-koden på TV:n med mobilen och skriver sitt namn. Det går också att öppna adressen som visas och skriva in den fyrtecknade spelkoden.
4. När minst två har gått med trycker värden på **Starta**. Värden styr med tangentbordet: kolumnsiffra och radsiffra väljer ruta, mellanslag öppnar buzzers, `R` är rätt, `F` är fel, `Z` ångrar och `Esc` visar svaret och går tillbaka till spelplanen.

Stänger du programmet och startar det igen fortsätter pågående spel där de var, och spelare och TV hittar tillbaka av sig själva.

### macOS och Gatekeeper

Programmet är inte signerat av en registrerad utvecklare. Första gången: försök öppna det, gå sedan till Systeminställningar → Integritet och säkerhet och välj **Öppna ändå**. Alternativt, i Terminal:

```bash
xattr -cr /sökväg/till/festquiz /sökväg/till/Festquiz.command
```

Spel och frågebank sparas i `~/Documents/Festquiz` (ändra med miljövariabeln `FESTQUIZ_DATA_DIR`).

Startar du programmet en gång till medan det redan körs öppnas det pågående spelet i webbläsaren i stället för ett nytt program.

## Frågebanken: egna kategorier och bräden

Allt du skriver sparas i **frågebanken**. Öppna den från startsidan (**Banken**). Det går bara från datorn som kör Festquiz.

- **Kategori:** ett namn och exakt fem frågor, lättast först (100–500 poäng). Varje fråga har ett svar. Fråga högst 300 tecken, svar högst 120, namn högst 40. Du kan spara en halvfärdig kategori, men den går inte att spela förrän alla fem är ifyllda.
- **Bräde:** 3–6 kategorier i kolumner. Välj kategorier ur banken, skapa en ny direkt på brädet (**Ny kategori här**) eller låt **Fyll resten** lägga till kategorier du inte spelat på länge. Ändringar sparas automatiskt. En kategori kan ligga på flera bräden, och ändrar du den ändras den på alla.
- **Starta:** när brädet visar **Klart att spela** startar du det från brädets sida eller från startsidan. Raderar du en kategori som ett bräde använder blir platsen tom och brädet går inte att starta förrän du fyllt den.
- **Pågående spel:** ett spel behåller sina frågor från start. Ändrar du en kategori mitt under kvällen märker spelarna ingenting.
- Omgång 2 och final kan redan läggas in på ett bräde, men än så länge spelas bara omgång 1.

### Var banken ligger

I `~/Documents/Festquiz` (eller mappen i `FESTQUIZ_DATA_DIR`): `bank.json` är banken, `settings.json` är inställningarna och `backups/` innehåller säkerhetskopior (en per timme, de tio senaste). Går `bank.json` sönder används den senaste kopian, och en fil som inte går att läsa flyttas åt sidan i stället för att skrivas över.

### Dela med vänner

Under **Inställningar** exporterar du hela banken till en fil som du skickar vidare. Din vän väljer **Importera** och pekar på filen. Importen lägger till nytt och uppdaterar det som är nyare, men tar aldrig bort något. Filer som inte är en Festquiz-bank avvisas, och enskilda kategorier som inte går att läsa hoppas över och räknas i sammanfattningen.

### Tider

Under **Inställningar** väljer du hur länge buzzers är öppna (5–30 sekunder, normalt 10) och hur länge den som buzzat har på sig att svara (5–60 sekunder, normalt 15). Ändringen gäller nästa spel du startar.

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

Plan 1 (kärnan) och plan 2 (frågebank, brädeditor, export och import, tidsinställningar) är klara. Nästa steg: flera omgångar med insatsruta och final, ljud, AI-förslag på frågor och släppta versioner.

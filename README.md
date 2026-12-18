# Festquiz

Ett svenskt festquiz i Jeopardy-stil. En person är värd och styr spelet, en TV visar spelplanen och 2–6 spelare buzzar in från sina mobiler. Allt går via det lokala nätverket, så det fungerar utan internet.

## Ladda ner

Hämta den senaste versionen på [GitHub Releases](https://github.com/KimBranzell/Svelteopardy/releases/latest). Du behöver inget konto. Välj filen som passar din dator:

- **Mac med Apple-chip (M1 och senare):** `Festquiz-<version>-mac-arm64.zip`
- **Äldre Mac med Intel-chip:** `Festquiz-<version>-mac-intel.zip`
- **Windows:** `Festquiz-<version>-windows-x64.exe`
- **Linux:** `Festquiz-<version>-linux-x64.tar.gz`

![Startsidan med ett bräde som är klart att spela](static/help/start.png)

## Så spelar du

1. Starta programmet: dubbelklicka på `Festquiz` (Mac) eller på `.exe`-filen (Windows). Startsidan öppnas i webbläsaren. Första gången kan datorn varna, se [Hjälp](#hjälp).
2. Välj ett bräde på startsidan och tryck **Starta**. Öppna TV-vyn på TV:n eller en andra skärm.
3. Spelarna skannar QR-koden på TV:n med mobilen och skriver sitt namn. Det går också att öppna adressen som visas och skriva in den fyrtecknade spelkoden.
4. När minst två har gått med väljer värden hur kvällen ser ut (se nedan) och trycker på **Starta**. Värden styr med tangentbordet: kolumnsiffra och radsiffra väljer ruta, mellanslag öppnar buzzers, `R` är rätt, `F` är fel, `Z` ångrar och `Esc` visar svaret och går tillbaka till spelplanen.

### En kväll: kontroll, omgångar, insatsruta och final

- **Alternativ i lobbyn:** _En omgång_ eller _Två omgångar_, och _Med final_. Valen är bara öppna när brädet har en komplett omgång 2 respektive en final.
- **Kontroll:** den som svarade rätt senast väljer nästa ruta (markerat `Väljer` på spelarkortet). Vid start av en omgång får den med lägst poäng kontrollen, vid lika slumpas den. Värden kan ge kontrollen till någon annan under **Justera**.
- **Insatsruta:** några dolda rutor per omgång (en i omgång 1, två i omgång 2, aldrig översta raden) är insatsrutor. Den som har kontrollen satsar själv i mobilen, eller värden gör det åt hen, innan frågan visas. Insatsen är minst 5 och högst det större av spelarens poäng och omgångens högsta rutvärde. Rätt ger insatsen, fel drar den, och ingen annan får buzza. Insatsrutorna syns bara för värden.
- **Omgångsbyte:** omgången tar slut av sig själv när sista rutan är spelad. Vill värden avsluta den i förtid väljer hen **Meny → Avsluta omgången**; rutor som inte spelats hoppas då över. Efter omgång 1 kommer ett mellanspel och sedan omgång 2 med nya kategorier.
- **Final:** först visas kategorin. Alla med mer än 0 poäng när insatserna öppnas deltar; de satsar i mobilen mellan 0 och sina poäng. Den som inte hinner satsa satsar 0. Sedan visas frågan och spelarna har 30 sekunder på sig att skriva sitt svar (max 120 tecken); det som står i rutan när tiden är ute räknas. Svaren avslöjas ett i taget, den med lägst poäng först (vid lika i den ordning de gick med), och värden dömer varje svar med `R` eller `F`. Insatsen läggs till eller dras av, och därefter är kvällen slut.

### Ljud

Ljudet kommer från TV:n, som har högtalarna. Alla ljud skapas i själva programmet: det finns inga ljudfiler.

- **Slå på ljudet:** första gången visar TV-vyn **Tryck för att slå på ljud** (webbläsare kräver ett tryck eller klick). Vill du köra utan väljer du **Fortsätt utan ljud**.
- **Ljud…:** under **Meny → Ljud…** hos värden finns ljud av/på och volym. Där väljer du också vilken variant av varje ljud som ska användas och kan förhandslyssna på dem. **Spara som standard för nya spel** sparar valen på värdens dator, så att nästa spel startar med dem.
- **Tangenten `M`:** slår ljudet av och på.
- **Mobilerna:** spelarnas telefoner är tysta. Bara när man själv buzzar hörs ett litet klick (och telefonen vibrerar som förut).

### Värdens tangenter

| Tangent                                 | Gör                                                              |
| --------------------------------------- | ---------------------------------------------------------------- |
| Kolumnsiffra, radsiffra (t.ex. `3` `2`) | Väljer ruta. Kolumnsiffran väntar 1,5 s på radsiffran            |
| Mellanslag                              | Öppnar buzzers                                                   |
| `R` / `F`                               | Rätt / fel på den som svarar, en insatsfråga eller ett finalsvar |
| `Esc`                                   | Visar svaret, och sedan tillbaka till spelplanen                 |
| `Z`                                     | Ångrar senaste ändringen                                         |
| `M`                                     | Slår ljudet av och på                                            |

`Enter` har ingen egen funktion: det trycker på den knapp som har fokus, som vanligt i en webbsida.

Stänger du programmet och startar det igen fortsätter pågående spel där de var, och spelare och TV hittar tillbaka av sig själva.

Startar du programmet en gång till medan det redan körs öppnas det pågående spelet i webbläsaren i stället för ett nytt program.

![TV-vyn med QR-kod och spelkod](static/help/tv.png)
![Mobilen där spelaren går med](static/help/mobil.png)

## Hjälp

Samma text finns i programmet under **Hjälp** på startsidan (`/hjalp`).

### Första gången: varningen

Festquiz är inte signerat med ett betalt utvecklarkonto, så datorn varnar första gången. Du behöver bara göra det här en gång.

- **Mac (macOS 15 eller senare):** när du ser ”Apple kunde inte kontrollera…” trycker du på **Klar**. Gå sedan till Systeminställningar → Integritet och säkerhet, scrolla till Säkerhet och tryck på **Öppna ändå**. Gör det direkt efteråt, knappen syns bara en stund. Tryck på **Öppna ändå** en gång till och skriv ditt lösenord. Äldre macOS: högerklicka på Festquiz, välj **Öppna** och sedan **Öppna** igen.
- **Windows:** när du ser ”Windows skyddade datorn” trycker du på **Mer information** och sedan **Kör ändå**. Webbläsaren kan också varna för att filen sällan laddas ner: välj **Behåll** (i Edge: tre prickar, **Behåll**, **Behåll ändå**).

### Brandväggen

Om datorn frågar om Festquiz får ta emot anslutningar, svara ja, annars kan mobilerna inte gå med. På Windows: **Tillåt åtkomst** för privata nätverk (och för offentliga om nätverket är markerat som Offentligt, eller ändra det till privat). Rutan kan kalla programmet Node.js JavaScript Runtime. Det är Festquiz, så tillåt det. På Mac: **Tillåt**.

### Mobilerna hittar inte spelet

- Datorn och mobilerna är på samma wifi, inte ett gästnätverk.
- VPN är avstängt på datorn.
- Skriv adressen under QR-koden för hand i mobilen.
- Kolla brandväggen enligt ovan. Har någon tryckt på Avbryt eller Neka: Windows, Windows Defender-brandväggen, Tillåt en app genom brandväggen. Mac, Systeminställningar, Nätverk, Brandvägg.
- Stäng Festquiz och starta det igen.

### Stänga Festquiz

På Mac har programmet inget fönster: tryck på **Stäng Festquiz** på startsidan. På Windows trycker du på samma knapp eller stänger det svarta fönstret. Pågående spel sparas.

### Var sparas allt

Spel och frågebank sparas i `Dokument/Festquiz` (`~/Documents/Festquiz`). På Mac frågar datorn första gången om Festquiz får använda Dokument. Programmets logg på Mac ligger i `~/Library/Logs/Festquiz.log`. Mappen kan ändras med miljövariabeln `FESTQUIZ_DATA_DIR`.

## Frågebanken: egna kategorier och bräden

Allt du skriver sparas i **frågebanken**. Öppna den från startsidan (**Banken**). Det går bara från datorn som kör Festquiz.

- **Kategori:** ett namn och exakt fem frågor, lättast först (100–500 poäng). Varje fråga har ett svar. Fråga högst 300 tecken, svar högst 120, namn högst 40. Du kan spara en halvfärdig kategori, men den går inte att spela förrän alla fem är ifyllda.
- **Bräde:** 3–6 kategorier i kolumner. Välj kategorier ur banken, skapa en ny direkt på brädet (**Ny kategori här**) eller låt **Fyll resten** lägga till kategorier du inte spelat på länge. Ändringar sparas automatiskt. En kategori kan ligga på flera bräden, och ändrar du den ändras den på alla.
- **Starta:** när brädet visar **Klart att spela** startar du det från brädets sida eller från startsidan. Raderar du en kategori som ett bräde använder blir platsen tom och brädet går inte att starta förrän du fyllt den.
- **Pågående spel:** ett spel behåller sina frågor från start. Ändrar du en kategori mitt under kvällen märker spelarna ingenting.
- **Omgång 2 och final:** ett bräde kan ha en andra omgång och en final (kategori, fråga och svar). Då kan värden välja _Två omgångar_ och _Med final_ i lobbyn.

### Var banken ligger

I `~/Documents/Festquiz` (eller mappen i `FESTQUIZ_DATA_DIR`): `bank.json` är banken, `settings.json` är inställningarna och `backups/` innehåller säkerhetskopior (en per timme, de tio senaste). Går `bank.json` sönder används den senaste kopian, och en fil som inte går att läsa flyttas åt sidan i stället för att skrivas över.

### Dela med vänner

Under **Inställningar** exporterar du hela banken till en fil som du skickar vidare. Din vän väljer **Importera** och pekar på filen. Importen lägger till nytt och uppdaterar det som är nyare, men tar aldrig bort något. Filer som inte är en Festquiz-bank avvisas, och enskilda kategorier som inte går att läsa hoppas över och räknas i sammanfattningen.

### Tider

Under **Inställningar** väljer du hur länge buzzers är öppna (5–30 sekunder, normalt 10) och hur länge den som buzzat har på sig att svara (5–60 sekunder, normalt 15). Ändringen gäller nästa spel du startar.

## AI-förslag (valfritt)

Claude kan föreslå frågor åt dig i banken. I kategorieditorn ger **✨ Föreslå frågor** fem frågor med stigande svårighet utifrån kategorinamnet, eventuella önskemål och vald svårighet. Du bockar för vilka du vill ha och kan be om **Nytt förslag** på en enskild rad. I finaleditorn ger **✨ Föreslå en finalfråga** en kategori, en fråga och ett svar.

- **Nyckel:** skapa en API-nyckel hos Anthropic på [platform.claude.com/settings/keys](https://platform.claude.com/settings/keys) och klistra in den under **Inställningar → AI-förslag**. Knapparna syns först när en nyckel är sparad. Nyckeln sparas bara i `settings.json` på datorn som kör Festquiz och följer inte med när du exporterar banken. Mappen är Festquiz datamapp (Dokument/Festquiz), så om Dokument synkas till iCloud synkas filen med nyckeln också.
- **Kostnad:** varje förslag dras från ditt konto hos Anthropic, oftast under en krona.
- **Vad som skickas:** kategorinamnet eller ämnet, dina önskemål och svårigheten. När du ber om ett nytt förslag på en rad skickas också kategorins övriga föreslagna frågor, så att det inte blir dubbletter. Inget annat ur banken skickas.
- **Inget sparas förrän du godkänner:** förslagen hamnar i banken först när du trycker **Lägg in valda** eller **Använd** (**Ersätt med förslaget** om finalen redan har text). Avbryter du händer ingenting.
- **Internet:** förslagen kräver internetanslutning. Själva spelet fungerar fortfarande helt utan.

## Utveckling

```bash
pnpm install
pnpm dev          # servern på :4747 och Vite med proxy
pnpm test         # Vitest: tillståndsmaskin, register, sockets, klient
pnpm lint && pnpm check
pnpm build:sea    # dist/festquiz + dist/Festquiz.app (en enda körbar fil)
pnpm package      # bygger och skriver releasefilen för den här datorn till dist/release/
node scripts/smoke.mjs dist/festquiz   # startar bygget och kontrollerar att det svarar
```

En versionstagg (`v1.2.3`, samma version som i `package.json`) bygger alla paket i GitHub Actions och lägger upp dem som ett utkast under Releases. Prova filerna och publicera sedan utkastet.

Node 26. Serverkoden är TypeScript som kan köras direkt av Node (inga `enum`, importer med `.ts`).

## Arkitektur

1. **Tillståndsmaskin** (`src/lib/game/machine.ts`): ren, deterministisk `reduce(state, action, now)`, inklusive Ångra.
2. **Register** (`src/server/registry.ts`): alla levande spel, hemligheter, servertimers och sparning till disk.
3. **Sockets** (`src/server/sockets.ts`): protokollet. Identiteten kommer från hemligheten, aldrig från klienten, och återanslutning går via `resume`.
4. **Vyer** (`src/lib/game/view.ts`): servern räknar fram en egen vy för värd, TV och spelare. Svar skickas bara till värden (till TV:n först när de visas).
5. **Session** (`src/lib/client/session.svelte.ts`): en enda klientsession per flik som återupptar sig själv och driver sidorna under `src/routes/`.

Mer: [designspecen](docs/superpowers/specs/2026-12-16-festquiz-omtag-design.md) och [paketeringsanteckningen](docs/superpowers/notes/packaging-spike.md).

## Status

Plan 1 (kärnan), plan 2 (frågebank, brädeditor, export och import, tidsinställningar), plan 3 (kontroll, två omgångar, insatsrutor och final), plan 4 (ljud) och plan 5 (AI-förslag) är klara. Nästa steg: släppta versioner.

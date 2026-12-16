# Festquiz – omtag: design

Datum: 2026-12-16 · Status: utkast för granskning

## Syfte och varför

Ett frågesportspel med kategoribräde för fester: värden väljer en valör på brädet, frågan visas på TV:n och spelarna tävlar om att buzza först med sina mobiler. Den nuvarande versionen (SvelteKit + socket.io) fungerade inte vid riktigt spel: buzzrar fastnade, klienter gled ur synk och en omladdning eller en mobil som somnade kastade ut deltagare eller värden. Granskningen (se _Bakgrund_) visar att orsaken är arkitekturen, inte enskilda buggar: varje klient räknar ut sin egen buzzer- och timerstatus, och servern litar på vad klienterna påstår.

Målet är ett spel som **alltid** håller ihop under en fest, som är **enkelt att starta och gå med i**, och som vem som helst kan köra på sin egen dator utan teknisk bakgrund.

## Användning

- **Plats:** en fest i ett rum. Allt går över hemmets wifi och ingenting ligger på nätet.
- **Roller och enheter:**
  - **Värd** på laptop eller iPad (mobil ska fungera men är andrahandsval). Värden väljer rutor, ser svaret, bedömer svar och styr flödet.
  - **TV-vy** (tidigare "audience"): en egen sida som körs på en egen enhet och speglas eller castas till TV:n. Den visar brädet, poängen, frågan, vem som buzzat och svaret när värden visar det. Den visar aldrig värdens vy och tar aldrig emot dolda svar.
  - **Spelare**, 2–6 stycken (tidigare hårdkodat 3), med mobilen som buzzer. Mobilen visar också spelarens egen poäng och status.
  - **Publik:** tittar på TV:n och har ingen egen enhet.
- **Användare:** ägaren och hens vänner. Vem som helst ska kunna installera spelet på sin dator.

## Mål

1. Buzzern kan aldrig fastna. Varje klient visar alltid serverns sanning.
2. En omladdning, en mobil som somnar eller ett wifi-avbrott leder automatiskt tillbaka in i samma spel med samma roll och poäng. Det gäller både värden, spelarna och TV:n.
3. Att gå med kräver bara att man skannar en QR-kod och skriver sitt namn.
4. Det är snabbt för värden att välja ruta och bedöma svar, med mus, tryck eller tangentbord.
5. Kategorier skapas i en visuell editor utan filformat, med valfri AI-hjälp, och sparas i en återanvändbar bank.
6. Spelet distribueras som ett program man dubbelklickar på, för macOS och Windows (Linux om det inte kostar något extra).

## Icke-mål (v1)

- Konton, inloggning eller en publik webbtjänst.
- Att gästerna bidrar med frågor.
- Synkning av banken mellan datorer. Banken delas genom att man exporterar och importerar en fil.
- Bilder, ljud eller video _i frågor_. Spelets egna ljudeffekter ingår, se avsnitt 11.
- Flerspråkigt gränssnitt. Det blir svenska i v1, men strängarna samlas på ett ställe.
- Kodsignering. Den kan läggas till senare om varningen för okänd utvecklare visar sig vara ett verkligt hinder.

## Anti-mål (misslyckande även om det "fungerar")

- Svaren når en spelare eller TV-vyn i förväg, även via devtools eller websocket-trafiken.
- En spelare ser en aktiv buzzer som inte gör något, eller en låst buzzer när hen borde få buzza.
- Värden måste ladda om sidan eller "fixa" något mitt i spelet.
- Installationen kräver en terminal, Node, Docker eller `npm`.
- Spelet ser ut eller låter som en kopia av TV-programmet. Det ska ha eget namn, egen färgsättning, egna ljud och egen musik, och ingen formulering i stil med "What is …?". Mekaniken från genren (insatsruta, två omgångar, finalfråga) är däremot med.

## Begränsningar

- Det finns ingen https på det lokala nätet. Därför finns inte Wake Lock API på spelarnas mobiler, eftersom det kräver en säker anslutning. Spelet måste tåla att mobiler somnar.
- Första gången programmet startas frågar datorns brandvägg om inkommande anslutningar ska tillåtas. Programmet och dess hjälptext ska förbereda användaren på det.
- Gästnätverk blockerar ibland trafik mellan enheter. Hjälptexten ska föreslå mobilens surfzon som reserv.
- Programmet är osignerat. macOS och Windows varnar därför första gången, och hjälptexten ska visa hur man öppnar det ändå.
- Projektets befintliga stack ska behållas: SvelteKit, Svelte 5 (skrivs om från Svelte 4-syntax till runes) och socket.io.

## Tillvägagångssätt

|             | Alternativ                                                                     | Avvägning                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅ **Valt** | **SvelteKit + socket.io, kärnan omskriven, levererad som dubbelklicksprogram** | Bygger vidare på befintlig kod. Ett program per operativsystem, och värdens vy öppnas i webbläsaren. Nackdel: osignerat, så första starten ger en varning. |
|             | Skrivbordsapp (Electron/Tauri)                                                 | Eget fönster och appikon, men tyngre byggverktyg och samma signeringsproblem. Kan läggas som skal runt det valda alternativet senare.                      |
|             | Docker eller `npm install`                                                     | Utesluts: kräver teknisk kunskap.                                                                                                                          |
|             | Webbtjänst på nätet                                                            | Utesluts av ägaren: spelet ska inte leva på nätet.                                                                                                         |

Ägaren valde dubbelklicksprogrammet med SvelteKit.

## Design

### 1. Servern äger spelet

Hela spelets tillstånd och alla regler finns på servern som en **ren tillståndsmaskin**, `(state, action, now) → state`, utan I/O. Den kan enhetstestas med händelseförloppen under _Bakgrund_. Ett tunt socket-lager översätter händelser till actions, kör maskinen och sänder resultatet.

Faser per spel:

```
lobby → board(round) → reading → open(deadline) → answering(playerId, deadline)
            ▲             ▲   │                 │
            │             │   └─(tiden ute)──┐  ├─ Rätt → revealed
            │             └──── Fel ─────────┼──┘
            │                                ▼
            ├──────────── revealed ◄─────────┘
            │
            └─ (insatsruta) → wager(playerId) → wagerAnswering(playerId) → revealed

board(1) klar → board(2) klar → final:
  finalCategory → finalWagering → finalAnswering(deadline) → finalReveal → finished
```

Om värden har valt en omgång går spelet direkt från board(1) till final, eller till finished om brädet saknar finalfråga.

- `reading`: frågan visas och buzzrarna är låsta medan värden läser högt. En spelare som buzzar för tidigt blir spärrad i 500 ms (servern registrerar spärren).
- `open`: buzzrarna är öppna för spelare som inte finns i frågans `lockedOut`-mängd. Servern sätter en `deadline` som tidsstämpel.
- `answering`: den första giltiga buzzen vinner. Servern sätter en svarsdeadline, men den är **bara en visuell signal**. När den passerats visar TV:n och spelarens mobil "Tiden ute", och värden bedömer fortfarande med Rätt eller Fel. Bara värden kan avsluta fasen, och servern behöver ingen automatisk övergång här. _(Claudes beslut: på en fest är det värden som avgör, och automatiska avdrag på grund av tid upplevs som orättvisa.)_
- **Fel:** poäng dras av, spelaren läggs i `lockedOut` och fasen går tillbaka till `open` med en ny deadline. Om alla är utelåsta går fasen till `revealed`.
- **Rätt:** poäng läggs till och fasen går till `revealed`.
- **Tiden ute** i `open` leder till `revealed`. Ingen förlorar poäng.
- `revealed`: svaret visas på TV:n. Värden går tillbaka till brädet.
- **Ångra:** värden kan ångra den senaste bedömningen eller poängändringen. Det sker genom en historikstack av tidigare tillstånd per spel.
- **Manuell poängjustering** finns i en meny i värdens vy.
- **Kontroll:** spelet håller reda på vilken spelare som väljer nästa ruta. Den som senast svarade rätt får kontrollen. I början och efter en fråga som ingen klarat behålls den, och vid start har spelaren med lägst poäng kontrollen (vid lika avgör slumpen). TV:n visar till exempel "Anna väljer". Spelaren säger sitt val högt och värden klickar. Värden kan flytta kontrollen manuellt.
- **Omgångar:** omgång 1 har valörerna 100–500 och omgång 2 har 200–1000. Omgång 2 har egna kategorier. När omgång 1 är klar visar TV:n en övergång och brädet fylls på nytt. Värden kan avsluta en omgång i förtid. Vid start väljer värden "En omgång" eller "Två omgångar" och om finalen ska vara med.
- **Insatsruta:** när spelet startar slumpar servern fram en dold insatsruta i omgång 1 och två i omgång 2 (aldrig i rad 1 och aldrig två i samma kategori). Bara värdens vy får veta var de ligger, och de markeras diskret där.
  - Om värden väljer en insatsruta går fasen till `wager` för spelaren med kontroll. TV:n visar en egen effekt och "Insats!", men inte frågan.
  - Spelaren anger sin insats på mobilen. Insatsen är minst 5 och högst det största av spelarens egen poäng och brädets högsta valör i omgången. Värden kan ange insatsen åt spelaren om hen säger den högt.
  - I fasen `wagerAnswering` visas frågan. Bara den spelaren svarar och ingen får buzza. Värden bedömer, och insatsen läggs till eller dras av. Fasen har ingen tidsgräns.
- **Final:** finalen består av en kategori och en fråga.

  1. `finalCategory`: TV:n visar bara kategorin.
  2. `finalWagering`: alla spelare med mer än 0 poäng satsar i hemlighet på mobilen, mellan 0 och sin poäng. TV:n visar vilka som har satsat, men inte beloppen. Värden går vidare när alla har satsat eller trycker på "Vidare ändå", och då räknas den som inte har satsat som 0.
  3. `finalAnswering`: frågan visas och tänkmusiken spelas. Spelarna skriver sitt svar på mobilen med en deadline på 30 sekunder. Servern låser svaren när tiden går ut, och den som inte har svarat har ett tomt svar.
  4. `finalReveal`: värden går igenom spelarna från lägst till högst poäng. För varje spelare visar TV:n svaret, värden bedömer det och därefter visas insatsen och den nya poängen.
  5. `finished`: slutskärmen visas.

  Insatser och finalsvar skickas bara till värdens vy tills de visas på TV:n.

- Alla timers ägs av servern. När en deadline passeras skapar servern själv en action. Klienterna räknar bara ned visuellt utifrån `deadline − serverNow` och kompenserar för klockskillnad med en uppmätt offset.

### 2. En vy per roll och ett enda event

- Funktionen `view(game, role, playerId?)` skapar hela ögonblicksbilden för en mottagare. **Bara värdens vy innehåller svar**, och TV-vyn får svaret först i fasen `revealed`. Spelarnas vy innehåller `canBuzz`, `myStatus` (`idle | locked | lockedOut | buzzed | answering`), vad mobilen ska fråga efter (insats, finalinsats, finalsvar) och dess gränser, den egna poängen och poängställningen.
- Varje övergång sänder ögonblicksbilden till varje mottagare med ett ökande `version`. Klienterna ignorerar äldre versioner.
- De gamla eventen `buzz-reset`, `scores-updated`, `players-updated`, `player-state-sync` och de fördröjda `setTimeout`-anropen tas bort.
- Klienterna är rena renderare och har ingen egen status för `hasBuzzed`, `scored` eller timer.
- Buzzen skickas med socket.io-ack. Knappen visar "skickar…" tills ack kommer, och svaret kan vara "för sent" eller "spärrad".
- Varje avvisad handling ger ett `error { code }` med begriplig svensk text. Ingenting avvisas tyst.

### 3. Identitet och återanslutning

- När ett spel skapas får värden en `hostSecret`. När en spelare går med får hen `{ playerId, secret }`. När TV-vyn ansluts får den en `tvSecret`. Hemligheterna sparas i webbläsarens lagring på respektive enhet.
- All behörighet avgörs från `socket.data`, som sätts vid anslutning och återupptagning. Servern litar aldrig på namn eller id som skickas i en payload.
- Lyssnarna registreras **en gång**, i en gemensam klientstore. Vid varje `connect`, även automatisk återanslutning, skickar klienten `resume { gameCode, secret }`. Servern lägger tillbaka socketen i rummet och skickar en ögonblicksbild. Samma väg täcker omladdning, mobil som somnat och wifi-avbrott.
- Varje spelare visas som ansluten eller frånkopplad på TV:n och i värdens vy. En frånkopplad spelare behåller sin plats och sin poäng. Värden kan ta bort en spelare, och då ogiltigförklaras hens hemlighet och socketen kopplas från rummet.
- Spelarnamnen trimmas och måste vara unika i spelet utan hänsyn till stora och små bokstäver. Ett upptaget namn ger ett tydligt fel.

### 4. Starta och gå med

1. Användaren dubbelklickar på programmet. En server startar, och webbläsaren öppnar **värdens startsida** på `localhost`.
2. Värden väljer ett bräde, se avsnitt 6, och trycker på **Starta spel**.
3. Värdens vy visar hur man öppnar TV-vyn: en adress som `http://192.168.1.23:PORT/tv` och en QR-kod för enheter som kan skanna. TV-vyn ansluter med en kopplingskod.
4. TV-vyn visar en stor QR-kod och en spelkod med fyra bokstäver. Koden använder bara versaler utan tecken som är lätta att förväxla (inga I, O, 0 eller 1), skiftläget spelar ingen roll och koden kontrolleras så att den inte krockar med ett pågående spel. QR-koden leder till `/<KOD>`, där spelaren bara skriver sitt namn.
5. Spelarna syns i lobbyn på TV:n och i värdens vy. Värden trycker på **Starta** när minst två spelare har gått med.

Servern lyssnar på alla nätverksgränssnitt och upptäcker själv rätt lokal IP-adress. Om datorn har flera adresser får värden välja.

**Sena ankomster:** en spelare kan gå med även efter att spelet har startat, så länge det finns färre än 6 spelare. Hen börjar på 0 poäng och kan buzza från nästa fråga. _(Claudes beslut: det passar festsammanhanget.)_

**Behörighet för administrativa sidor:** värdens vy, banken, editorn och inställningarna (där API-nyckeln ligger) är bara tillgängliga från `localhost` **eller** från en enhet som har en giltig värdtoken. Ingen annan på wifi-nätet når dem, eftersom banken innehåller alla svar. En iPad eller mobil blir värd genom att skanna en "Styr från en annan enhet"-QR i värdens vy på datorn. QR-koden innehåller en engångslänk som ger enheten värdtoken. Värdtoken kan återkallas från datorn. _(Claudes beslut.)_

### 5. Värdens vy

- **Laptop och iPad:** brädet till vänster är huvudvyn, med svaren synliga för värden. Panelen till höger visar den aktuella frågan, svaret, vem som buzzat, **Rätt**, **Fel**, **Ångra** och **Visa svar**. Poängraden ligger nederst och har en meny för justering.
- **Mobil:** brädet visas över hela skärmen, och panelen glider upp underifrån när en ruta är vald.
- **Tangentbord:**
  - Kolumnens siffra följt av radens siffra väljer en ruta.
  - `Mellanslag` öppnar buzzrarna.
  - `R` ger Rätt och `F` ger Fel.
  - `Z` ångrar.
  - `Esc` visar svaret och går tillbaka till brädet.
  - Genvägarna visas i vyn.
- Allt ska fungera fullt ut med tangentbord och skärmläsare. Fokus ska synas och målytorna ska vara minst 44 × 44 px.

### 6. Kategorier, bank och bräden

- **Kategori:** ett namn och fem par av fråga och svar, ordnade från lätt till svår. Valören bestäms av raden och omgången, inte av frågan, så samma kategori fungerar i båda omgångarna.
- **Finalfråga:** en egen typ i banken med kategorinamn, fråga och svar. Den kan också skapas med AI-förslag.
- **Bank:** alla kategorier och finalfrågor som någonsin skapats. Den går att söka i och visar när varje kategori senast spelades. Man kan duplicera och ta bort kategorier.
- **Bräde:** ett namngivet urval ur banken: 3–6 kategorier för omgång 1, eventuellt lika många för omgång 2, och eventuellt en finalfråga. Bara en omgång utan final är också ett giltigt bräde. Man kan också skapa nya kategorier direkt på brädet, och de hamnar då i banken. Efter ett spel uppdateras "senast spelad" för de kategorier och finalfrågor som användes. Editorn har knappen "Fyll resten med kategorier jag inte spelat på länge".
- **Editor:** den ser ut som spelbrädet. Man klickar på en rubrik för att skriva kategorinamnet och på en ruta för att skriva fråga och svar. Allt sparas automatiskt. Det finns inga filformat i gränssnittet.
- **AI-förslag:** knappen ✨ i kategorieditorn tar ett kategorinamn, och eventuellt en ton eller svårighet, och ger fem förslag med stigande svårighet. Man kan generera om en enskild fråga. Ingenting sparas förrän en människa har godkänt det. Funktionen syns bara om användaren har klistrat in en API-nyckel för Claude i inställningarna, och nyckeln sparas lokalt. Använd en aktuell Claude-modell.
- **Lagring:** en enda fil, `bank.json`, i användarens Dokument-mapp under `Festquiz/`. Den skrivs atomiskt (via en temporär fil som döps om) och med en roterande backup. **Exportera** och **Importera** finns i inställningarna. Vid import slås kategorierna ihop med banken via id, och kategorier som redan finns dupliceras inte.
- Ett pågående spel sparas också på disk vid varje övergång. Om programmet startas om kan värden då fortsätta spelet.
- **Efter omstart av programmet:** servern försöker använda samma fasta port igen, se avsnitt 10. Om adressen och porten är oförändrade återansluter mobilerna och TV:n automatiskt med sina sparade hemligheter. Om de har ändrats skannar man koden på nytt. En spelare som anger samma namn som en _frånkopplad_ spelare får tillbaka sin plats och sin poäng, medan ett namn som tillhör en ansluten spelare avvisas. _(Claudes beslut: risken för kapning är försumbar bland vänner, och alternativet är att folk tappar sina poäng.)_

### 7. Spelarens mobil

- En stor buzzer som fyller nedre halvan av skärmen. Lägena är tydliga, och färgen är aldrig den enda signalen:
  - **Låst** (frågan läses)
  - **Buzza!**
  - **Skickar…**
  - **Du svarar!**
  - **Någon annan svarar**
  - **Utelåst på den här frågan**
  - **Spärrad** (för tidig buzz)
- **Insats och final:** när spelaren ska satsa eller svara ersätts buzzern av ett tydligt formulär.
  - För en insats finns ett sifferfält med de tillåtna gränserna synliga och snabbknappar för "Min", "Hälften" och "Allt".
  - För finalsvaret finns ett textfält, en nedräkning och en skicka-knapp.
  - Ett inskickat svar kan ändras fram till deadline. Det som står i fältet när tiden går ut skickas automatiskt.
- **Kontroll:** när spelaren har kontrollen visar mobilen "Du väljer nästa ruta!".
- Mobilen vibrerar vid lyckad buzz när enheten stödjer det. Mobilerna spelar inga ljud.
- Överst visas den egna poängen och placeringen. Kategorin och valören för den aktuella frågan visas, men inte frågetexten. Spelarna läser frågan på TV:n.
- Mobilen försöker hålla skärmen vaken (inaktiv video eller motsvarande knep, eftersom Wake Lock inte finns utan https). Återanslutningen gör det ofarligt om skärmen ändå somnar.

### 8. TV-vyn

Den är byggd för att läsas på avstånd:

- Brädet, eller frågan i stor stil när en fråga är vald.
- Nedräkningen och namnet på den som buzzat.
- Svaret i fasen `revealed`.
- Poängraden med anslutningsstatus.
- Lobbyn med QR-kod och spelkod.
- Vem som har kontrollen ("Anna väljer").
- Insatsrutans avslöjande, omgångsövergången och finalens steg, alltså kategori, vilka som har satsat, frågan med nedräkning och genomgången av svar en spelare i taget.
- Slutskärmen med placeringar.
- Vid anslutning: "Tryck för att slå på ljud", eftersom webbläsare kräver ett tryck innan ljud får spelas. Därefter spelar TV-vyn alla ljud, se avsnitt 11.

### 9. Identitet och utseende

Spelet får ett eget namn. Arbetsnamnet är **Festquiz** och ägaren beslutar det slutliga namnet. Det får också en egen visuell identitet, med ett eget färgschema, en egen typografi och ett eget sätt att presentera rutor och frågor. Den nuvarande blå-guldiga stilen tas bort. Gränssnittet är på svenska.

**Känslan** (ägaren: "gärna hålla Jeopardy-känslan, men fria händer att toucha upp det så att det ser snyggt ut") är en kvällsshow i TV-studio:

- **Brädet:** ett stort, självlysande rutnät med feta valörer som syns från soffan.
- **Rutor:** när en ruta väljs zoomar den ut och fyller skärmen.
- **Ljussättning:** dramatisk, med glöd och djup.
- **Övergångar:** tydliga, som scenbyten mellan bräde, fråga, svar och omgång.
- **Mobil och värd:** samma formspråk som TV:n, men lugnare och funktionellt.

Allt ska kännas tillverkat och avsiktligt, inte som en mall. Det ska vara klassisk frågesport-TV i egen tappning, inte en kopia av TV-programmets färger, typsnitt eller grafik. Rörelse respekterar `prefers-reduced-motion`, och kontrasterna uppfyller WCAG 2.2 AA även på TV-avstånd.

### 10. Distribution

- Ett paket per operativsystem som innehåller en körbar fil och de byggda tillgångarna. Det ska helst vara en enda fil, i annat fall en mapp som man dubbelklickar i. På macOS paketeras det som en `.app`.
- Programmet startar servern på en fast standardport (till exempel 4747) och faller tillbaka på en ledig port om standardporten är upptagen. Det öppnar webbläsaren och visar ett litet fönster eller en terminaltext: "Spelet körs. Stäng det här fönstret för att avsluta."
- **Bygge och publicering** (ägarens beslut): GitHub Actions bygger paketen för macOS arm64, macOS x64 och Windows x64 när en versionstagg pushas, och lägger upp dem under **Releases** i det publika repot. Vem som helst kan ladda ner utan GitHub-konto. README länkar till den senaste releasen. Linux byggs bara om det inte kostar något extra.
- En kort hjälpsida, både i programmet och i README, med skärmbilder. Den förklarar varningen för okänd utvecklare, brandväggsfrågan och vad man gör om mobilerna inte hittar spelet.

### 11. Ljud

Allt ljud spelas på TV-vyn, eftersom TV:n har högtalarna. Ljuden är **egna** men har tydlig frågesportskänsla, alltså stora, glada och lite retro TV-studio. De är inte kopior av och inte efterliknande av TV-programmets ljud eller musik. _(Ägaren: "behöver inte låta som på TV, men ändå vara Jeopardy-iga".)_

| Händelse                          | Karaktär                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| Brädet fylls (start och omgång 2) | Snabb kaskad av korta toner, en per ruta som tänds                                  |
| Ruta vald                         | Kort "svisch" med en ton upp                                                        |
| Buzzrarna öppnas                  | Diskret klick eller pling, så att spelarna vet att det är dags                      |
| Någon buzzar                      | Kort och tydlig "ding", olika tonhöjd per spelare                                   |
| Rätt                              | Glad ackord-fanfar, kort                                                            |
| Fel                               | Kort nedåtgående "bwomp"                                                            |
| Tiden håller på att ta slut       | Mjukt tickande under de sista 3 sekunderna, och en lågmäld signal när tiden är ute  |
| Insatsruta                        | Dramatisk stigande "sting"                                                          |
| Omgångsövergång                   | Kort jingel                                                                         |
| Final, tänkmusik                  | Egen loop på cirka 30 sekunder, lekfull och tickande, som slutar exakt vid deadline |
| Vinnare                           | Längre fanfar                                                                       |

- Ljudeffekterna skapas med Web Audio direkt i koden (syntes), vilket innebär inga ljudfiler och inga licensfrågor. Tänkmusiken kan vara syntetiserad eller en egen inspelad fil som ingår i projektet.
- Ljuden styrs av serverns faser och versioner, så att en återansluten TV-vy inte spelar upp gamla ljud igen.
- I värdens vy finns ljud av/på och volym, som styr TV-vyn. Skärmläsar- och tangentbordsanvändning påverkas inte av ljuden.

## Bakgrund: fynd i nuvarande kod

Två oberoende granskningar gjordes, varav flera fynd reproducerades mot servern. Varje fynd ska bli ett testfall för tillståndsmaskinen eller för socket-lagret:

1. Efter automatisk återanslutning ligger socketen inte längre i spelrummet. Klienten får inga uppdateringar och visar "Buzzed!" för alltid.
2. En spelare som svarat fel ser en aktiv buzzer som inte gör något. Det beror på att `buzzerAttempts` och `hasBuzzed` går isär.
3. Om A och B buzzar och A svarar fel, kastas B:s buzz bort och B är utelåst.
4. Värden kan bara bedöma en buzz per fråga, eftersom `scored` aldrig återställs.
5. Klientlokala timrar går isär, och servern saknar tidsbegrepp.
6. En omladdning hos värden förlorar spelet, eftersom subscribe-anropet raderar `hostGameId` innan det läses.
7. En omladdning hos en spelare innebär att hen inte kan komma tillbaka in.
8. Misslyckade anslutningsförsök ger ingen återkoppling (fel kod, versaler/gemener, avslutande mellanslag, fullt spel, startat spel).
9. Servern litar på klientens identitet. Vem som helst kan buzza som någon annan eller ta över som värd, och en utsparkad socket ligger kvar i rummet.
10. Svaren skickas till alla klienter.
11. Namnet fungerar som identitet, och frånkopplade spelare upptar platser.
12. Spelkoderna kan krocka och skriva över pågående spel.
13. Lyssnare registreras flera gånger vid navigering i SvelteKit.

## Upp till byggaren

- Hur tillståndsmaskinen och historiken för Ångra implementeras, så länge maskinen är ren och testad.
- Exakta tidsgränser. Förslag: 10 s för att buzza och 15 s för att svara. Gör dem konfigurerbara i spelets inställningar.
- Teknik för paketeringen (Node SEA, Bun compile eller liknande), förutsatt att målen i avsnitt 10 nås. Gör en spike först.
- Testverktyg. Förslag: Vitest för maskinen och socket.io-client-skript för integrationstester.
- Visuell form inom ramarna i avsnitt 9, och exakt ljuddesign inom ramarna i avsnitt 11.
- **Byggordning** (Claudes förslag): 1) paketeringsspike, 2) kärnan som aldrig fastnar (tillståndsmaskin, identitet, återanslutning, värd, TV och mobil för en omgång), 3) bank och editor, 4) kontroll, två omgångar, insatsruta och final, 5) ljud, 6) AI-förslag, 7) CI och releaser. Varje steg ska lämna ett spelbart spel.
- Hur Storybook-exemplen och duplikatet `gameBoard.js`/`gameBoard.ts` städas bort.

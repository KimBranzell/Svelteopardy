import { CLUES_PER_CATEGORY } from './bank/limits.ts';
import type { ErrorCode, SoundId } from './game/types.ts';
import { FINAL_ANSWER_MS } from './game/constants.ts';

const UNNAMED_CATEGORY = 'Namnlös kategori';

const ERROR_TEXT: Record<ErrorCode, string> = {
	invalidName: 'Skriv ett namn på 1–20 tecken.',
	nameTaken: 'Namnet är redan taget i det här spelet.',
	gameFull: 'Spelet är fullt (max 6 spelare).',
	notEnoughPlayers: 'Det krävs minst 2 spelare för att starta.',
	wrongPhase: 'Det går inte att göra just nu.',
	cellPlayed: 'Den frågan är redan spelad.',
	notEligible: 'Bara spelare med poäng över 0 är med i finalen.',
	invalidWager: 'Ogiltig insats. Välj ett helt belopp inom gränserna.',
	notYourTurn: 'Det är inte din tur.',
	unknownPlayer: 'Spelaren finns inte längre i spelet.',
	tooEarly: 'För tidigt! Vänta tills knappen lyser.',
	penalized: 'Du låstes en kort stund efter förtidstrycket.',
	lockedOut: 'Du är utelåst på den här frågan. Vänta på nästa.',
	someoneAnswering: 'Någon annan hann före och svarar just nu.',
	tooLate: 'För sent! Tiden för frågan har gått ut.',
	answererChanged: 'Det är en annan spelare som svarar nu. Bedöm igen.',
	nothingToUndo: 'Det finns inget att ångra.',
	unknownGame: 'Hittade inget spel med den koden.',
	invalidSecret: 'Inloggningen gäller inte längre. Gå med igen.',
	notAllowed: 'Du har inte behörighet att göra det.',
	invalidCode: 'Koden ska vara 4 bokstäver.',
	timeout: 'Ingen kontakt med spelet. Försök igen.',
	invalidImport: 'Filen är inte en Festquiz-bank och importerades inte.',
	invalidItem: 'Det går inte att spara. Kontrollera att namn, frågor och svar inte är för långa.',
	invalidSettings: 'Tiderna är ogiltiga. Använd hela sekunder inom de tillåtna gränserna.',
	unknownBoard: 'Spelbrädet finns inte längre.',
	optionUnavailable: 'Det valet finns inte för det här spelbrädet.',
	saveFailed: 'Kunde inte spara banken på datorn.',
	boardNotReady: 'Spelbrädet är inte klart att spela. Fyll alla platser först.',
	aiNoKey: 'Det finns ingen API-nyckel. Lägg in en under Inställningar.',
	aiBadKey: 'API-nyckeln fungerar inte. Kontrollera den under Inställningar.',
	aiNoCredit: 'Kontot hos Anthropic saknar krediter.',
	aiBusy: 'Claude är upptagen just nu. Vänta en stund och försök igen.',
	aiOffline: 'Kunde inte nå Claude. Kontrollera internetanslutningen.',
	aiRefused: 'Claude ville inte svara på det. Prova ett annat namn eller en annan ton.',
	aiFailed: 'Förslagen blev inte bra den här gången. Försök igen.'
};

export function errorText(code: ErrorCode): string {
	return ERROR_TEXT[code];
}

/** Shared UI copy for the components in src/lib/ui. */
export const ui = {
	points: 'poäng',
	board: {
		label: 'Spelbräde',
		played: 'spelad',
		tile: (category: string, value: number) => `${category}, ${value} poäng`
	},
	countdown: {
		idle: 'Ingen nedräkning',
		remaining: (seconds: number) => (seconds === 1 ? '1 sekund kvar' : `${seconds} sekunder kvar`)
	},
	scoreline: {
		label: 'Poängställning',
		controls: 'Väljer',
		disconnected: 'frånkopplad'
	},
	connection: {
		connecting: 'Ansluter…',
		online: 'Ansluten',
		offline: 'Ingen anslutning'
	}
} as const;

/** Host view (spelledare) and start screen. */
export const host = {
	notHost: 'Den här sidan är för spelledaren.',
	toStart: 'Till startsidan',
	connecting: 'Ansluter till spelet…',
	start: {
		title: 'Festquiz',
		lede: 'Frågesport för ett helt sällskap. Spelarna buzzar in från sina mobiler, du leder från datorn.',
		newGame: 'Nytt spel',
		resume: 'Fortsätt spelet',
		newConfirm:
			'Starta ett nytt spel? Det pågående spelet sparas och finns kvar här på startsidan.',
		resumeHint: (code: string) => `Pågående spel: ${code}`,
		creating: 'Skapar spel…',
		others: 'Andra spel på den här datorn',
		reclaim: (code: string) => `Fortsätt spel ${code}`,
		boardsTitle: 'Välj bräde',
		boardMeta: (n: number) => (n === 1 ? '1 kategori' : `${n} kategorier`),
		ready: 'Klart att spela',
		start: 'Starta',
		startLabel: (name: string) => `Starta ${name}`,
		unnamedBoard: 'Namnlöst bräde',
		starting: 'Startar…',
		links: 'Mer',
		bank: 'Banken',
		newBoard: 'Nytt bräde',
		settings: 'Inställningar',
		noBoardsTitle: 'Inget bräde är klart att spela än',
		noBoards:
			'Ett bräde är en uppsättning kategorier. Skapa ett bräde, fyll det med kategorier och kom tillbaka hit för att starta.',
		noBoardsAction: 'Öppna banken',
		boardsLoading: 'Hämtar bräden…',
		boardsError: 'Kunde inte hämta brädena. Försöker igen…',
		createFailed: 'Det gick inte att skapa ett bräde. Försök igen.',
		quit: 'Stäng Festquiz',
		quitConfirm: 'Stänga Festquiz? Pågående spel sparas och du fortsätter nästa gång du startar.',
		quitDone: 'Festquiz är stängt. Du kan stänga fliken.',
		help: 'Hjälp',
		gameMeta: (players: number, phase: string) =>
			`${players === 1 ? '1 spelare' : `${players} spelare`} · ${
				phase === 'lobby' ? 'väntar på start' : phase === 'finished' ? 'avslutat' : 'pågår'
			}`
	},
	lan: {
		which: 'Vilket nätverk är mobilerna på?',
		offline:
			'Ingen nätverksadress hittades. Mobilerna måste vara på samma nätverk som den här datorn.'
	},
	lobby: {
		title: 'Samla spelarna',
		code: 'Spelkod',
		playersQr: 'Spelare scannar',
		playersLabel: (url: string) => `QR-kod för spelare: ${url}`,
		tvTitle: 'Visa på TV',
		tvLabel: (url: string) => `QR-kod för TV-vyn: ${url}`,
		tvLink: 'Öppna TV-vyn på den här datorn',
		players: (n: number) => `Spelare (${n} av 6)`,
		empty: 'Ingen har gått med än.',
		remove: (name: string) => `Ta bort ${name}`,
		removeShort: 'Ta bort',
		startGame: 'Starta',
		needTwo: 'Det krävs minst 2 spelare för att starta.',
		ready: 'Redo att köra.',
		options: 'Så här spelar ni',
		oneRound: 'En omgång',
		twoRounds: 'Två omgångar',
		withFinal: 'Med final',
		noRound2: 'Brädet har ingen omgång 2',
		noFinal: 'Brädet har ingen final'
	},
	phase: {
		board: 'Välj en ruta',
		reading: 'Läs frågan högt',
		open: 'Buzzers är öppna',
		answering: 'svarar',
		revealed: 'Svaret visas',
		finished: 'Spelet är slut',
		wager: 'Insatsruta',
		wagerAnswering: 'svarar på insatsfrågan',
		intermission: 'Paus mellan omgångarna',
		finalCategory: 'Final',
		finalWagering: 'Final: insatser',
		finalAnswering: 'Final: svar',
		finalReveal: 'Final: avslöja'
	},
	round: {
		label: (n: number, count: number) => (count > 1 ? `Omgång ${n} av ${count}` : 'Omgång 1'),
		controls: (name: string) => `${name} väljer`,
		wagerTile: 'insatsruta',
		giveControl: (name: string) => `Ge kontrollen till ${name}`,
		hasControl: (name: string) => `${name} har kontrollen`,
		controlTag: 'Väljer',
		done: (n: number) => `Omgång ${n} klar`,
		standings: 'Ställning',
		startRound: (n: number) => `Starta omgång ${n}`,
		endRound: 'Avsluta omgången',
		endRoundConfirm: 'Avsluta omgången nu? Rutor som inte spelats hoppas över. Du kan ångra.',
		endRoundYes: 'Avsluta omgången'
	},
	wager: {
		title: (name: string) => `${name} sätter insats`,
		bounds: (min: number, max: number) => `Insats från ${min} till ${max} poäng`,
		waiting: 'Väntar på spelarens insats.',
		label: 'Insats för spelaren',
		hint: (min: number, max: number) => `Ett helt tal mellan ${min} och ${max}.`,
		set: 'Sätt insats',
		invalid: (min: number, max: number) => `Skriv ett heltal mellan ${min} och ${max}.`,
		amount: (n: number) => `Insats: ${n} poäng`,
		answeringHint: 'Ingen buzz och ingen tid. Du avgör.'
	},
	final: {
		category: 'Kategori',
		toWagers: 'Till insatserna',
		wageredAmount: (n: number) => `Har satt insats: ${n}`,
		notWagered: 'Väntar',
		everyone: 'Alla har satt insats',
		missing: (n: number) => (n === 1 ? '1 spelare saknar insats' : `${n} spelare saknar insats`),
		next: 'Vidare',
		nextAnyway: 'Vidare ändå',
		nobodyEligible: 'Ingen har poäng över 0, så finalen hoppas över.',
		noAnswerYet: 'Inget svar än',
		revealOf: (i: number, n: number) => `Spelare ${i} av ${n}`,
		answerOf: (name: string) => `${name} svarade`,
		emptyAnswer: '(inget svar)',
		wagerOf: (n: number) => `Insats ${n} poäng`,
		correctAnswer: 'Rätt svar',
		nextPlayer: 'Nästa spelare',
		toEnd: 'Visa slutställningen',
		judged: (correct: boolean) => (correct ? 'Bedömd rätt' : 'Bedömd fel'),
		undoNote: 'Ångra återställer poängen och avslöjandesteget, inte insatser eller svar.'
	},
	panel: {
		label: 'Spelledarpanel',
		pickHint: 'Tryck kolumnens siffra och sedan radens siffra.',
		pending: (col: number) => `Kolumn ${col} vald, tryck radens siffra`,
		question: 'Fråga',
		answer: 'Svar',
		openBuzzers: 'Öppna buzzers',
		reveal: 'Visa svar',
		correct: 'Rätt',
		wrong: 'Fel',
		back: 'Tillbaka till brädet',
		undo: 'Ångra',
		correctBy: (name: string) => `${name} svarade rätt`,
		nobody: 'Ingen svarade rätt',
		timeUp: 'Tiden ute, ingen buzzade',
		winner: (names: string) => `Vinnare: ${names}`,
		keys: {
			openBuzzers: 'Mellanslag',
			reveal: 'Esc',
			correct: 'R',
			wrong: 'F',
			back: 'Esc',
			undo: 'Z'
		},
		lockedOut: 'Utelåst',
		undoFinal: 'Ångra poäng',
		buzzWindow: 'Tid att buzza',
		answerWindow: 'Tid att svara'
	},
	score: {
		adjust: (name: string) => `Justera poäng för ${name}`,
		adjustTitle: (name: string) => `Justera poäng, ${name}`,
		current: (score: string) => `Nu: ${score} poäng`,
		amount: 'Valfritt belopp',
		amountHint: 'Skriv ett tal, till exempel 150 eller −50.',
		plus: 'Lägg till',
		minus: 'Dra av',
		invalid: 'Skriv ett heltal som inte är 0.',
		adjustButton: 'Justera',
		correctTag: 'Rätt',
		addPreset: (v: number) => `Lägg till ${v}`,
		subPreset: (v: number) => `Dra av ${v}`,
		close: 'Stäng',
		remove: 'Ta bort spelaren',
		removeLabel: (name: string) => `Ta bort spelaren ${name}`,
		removeTitle: (name: string) => `Ta bort ${name}?`,
		removeConfirm: (name: string) =>
			`${name} tas bort från spelet och poängen försvinner. Det går inte att ångra.`
	},
	menu: {
		open: 'Meny',
		title: 'Meny',
		sound: 'Ljud…',
		pair: 'Styr från en annan enhet',
		pairHelp:
			'Scanna koden med surfplattan eller mobilen som ska styra spelet. Koden gäller i 10 minuter och bara en gång.',
		pairLabel: (url: string) => `QR-kod för att styra från en annan enhet: ${url}`,
		pairNew: 'Skapa ny kod',
		end: 'Avsluta spelet',
		endConfirm: 'Avsluta spelet och visa slutställningen? Poängen ligger kvar.',
		quit: 'Stäng programmet',
		quitConfirm: 'Stänga Festquiz? Spelet sparas och du kan fortsätta nästa gång du startar.',
		revoke: 'Koppla bort andra enheter',
		revokeHelp:
			'Surfplattor och mobiler som styr spelet tappar kontakten. Gamla QR-koder slutar gälla.',
		revokeConfirm:
			'Koppla bort alla andra enheter som styr spelet? Den här datorn fortsätter som spelledare.',
		revoked: 'Andra enheter är bortkopplade.',
		confirmYes: 'Ja, gör det',
		cancel: 'Avbryt',
		close: 'Stäng'
	},
	sound: {
		title: 'Ljud',
		toggle: 'Ljud på TV:n',
		onText: 'På',
		offText: 'Av',
		announceOn: 'Ljud på',
		announceOff: 'Ljud av',
		chip: 'Ljud av',
		volume: 'Volym',
		choice: 'Ljudval',
		preview: (label: string, variant: string) => `Lyssna: ${label}, ${variant}`,
		musicLabel: 'Tänkmusik i finalen',
		save: 'Spara som standard för nya spel',
		saved: 'Sparat som standard.',
		saveFailed: 'Kunde inte spara ljudet som standard.',
		close: 'Stäng',
		labels: {
			boardFill: 'Brädan fylls',
			select: 'Välj fråga',
			buzzOpen: 'Buzzern öppnar',
			buzz: 'Buzz',
			correct: 'Rätt svar',
			wrong: 'Fel svar',
			tick: 'Nedräkning',
			wager: 'Insatsruta',
			roundJingle: 'Rundpaus',
			winner: 'Vinnare'
		} satisfies Record<SoundId, string>,
		variants: {
			boardFill: ['Kaskad uppåt', 'Glitter', 'Två lager + glans'],
			select: ['Svisch + ton', 'Zoom', 'Svisch + pling'],
			buzzOpen: ['Pling', 'Klick', 'Mjuk swell'],
			buzz: ['Klocka', 'Arkad', 'Vibrafon'],
			correct: ['Fanfar', 'Arpeggio upp', 'Ding-ding-ding'],
			wrong: ['Bwomp', 'Trombon wah-wah', 'Kort summer'],
			tick: ['Träkloss', 'Klocktick', 'Hjärtslag'],
			wager: ['Stigande sting', 'Trumvirvel + slag', 'Synthsvep'],
			roundJingle: ['Glad jingel', 'Klockkaskad', 'Chip-retro'],
			winner: ['Stor fanfar', 'Arpeggiovåg', 'Fanfar + applåd'],
			music: ['Pizzicato-klocka', 'Lounge-shuffle', 'Speldosa']
		} satisfies Record<SoundId | 'music', string[]>
	},
	revoked: 'Den här enheten är inte längre spelledare.',
	claim: {
		pageTitle: 'Ansluter · Festquiz',
		title: 'Ansluter som spelledare…',
		failed: 'Koden gäller inte längre. Skapa en ny kod i menyn på spelledarens enhet.'
	},
	pageTitle: (code?: string) =>
		code ? `${code} · Spelledare · Festquiz` : 'Spelledare · Festquiz',
	keyhelp: 'Tangenter',
	codeLabel: (code: string) => `Spelkod ${code.split('').join(' ')}`,
	stale: 'Fortfarande ingen kontakt med spelet.',
	quitting: 'Programmet stängs.'
} as const;

/** Player pages (phones). */
export const player = {
	title: (code?: string) => (code ? `Festquiz ${code}` : 'Festquiz'),
	join: {
		title: 'Gå med i spelet',
		codeLabel: 'Spelkod',
		codeHint: '4 bokstäver, visas på TV:n.',
		nameLabel: 'Ditt namn',
		nameHint: 'Max 20 tecken.',
		submit: 'Gå med',
		submitting: 'Går med…',
		forGame: (code: string) => `Spel ${code}`
	},
	buzzer: {
		locked: 'Låst',
		lockedSub: 'Vänta tills frågan är uppläst',
		open: 'Buzza!',
		openSub: 'Tryck här när du kan svaret',
		sending: 'Skickar…',
		penalized: 'Spärrad',
		penalizedSub: 'Du tryckte för tidigt. Vänta en kort stund.',
		mine: 'Du svarar!',
		mineSub: 'Svara högt till spelledaren',
		other: (name: string) => `${name} svarar`,
		otherSub: 'Vänta, du kan få en ny chans',
		lockedOut: 'Utelåst på den här frågan',
		lockedOutSub: 'Du kan buzza igen på nästa fråga',
		timeUp: 'Tiden ute',
		timeUpSub: 'Svara ändå, spelledaren avgör',
		timeUpNobody: 'Ingen hann buzza',
		idle: 'Vänta på nästa fråga',
		idleSub: 'Spelledaren väljer en ruta',
		finished: 'Spelet är slut',
		finishedSub: 'Tack för att du spelade!',
		region: 'Buzzer'
	},
	me: {
		rank: (n: number) => `Plats ${n}`,
		clue: (category: string, value: number) => `${category} · ${value}`,
		noClue: 'Ingen fråga just nu'
	},
	control: 'Du väljer nästa ruta!',
	wager: {
		title: 'Insats!',
		finalTitle: 'Final: sätt din insats',
		finalCategory: (category: string) => `Kategori: ${category}`,
		label: 'Din insats (poäng)',
		bounds: (min: number, max: number) => `Från ${min} till ${max} poäng`,
		quickLabel: 'Snabbval',
		min: 'Min',
		half: 'Hälften',
		all: 'Allt',
		submit: 'Sätt insats',
		submitting: 'Skickar…',
		change: 'Ändra insats',
		picked: (n: number) => `Insats satt till ${n} poäng. Tryck på knappen för att skicka.`,
		finalSet: (n: number) => `Din insats är ${n} poäng. Du kan ändra den tills finalen går vidare.`,
		invalid: (min: number, max: number) => `Skriv ett heltal mellan ${min} och ${max}.`,
		offline: 'Ingen anslutning. Försök igen när den är tillbaka.'
	},
	final: {
		title: 'Final',
		answerLabel: 'Ditt svar',
		hint: (max: number) => `Max ${max} tecken. Det som står i rutan när tiden är ute räknas.`,
		count: (n: number, max: number) => `${n} av ${max} tecken`,
		sent: 'Skickat — du kan ändra till tiden är ute',
		saving: 'Skickar…',
		typing: 'Skickas strax…',
		error: 'Det gick inte att skicka just nu. Vi försöker igen medan du skriver.',
		timeUp: 'Tiden är ute. Det som stod i rutan räknas.',
		notIn: 'Du är inte med i finalen eftersom du inte har poäng över 0. Titta på TV:n.'
	},
	removed: 'Du har tagits bort från spelet.',
	removedLink: 'Till startsidan',
	connecting: 'Ansluter till spelet…',
	stale: 'Ingen kontakt med spelet. Försöker igen…',
	offlineBuzz: 'Ingen anslutning. Vänta tills den är tillbaka.',
	otherGame: (code: string) => `Du är med i ett annat spel. Det här är spel ${code}.`
} as const;

/** TV view (read from the sofa). */
export const tv = {
	title: (code?: string) => (code ? `Festquiz TV ${code}` : 'Festquiz TV'),
	brand: 'Festquiz',
	form: {
		title: 'Visa spelet på TV',
		label: 'Spelkod',
		hint: 'Skriv de 4 bokstäverna som visas hos spelledaren.',
		submit: 'Visa spelet',
		notFound: (code: string) =>
			`Hittade inget spel med koden ${code}. Kontrollera koden och försök igen.`
	},
	connecting: 'Ansluter till spelet…',
	lobby: {
		code: 'Spelkod',
		join: 'Gå med från mobilen',
		joinSub: 'Scanna koden eller skriv adressen',
		players: 'Spelare',
		count: (n: number, max: number) => `${n} / ${max}`,
		waiting: 'Väntar på spelare…',
		offline: 'frånkopplad'
	},
	scene: {
		board: 'Spelbräde'
	},
	sound: {
		unlock: 'Tryck för att slå på ljud',
		skip: 'Fortsätt utan ljud'
	},
	status: {
		reading: 'Frågan läses upp',
		open: 'Buzza nu!',
		answering: (name: string) => `${name} svarar`,
		answerVerb: 'svarar',
		correct: 'Rätt!',
		nobody: 'Ingen fick poäng',
		timeUp: 'Tiden ute',
		gain: (value: number) => `+${value}`
	},
	answer: 'Svar',
	finished: {
		title: 'Slutställning',
		winner: (names: string) => `Vinnare: ${names}`,
		rank: (n: number) => `Plats ${n}`,
		and: ' och '
	},
	offline: 'Tappade kontakten. Försöker igen…',
	control: {
		picks: (name: string) => `${name} väljer`,
		round: (n: number, count: number) => (count > 1 ? `Omgång ${n} av ${count}` : 'Omgång 1')
	},
	wager: {
		title: 'Insats!',
		sets: (name: string) => `${name} sätter sin insats`,
		stake: (n: number) => `Insats ${n} poäng`,
		wrong: 'Fel svar'
	},
	round: {
		done: (n: number) => `Omgång ${n} klar`,
		next: (n: number) => `Omgång ${n}`,
		standings: 'Ställning',
		soon: 'Brädet fylls på strax'
	},
	final: {
		title: 'Final',
		category: 'Kategori',
		wagering: 'Insatser',
		answering: 'Skriv ditt svar',
		waiting: 'Väntar',
		done: 'Klar',
		answered: 'Har svarat',
		notAnswered: 'Har inte svarat',
		wageredLabel: 'Har satt insats',
		notWageredLabel: 'Har inte satt insats',
		everyone: 'Alla har satt insats',
		answeredBy: (name: string) => `${name} svarade`,
		emptyAnswer: '(inget svar)',
		correctAnswer: 'Rätt svar',
		right: 'Rätt!',
		wrong: 'Fel',
		stake: (n: number) => `Insats ${n} poäng`,
		newScore: 'Ny poäng',
		played: (category: string) => `Final: ${category}`,
		noFinal: 'Spelet har ingen final.'
	},
	live: {
		board: (name: string | null) => (name ? `Spelbräde. ${name} väljer.` : 'Spelbräde.'),
		wager: (name: string) => `Insats! ${name} sätter sin insats.`,
		roundBreak: (done: number, next: number) => `Omgång ${done} klar. Omgång ${next} börjar strax.`,
		finalCategory: (category: string) => `Final. Kategori: ${category}.`,
		finalWagering: (n: number, total: number) => `Final. ${n} av ${total} har satt insats.`,
		finalAnswering: `Final. Frågan visas. ${FINAL_ANSWER_MS / 1000} sekunder att svara.`,
		finalReveal: (name: string) => `Final. ${name} avslöjas.`,
		finalJudged: (name: string, correct: boolean) => `${name} svarade ${correct ? 'rätt' : 'fel'}.`
	}
} as const;

export const bank = {
	copySuffix: ' (kopia)',
	page: {
		title: 'Banken',
		back: 'Startsidan',
		settings: 'Inställningar',
		tabsLabel: 'Bankens delar',
		tabCategories: 'Kategorier',
		tabFinals: 'Finalfrågor',
		tabBoards: 'Bräden',
		search: 'Sök i kategorier och finalfrågor',
		searchHint: 'Namn, frågor och svar',
		newCategory: 'Ny kategori',
		newFinal: 'Ny finalfråga',
		newBoard: 'Nytt bräde',
		creating: 'Skapar…',
		edit: 'Redigera',
		duplicate: 'Duplicera',
		remove: 'Ta bort',
		cancel: 'Avbryt',
		unnamedCategory: UNNAMED_CATEGORY,
		unnamedBoard: 'Namnlöst bräde',
		unnamedFinal: 'Namnlös finalfråga',
		noQuestion: 'Ingen fråga ännu',
		ready: 'Klar att spela',
		clueProgress: (n: number) => `${n}/${CLUES_PER_CATEGORY} klara`,
		needsName: 'Saknar namn',
		lastPlayed: (text: string) => `Senast spelad: ${text}`,
		boardCategories: (n: number) => (n === 1 ? '1 kategori' : `${n} kategorier`),
		round2: 'Omgång 2',
		final: 'Final',
		startable: 'Klart att spela',
		needsFixing: 'Behöver fixas',
		editLabel: (name: string) => `Redigera ${name}`,
		duplicateLabel: (name: string) => `Duplicera ${name}`,
		removeLabel: (name: string) => `Ta bort ${name}`,
		removeTitle: (name: string) => `Ta bort ${name}?`,
		removeCategoryText: (used: number) =>
			used > 0
				? `Används i ${used} ${used === 1 ? 'bräde' : 'bräden'}. Platsen blir tom där och brädet går inte att starta förrän du fyllt den. Det går inte att ångra.`
				: 'Det går inte att ångra.',
		removeFinalText: (used: number) =>
			used > 0
				? `Används i ${used} ${used === 1 ? 'bräde' : 'bräden'}. Brädena får ingen final förrän du väljer en ny. Det går inte att ångra.`
				: 'Det går inte att ångra.',
		removeBoardText: 'Det går inte att ångra.',
		removed: (name: string) => `${name} togs bort.`,
		duplicated: (name: string) => `${name} duplicerades.`,
		emptyCategories: 'Inga kategorier ännu. Skapa den första.',
		emptyFinals: 'Inga finalfrågor ännu. Skapa den första.',
		emptyBoards: 'Inga bräden ännu. Skapa ett och fyll det med kategorier.',
		resultCount: (n: number) => (n === 0 ? 'Inga träffar' : n === 1 ? '1 träff' : `${n} träffar`),
		noResults: (q: string) => `Inga träffar på ”${q}”.`,
		clearSearch: 'Rensa sökningen',
		actionFailed: 'Det gick inte att genomföra. Försök igen.',
		dismiss: 'Stäng meddelandet'
	},
	editor: {
		back: 'Till banken',
		notFound: 'Hittades inte',
		notFoundText: 'Den här posten finns inte i banken. Den kan ha tagits bort.',
		categoryTitle: 'Redigera kategori',
		finalTitle: 'Redigera finalfråga',
		nameLabel: 'Kategorins namn',
		nameHint: 'Skriv ett namn',
		tileEmpty: 'Lägg till fråga',
		tileAnswerMissing: 'Svar saknas',
		tileQuestionMissing: 'Fråga saknas',
		points: 'poäng',
		missingTitle: 'Det här saknas innan kategorin går att spela',
		missingGeneric: 'Något saknas. Fyll i alla fält.',
		missingName: 'Ett namn på kategorin',
		missingClue: (value: number) => `Fråga och svar för ${value} poäng`,
		allReady: 'Kategorin är klar att spela.',
		clueTitle: (name: string, value: number) => `${name}: fråga för ${value} poäng`,
		question: 'Fråga',
		answer: 'Svar',
		previous: 'Föregående',
		next: 'Nästa',
		close: 'Klar',
		rowOf: (row: number, total: number) => `Fråga ${row} av ${total}, lättast först`,
		count: (n: number, max: number) => `${n} av ${max} tecken`,
		nearLimit: (left: number) => (left === 0 ? 'Gränsen är nådd' : `${left} tecken kvar`),
		finalCategory: 'Kategori',
		finalQuestion: 'Fråga',
		finalAnswer: 'Svar',
		finalReady: 'Finalfrågan är klar att spela.',
		finalMissingTitle: 'Det här saknas innan finalfrågan går att spela',
		missingFinalCategory: 'Ett kategorinamn',
		missingFinalQuestion: 'En fråga',
		missingFinalAnswer: 'Ett svar'
	},
	ai: {
		suggest: '✨ Föreslå frågor',
		title: 'Förslag från Claude',
		category: 'Kategori',
		tone: 'Önskemål (valfritt)',
		tonePlaceholder: 't.ex. för barn, eller 90-talet',
		difficulty: 'Svårighet',
		easy: 'Lätt',
		mixed: 'Blandad',
		hard: 'Svår',
		go: 'Föreslå',
		thinking: 'Claude tänker… Det brukar ta 10–30 sekunder.',
		use: 'Använd',
		useValue: (value: number) => `Använd ${value} poäng`,
		replaces: 'Ersätter det du skrivit',
		again: 'Nytt förslag',
		againBusy: 'Tänker…',
		apply: 'Lägg in valda',
		cancel: 'Avbryt',
		applied: 'Förslagen är inlagda.',
		question: 'Fråga',
		answer: 'Svar',
		points: 'poäng',
		suggestFinal: '✨ Föreslå en finalfråga',
		topic: 'Ämne (valfritt)',
		replaceFinal: 'Ersätt med förslaget',
		finalApplied: 'Förslaget är inlagt.',
		ready: 'Fem förslag är klara.',
		rowReady: (value: number) => `Nytt förslag för ${value} poäng.`,
		finalReady: 'Förslaget är klart.'
	},
	board: {
		title: 'Redigera bräde',
		nameLabel: 'Brädets namn',
		nameHint: 'Till exempel Fredagsquiz',
		columnsLabel: 'Antal kategorier',
		columnsCount: (n: number) => `${n} kategorier`,
		round1: 'Omgång 1',
		round2: 'Omgång 2',
		final: 'Final',
		editHint: 'Ändringar gäller kategorin i alla bräden.',
		pick: 'Välj ur banken',
		createHere: 'Ny kategori här',
		replace: 'Byt',
		replaceLabel: (name: string) => `Byt ${name}`,
		removeFromBoard: 'Ta bort från brädet',
		removeFromBoardLabel: (name: string) => `Ta bort från brädet: ${name}`,
		emptySlot: (n: number) => `Kolumn ${n} är tom`,
		columnRegion: (n: number, name: string) => `Kolumn ${n}: ${name}`,
		missingSlot: 'Kategorin finns inte längre i banken',
		fillRest: 'Fyll resten med kategorier jag inte spelat på länge',
		filled: (n: number) => (n === 1 ? '1 kategori lades till.' : `${n} kategorier lades till.`),
		nothingToFill:
			'Det finns inga fler kategorier som är klara att spela och som inte redan ligger på brädet.',
		fillPartial: (n: number) =>
			n === 1
				? '1 kategori lades till. Banken har inga fler klara kategorier.'
				: `${n} kategorier lades till. Banken har inga fler klara kategorier.`,
		addRound2: 'Lägg till omgång 2',
		removeRound2: 'Ta bort omgång 2',
		round2Hint: 'Samma antal kolumner, poäng 200–1000.',
		addFinal: 'Lägg till final',
		finalEmpty: 'Ingen final vald.',
		finalPick: 'Välj finalfråga ur banken',
		finalCreate: 'Ny finalfråga här',
		finalChange: 'Byt final',
		finalRemove: 'Ta bort finalen från brädet',
		finalEdit: 'Redigera finalfrågan',
		finalGone: 'Finalfrågan finns inte längre i banken.',
		statusTitle: 'Status',
		ready: 'Klart att spela',
		readyLater: 'Omgång 1 är klar. Det här återstår i omgång 2 och finalen:',
		fixTitle: 'Det här behöver fixas',
		start: 'Starta spel med det här brädet',
		starting: 'Startar…',
		startOnHost: 'Spelet startas från datorn som kör Festquiz.',
		saved: 'Ändringar sparas automatiskt.',
		pickTitle: 'Välj kategori',
		pickFinalTitle: 'Välj finalfråga',
		pickSearch: 'Sök',
		pickEmpty: 'Inga träffar.',
		pickOnBoard: 'ligger redan på brädet',
		pickNotReady: 'inte klar',
		pickClose: 'Avbryt',
		pickFinalNotReady: 'inte klar',
		confirmTitle: 'Ta bort kategorier från brädet?',
		confirmShrink: (filled: number) =>
			filled === 1
				? 'En plats med en kategori tas bort från brädet. Kategorin finns kvar i banken.'
				: `${filled} platser med kategorier tas bort från brädet. Kategorierna finns kvar i banken.`,
		slotFilled: 'Kategorin lades på brädet.',
		slotRemoved: 'Kategorin togs bort från brädet.',
		finalPicked: 'Finalfrågan lades på brädet.',
		finalRemoved: 'Finalen togs bort från brädet.',
		round2Added: 'Omgång 2 lades till.',
		round2Removed: 'Omgång 2 togs bort.',
		nowReady: 'Brädet är klart att spela.',
		notReady: 'Brädet är inte längre klart att spela.',
		confirmRound2:
			'Omgång 2 har kategorier på sig. De tas bort från brädet men finns kvar i banken.',
		confirmYes: 'Ta bort',
		created: 'Ny kategori skapad. Skriv ett namn.',
		createFailed: 'Det gick inte att skapa. Försök igen.'
	},
	gate: {
		denied: 'Banken är bara tillgänglig för spelledaren.',
		toStart: 'Till startsidan',
		error: 'Kunde inte nå banken – försöker igen…',
		loading: 'Laddar banken…'
	},
	save: {
		saving: 'Sparar…',
		saved: 'Sparat',
		error: 'Kunde inte spara – försöker igen'
	},
	note: {
		fromBackup: 'Banken kunde inte läsas, så den senaste säkerhetskopian användes.',
		resetCorrupt: (movedTo?: string) =>
			movedTo
				? `Banken var skadad. En kopia sparades som ${movedTo} och banken återställdes.`
				: 'Banken var skadad och återställdes.',
		droppedItems: (n: number) =>
			n === 1
				? '1 skadat objekt hoppades över när banken lästes.'
				: `${n} skadade objekt hoppades över när banken lästes.`
	},
	issue: {
		name: 'Brädet saknar namn',
		emptySlot: (round: number, slot: number) => `Tom plats i omgång ${round}, kolumn ${slot + 1}`,
		missing: (round: number, slot: number) =>
			`Kategorin i omgång ${round}, kolumn ${slot + 1} finns inte längre`,
		incomplete: (round: number, slot: number, name: string) =>
			`${name || UNNAMED_CATEGORY} (omgång ${round}, kolumn ${slot + 1}) är inte klar`,
		duplicate: (name: string) => `${name || UNNAMED_CATEGORY} finns flera gånger`,
		finalMissing: 'Finalfrågan finns inte längre',
		finalIncomplete: 'Finalfrågan är inte klar'
	},
	seed: {
		boardName: 'Exempelbräde',
		finalCategory: 'Svensk historia',
		finalQuestion: 'Vilket år blev Sverige medlem i EU?',
		finalAnswer: '1995'
	},
	lastPlayed: {
		never: 'aldrig',
		today: 'i dag',
		yesterday: 'i går',
		days: (n: number) => `för ${n} dagar sedan`,
		weeks: (n: number) => (n === 1 ? 'för 1 vecka sedan' : `för ${n} veckor sedan`),
		months: (n: number) => (n === 1 ? 'för 1 månad sedan' : `för ${n} månader sedan`),
		overYear: 'för över ett år sedan'
	}
} as const;

export const settings = {
	title: 'Inställningar',
	back: 'Startsidan',
	timersTitle: 'Tider',
	timersLede: 'Gäller nya spel. Ett spel som redan pågår behåller sina tider.',
	buzz: 'Tid att buzza in (sekunder)',
	buzzHelp: (min: number, max: number) => `Hela sekunder, ${min}–${max}.`,
	answer: 'Tid att svara (sekunder)',
	answerHelp: (min: number, max: number) => `Hela sekunder, ${min}–${max}.`,
	rangeError: (min: number, max: number) =>
		`Skriv ett helt antal sekunder mellan ${min} och ${max}.`,
	saving: 'Sparar…',
	saved: 'Sparat',
	loading: 'Hämtar inställningarna…',
	loadFailed: 'Kunde inte hämta inställningarna.',
	retry: 'Försök igen',
	backupTitle: 'Säkerhetskopia',
	backupLede:
		'Exportera hela banken till en fil, eller läs in en fil du exporterat tidigare. Import lägger till och uppdaterar, den tar aldrig bort något.',
	export: 'Exportera banken',
	exporting: 'Exporterar…',
	exported: (name: string) => `Banken sparades som ${name}.`,
	exportFailed: 'Kunde inte exportera banken. Försök igen.',
	import: 'Importera',
	importing: 'Importerar…',
	importLabel: 'Importera från fil',
	notBank: 'Filen är inte en Festquiz-bank och importerades inte.',
	tooBig: 'Filen är för stor (högst 5 MB) och importerades inte.',
	readFailed: 'Kunde inte läsa filen. Försök igen.',
	summary: (added: number, updated: number, unchanged: number, skipped: number) =>
		`${added} ${added === 1 ? 'ny' : 'nya'}, ${updated} uppdaterade, ${unchanged} oförändrade, ${skipped} hoppades över`,
	imported: 'Importen är klar:',
	aiTitle: 'AI-förslag',
	aiLede:
		'Med en egen API-nyckel från Anthropic kan Claude föreslå frågor i kategori- och finaleditorn. Varje förslag dras från ditt konto där, oftast under en krona. Kategorinamnet och frågorna skickas till Anthropic när du ber om förslag.',
	aiLink: 'Skapa en nyckel hos Anthropic',
	aiNewTab: '(öppnas i en ny flik)',
	aiKeyLabel: 'API-nyckel',
	aiSave: 'Spara nyckel',
	aiSaving: 'Kontrollerar…',
	aiSaved: 'Nyckeln fungerar och är sparad.',
	aiHasKey: (hint: string) => `Nyckel sparad (${hint}).`,
	aiRemove: 'Ta bort nyckel',
	aiRemoving: 'Tar bort…'
} as const;

export const help = {
	title: 'Hjälp',
	back: 'Startsidan',
	lede: 'Så startar du Festquiz och vad du gör om något krånglar.',
	version: (v: string) => `Version ${v}`,
	downloadTitle: 'Ladda ner och starta',
	downloadLede: 'Hämta rätt fil för din dator på sidan för den senaste versionen.',
	downloadLink: 'Till nedladdningarna',
	downloadNewTab: '(öppnas i en ny flik)',
	macTitle: 'Mac',
	macSteps: [
		'Packa upp zip-filen om webbläsaren inte redan har gjort det. Du får programmet Festquiz.',
		'Flytta det till mappen Program om du vill.',
		'Dubbelklicka på Festquiz. Startsidan öppnas i webbläsaren.'
	],
	macPick:
		'Välj filen med mac-arm64 om din Mac har Apple-chip (M1 eller senare). Välj mac-intel om den är äldre.',
	winTitle: 'Windows',
	winBrowser:
		'Webbläsaren kan varna för att filen sällan laddas ner. Välj Behåll. I Edge: tryck på de tre prickarna, välj Behåll och sedan Behåll ändå.',
	winSteps: [
		'Dubbelklicka på filen som slutar på .exe.',
		'Ett svart fönster öppnas. Det är Festquiz som kör, så låt det vara öppet.',
		'Startsidan öppnas i webbläsaren.'
	],
	warnTitle: 'Första gången: varningen',
	warnWhy:
		'Festquiz är inte signerat med ett betalt utvecklarkonto. Därför varnar datorn första gången. Programmet är detsamma ändå, och du behöver bara göra det här en gång.',
	warnMacTitle: 'Mac (macOS 15 eller senare)',
	warnMacSteps: [
		'Du ser texten ”Apple kunde inte kontrollera…”. Tryck på Klar.',
		'Öppna Systeminställningar och välj Integritet och säkerhet.',
		'Scrolla ner till Säkerhet. Där står att Festquiz blockerades. Tryck på Öppna ändå. Gör det direkt efteråt, för knappen syns bara en stund.',
		'Tryck på Öppna ändå en gång till och skriv ditt lösenord. Festquiz startar.'
	],
	warnMacOld: 'Äldre macOS: högerklicka på Festquiz, välj Öppna och sedan Öppna igen.',
	warnWinTitle: 'Windows',
	warnWinSteps: [
		'Du ser texten ”Windows skyddade datorn”. Tryck på Mer information.',
		'Tryck på Kör ändå.'
	],
	firewallTitle: 'Brandväggen',
	firewallLede:
		'Om datorn frågar om Festquiz får ta emot anslutningar, svara ja. Annars kan mobilerna inte gå med.',
	firewallWin:
		'Windows: kryssa i Privata nätverk och tryck på Tillåt åtkomst. Är nätverket markerat som Offentligt, kryssa i det också, eller ändra nätverket till privat. Rutan kan kalla programmet Node.js JavaScript Runtime. Det är Festquiz, så tillåt det.',
	firewallMac:
		'Mac: tryck på Tillåt när det står att Festquiz vill acceptera inkommande nätverksanslutningar.',
	lostTitle: 'Mobilerna hittar inte spelet',
	lostLede: 'Gå igenom listan uppifrån.',
	lostSteps: [
		'Datorn och mobilerna är på samma wifi. Använd inte ett gästnätverk.',
		'VPN är avstängt på datorn.',
		'Skriv adressen under QR-koden för hand i mobilens webbläsare.',
		'Kolla brandväggen enligt avsnittet ovan. Har någon tryckt på Avbryt eller Neka, ändra det så här. Windows: Windows Defender-brandväggen, Tillåt en app genom brandväggen. Mac: Systeminställningar, Nätverk, Brandvägg.',
		'Stäng Festquiz och starta det igen.'
	],
	quitTitle: 'Stänga Festquiz',
	quitMac: 'Mac: tryck på Stäng Festquiz på startsidan. Programmet har inget eget fönster.',
	quitWin: 'Windows: tryck på Stäng Festquiz på startsidan, eller stäng det svarta fönstret.',
	quitSaved: 'Pågående spel sparas och du fortsätter nästa gång.',
	savedTitle: 'Var sparas allt',
	savedText:
		'Frågor, bräden, inställningar och pågående spel sparas i mappen Dokument/Festquiz på datorn.',
	savedMac:
		'På Mac frågar datorn första gången om Festquiz får använda mappen Dokument. Tryck på OK.',
	savedLog:
		'På Mac finns en loggfil i Bibliotek/Logs/Festquiz.log. Den kan vara bra att skicka med om du ber om hjälp.',
	shotsTitle: 'Så ser det ut',
	shotStart: 'Startsidan med ett bräde som är klart att spela och en Starta-knapp.',
	shotTv: 'TV-vyn när spelarna samlas, med QR-kod, spelkod och adress.',
	shotPhone: 'Mobilen där spelaren skriver spelkod och namn för att gå med.'
} as const;

/** Copy shown by the Node server itself, outside the Svelte app. */
export const server = {
	hostRefused: (port: number) =>
		`Öppna spelet via adressen som Festquiz visar, till exempel http://localhost:${port}.`,
	dataDenied: (dir: string, platform: string = 'darwin') =>
		platform === 'darwin'
			? `Festquiz får inte spara i ${dir}. På Mac: öppna Systeminställningar → Integritet och säkerhet → Filer och mappar, ge Festquiz tillgång till Dokument och starta igen.`
			: `Festquiz får inte spara i ${dir}. Kontrollera att mappen finns och att du får skriva i den, och starta igen.`,
	startFailed: (msg: string) => `Festquiz kunde inte starta: ${msg}`,
	pressEnter: 'Tryck Enter för att stänga.'
} as const;

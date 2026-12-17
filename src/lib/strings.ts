import type { ErrorCode } from './game/types.ts';

const ERROR_TEXT: Record<ErrorCode, string> = {
	invalidName: 'Skriv ett namn på 1–20 tecken.',
	nameTaken: 'Namnet är redan taget i det här spelet.',
	gameFull: 'Spelet är fullt (max 6 spelare).',
	notEnoughPlayers: 'Det krävs minst 2 spelare för att starta.',
	wrongPhase: 'Det går inte att göra just nu.',
	cellPlayed: 'Den frågan är redan spelad.',
	unknownPlayer: 'Hittade ingen spelare med det namnet.',
	tooEarly: 'För tidigt! Vänta tills knappen lyser.',
	penalized: 'Du låstes en kort stund efter förtidstrycket.',
	lockedOut: 'Du har redan svarat på den här frågan.',
	someoneAnswering: 'Någon annan hann före och svarar just nu.',
	nothingToUndo: 'Det finns inget att ångra.',
	unknownGame: 'Hittade inget spel med den koden.',
	invalidSecret: 'Inloggningen gäller inte längre. Gå med igen.',
	notAllowed: 'Du har inte behörighet att göra det.',
	invalidCode: 'Koden ska vara 4 bokstäver.',
	timeout: 'Ingen kontakt med spelet. Försök igen.'
};

export function errorText(code: ErrorCode): string {
	return ERROR_TEXT[code];
}

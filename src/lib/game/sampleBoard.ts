import { ROUND1_VALUES } from './constants.ts';
import type { Board, GameBoard } from './types.ts';

export const sampleBoard: Board = {
	values: ROUND1_VALUES,
	categories: [
		{
			name: 'Sverige',
			clues: [
				{ question: 'Sveriges huvudstad.', answer: 'Stockholm' },
				{ question: 'Sveriges högsta berg, i Lappland.', answer: 'Kebnekaise' },
				{ question: 'Sveriges största sjö.', answer: 'Vänern' },
				{ question: 'Kungen som grundade Göteborg år 1621.', answer: 'Gustav II Adolf' },
				{ question: 'Svensk författare som skrev om Pippi Långstrump.', answer: 'Astrid Lindgren' }
			]
		},
		{
			name: 'Djur',
			clues: [
				{ question: 'Husdjuret som säger "mjau".', answer: 'Katt' },
				{ question: 'Världens största landdjur.', answer: 'Elefant' },
				{ question: 'Fågeln som inte kan flyga och lever i Antarktis.', answer: 'Pingvin' },
				{ question: 'Det landdjur som springer fortast.', answer: 'Gepard' },
				{ question: 'Pungdjuret som äter eukalyptusblad.', answer: 'Koala' }
			]
		},
		{
			name: 'Mat och dryck',
			clues: [
				{ question: 'Frukten som sägs hålla doktorn borta.', answer: 'Äpple' },
				{ question: 'Italiensk rätt med tomatsås och ost på en rund botten.', answer: 'Pizza' },
				{ question: 'Japansk rätt med kallt ris och rå fisk.', answer: 'Sushi' },
				{
					question: 'Kryddan som kommer från krokusblommans märken och är dyrast i världen.',
					answer: 'Saffran'
				},
				{ question: 'Franskt bakverk i form av en halvmåne.', answer: 'Croissant' }
			]
		},
		{
			name: 'Geografi',
			clues: [
				{ question: 'Landet där Eiffeltornet står.', answer: 'Frankrike' },
				{ question: 'Jordens största ocean.', answer: 'Stilla havet' },
				{ question: 'Egyptens långa flod.', answer: 'Nilen' },
				{ question: 'Huvudstaden i Australien.', answer: 'Canberra' },
				{ question: 'Världens högsta berg.', answer: 'Mount Everest' }
			]
		},
		{
			name: 'Film och musik',
			clues: [
				{ question: 'Den svenska popgruppen med "Dancing Queen".', answer: 'ABBA' },
				{ question: 'Den gröna ogren i en känd animerad film.', answer: 'Shrek' },
				{
					question: 'Trollkarlen med ärr på pannan i böcker av J.K. Rowling.',
					answer: 'Harry Potter'
				},
				{ question: 'Hur många strängar har en vanlig gitarr?', answer: 'Sex' },
				{ question: 'Regissören bakom filmen "Jurassic Park" (1993).', answer: 'Steven Spielberg' }
			]
		}
	]
};

/** The sample as a one-round game board (no final). */
export const sampleGameBoard: GameBoard = { rounds: [sampleBoard], final: null };

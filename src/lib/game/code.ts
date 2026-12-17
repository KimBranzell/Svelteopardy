export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 4;
const NAME_MAX = 20;

export function generateCode(taken: Set<string>, random: () => number = Math.random): string {
	for (;;) {
		let code = '';
		for (let i = 0; i < CODE_LENGTH; i++) {
			const index = Math.min(CODE_ALPHABET.length - 1, Math.floor(random() * CODE_ALPHABET.length));
			code += CODE_ALPHABET[index];
		}
		if (!taken.has(code)) return code;
	}
}

export function normalizeCode(input: string): string | null {
	const code = input.trim().toUpperCase();
	if (code.length !== CODE_LENGTH) return null;
	for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
	return code;
}

export function normalizeName(input: string): string | null {
	const name = input.trim().replace(/\s+/g, ' ');
	if (name.length < 1 || name.length > NAME_MAX) return null;
	return name;
}

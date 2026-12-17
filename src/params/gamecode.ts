import { normalizeCode } from '../lib/game/code.ts';

export function match(param: string): boolean {
	return normalizeCode(param) !== null;
}

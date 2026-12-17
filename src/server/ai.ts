import Anthropic from '@anthropic-ai/sdk';
import type { BankClue } from '../lib/bank/types.ts';
import { AI_SERVER_TIMEOUT_MS, CLUES_PER_CATEGORY } from '../lib/bank/limits.ts';
import type { ErrorCode } from '../lib/game/types.ts';
import {
	categoryPrompt,
	cluePrompt,
	finalPrompt,
	parseClue,
	parseClues,
	parseFinal,
	type CategoryReq,
	type ClueReq,
	type FinalReq,
	type FinalSuggestion,
	type Prompt
} from './aiPrompt.ts';

export const AI_MODEL = 'claude-opus-5-5';
const BETA = 'server-side-fallback-2026-07-01';

export type AiResult<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };

export interface Ai {
	checkKey(key: string): Promise<AiResult<true>>;
	suggestCategory(r: CategoryReq): Promise<AiResult<BankClue[]>>;
	suggestClue(r: ClueReq): Promise<AiResult<BankClue>>;
	suggestFinal(r: FinalReq): Promise<AiResult<FinalSuggestion>>;
}

function mapError(err: unknown): ErrorCode {
	const name = err instanceof Error ? err.constructor.name : typeof err;
	const status = err instanceof Anthropic.APIError ? err.status : undefined;
	console.error('ai request failed', name, status ?? '');
	if (err instanceof Anthropic.AuthenticationError) return 'aiBadKey';
	if (err instanceof Anthropic.PermissionDeniedError) return 'aiBadKey';
	if (err instanceof Anthropic.RateLimitError) return 'aiBusy';
	// Deadline hits: the timeout class extends APIConnectionError, so test it first.
	if (err instanceof Anthropic.APIConnectionTimeoutError) return 'aiBusy';
	if (err instanceof Anthropic.APIUserAbortError) return 'aiBusy';
	if (err instanceof DOMException && err.name === 'TimeoutError') return 'aiBusy';
	if (err instanceof Anthropic.APIConnectionError) return 'aiOffline';
	if (err instanceof Anthropic.APIError) {
		if (err.status === 402) return 'aiNoCredit';
		if (err.status === 529) return 'aiBusy';
	}
	return 'aiFailed';
}

export function createAi(opts: {
	getKey: () => string | null;
	fetch?: typeof fetch;
	maxRetries?: number;
	/** Total deadline per call, retries included. */
	deadlineMs?: number;
}): Ai {
	const client = (apiKey: string) =>
		new Anthropic({
			apiKey,
			maxRetries: opts.maxRetries ?? 1,
			fetch: opts.fetch
		});
	const deadline = () => ({ signal: AbortSignal.timeout(opts.deadlineMs ?? AI_SERVER_TIMEOUT_MS) });

	async function run<T>(p: Prompt, parse: (text: string) => T | null): Promise<AiResult<T>> {
		const key = opts.getKey();
		if (!key) return { ok: false, error: 'aiNoKey' };
		try {
			const res = await client(key).beta.messages.create(
				{
					model: AI_MODEL,
					max_tokens: 16000,
					betas: [BETA],
					fallbacks: 'default',
					output_config: { effort: 'medium', format: { type: 'json_schema', schema: p.schema } },
					system: p.system,
					messages: [{ role: 'user', content: p.user }]
				},
				deadline()
			);
			if (res.stop_reason === 'refusal') return { ok: false, error: 'aiRefused' };
			if (res.stop_reason !== 'end_turn') return { ok: false, error: 'aiFailed' };
			const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
			const value = parse(text);
			return value === null ? { ok: false, error: 'aiFailed' } : { ok: true, value };
		} catch (err) {
			return { ok: false, error: mapError(err) };
		}
	}

	return {
		async checkKey(key) {
			try {
				await client(key).models.retrieve(AI_MODEL, null, deadline());
				return { ok: true, value: true };
			} catch (err) {
				return { ok: false, error: mapError(err) };
			}
		},
		suggestCategory: (r) => run(categoryPrompt(r), (t) => parseClues(t, CLUES_PER_CATEGORY)),
		suggestClue: (r) => run(cluePrompt(r), parseClue),
		suggestFinal: (r) => run(finalPrompt(r), parseFinal)
	};
}

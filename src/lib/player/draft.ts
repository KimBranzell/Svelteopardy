/**
 * Final-answer draft: what is in the field when time runs out is what counts.
 *
 * - typing is sent debounced (`debounceMs`), only the latest text, never queued;
 * - one more send `leadMs` before the (server-clock) deadline, whatever the state;
 * - nothing is sent after the deadline;
 * - the server copy is adopted only while the player has not touched the field
 *   (mount/resume); afterwards the local text is authoritative.
 */
export type DraftStatus = 'idle' | 'pending' | 'saving' | 'sent' | 'error' | 'closed';

export interface DraftOptions {
	initial: string;
	/** Server-clock deadline (ms). */
	deadline: number;
	/** server - client clock. */
	offset: () => number;
	send: (text: string) => Promise<unknown>;
	onStatus?: (status: DraftStatus) => void;
	/** The rejection from a failed send (e.g. an ErrorCode), for the UI to explain. */
	onError?: (error: unknown) => void;
	debounceMs?: number;
	leadMs?: number;
}

export function createDraft(opts: DraftOptions) {
	const debounceMs = opts.debounceMs ?? 500;
	const leadMs = opts.leadMs ?? 1000;
	let text = opts.initial;
	let touched = false;
	let acked: string | null = opts.initial === '' ? null : opts.initial;
	let seq = 0;
	let status: DraftStatus = acked === null ? 'idle' : 'sent';
	let debounce: ReturnType<typeof setTimeout> | undefined;
	let lead: ReturnType<typeof setTimeout> | undefined;
	let disposed = false;

	const setStatus = (s: DraftStatus) => {
		if (s === status && s !== 'saving') return;
		status = s;
		opts.onStatus?.(s);
	};
	const open = () => !disposed && Date.now() + opts.offset() < opts.deadline;

	async function push() {
		clearTimeout(debounce);
		if (!open()) return;
		const mine = ++seq;
		const sending = text;
		setStatus('saving');
		try {
			await opts.send(sending);
			if (mine !== seq || disposed) return; // a newer send owns the status
			acked = sending;
			setStatus(text === sending ? 'sent' : 'pending');
		} catch (err) {
			if (mine === seq && !disposed) {
				// The window shut while the send was in flight: the last accepted draft stands.
				if ((err === 'tooLate' || err === 'wrongPhase') && !open()) {
					setStatus('closed');
					return;
				}
				opts.onError?.(err);
				setStatus('error');
			}
		}
	}

	const msToLead = () => opts.deadline - leadMs - (Date.now() + opts.offset());
	if (msToLead() > 0) lead = setTimeout(() => void push(), msToLead());

	opts.onStatus?.(status); // announce the initial state

	return {
		get text() {
			return text;
		},
		input(next: string) {
			touched = true;
			text = next;
			clearTimeout(debounce);
			if (!open()) return;
			setStatus('pending');
			// Past the lead point there is no time for the full debounce: send almost at once,
			// but always before the deadline.
			const left = opts.deadline - (Date.now() + opts.offset());
			const delay = left <= leadMs ? Math.min(100, Math.max(0, left - 20)) : debounceMs;
			debounce = setTimeout(() => void push(), delay);
		},
		/** Server copy from a view. Returns the text to show, or null to keep the field as is. */
		adopt(server: string): string | null {
			if (touched) return null;
			text = server;
			acked = server === '' ? null : server;
			setStatus(acked === null ? 'idle' : 'sent');
			return server;
		},
		/** Send unsent text now (e.g. the socket came back); no-op when the server has it. */
		flush() {
			if (text !== (acked ?? '') || status === 'error') void push();
		},
		dispose() {
			disposed = true;
			clearTimeout(debounce);
			clearTimeout(lead);
		}
	};
}

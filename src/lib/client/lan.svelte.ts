import { LAN_KEY, resolveLan } from './lan.ts';

let urls = $state<string[]>([]);
let stored = $state<string | null>(null);
let loaded = $state(false);
let started = false;

/** Phone-reachable base URL, from /api/info; the choice persists in localStorage. */
export function useLan() {
	if (!started) {
		started = true;
		try {
			stored = localStorage.getItem(LAN_KEY);
		} catch {
			stored = null;
		}
		fetch('/api/info')
			.then((r) => (r.ok ? r.json() : { lanUrls: [] }))
			.then((info: { lanUrls?: string[] }) => {
				urls = Array.isArray(info.lanUrls) ? info.lanUrls : [];
			})
			.catch(() => {
				urls = [];
			})
			.finally(() => {
				loaded = true;
			});
	}
	return {
		get loaded() {
			return loaded;
		},
		get info() {
			return resolveLan(urls, stored, location.origin);
		},
		choose(url: string) {
			stored = url;
			try {
				localStorage.setItem(LAN_KEY, url);
			} catch {
				/* private mode: the choice just lasts for this page */
			}
		}
	};
}

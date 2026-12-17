// Screen Wake Lock is used where it exists (secure contexts only: https or localhost).
// A LAN http:// page has no navigator.wakeLock, so a muted, looping, inline 16x16
// video keeps most phones awake instead (no network). The browser releases a wake
// lock whenever the page is hidden, so it is requested again when it becomes visible.
const MP4 =
	'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMObW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAjl0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAGxbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABXG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAARxzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAK/+EAFmdCwArZHsBEAAADAAQAAAMACDxImSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABQwAAAAAAAAABhzdHRzAAAAAAAAAAEAAAABAABAAAAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAUc3RzegAAAAAAAAKGAAAAAQAAABRzdGNvAAAAAAAAAAEAAAM+AAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2My4xLjEwMgAAAAhmcmVlAAACjm1kYXQAAAJwBgX//2zcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY1IHIzMjIyIGIzNTYwNWEgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgxOjB4MTExIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTAgd2VpZ2h0cD0wIGtleWludD0yNTAga2V5aW50X21pbj0xIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAADmWIhAV///8PRQABQt+A';

interface WakeLockLike {
	release(): Promise<void>;
	addEventListener(type: 'release', fn: () => void): void;
}
export interface KeepAwakeEnv {
	wakeLock?: { request(type: 'screen'): Promise<WakeLockLike> };
	/** Starts the silent-video fallback. */
	playVideo(): void;
	visible(): boolean;
	onVisible(fn: () => void): void;
}

/** Chooses Wake Lock when available, else the video. Returns the function to call from a gesture. */
export function createKeepAwake(env: KeepAwakeEnv): () => void {
	let wanted = false;
	let lock: WakeLockLike | null = null;
	let pending = false;
	let listening = false;

	const acquire = () => {
		if (!env.wakeLock) return env.playVideo();
		if (lock || pending || !env.visible()) return;
		pending = true;
		env.wakeLock.request('screen').then(
			(l) => {
				pending = false;
				lock = l;
				l.addEventListener('release', () => {
					if (lock === l) lock = null;
				});
			},
			() => {
				pending = false;
				env.playVideo(); // denied (battery saver, policy): fall back
			}
		);
	};

	return () => {
		wanted = true;
		acquire();
		if (!listening) {
			listening = true;
			env.onVisible(() => {
				if (wanted) acquire();
			});
		}
	};
}

let video: HTMLVideoElement | null = null;

function playVideo(): void {
	if (!video) {
		video = document.createElement('video');
		video.muted = true;
		video.loop = true;
		video.playsInline = true;
		video.setAttribute('playsinline', '');
		video.setAttribute('muted', '');
		video.setAttribute('aria-hidden', 'true');
		video.tabIndex = -1;
		video.src = MP4;
		Object.assign(video.style, {
			position: 'fixed',
			inlineSize: '1px',
			blockSize: '1px',
			opacity: '0.01',
			pointerEvents: 'none',
			insetBlockStart: '0',
			insetInlineStart: '0'
		});
		document.body.appendChild(video);
	}
	if (video.paused) video.play().catch(() => {});
}

let impl: (() => void) | null = null;

/** Call from a user gesture. Safe to call repeatedly. */
export function keepAwake(): void {
	if (typeof document === 'undefined') return;
	impl ??= createKeepAwake({
		wakeLock: (navigator as unknown as { wakeLock?: KeepAwakeEnv['wakeLock'] }).wakeLock,
		playVideo,
		visible: () => document.visibilityState === 'visible',
		onVisible: (fn) =>
			document.addEventListener('visibilitychange', () => {
				if (document.visibilityState === 'visible') {
					fn();
					if (video?.paused) video.play().catch(() => {});
				}
			})
	});
	impl();
}

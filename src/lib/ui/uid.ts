let counter = 0;

/** Unique id prefix for ARIA relationships (SPA only, no SSR hydration to match). */
export function uid(prefix: string): string {
	counter += 1;
	return `${prefix}-${counter}`;
}

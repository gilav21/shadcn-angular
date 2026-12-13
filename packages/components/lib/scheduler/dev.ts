/**
 * Dev-mode checks of the scheduler model. Angular's `ngDevMode` global is
 * true in development builds and `false` (or absent) in production builds and
 * on a plain Node server, so the checks cost nothing where nobody reads them.
 */

declare const ngDevMode: unknown;

/**
 * Whether dev-mode checks run: Angular's `ngDevMode` is set and not `false`.
 * Read as the bare global, so the production build's `ngDevMode=false`
 * define strips the checks from the bundle.
 */
export function schedulerDevMode(): boolean {
    return typeof ngDevMode !== 'undefined' && Boolean(ngDevMode);
}

/** Reports a misuse in dev mode, prefixed so the source is obvious in a busy console. */
export function devWarn(message: string): void {
    if (schedulerDevMode()) console.error(`[scheduler] ${message}`);
}

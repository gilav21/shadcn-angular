/**
 * Media-query reads that degrade where `matchMedia` does not exist.
 *
 * SSR and jsdom (where consumers' own unit tests run) have no `matchMedia`;
 * every helper here answers its documented default there instead of throwing.
 */

/**
 * The multiplier JS-driven animations apply to their durations and delays —
 * the same `--motion` design token the stylesheet multiplies CSS durations by
 * (`0` none, `1` default, `1.5` expressive).
 *
 * Reads the computed `--motion` on the root element. When the token is unset
 * (a stylesheet without it), falls back to the OS setting: `0` under
 * `prefers-reduced-motion: reduce`, otherwise `1`. A set token wins over the
 * OS setting, because the stylesheet already maps that setting to `--motion: 0`
 * and an author who overrides the token later means it.
 *
 * Returns `1` where neither `getComputedStyle` nor `matchMedia` exists (SSR,
 * jsdom), so callers animate as normal. Reading it forces a style lookup: read
 * it once per animation or gesture, not per frame.
 */
export function motionScale(): number {
    const win = globalThis.window;
    if (!win) return 1;
    const root = win.document?.documentElement;
    if (root && typeof win.getComputedStyle === 'function') {
        // An unset token reads as '' and parses to NaN: defer to the OS setting.
        const token = Number.parseFloat(win.getComputedStyle(root).getPropertyValue('--motion'));
        if (Number.isFinite(token)) return Math.max(0, token);
    }
    return win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
}

/**
 * Check whether motion should be suppressed: the {@link motionScale} is `0`,
 * either from `npx shadcn-angular set-motion 0`, from the stylesheet's own
 * `prefers-reduced-motion` rule, or — where the stylesheet does not set
 * `--motion` — from the OS-level accessibility setting directly.
 *
 * JS-driven animations read this because CSS durations scaled by `--motion`
 * cannot reach a `requestAnimationFrame` loop or a timer.
 *
 * Returns `false` where neither `matchMedia` nor `getComputedStyle` exists, so
 * callers animate as normal.
 */
export function prefersReducedMotion(): boolean {
    return motionScale() === 0;
}

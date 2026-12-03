/**
 * Media-query reads that degrade where `matchMedia` does not exist.
 *
 * SSR and jsdom (where consumers' own unit tests run) have no `matchMedia`;
 * every helper here answers its documented default there instead of throwing.
 */

/**
 * Check whether motion should be suppressed: either the OS-level accessibility
 * setting asks for reduced motion, or the `--motion` design token on the root
 * element resolves to `0` (`npx shadcn-angular set-motion 0`, or the
 * stylesheet's own `prefers-reduced-motion` rule).
 *
 * JS-driven animations read this because CSS durations scaled by `--motion`
 * cannot reach a `requestAnimationFrame` loop or a timer.
 *
 * Returns `false` where neither `matchMedia` nor `getComputedStyle` exists, so
 * callers animate as normal.
 */
export function prefersReducedMotion(): boolean {
    const win = globalThis.window;
    if (!win) return false;
    if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    const root = win.document?.documentElement;
    if (!root || typeof win.getComputedStyle !== 'function') return false;
    // An unset token reads as '' and parses to NaN: that is the default motion, not none.
    return Number.parseFloat(win.getComputedStyle(root).getPropertyValue('--motion')) === 0;
}

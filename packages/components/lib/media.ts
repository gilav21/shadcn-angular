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
 * Returns `0` whenever the OS asks for reduced motion
 * (`prefers-reduced-motion: reduce`); otherwise the computed `--motion` on the
 * root element, or `1` when the token is unset. Only the root's value is read: a
 * `--motion` set on a subtree scales that subtree's CSS but not its scripts. The OS setting wins over a set
 * token because a stylesheet written by an older `init` sets `--motion` but
 * lacks the rule that maps the OS setting onto it, and `init` never rewrites
 * that stylesheet — trusting the token would silently drop reduced motion.
 *
 * Returns `1` where neither `getComputedStyle` nor `matchMedia` exists (SSR,
 * jsdom), so callers animate as normal. Reading it forces a style lookup: read
 * it once per animation or gesture, not per frame.
 */
export function motionScale(): number {
    const win = globalThis.window;
    if (!win) return 1;
    if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
    const root = win.document?.documentElement;
    if (!root || typeof win.getComputedStyle !== 'function') return 1;
    // An unset token reads as '' and parses to NaN.
    const token = Number.parseFloat(win.getComputedStyle(root).getPropertyValue('--motion'));
    return Number.isFinite(token) ? Math.max(0, token) : 1;
}

/**
 * Check whether motion should be suppressed: the OS asks for reduced motion,
 * or the {@link motionScale} is otherwise `0` (`npx shadcn-angular
 * set-motion 0`).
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

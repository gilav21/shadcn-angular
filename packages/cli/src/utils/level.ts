/**
 * A level argument as typed, or `NaN`. Not `parseInt`: it reads `1.5`, the
 * expressive motion multiplier, as level 1. Surrounding space and a leading
 * `+` are still accepted, as `parseInt` did.
 */
export function parseLevel(raw: string): number {
    const text = raw.trim();
    return /^\+?\d+$/.test(text) ? Number(text) : Number.NaN;
}

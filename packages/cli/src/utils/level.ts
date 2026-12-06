/**
 * A level argument as typed, or `NaN`. Not `parseInt`: it reads `1.5`, the
 * expressive motion multiplier, as level 1.
 */
export function parseLevel(raw: string): number {
    return /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
}

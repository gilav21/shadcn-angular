/** Types for baselines-lib.mjs, which the generators import as plain JavaScript. */

export type Hash = (content: string) => string;

export function mineComponentBaselines(repoRoot: string, hash: Hash): string[];

export function mineLegacyBaselines(repoRoot: string, hash: Hash): Record<string, string[]>;

export function mineLibBaselines(repoRoot: string, hash: Hash): Record<string, string[]>;

export function updateBaselines(
    file: string,
    header: string,
    mined: string[] | Record<string, string[]>,
): { total: number; added: number };

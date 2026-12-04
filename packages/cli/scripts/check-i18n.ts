#!/usr/bin/env tsx
/**
 * i18n gate: fails when a component renders a literal accessible name instead
 * of reading it from a locale dictionary: a literal `aria-label`,
 * `aria-description`, `aria-roledescription`, `aria-valuetext` or `ariaLabel`
 * (static, in a binding, or in a `{{ … }}`), literal `sr-only` text, an
 * accessible-name input whose default is a literal, or a call of the English
 * `getChartSummary` helper. Exits 1 with one line per literal, 2 on a usage
 * error.
 *
 * Usage:
 *   npx tsx packages/cli/scripts/check-i18n.ts               # this repo
 *   npx tsx packages/cli/scripts/check-i18n.ts --root <repo>
 *
 * The rule and the opt-out allowlist live in `check-i18n-lib.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    findEnglishHelperCalls,
    findInlineTemplateLiterals,
    findInputDefaultLiterals,
    findTemplateLiterals,
    isScannedTemplate,
    withoutAllowed,
    type I18nViolation,
} from './check-i18n-lib.js';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const USAGE = 'Usage: check-i18n.ts [--root <repo>]';

function listFiles(root: string, dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) out.push(...listFiles(root, rel));
        else out.push(rel);
    }
    return out;
}

/** Every unallowed literal accessible name in the components under `root`. */
export function checkI18n(root: string): I18nViolation[] {
    const violations: I18nViolation[] = [];
    for (const file of listFiles(root, 'packages/components/ui').filter(isScannedTemplate)) {
        const source = readFileSync(path.join(root, file), 'utf-8');
        if (file.endsWith('.html')) {
            violations.push(...findTemplateLiterals(source, file));
        } else {
            violations.push(
                ...findInlineTemplateLiterals(source, file),
                ...findInputDefaultLiterals(source, file),
                ...findEnglishHelperCalls(source, file),
            );
        }
    }
    return withoutAllowed(violations);
}

/** The repo to scan: the `--root` value, this repo without the flag, or `null` when the flag has no value. */
export function rootFromArgs(argv: readonly string[]): string | null {
    const rootIndex = argv.indexOf('--root');
    if (rootIndex < 0) return SCRIPT_ROOT;
    const value = argv[rootIndex + 1];
    return value && !value.startsWith('--') ? path.resolve(value) : null;
}

function main(argv: readonly string[]): number {
    const root = rootFromArgs(argv);
    if (root === null) {
        console.error(`[i18n] --root needs a directory. ${USAGE}`);
        return 2;
    }
    const violations = checkI18n(root);
    if (violations.length === 0) {
        console.log('[i18n] no literal accessible names in components.');
        return 0;
    }
    console.error(`[i18n] ${violations.length} literal accessible name(s) — read them from a locale dictionary:`);
    for (const v of violations) console.error(`  - ${v.file}:${v.line} ${v.where} "${v.text}"`);
    console.error('  Add the string to the component\'s <name>.locales.ts (every language) and bind t().<key>;');
    console.error('  an input defaults to undefined and the template falls back: ariaLabel() ?? t().key.');
    console.error('  If it is not language, add a documented entry to I18N_ALLOWLIST in check-i18n-lib.ts.');
    return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    process.exit(main(process.argv.slice(2)));
}

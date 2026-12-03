#!/usr/bin/env tsx
/**
 * i18n gate: fails when a component template renders a literal accessible
 * name (`aria-label`, `aria-description`, `ariaLabel`, a string literal in
 * their bindings) or literal `sr-only` text instead of reading it from a
 * locale dictionary. Exits 1 with one line per literal.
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
    findInlineTemplateLiterals,
    findTemplateLiterals,
    isScannedTemplate,
    withoutAllowed,
    type I18nViolation,
} from './check-i18n-lib.js';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function listFiles(root: string, dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) out.push(...listFiles(root, rel));
        else out.push(rel);
    }
    return out;
}

/** Every unallowed literal accessible name in the component templates under `root`. */
export function checkI18n(root: string): I18nViolation[] {
    const violations: I18nViolation[] = [];
    for (const file of listFiles(root, 'packages/components/ui').filter(isScannedTemplate)) {
        const source = readFileSync(path.join(root, file), 'utf-8');
        violations.push(...(file.endsWith('.html')
            ? findTemplateLiterals(source, file)
            : findInlineTemplateLiterals(source, file)));
    }
    return withoutAllowed(violations);
}

function main(argv: readonly string[]): number {
    const rootIndex = argv.indexOf('--root');
    const root = rootIndex >= 0 ? path.resolve(argv[rootIndex + 1]) : SCRIPT_ROOT;
    const violations = checkI18n(root);
    if (violations.length === 0) {
        console.log('[i18n] no literal accessible names in component templates.');
        return 0;
    }
    console.error(`[i18n] ${violations.length} literal accessible name(s) — read them from a locale dictionary:`);
    for (const v of violations) console.error(`  - ${v.file}:${v.line} ${v.where} "${v.text}"`);
    console.error('  Add the string to the component\'s <name>.locales.ts (every language) and bind t().<key>,');
    console.error('  or, if it is not language, add a documented entry to I18N_ALLOWLIST in check-i18n-lib.ts.');
    return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    process.exit(main(process.argv.slice(2)));
}

/**
 * Issue #290 — the invariant: every animation / transition duration the
 * library declares scales with `--motion`, and the OS reduced-motion
 * preference sets `--motion` to 0.
 *
 * Static checks over the real sources, in the node leg: the component CSS, the
 * three stylesheet sources that carry the Tailwind duration mapping (what
 * `init` writes, the package stylesheet, the demo's), and the CLI edit that
 * `set-motion` performs on what `init` wrote.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import postcss, { type AtRule, type Root } from 'postcss';
import { REPO_ROOT } from './repo-fixtures';
import { getStylesTemplate } from '../src/templates/styles.js';
import { readRootVar, setRootVar } from '../src/utils/styles-vars.js';

const TIME_RE = /(?<![\w.-])(\d+(?:\.\d+)?|\.\d+)(ms|s)\b/g;

function cssFilesUnder(relDir: string): string[] {
    const abs = path.join(REPO_ROOT, relDir);
    return readdirSync(abs, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.css'))
        .map((file) => path.join(relDir, file).replaceAll('\\', '/'));
}

/** `file: prop: value` for every animation/transition declaration with a fixed, non-zero time. */
function unscaledDurations(relPath: string): string[] {
    const root = postcss.parse(readFileSync(path.join(REPO_ROOT, relPath), 'utf8'));
    const found: string[] = [];
    root.walkDecls(/^(animation|transition)/, (decl) => {
        const hasTime = [...decl.value.matchAll(TIME_RE)].some((match) => Number.parseFloat(match[1]) > 0);
        if (hasTime && !decl.value.includes('var(--motion')) found.push(`${relPath}: ${decl.prop}: ${decl.value}`);
    });
    return found;
}

/** What each `@theme` key must hold: Tailwind's default, multiplied by `--motion`. */
const MOTION_THEME: Readonly<Record<string, string>> = {
    '--default-transition-duration': 'calc(150ms * var(--motion, 1))',
    ...Object.fromEntries([75, 100, 150, 200, 300, 500, 700, 1000].map((ms) => [
        `--transition-duration-${ms}`, `calc(${ms}ms * var(--motion, 1))`,
    ])),
    '--animate-spin': 'spin calc(1s * var(--motion, 1)) linear infinite',
    '--animate-ping': 'ping calc(1s * var(--motion, 1)) cubic-bezier(0, 0, 0.2, 1) infinite',
    '--animate-pulse': 'pulse calc(2s * var(--motion, 1)) cubic-bezier(0.4, 0, 0.6, 1) infinite',
    '--animate-bounce': 'bounce calc(1s * var(--motion, 1)) infinite',
};

function themeMotionVars(root: Root): Record<string, string> {
    const vars: Record<string, string> = {};
    root.walkAtRules('theme', (theme) => {
        theme.walkDecls(/^--(default-transition-duration|transition-duration-|animate-)/, (decl) => {
            vars[decl.prop] = decl.value;
        });
    });
    return vars;
}

/** The top-level `@media (prefers-reduced-motion: reduce)` rules, as `selector { decls }`. */
function reducedMotionRules(root: Root): { index: number; text: string }[] {
    return root.nodes.flatMap((node, index) => {
        if (node.type !== 'atrule' || !(node as AtRule).params.includes('prefers-reduced-motion: reduce')) return [];
        const text = (node as AtRule).nodes?.map((child) => child.toString().replaceAll(/\s+/g, ' ')).join(' ') ?? '';
        return [{ index, text }];
    });
}

const SOURCES: ReadonlyArray<readonly [string, () => string]> = [
    ['the init template', () => getStylesTemplate()],
    ['packages/styles.css', () => readFileSync(path.join(REPO_ROOT, 'packages/styles.css'), 'utf8')],
    ['demo/src/styles.css', () => readFileSync(path.join(REPO_ROOT, 'demo/src/styles.css'), 'utf8')],
];

describe('--motion scales every duration the library declares', () => {
    it('component CSS writes no animation or transition time that ignores --motion', () => {
        const files = [...cssFilesUnder('packages/components/ui'), ...cssFilesUnder('packages/components/lib')];
        expect(files).toContain('packages/components/ui/skeleton/skeleton.component.css');
        expect(files.flatMap(unscaledDurations)).toEqual([]);
    });

    it.each(SOURCES)('%s maps Tailwind durations to --motion and zeroes it under reduced motion', (...[, load]) => {
        const root = postcss.parse(load());
        expect(themeMotionVars(root)).toEqual(MOTION_THEME);

        // Unlayered, and after the token :root it must beat (set-motion edits the FIRST :root).
        const tokenRoot = root.nodes.findIndex((node) => node.type === 'rule' && node.selector === ':root');
        const reduced = reducedMotionRules(root);
        expect(reduced).toHaveLength(1);
        expect(reduced[0].text).toBe(':root { --motion: 0; }');
        expect(reduced[0].index).toBeGreaterThan(tokenRoot);
        expect(tokenRoot).toBeGreaterThanOrEqual(0);
    });
});

describe('set-motion on the stylesheet init writes', () => {
    const temps: string[] = [];
    afterEach(() => {
        while (temps.length > 0) rmSync(temps.pop() as string, { recursive: true, force: true });
    });

    it('edits the token :root and leaves the reduced-motion override at 0', async () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'motion-token-'));
        temps.push(dir);
        const file = path.join(dir, 'tailwind.css');
        writeFileSync(file, getStylesTemplate());

        await setRootVar(file, '--motion', '1.5');

        const css = readFileSync(file, 'utf8');
        expect(readRootVar(css, '--motion')).toBe('1.5');
        expect(reducedMotionRules(postcss.parse(css)).map((rule) => rule.text)).toEqual([':root { --motion: 0; }']);
    });
});

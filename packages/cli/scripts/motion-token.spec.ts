/**
 * The invariant: every animation / transition duration the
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
import postcss, { type Root } from 'postcss';
import { REPO_ROOT } from './repo-fixtures';
import { getStylesTemplate } from '../src/templates/styles.js';
import { readRootVar, setRootVar, type Sheet } from '../src/utils/styles-vars.js';

const asCss = (css: string): Sheet => ({ css, syntax: 'css' });

/**
 * A CSS time literal, negative ones included (a negative `animation-delay`
 * offsets the phase and must scale with the duration it offsets). The bounds
 * are letters and digits, not `\b`: in a Tailwind arbitrary value `_` stands
 * for a space (`animate-[flash_0.5s_ease-out]`).
 */
const TIME_RE = /(?<![a-z\d.])(-?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)(?![a-z\d])/gi;

/**
 * What must follow a time for it to count as scaled: the time itself
 * multiplied by the token — `calc(150ms * var(--motion, 1))`, or
 * `calc(-0.3s_*_var(--motion,1))` in a Tailwind arbitrary value — so one
 * scaled time cannot vouch for another in the same value.
 */
const SCALED_BY_MOTION = /^\s*(\*|_\*_)\s*var\(--motion/;

const LIBRARY_DIRS = ['packages/components/ui', 'packages/components/lib'];

/**
 * Files whose animation times deliberately ignore --motion, and why. A loading
 * indicator keeps moving at every level, reduced motion included: one that
 * stops no longer says work is pending, and WCAG 2.3.3 treats progress
 * indicators as essential motion.
 */
const ESSENTIAL_MOTION: Readonly<Record<string, string>> = {
    'packages/components/ui/spinner/spinner.component.ts': 'the spinner is a loading indicator',
    'packages/components/ui/rich-text-editor/addons/images/rich-text-images.directive.ts': 'the upload shimmer says an image is still uploading',
};

function libraryFiles(...extensions: string[]): string[] {
    return LIBRARY_DIRS.flatMap((relDir) =>
        readdirSync(path.join(REPO_ROOT, relDir), { recursive: true, encoding: 'utf8' })
            .filter((file) => extensions.some((ext) => file.endsWith(ext)))
            .filter((file) => !/\.(spec|stories)\.ts$/.test(file))
            .map((file) => path.join(relDir, file).replaceAll('\\', '/')));
}

/** The non-zero time literals in `text` that are not multiplied by `--motion`. */
function unscaledTimes(text: string): string[] {
    return [...text.matchAll(TIME_RE)]
        .filter((match) => Number.parseFloat(match[1]) !== 0)
        .filter((match) => !SCALED_BY_MOTION.test(text.slice(match.index + match[0].length)))
        .map((match) => match[0]);
}

/** `file: prop: value` for every animation/transition declaration with a time that ignores --motion. */
function unscaledCssDurations(relPath: string): string[] {
    const root = postcss.parse(readFileSync(path.join(REPO_ROOT, relPath), 'utf8'));
    const found: string[] = [];
    root.walkDecls(/^(animation|transition)/, (decl) => {
        if (unscaledTimes(decl.value).length > 0) found.push(`${relPath}: ${decl.prop}: ${decl.value}`);
    });
    return found;
}

/**
 * `file:line: text` for every time literal written inline in TS or a template
 * — a style string, a `[style.x]` binding, a Tailwind arbitrary value — that
 * ignores --motion. A time literal in these files is a style time: every other
 * duration the code chooses is a plain number. Comments and SVG path data
 * (`d="M12 21s-7-6…"`, where `21s` is coordinates) are not styles.
 */
function unscaledInlineTimes(relPath: string): string[] {
    const lines = readFileSync(path.join(REPO_ROOT, relPath), 'utf8').split('\n');
    return lines.flatMap((line, index) => {
        if (/^\s*(\*|\/\/|\/\*|<!--)/.test(line)) return [];
        const code = line.replaceAll(/\bd="[^"]*"/g, '');
        return unscaledTimes(code).length > 0 ? [`${relPath}:${index + 1}: ${line.trim()}`] : [];
    });
}

/** Library files that start a Web Animation (`el.animate(…)`) without reading the motion scale. */
function unscaledWebAnimations(relPath: string): string[] {
    const source = readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
    const startsWebAnimation = /\b(?!this\b)\w+\.animate(?:\?\.)?\(/.test(source);
    return startsWebAnimation && !source.includes('motionScale(') ? [relPath] : [];
}

/**
 * What each `@theme` key must hold: Tailwind's default, multiplied by
 * `--motion`, except spin: the loading indicator keeps its speed for the
 * reason {@link ESSENTIAL_MOTION} gives.
 */
const MOTION_THEME: Readonly<Record<string, string>> = {
    '--default-transition-duration': 'calc(150ms * var(--motion, 1))',
    ...Object.fromEntries([75, 100, 150, 200, 300, 500, 700, 1000].flatMap((ms) => [
        [`--transition-duration-${ms}`, `calc(${ms}ms * var(--motion, 1))`],
        [`--transition-delay-${ms}`, `calc(${ms}ms * var(--motion, 1))`],
    ])),
    '--animate-spin': 'spin 1s linear infinite',
    '--animate-ping': 'ping calc(1s * var(--motion, 1)) cubic-bezier(0, 0, 0.2, 1) infinite',
    '--animate-pulse': 'pulse calc(2s * var(--motion, 1)) cubic-bezier(0.4, 0, 0.6, 1) infinite',
    '--animate-bounce': 'bounce calc(1s * var(--motion, 1)) infinite',
};

function themeMotionVars(root: Root): Record<string, string> {
    const vars: Record<string, string> = {};
    root.walkAtRules('theme', (theme) => {
        theme.walkDecls(/^--(default-transition-duration|transition-(duration|delay)-|animate-)/, (decl) => {
            vars[decl.prop] = decl.value;
        });
    });
    return vars;
}

/** The top-level `@media (prefers-reduced-motion: reduce)` rules, as `selector { decls }`. */
function reducedMotionRules(root: Root): { index: number; text: string }[] {
    return root.nodes.flatMap((node, index) => {
        if (node.type !== 'atrule' || !node.params.includes('prefers-reduced-motion: reduce')) return [];
        const text = node.nodes?.map((child) => child.toString().replaceAll(/\s+/g, ' ')).join(' ') ?? '';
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
        const files = libraryFiles('.css');
        expect(files).toContain('packages/components/ui/skeleton/skeleton.component.css');
        expect(files.flatMap(unscaledCssDurations)).toEqual([]);
    });

    it('TS and templates write no literal inline style time that ignores --motion', () => {
        const files = libraryFiles('.ts', '.html');
        expect(files).toContain('packages/components/ui/spinner/spinner.component.html');
        expect(files.filter((file) => !(file in ESSENTIAL_MOTION)).flatMap(unscaledInlineTimes)).toEqual([]);
    });

    it('every file that starts a Web Animation reads the --motion scale', () => {
        const files = libraryFiles('.ts');
        expect(files).toContain('packages/components/ui/ripple.directive.ts');
        expect(files.flatMap(unscaledWebAnimations)).toEqual([]);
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
        expect(readRootVar(asCss(css), '--motion')).toBe('1.5');
        expect(reducedMotionRules(postcss.parse(css)).map((rule) => rule.text)).toEqual([':root { --motion: 0; }']);
    });
});

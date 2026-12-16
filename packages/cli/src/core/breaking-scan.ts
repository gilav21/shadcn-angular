/**
 * Locate where a consumer's own code actually uses the inputs/outputs a breaking
 * change removed or renamed. `update`/`doctor` print a component's breaking notes
 * generically; this narrows that to "your <file>:<line> binds [rowActions]" so an
 * affected consumer sees the exact call sites instead of hunting after an NG8002
 * build failure — and an unaffected consumer gets a reassurance instead of noise.
 */
import path from 'node:path';
import chalk from 'chalk';
import { type BreakingChange, type ComponentName } from '../registry/index.js';
import { collectBreakingChanges } from './plan.js';
import { commentScope, type Range } from './component-source.js';
import { bindingOf, isCommented, isElement, lineAt, ruleTokens, startTags, type Attr } from './binding-codemod.js';
import { collectAppComponents, readSource } from './app-components.js';
import { DEFAULT_PREFIX } from '../utils/prefix.js';

/** A single template-binding use of a removed/renamed token in the consumer's code. */
export interface TokenUsage {
    readonly path: string;
    readonly line: number;
    readonly token: string;
    /** The attribute as the consumer wrote it, e.g. `(error)`. */
    readonly binding: string;
}

/** A removed or renamed name, and where a use of it counts. */
export interface ScanTarget {
    readonly token: string;
    /** The element it is confined to (`BreakingChange.on`); none means any. */
    readonly on?: string;
    /** The name is a directive's selector, so it is used by being written at all. */
    readonly directive?: boolean;
    /** The name is an output, so only `(name)` uses it. */
    readonly event?: boolean;
    /** Directives, space separated, that keep this name working on the same element (`BreakingChange.keptWith`). */
    readonly keptWith?: string;
}

const BRACKETED = /\[([a-zA-Z_$][\w$]*)\]/g;
/** An output as a change writes it, `(mentionInsert)`; not a call's arguments or a class in passing. */
const PARENTHESISED = /(?<![\w$.])\(([a-z][\w$]*)\)/g;

function outputNames(from: string): string[] {
    return [...from.matchAll(PARENTHESISED)].map(([, name]) => name);
}
const IDENTIFIER = /^[a-zA-Z_$][\w$-]*$/;
/**
 * The library's directive selectors (`uiRichTextResourcePolicy`), used as attributes on any element. A
 * few inputs share the prefix (`uiRteEmojiOrder`): their changes name an element, which counts them anyway.
 */
const DIRECTIVE_NAME = /^ui[A-Z]/;

/**
 * The public-API tokens a breaking change concerns, for scanning consumer code.
 *
 * Matching rule: every bracketed input name `[name]` and every output `(name)` in `change.from` is a
 * token (so `[rowActions] / [showRowActionsColumn] on <ui-data-table>` yields both). A
 * `kind: 'selector'` change carries a bare attribute-directive selector (e.g.
 * `virtualItem`) as its raw `from`, so that raw token is used when it has no
 * brackets. A change with no rewrite rule, no bracketed name and no bare selector
 * (a type change, a prose `from`) yields nothing — there is no reliable single name
 * to look for.
 */
export function extractBreakingTokens(change: BreakingChange): string[] {
    const tokens = new Set<string>(ruleTokens(change));
    for (const m of change.from.matchAll(BRACKETED)) tokens.add(m[1]);
    for (const name of outputNames(change.from)) tokens.add(name);
    if (tokens.size === 0 && change.kind === 'selector') {
        const raw = change.from.trim();
        if (IDENTIFIER.test(raw)) tokens.add(raw);
    }
    return [...tokens];
}

/** Where each name a change concerns counts as used. */
export function scanTargets(change: BreakingChange): ScanTarget[] {
    const outputs = new Set(outputNames(change.from));
    return extractBreakingTokens(change).map(token => ({
        token,
        on: change.on,
        directive: change.kind === 'selector' || DIRECTIVE_NAME.test(token),
        event: change.kind === 'output' || outputs.has(token),
        keptWith: change.keptWith?.[token],
    }));
}

/**
 * A directive is used however it is written, `*name` included. An input or output is bound with
 * brackets; a plain attribute sets an input too, but is only a safe sign on the element a change names.
 */
function isUse(attr: Attr, { token, on, directive, event }: ScanTarget): boolean {
    if (directive && attr.name === `*${token}`) return true;
    if (attr.name !== token || (event && attr.form !== 'event')) return false;
    return directive || on !== undefined || attr.form === 'prop' || attr.form === 'event' || attr.form === 'banana';
}

/** A removed element (`ui-data-table-filter-builder`) is used by its tag, not by an attribute. */
function isRemovedElement(open: string, { token, directive }: ScanTarget, prefix: string): boolean {
    return directive === true && token.startsWith('ui-') && isElement(token, open, prefix);
}

/** The `=` after a bound name: not the start of `==` or `=>`, which follow look-alikes in TypeScript. */
const ASSIGNED = /\s*=(?![=>])/y;

function bindingForms({ token, event }: ScanTarget): string[] {
    return event ? [`(${token})`] : [`[${token}]`, `(${token})`, `[(${token})]`];
}

/**
 * Bindings in the text that no tag read as an attribute; those it did read are judged by element. So
 * one the parser misses or swallows (a template in an escaped or concatenated string, an unclosed
 * quote in a comment) is still listed.
 */
function textBindings(
    content: string, read: ReadonlySet<number>, target: ScanTarget, literals?: readonly Range[],
): { at: number; binding: string }[] {
    const found: { at: number; binding: string }[] = [];
    for (const binding of bindingForms(target)) {
        for (let at = content.indexOf(binding); at >= 0; at = content.indexOf(binding, at + 1)) {
            ASSIGNED.lastIndex = at + binding.length;
            if (ASSIGNED.test(content) && !read.has(at) && !isCommented(content, at, literals)) found.push({ at, binding });
        }
    }
    return found;
}

/** Whether the element carries a directive that keeps the name working. */
function isKept({ keptWith }: ScanTarget, attrs: readonly Attr[]): boolean {
    const keepers = keptWith?.split(' ') ?? [];
    return attrs.some(a => keepers.includes(a.name));
}

/** A tag holding the start of another may have swallowed it, so its attributes may be that one's. */
const TAG_START = /<[a-zA-Z]/;

/** A file to scan; `literals` as {@link commentScope} gives them. */
interface ScannedFile {
    readonly path: string;
    readonly content: string;
    readonly literals?: readonly Range[];
}

function scanFile(file: ScannedFile, targets: readonly ScanTarget[], prefix: string): TokenUsage[] {
    const found = new Map<string, TokenUsage>();
    const report = (at: number, token: string, binding: string): void => {
        const line = lineAt(file.content, at);
        found.set(`${line}:${token}`, { path: file.path, line, token, binding });
    };
    const tags = [...startTags(file.content, file.literals)];
    for (const tag of tags) {
        for (const { token } of targets.filter(t => isRemovedElement(tag.open, t, prefix))) {
            report(tag.start, token, `${tag.open}>`);
        }
        const here = targets.filter(t => isElement(t.on, tag.open, prefix) && !isKept(t, tag.attrs));
        for (const attr of tag.attrs) {
            const target = here.find(t => isUse(attr, t));
            if (target) report(attr.at, target.token, bindingOf(attr));
        }
    }
    const whole = tags.filter(tag => !TAG_START.test(file.content.slice(tag.start + 1, tag.end)));
    const read = new Set(whole.flatMap(tag => tag.attrs.map(a => a.at)));
    for (const target of targets) {
        for (const { at, binding } of textBindings(file.content, read, target, file.literals)) report(at, target.token, binding);
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

/**
 * Uses of the targeted names across the given files, each counted only on the element
 * its change names, under the consumer's `prefix`. Lines are 1-based; at most one usage is reported
 * per (file, line, name).
 */
export function scanFilesForTokens(
    files: readonly ScannedFile[], targets: readonly ScanTarget[], prefix = DEFAULT_PREFIX,
): TokenUsage[] {
    return files.flatMap(file => scanFile(file, targets, prefix));
}

/**
 * Every template of the app's own components (an inline one → the `.ts` body), so a
 * match's `path`+`line` point at the exact file the user edits.
 */
async function collectAppTemplates(root: string, managed: string[]): Promise<ScannedFile[]> {
    const out: ScannedFile[] = [];
    for (const { tsPath, inline, templatePaths } of await collectAppComponents(root, managed)) {
        for (const file of inline ? [tsPath, ...templatePaths] : templatePaths) {
            const content = await readSource(file);
            if (content !== null) out.push({ path: file, content, literals: commentScope(root, file, content) });
        }
    }
    return out;
}

const MAX_USAGE_LINES = 10;

function printComponentUsages(component: string, usages: TokenUsage[], root: string): void {
    if (usages.length === 0) {
        console.log(chalk.dim(`  ${component}: (no usages found in your app code)`));
        return;
    }
    console.log(chalk.yellow(`  ${component} — your code uses these:`));
    for (const u of usages.slice(0, MAX_USAGE_LINES)) {
        console.log(chalk.yellow(`    ${path.relative(root, u.path)}:${u.line} ${u.binding}`));
    }
    if (usages.length > MAX_USAGE_LINES) {
        console.log(chalk.yellow(`    +${usages.length - MAX_USAGE_LINES} more`));
    }
}

/**
 * After the generic breaking-change notes, tell affected consumers WHICH of their
 * files/lines bind the removed/renamed inputs (capped, with a `+N more`), and
 * reassure the rest that nothing in their code uses them. No-op when the touched
 * components carry no scannable breaking tokens.
 */
export async function printBreakingUsages(
    components: Iterable<ComponentName>, root: string, managed: string[], prefix = DEFAULT_PREFIX,
): Promise<void> {
    const breaking = collectBreakingChanges(components).filter(cb =>
        cb.changes.some(c => extractBreakingTokens(c).length > 0),
    );
    if (breaking.length === 0) return;
    const templates = await collectAppTemplates(root, managed);
    for (const cb of breaking) {
        const targets = cb.changes.flatMap(scanTargets);
        printComponentUsages(cb.component, scanFilesForTokens(templates, targets, prefix), root);
    }
}

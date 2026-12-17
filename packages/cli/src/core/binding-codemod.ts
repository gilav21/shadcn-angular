import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { registry, type BreakingChange, type ComponentName } from '../registry/index.js';
import {
    collectAppComponents, collectAppScripts, readSource, type AppComponent, type OnUnreadable,
} from './app-components.js';
import { commentScope, loadTypeScript, parses, type Range } from './component-source.js';
import { DEFAULT_PREFIX } from '../utils/prefix.js';

/**
 * Rewrites a consumer's own templates for the input/output changes a
 * component's breaking metadata declares as mechanical: a renamed binding, a
 * set of inputs folded into one object input, an input dropped outright, and
 * a renamed exported identifier. `update --fix` runs it; `update` alone only
 * reports what it would change.
 *
 * The rewrite works on start tags, attribute by attribute, so a value keeps
 * its exact expression and the rest of the tag keeps its whitespace. Anything
 * the rules cannot decide — an element that already binds the merged input —
 * is reported for a hand edit rather than guessed at.
 */

/** One rewrite made (or, without `write`, one that would be made). */
export interface BindingEdit {
    readonly file: string;
    readonly line: number;
    readonly from: string;
    readonly to: string;
}

export interface BindingCodemodReport {
    readonly edits: BindingEdit[];
    /** Places a rule matched but refused to touch, with the reason. */
    readonly manual: BindingEdit[];
    readonly filesWritten: number;
}

type RuleBody =
    | { readonly kind: 'rename'; readonly map: Readonly<Record<string, string>>; readonly eventOnly: boolean }
    | { readonly kind: 'merge'; readonly into: string; readonly keys: Readonly<Record<string, string>> }
    | { readonly kind: 'drop'; readonly names: readonly string[] }
    | { readonly kind: 'counter' }
    | { readonly kind: 'identifier'; readonly map: Readonly<Record<string, string>> };

/** A rule, with the element it is confined to (`BreakingChange.on`); none means every start tag. */
type Rule = RuleBody & { readonly on?: string };

const PLAIN_NAME = /^[a-zA-Z_$][\w$]*$/;

/**
 * The names a rename changes: its `rename` map, or, for a change confined to one element, plain
 * `from`/`to` names. The second spelling is for a name as common as `error`: a published CLI that
 * predates `on` applies a map to every element, and reads an entry without one as a note.
 */
function renameOf(change: BreakingChange): Readonly<Record<string, string>> | undefined {
    const { rename, on, from, to } = change;
    if (rename) return rename;
    return on && to && PLAIN_NAME.test(from) && PLAIN_NAME.test(to) ? { [from]: to } : undefined;
}

function bodyOf(change: BreakingChange): RuleBody | null {
    switch (change.codemod) {
        case 'input-rename':
        case 'output-rename': {
            const map = renameOf(change);
            return map ? { kind: 'rename', map, eventOnly: change.codemod === 'output-rename' } : null;
        }
        case 'input-merge':
            return change.merge ? { kind: 'merge', into: change.merge.into, keys: change.merge.keys } : null;
        case 'input-drop':
            return change.drop ? { kind: 'drop', names: change.drop } : null;
        case 'rte-counter':
            return { kind: 'counter' };
        case 'identifier-rename':
            return change.rename ? { kind: 'identifier', map: change.rename } : null;
        default:
            return null;
    }
}

/** The rule a breaking change carries, or null when it is note-only. */
export function ruleOf(change: BreakingChange): Rule | null {
    const body = bodyOf(change);
    if (!body) return null;
    return change.on ? { ...body, on: change.on } : body;
}

/** The binding names a rule touches, for the usage scan. */
export function ruleTokens(change: BreakingChange): string[] {
    const rule = ruleOf(change);
    if (!rule) return [];
    switch (rule.kind) {
        case 'rename': return Object.keys(rule.map);
        case 'merge': return Object.keys(rule.keys);
        case 'drop': return [...rule.names];
        case 'counter': return ['showCount', 'showWordCount'];
        case 'identifier': return [];
    }
}

export function rulesFor(components: Iterable<ComponentName>): Rule[] {
    const rules: Rule[] = [];
    for (const name of components) {
        for (const change of registry[name].breaking ?? []) {
            const rule = ruleOf(change);
            if (rule) rules.push(rule);
        }
    }
    return rules;
}

// ── Start-tag parsing ────────────────────────────────────────────────────────

type AttrForm = 'prop' | 'event' | 'banana' | 'static' | 'bare';

export interface Attr {
    /** Whitespace that preceded the attribute in the source. */
    readonly gap: string;
    /** Offset of the attribute name in the source, for line numbers. */
    readonly at: number;
    readonly name: string;
    readonly form: AttrForm;
    /** The value between its quotes; null for a bare attribute. */
    readonly value: string | null;
    readonly quote: string;
}

export interface Tag {
    readonly start: number;
    readonly end: number;
    readonly open: string;
    readonly attrs: Attr[];
    readonly close: string;
}


function parseAttrName(raw: string): { name: string; form: AttrForm } {
    if (raw.startsWith('[(') && raw.endsWith(')]')) return { name: raw.slice(2, -2), form: 'banana' };
    if (raw.startsWith('[') && raw.endsWith(']')) return { name: raw.slice(1, -1), form: 'prop' };
    if (raw.startsWith('(') && raw.endsWith(')')) return { name: raw.slice(1, -1), form: 'event' };
    return { name: raw, form: 'static' };
}

function readAttrValue(src: string, at: number): { value: string; quote: string; next: number } | null {
    const quote = src[at];
    if (quote === '"' || quote === "'") {
        const close = src.indexOf(quote, at + 1);
        if (close < 0) return null;
        return { value: src.slice(at + 1, close), quote, next: close + 1 };
    }
    let i = at;
    while (i < src.length && !/[\s>]/.test(src[i])) i++;
    return { value: src.slice(at, i), quote: '', next: i };
}

/** Past any whitespace, line breaks included: Angular allows them on both sides of an attribute's `=`. */
function skipSpace(src: string, i: number): number {
    while (i < src.length && /\s/.test(src[i])) i++;
    return i;
}

// Quotes do not end a name: in a template written as a quoted TS string, the pieces of an escaped
// value must stay in the tag, so that re-rendering leaves them as they were.
const NAME_END = /[\s=<>/]/;
const LINE_BREAK = /[\r\n]/;
const BRACKET_DEPTH: Readonly<Record<string, number>> = { '[': 1, ']': -1 };

/**
 * Where the attribute name starting at `i` ends. As Angular reads it, brackets count only in a name
 * that opens with one, and while one is open only a line break ends the name: a Tailwind class binding
 * puts `/`, `>` or `=` there (`[class.w-1/2]`, `[class.[&>a]:underline]`). The `[` of
 * `(keydown.[)` is part of a key's name and opens nothing.
 */
function nameEnd(src: string, i: number): number {
    const counted = src[i] === '[';
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
        if (counted) depth += BRACKET_DEPTH[src[j]] ?? 0;
        if ((depth > 0 ? LINE_BREAK : NAME_END).test(src[j])) break;
    }
    return j;
}

/** One attribute whose name starts at `src[i]`, or null when malformed. */
function parseAttrAt(src: string, gap: string, i: number): { attr: Attr; next: number } | null {
    const j = nameEnd(src, i);
    if (j === i) return null;
    const { name, form } = parseAttrName(src.slice(i, j));
    const k = skipSpace(src, j);
    if (src[k] !== '=') {
        return { attr: { gap, at: i, name, form: form === 'static' ? 'bare' : form, value: null, quote: '' }, next: j };
    }
    const read = readAttrValue(src, skipSpace(src, k + 1));
    // No unquoted value holds a `<`: a "tag" with one never was a tag (`i<n` in the TypeScript of an
    // inline template) and has run into a real one.
    if (!read || (!read.quote && read.value.includes('<'))) return null;
    return { attr: { gap, at: i, name, form, value: read.value, quote: read.quote }, next: read.next };
}

/** Parses the start tag beginning at `<` in `src[at]`; null when it is not one. */
function parseTag(src: string, at: number): Tag | null {
    const open = /^<[a-zA-Z][\w:.-]*/.exec(src.slice(at, at + 128));
    if (!open) return null;
    let i = at + open[0].length;
    const attrs: Attr[] = [];
    while (i < src.length) {
        const gapStart = i;
        while (i < src.length && /\s/.test(src[i])) i++;
        const gap = src.slice(gapStart, i);
        if (src.startsWith('/>', i)) return { start: at, end: i + 2, open: open[0], attrs, close: `${gap}/>` };
        if (src[i] === '>') return { start: at, end: i + 1, open: open[0], attrs, close: `${gap}>` };
        if (src[i] === '<') return null;
        const parsed = parseAttrAt(src, gap, i);
        if (!parsed) return null;
        attrs.push(parsed.attr);
        i = parsed.next;
    }
    return null;
}

/**
 * Where the `<!-- … -->` starting at `at` ends, or -1 when there is none to skip. `literals`, given
 * for a script (see {@link commentScope}), holds the only stretches a comment can lie in: a `<!--`
 * in one string and a `-->` further on would otherwise hide the real template between them.
 */
function commentEnd(src: string, at: number, literals?: readonly Range[]): number {
    if (!src.startsWith('<!--', at)) return -1;
    const close = src.indexOf('-->', at + 4);
    if (close < 0) return -1;
    const end = close + 3;
    return !literals || literals.some((literal) => literal.start <= at && end <= literal.end) ? end : -1;
}

/** Whether `at` lies in commented-out markup. */
export function isCommented(src: string, at: number, literals?: readonly Range[]): boolean {
    for (let open = src.lastIndexOf('<!--', at); open >= 0; open = src.lastIndexOf('<!--', open - 1)) {
        const end = commentEnd(src, open, literals);
        if (end > at) return true;
        if (end > 0 || open === 0) return false;
    }
    return false;
}

/**
 * Every start tag in `template` outside its comments, in order; the rewrite and the usage report
 * walk the same ones. `literals`: as for {@link isCommented}.
 */
export function* startTags(template: string, literals?: readonly Range[]): Generator<Tag> {
    let i = template.indexOf('<');
    while (i >= 0) {
        const past = commentEnd(template, i, literals);
        const tag = past < 0 ? parseTag(template, i) : null;
        if (tag) yield tag;
        i = template.indexOf('<', tag?.end ?? Math.max(past, i + 1));
    }
}

const WRAP: Record<AttrForm, (name: string) => string> = {
    prop: (n) => `[${n}]`,
    event: (n) => `(${n})`,
    banana: (n) => `[(${n})]`,
    static: (n) => n,
    bare: (n) => n,
};

/** The attribute's name as written: `[x]`, `(x)`, `[(x)]` or `x`. */
export function bindingOf(a: Attr): string {
    return WRAP[a.form](a.name);
}

function renderAttr(a: Attr): string {
    const wrapped = bindingOf(a);
    if (a.value === null) return `${a.gap}${wrapped}`;
    return `${a.gap}${wrapped}=${a.quote}${a.value}${a.quote}`;
}

function renderTag(tag: Tag): string {
    return `${tag.open}${tag.attrs.map(renderAttr).join('')}${tag.close}`;
}

// ── Rules on one tag ─────────────────────────────────────────────────────────

const LITERAL = /^(?:-?\d+(?:\.\d+)?|true|false|null|undefined)$/;

/** The template expression an attribute's value stands for. */
function expressionOf(a: Attr): string {
    if (a.value === null) return 'true';
    if (a.form !== 'static') return a.value;
    if (LITERAL.test(a.value.trim())) return a.value.trim();
    const escaped = a.value.replaceAll("'", String.raw`\'`);
    return `'${escaped}'`;
}

/** A value cut out of an escaped string (`[x]=\"a && b\"`): the parser only has a piece of it. */
function isEscaped({ quote, value }: Attr): boolean {
    return quote === '' && value?.startsWith('\\') === true;
}

/** The quote a new value can sit in, or null when it holds both kinds. */
function quoteFor(value: string): string | null {
    if (!value.includes('"')) return '"';
    return value.includes("'") ? null : "'";
}

interface TagOutcome {
    readonly attrs: Attr[];
    readonly edits: { at: number; from: string; to: string }[];
    readonly manual: { at: number; from: string; to: string }[];
}

function label(a: Attr): string {
    return renderAttr({ ...a, gap: '' });
}

function applyRename(attrs: Attr[], map: Readonly<Record<string, string>>, eventOnly: boolean): TagOutcome {
    const edits: TagOutcome['edits'] = [];
    const out = attrs.map((a) => {
        const to = map[a.name];
        // An input that shares a renamed output's name was not renamed.
        if (!to || (eventOnly && a.form !== 'event')) return a;
        const renamed = { ...a, name: to };
        edits.push({ at: a.at, from: label(a), to: label(renamed) });
        return renamed;
    });
    return { attrs: out, edits, manual: [] };
}

function applyDrop(attrs: Attr[], names: readonly string[]): TagOutcome {
    const edits: TagOutcome['edits'] = [];
    const out = attrs.filter((a) => {
        if (!names.includes(a.name)) return true;
        edits.push({ at: a.at, from: label(a), to: '(removed)' });
        return false;
    });
    return { attrs: out, edits, manual: [] };
}

/** Nothing changed: each of `attrs`' named attributes is listed with why. */
function leftByHand(attrs: Attr[], named: readonly Attr[], why: string): TagOutcome {
    return { attrs, edits: [], manual: named.map((a) => ({ at: a.at, from: label(a), to: why })) };
}

function applyMerge(attrs: Attr[], into: string, keys: Readonly<Record<string, string>>): TagOutcome {
    const matched = attrs.filter((a) => a.name in keys);
    if (matched.length === 0) return { attrs, edits: [], manual: [] };
    const existing = attrs.find((a) => a.name === into);
    // A bare `uiRteImages` (or a literal true) is the enable switch the merged
    // object implies, so it is absorbed; a bound expression is not ours to guess.
    const absorbable = existing !== undefined && (existing.value === null || (existing.form === 'static' && ['', 'true'].includes(existing.value)));
    if (existing && !absorbable) {
        return leftByHand(attrs, matched, `already binds ${label(existing)}; merge by hand`);
    }
    const anchor = existing ?? matched[0];
    const fields = matched.map((a) => `${keys[a.name]}: ${expressionOf(a)}`);
    const value = `{ ${fields.join(', ')} }`;
    const quote = quoteFor(value);
    if (quote === null) return leftByHand(attrs, matched, 'holds both kinds of quote; merge by hand');
    const merged: Attr = { gap: anchor.gap, at: anchor.at, name: into, form: 'prop', value, quote };
    const out: Attr[] = [];
    for (const a of attrs) {
        if (a === anchor) out.push(merged);
        else if (!matched.includes(a) && a !== existing) out.push(a);
    }
    return { attrs: out, edits: matched.map((a) => ({ at: a.at, from: label(a), to: label(merged) })), manual: [] };
}

/** `counter` from the two booleans: literal pairs become the value, expressions a ternary. */
function literalBoolean(s: string): boolean | null {
    if (s === 'true') return true;
    if (s === 'false') return false;
    return null;
}

function counterAttr(chars: Attr | undefined, words: Attr | undefined, first: Attr): Attr | null {
    const c = chars ? expressionOf(chars) : 'false';
    const w = words ? expressionOf(words) : 'false';
    const lc = literalBoolean(c);
    const lw = literalBoolean(w);
    const base = { gap: first.gap, at: first.at, name: 'counter', quote: '"' } as const;
    if (lc !== null && lw !== null) {
        if (lc && lw) return { ...base, form: 'static', value: 'both' };
        if (lc) return { ...base, form: 'static', value: 'characters' };
        if (lw) return { ...base, form: 'static', value: 'words' };
        return null;
    }
    const expr = `(${c}) && (${w}) ? 'both' : (${c}) ? 'characters' : (${w}) ? 'words' : undefined`;
    return { ...base, form: 'prop', value: expr };
}

/** `attr` in a quote its value leaves whole, or null when there is none. */
function requoted(attr: Attr): Attr | null {
    const quote = quoteFor(attr.value ?? '');
    return quote === null ? null : { ...attr, quote };
}

function applyCounter(attrs: Attr[]): TagOutcome {
    const chars = attrs.find((a) => a.name === 'showCount');
    const words = attrs.find((a) => a.name === 'showWordCount');
    if (!chars && !words) return { attrs, edits: [], manual: [] };
    const first = (chars ?? words) as Attr;
    const written = counterAttr(chars, words, first);
    const replacement = written && requoted(written);
    if (written && !replacement) {
        const both = [chars, words].filter((a): a is Attr => Boolean(a));
        return leftByHand(attrs, both, 'holds both kinds of quote; set `counter` by hand');
    }
    const out: Attr[] = [];
    for (const a of attrs) {
        if (a === first && replacement) out.push(replacement);
        else if (a !== chars && a !== words) out.push(a);
    }
    const to = replacement ? label(replacement) : '(removed)';
    const edits = [chars, words].filter((a): a is Attr => Boolean(a)).map((a) => ({ at: a.at, from: label(a), to }));
    return { attrs: out, edits, manual: [] };
}

/** A rename keeps every piece of an escaped value; every other rule would take one apart. */
function applyRule(attrs: Attr[], rule: Rule): TagOutcome {
    const outcome = ruleOutcome(attrs, rule);
    const hits = [...outcome.edits, ...outcome.manual];
    if (rule.kind === 'rename' || hits.length === 0 || !attrs.some(isEscaped)) return outcome;
    const manual = hits.map(({ at, from }) => ({ at, from, to: 'sits in an escaped string; edit by hand' }));
    return { attrs, edits: [], manual };
}

function ruleOutcome(attrs: Attr[], rule: Rule): TagOutcome {
    switch (rule.kind) {
        case 'rename': return applyRename(attrs, rule.map, rule.eventOnly);
        case 'drop': return applyDrop(attrs, rule.names);
        case 'merge': return applyMerge(attrs, rule.into, rule.keys);
        case 'counter': return applyCounter(attrs);
        case 'identifier': return { attrs, edits: [], manual: [] };
    }
}

// ── Whole-template rewrite ───────────────────────────────────────────────────

/** Whether the start tag `<open` is the element `on` names under `prefix`; with no `on`, any element is. */
export function isElement(on: string | undefined, open: string, prefix: string): boolean {
    return !on || open === `<${prefix}-${on.replace(/^ui-/, '')}`;
}

export interface TemplateRewrite {
    readonly content: string;
    readonly edits: { line: number; from: string; to: string }[];
    readonly manual: { line: number; from: string; to: string }[];
}

/** The 1-based line of `offset` in `src`. */
export function lineAt(src: string, offset: number): number {
    let line = 1;
    for (let i = 0; i < offset; i++) if (src[i] === '\n') line++;
    return line;
}

/** Every way a renamed name can be bound, with its new name. */
function renamedForms(rules: readonly Rule[]): { form: string; to: string }[] {
    return rules.flatMap((rule) => {
        if (rule.kind !== 'rename') return [];
        return Object.entries(rule.map).flatMap(([name, to]) => {
            const forms = rule.eventOnly ? [`(${name})`] : [`[${name}]`, `(${name})`, `[(${name})]`];
            return forms.map((form) => ({ form, to }));
        });
    });
}

function offsetsOf(text: string, needle: string): number[] {
    const offsets: number[] = [];
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) offsets.push(at);
    return offsets;
}

/**
 * Escaped-string bindings of a renamed name that no tag holds: a `>` in an earlier value ended the
 * tag before them. `read` is where the parsed attributes start.
 */
function cutOff(
    template: string, rules: readonly Rule[], read: ReadonlySet<number>, literals?: readonly Range[],
): TemplateRewrite['manual'] {
    return renamedForms(rules).flatMap(({ form, to }) =>
        offsetsOf(template, `${form}=\\`)
            .filter((at) => !read.has(at) && !isCommented(template, at, literals))
            .map((at) => ({ line: lineAt(template, at), from: form, to: `rename to ${to} by hand` })));
}

/** One tag under the rules that apply to it; `attrs` is the tag's own when nothing was edited. */
function rewriteTag(tag: Tag, rules: readonly Rule[]): TagOutcome {
    let attrs = tag.attrs;
    const edits: TagOutcome['edits'] = [];
    const manual: TagOutcome['manual'] = [];
    for (const rule of rules) {
        const result = applyRule(attrs, rule);
        // Re-rendering a tag reformats it, so only a rule that edited something may change it.
        if (result.edits.length > 0) attrs = result.attrs;
        edits.push(...result.edits);
        manual.push(...result.manual);
    }
    return { attrs, edits, manual };
}

/**
 * Applies the tag rules to the start tags in `template`: each rule to its own element, or to every
 * one when it names none. `prefix` is the consumer's component prefix; `literals`, given when the
 * template is held in a `.ts` file, as for {@link isCommented}. Pure.
 */
export function rewriteTemplate(
    template: string, rules: readonly Rule[], prefix = DEFAULT_PREFIX, literals?: readonly Range[],
): TemplateRewrite {
    const edits: TemplateRewrite['edits'] = [];
    const manual: TemplateRewrite['manual'] = [];
    let out = '';
    let cursor = 0;
    const read = new Set<number>();
    const located = ({ at, from, to }: TagOutcome['edits'][number]) => ({ line: lineAt(template, at), from, to });
    for (const tag of startTags(template, literals)) {
        for (const attr of tag.attrs) read.add(attr.at);
        const result = rewriteTag(tag, rules.filter(r => isElement(r.on, tag.open, prefix)));
        edits.push(...result.edits.map(located));
        manual.push(...result.manual.map(located));
        if (result.attrs === tag.attrs) continue;
        out += template.slice(cursor, tag.start) + renderTag({ ...tag, attrs: result.attrs });
        cursor = tag.end;
    }
    manual.push(...cutOff(template, rules, read, literals));
    return { content: out + template.slice(cursor), edits, manual };
}

/** Renames exported identifiers in TypeScript source, at word boundaries; `only` narrows which. Pure. */
export function rewriteIdentifiers(
    source: string, rules: readonly Rule[], only: (name: string) => boolean = () => true,
): TemplateRewrite {
    const edits: TemplateRewrite['edits'] = [];
    let content = source;
    for (const rule of rules) {
        if (rule.kind !== 'identifier') continue;
        for (const [from, to] of Object.entries(rule.map).filter(([name]) => only(name))) {
            const re = new RegExp(String.raw`\b${from}\b`, 'g');
            for (const m of content.matchAll(re)) edits.push({ line: lineAt(content, m.index), from, to });
            content = content.replaceAll(re, to);
        }
    }
    return { content, edits, manual: [] };
}

// ── Files ────────────────────────────────────────────────────────────────────

/** What a run over the app has found so far. */
interface Found {
    readonly edits: BindingEdit[];
    readonly manual: BindingEdit[];
    readonly written: Set<string>;
}

interface RewriteRun {
    readonly root: string;
    readonly write: boolean;
    readonly prefix?: string;
    readonly onUnreadable: OnUnreadable;
}

/**
 * Applies every rule the touched components declare to the consumer's own files (never the managed
 * UI directory): tag rules to the components' templates, renamed exports to any `.ts` file that
 * imports them. With `write`, changed files are saved; without it, the report says what would change.
 */
export async function rewriteBreakingBindings(
    components: Iterable<ComponentName>, root: string, managed: string[],
    options: { write: boolean; prefix?: string },
): Promise<BindingCodemodReport> {
    const rules = rulesFor(components);
    const found: Found = { edits: [], manual: [], written: new Set() };
    const unreadable = new Set<string>();
    const run: RewriteRun = { ...options, root, onUnreadable: (file) => unreadable.add(file) };

    if (rules.some((rule) => rule.kind !== 'identifier')) {
        for (const component of await collectAppComponents(root, managed, run.onUnreadable)) {
            await rewriteComponent(component, rules, run, found);
        }
    }
    if (rules.some((rule) => rule.kind === 'identifier')) {
        for (const file of await collectAppScripts(root, managed)) await renameExports(file, rules, run, found);
    }
    for (const file of unreadable) found.manual.push({ file, line: 1, from: 'not checked', to: 'could not be read' });
    return { edits: found.edits, manual: found.manual, filesWritten: found.written.size };
}

/** Writes `content` to `file` when it changed. */
async function saveIfChanged(file: string, before: string, content: string, found: Found): Promise<void> {
    if (content === before) return;
    await fs.writeFile(file, content);
    found.written.add(file);
}

/** Whether saving `content` over `before` would leave a `.ts` file that no longer parses. */
function breaksScript(file: string, before: string, content: string, root: string): boolean {
    if (!file.endsWith('.ts') || content === before) return false;
    const ts = loadTypeScript(root);
    return ts !== null && parses(ts, file, before) && !parses(ts, file, content);
}

/**
 * The tag rules on one file. What `certain` says is a template is rewritten; anything else may be
 * a code sample, so it is listed to be rewritten by hand and never written.
 */
async function rewriteFile(
    file: string, rules: readonly Rule[], certain: boolean, run: RewriteRun, found: Found,
): Promise<void> {
    const source = await readSource(file, run.onUnreadable);
    if (source === null) return;
    const tags = rewriteTemplate(source, rules, run.prefix, commentScope(run.root, file, source));
    const edits = tags.edits.map((e) => ({ file, ...e }));
    found.manual.push(...tags.manual.map((m) => ({ file, ...m })));

    const why = certain ? null : 'may be a code sample, rewrite by hand';
    const refused = why === null && breaksScript(file, source, tags.content, run.root)
        ? 'rewriting it would break the file, rewrite by hand'
        : why;
    if (refused !== null) {
        found.manual.push(...edits.map((e) => ({ ...e, to: `${refused}: ${e.to}` })));
        return;
    }
    found.edits.push(...edits);
    if (run.write) await saveIfChanged(file, source, tags.content, found);
}

async function rewriteComponent(
    { tsPath, inline, templatePaths, writable, bodyIsTemplate }: AppComponent, rules: readonly Rule[],
    run: RewriteRun, found: Found,
): Promise<void> {
    for (const file of templatePaths) await rewriteFile(file, rules, true, run, found);
    if (inline) await rewriteFile(tsPath, rules, writable && bodyIsTemplate, run, found);
}

/** The names of an `import { … } from` or `export { … } from`. */
const NAMED_CLAUSE = /\b(?:import|export)\b[^;{}'"`]*\{([^{}]*)\}\s*from\b/g;

/** The renamed exports in one `.ts` file: written where the file imports the name, else listed. */
async function renameExports(file: string, rules: readonly Rule[], run: RewriteRun, found: Found): Promise<void> {
    const source = await readSource(file, run.onUnreadable);
    if (source === null) return;
    const clauses = [...source.matchAll(NAMED_CLAUSE)].map(([, names]) => names).join(',');
    const imported = (name: string): boolean => new RegExp(String.raw`\b${name}\b`).test(clauses);

    const renamed = rewriteIdentifiers(source, rules, imported);
    found.edits.push(...renamed.edits.map((e) => ({ file, ...e })));
    const others = rewriteIdentifiers(source, rules, (name) => !imported(name));
    found.manual.push(...others.edits.map((e) => ({
        file, line: e.line, from: e.from, to: `not imported by name here; rename to ${e.to} by hand`,
    })));
    if (run.write) await saveIfChanged(file, source, renamed.content, found);
}

const MAX_LISTED = 12;

/** The entries the rewrite will not make itself: all of them, as nothing else lists them. */
function printByHand(manual: readonly BindingEdit[], root: string): void {
    for (const m of manual) {
        console.log(chalk.yellow(`  Needs a hand: ${path.relative(root, m.file)}:${m.line}  ${m.from} — ${m.to}`));
    }
}

/**
 * Lists what a rewrite would change, for components whose templates must be edited by hand: all of
 * it, as nothing else does.
 */
export function printHandEdits(report: BindingCodemodReport, root: string): void {
    for (const e of report.edits) {
        console.log(chalk.yellow(`  Needs a hand: ${path.relative(root, e.file)}:${e.line}  ${e.from} → ${e.to}`));
    }
    printByHand(report.manual, root);
}

/** What `--fix` wrote, or with a dry run would write. */
function printRewrites(edits: readonly BindingEdit[], root: string, dryRun: boolean): void {
    const verb = dryRun ? '[Dry Run] Would rewrite' : 'Rewrote';
    console.log(chalk.green(`\n✎ ${verb} ${edits.length} binding(s) in your templates:`));
    for (const e of edits.slice(0, MAX_LISTED)) {
        console.log(chalk.dim(`    ${path.relative(root, e.file)}:${e.line}  ${e.from} → ${e.to}`));
    }
    if (edits.length > MAX_LISTED) console.log(chalk.dim(`    +${edits.length - MAX_LISTED} more`));
}

/** Prints the report after `update`, in the mode the flags asked for. */
export function printBindingCodemodReport(
    report: BindingCodemodReport, root: string, mode: { fix: boolean; dryRun: boolean },
): void {
    const { edits, manual } = report;
    if (edits.length > 0) {
        if (mode.fix) printRewrites(edits, root, mode.dryRun);
        else console.log(chalk.cyan(`\n  ${edits.length} of these can be rewritten for you — run \`update --fix\` to apply them.`));
    }
    printByHand(manual, root);
    if (mode.fix && !mode.dryRun && edits.length > 0) {
        console.log(chalk.dim('  Review with `git diff`, then `ng build` to confirm.'));
    }
}

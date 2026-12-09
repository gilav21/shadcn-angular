/**
 * Reading and editing custom properties of the page-wide rules of one selector without
 * a CSS parser. Everything is located on a copy of the source with comments, strings and
 * nested rules blanked out, so none of them can pass for a rule or its declarations;
 * edits are then made to the original by position.
 */

/** Plain CSS has only block comments; SCSS, Sass and Less also have `//` line comments. */
export type Syntax = 'css' | 'scss';

/** `//` starts a comment only in the preprocessors: in CSS it can be a value (`--sep: //`). */
export function syntaxOf(file: string): Syntax {
    return /\.(?:scss|sass|less)$/i.test(file) ? 'scss' : 'css';
}

/**
 * Escapes and unquoted `url(...)`, which hide what looks like a quote or a comment; then
 * block comments, SCSS line comments (a `//` after a space or a rule boundary), quoted
 * strings and SCSS `#{...}`.
 */
function commentOrString(syntax: Syntax): RegExp {
    return new RegExp(
        [
            String.raw`\\[\s\S]`,
            String.raw`url\([^'"\n)]*\)`,
            String.raw`/\*[\s\S]*?\*/`,
            ...(syntax === 'scss' ? [String.raw`(?<![^\s;{}])//[^\n]*`] : []),
            String.raw`"(?:[^"\\\n]|\\.)*"`,
            String.raw`'(?:[^'\\\n]|\\.)*'`,
            String.raw`#\{[^{}\n]*\}`,
        ].join('|'),
        'g',
    );
}

const PATTERNS: Readonly<Record<Syntax, RegExp>> = { css: commentOrString('css'), scss: commentOrString('scss') };

interface Block {
    /** Index just after the opening brace. */
    readonly start: number;
    /** Index of the closing brace. */
    readonly end: number;
    /** The rule body with everything that is not a declaration of its own blanked. */
    readonly body: string;
}

interface Span {
    readonly from: number;
    readonly to: number;
}

function escapeRegex(text: string): string {
    return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** Same length as the source: comments become spaces, everything else matched becomes filler. */
function mask(css: string, syntax: Syntax): string {
    return css.replace(PATTERNS[syntax], (match) => {
        const comment = match.startsWith('/');
        return (comment ? ' ' : 'x').repeat(match.length);
    });
}

/** The source with its comments blanked and everything else, strings included, as written. */
export function withoutComments(css: string, syntax: Syntax): string {
    return css.replace(PATTERNS[syntax], match => (match.startsWith('/') ? ' '.repeat(match.length) : match));
}

/** How many braces are open at `index` of a masked source. */
function depthAt(masked: string, index: number): number {
    const before = masked.slice(0, index);
    return before.split('{').length - before.split('}').length;
}

/** The rule body that opens at `start`, or null when it is never closed. */
function blockAt(masked: string, start: number): Block | null {
    let depth = 0;
    let body = '';
    for (let index = start; index < masked.length; index++) {
        const char = masked[index];
        if (char === '}') {
            if (depth === 0) return { start, end: index, body };
            depth -= 1;
        }
        body += depth === 0 ? char : ' ';
        if (char === '{') depth += 1;
    }
    return null;
}

/**
 * The rules that style the whole page as `selector`: top-level ones whose selector list
 * names it on its own (or on `html` / `:root`), so `.card.dark` is not one of them. Rules
 * inside `@media` apply only sometimes, so they are never counted. Rules inside `@layer`
 * are kept apart: they lose to unlayered ones, yet a file whose tokens all sit in
 * `@layer base { :root { … } }` (the Tailwind v3 shadcn layout) has no other. In source order.
 */
function pageRules(css: string, selector: string, syntax: Syntax): { topLevel: Block[]; layered: Block[] } {
    const masked = mask(css, syntax);
    const names = new Set([selector, `html${selector}`, `:root${selector}`]);
    const topLevel: Block[] = [];
    const layered: Block[] = [];
    // Whether each open brace is an `@layer` block; any other kind hides what is inside it.
    const open: boolean[] = [];
    // Where the selector list of the next rule starts: one pass, however large the stylesheet.
    let preludeStart = 0;
    for (const { 0: char, index } of masked.matchAll(/[{};]/g)) {
        const prelude = masked.slice(preludeStart, index);
        preludeStart = index + 1;
        if (char === '}') open.pop();
        if (char !== '{') continue;
        const block = open.every(Boolean) && namesAny(prelude, names) ? blockAt(masked, index + 1) : null;
        if (block) (open.length === 0 ? topLevel : layered).push(block);
        open.push(/^\s*@layer\b/.test(prelude));
    }
    return { topLevel, layered };
}

/** The rules a command edits: the top-level ones, or the layered ones when that is all the file has. */
function editableRules(css: string, selector: string, syntax: Syntax): Block[] {
    const { topLevel, layered } = pageRules(css, selector, syntax);
    return topLevel.length > 0 ? topLevel : layered;
}

/** Whether a selector list names one of `names` on its own. */
function namesAny(selectorList: string, names: ReadonlySet<string>): boolean {
    return selectorList.split(',').some(part => names.has(part.trim()));
}

/** Where the values of every live declaration of `name` sit, relative to the block. */
function valueSpans(body: string, name: string): Span[] {
    const declaration = new RegExp(String.raw`(?<![\w-])${escapeRegex(name)}\s*:\s*`, 'g');
    return Array.from(body.matchAll(declaration), (match) => {
        const from = match.index + match[0].length;
        const [value] = body.slice(from).split(/[;{}]/, 1);
        return { from, to: from + value.trimEnd().length };
    });
}

/** Ends the declaration before `upTo` in the block when it was left without a semicolon. */
function closeOpenDeclaration(css: string, block: Block, upTo: number): string {
    const used = block.body.slice(0, upTo).trimEnd();
    if (used === '' || /[;{}]$/.test(used)) return css;
    const cut = block.start + used.length;
    return `${css.slice(0, cut)};${css.slice(cut)}`;
}

/** Turns a commented-out declaration of the rule itself into a live one, or returns null. */
function reviveCommented(css: string, block: Block, name: string, value: string, syntax: Syntax): string | null {
    const commented = new RegExp(String.raw`^/\*\s*(${escapeRegex(name)}\s*:\s*)[^;]*;\s*\*/$`);
    // Whole comments only: a `/* */` written inside a line comment is not one of them.
    const comments = Array.from(css.slice(block.start, block.end).matchAll(PATTERNS[syntax]));
    for (const comment of comments) {
        const declaration = commented.exec(comment[0]);
        if (!declaration || depthAt(block.body, comment.index) !== 0) continue;
        const at = block.start + comment.index;
        const revived = `${css.slice(0, at)}${declaration[1]}${value};${css.slice(at + comment[0].length)}`;
        return closeOpenDeclaration(revived, block, comment.index);
    }
    return null;
}

/**
 * The leading whitespace of the last line of the rule's body that starts a declaration, else
 * of the last line with anything on it. A comment at column 0 or the continuation line of a
 * long value is not how the declarations are laid out.
 */
function indentOfLastLine(css: string, block: Block, lineStart: number): string | null {
    // The first piece is what follows the opening brace on its own line: not a line of the body.
    const [, ...lines] = css.slice(block.start, lineStart).split('\n');
    // The body is the source with nested rules and comments blanked, character for character: a
    // line is a declaration's when what is left of it, at the same offsets, starts one.
    let offset = css.slice(block.start, lineStart).indexOf('\n') + 1;
    const entries = lines.map((line) => {
        // A nested rule's prelude (`a:hover {`) keeps its brace in the body; a declaration has none.
        const own = /^\s*[\w-]+\s*:[^{}]*$/.test(block.body.slice(offset, offset + line.length));
        offset += line.length + 1;
        return { line, own };
    }).reverse();
    const last = entries.find(entry => entry.own) ?? entries.find(entry => entry.line.trim() !== '');
    return last === undefined ? null : /^\s*/.exec(last.line)?.[0] ?? '';
}

/** Adds a declaration at the end of the block, laid out like the declarations already there. */
function appendDeclaration(css: string, block: Block, name: string, value: string): string {
    const closed = closeOpenDeclaration(css, block, block.body.length);
    const end = block.end + closed.length - css.length;
    const eol = closed.includes('\r\n') ? '\r\n' : '\n';
    const lineStart = closed.lastIndexOf('\n', end - 1) + 1;
    const beforeBrace = closed.slice(lineStart, end);
    if (lineStart > block.start && beforeBrace.trim() === '') {
        const indent = indentOfLastLine(closed, block, lineStart) ?? `${beforeBrace}    `;
        return `${closed.slice(0, lineStart)}${indent}${name}: ${value};${eol}${closed.slice(lineStart)}`;
    }
    return `${closed.slice(0, end)}${eol}    ${name}: ${value};${eol}${closed.slice(end)}`;
}

function setVar(css: string, block: Block, name: string, value: string, syntax: Syntax): string {
    const spans = valueSpans(block.body, name);
    if (spans.length > 0) {
        // Last first, so the earlier positions stay valid.
        return spans.reduceRight(
            (out, span) => out.slice(0, block.start + span.from) + value + out.slice(block.start + span.to),
            css,
        );
    }
    return reviveCommented(css, block, name, value, syntax) ?? appendDeclaration(css, block, name, value);
}

/** True when the stylesheet has a page-wide rule for `selector`. */
export function hasBlock(css: string, selector: string, syntax: Syntax): boolean {
    return editableRules(css, selector, syntax).length > 0;
}

/** The last value `name` is given in the rules, or null when none of them declares it. */
function lastValue(css: string, rules: readonly Block[], name: string): string | null {
    const span = rules
        .flatMap(block => valueSpans(block.body, name)
            .map(({ from, to }) => ({ from: block.start + from, to: block.start + to })))
        .at(-1);
    return span ? css.slice(span.from, span.to) : null;
}

/**
 * The values `name` is given in the page-wide rules for `selector`, the later one winning:
 * `unlayered` from top-level rules and `layered` from rules inside `@layer`. The cascade
 * decides per variable and an unlayered declaration beats a layered one, wherever each sits.
 */
export function readVarLayers(
    css: string, selector: string, name: string, syntax: Syntax,
): { readonly unlayered: string | null; readonly layered: string | null } {
    const { topLevel, layered } = pageRules(css, selector, syntax);
    return { unlayered: lastValue(css, topLevel, name), layered: lastValue(css, layered, name) };
}

/** The value in effect for `name` in the page-wide rules for `selector`, or null when none sets it. */
export function readPageVar(css: string, selector: string, name: string, syntax: Syntax): string | null {
    const { unlayered, layered } = readVarLayers(css, selector, name, syntax);
    return unlayered ?? layered;
}

/**
 * The stylesheet with every variable set, or null when there is no page-wide rule for the
 * selector. A variable is set where the cascade takes it from: the last rule that declares
 * it, else the last rule, where nothing after it can override the new declaration.
 */
export function setVarsInBlock(
    css: string, selector: string, vars: Record<string, string>, syntax: Syntax,
): string | null {
    let result = css;
    for (const [name, value] of Object.entries(vars)) {
        const rules = editableRules(result, selector, syntax);
        const target = [...rules].reverse().find(rule => valueSpans(rule.body, name).length > 0) ?? rules.at(-1);
        if (!target) return null;
        result = setVar(result, target, name, value, syntax);
    }
    return result;
}

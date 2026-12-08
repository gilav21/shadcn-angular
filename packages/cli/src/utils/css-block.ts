/**
 * Reading and editing custom properties of one CSS rule without a CSS parser.
 * Everything is located on a copy of the source with comments, strings and nested
 * rules blanked out, so none of them can pass for the rule or its declarations;
 * edits are then made to the original by position.
 */

/**
 * Escapes and unquoted `url(...)`, which hide what looks like a quote or a comment; then
 * block comments, SCSS line comments (a `//` after a space or a rule boundary), quoted
 * strings and SCSS `#{...}`.
 */
const COMMENT_OR_STRING = new RegExp(
    [
        String.raw`\\[\s\S]`,
        String.raw`url\([^'"\n)]*\)`,
        String.raw`/\*[\s\S]*?\*/`,
        String.raw`(?<![^\s;{}])//[^\n]*`,
        String.raw`"(?:[^"\\\n]|\\.)*"`,
        String.raw`'(?:[^'\\\n]|\\.)*'`,
        String.raw`#\{[^{}\n]*\}`,
    ].join('|'),
    'g',
);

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
function mask(css: string): string {
    return css.replace(COMMENT_OR_STRING, (match) => {
        const comment = match.startsWith('/');
        return (comment ? ' ' : 'x').repeat(match.length);
    });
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

function findBlocks(css: string, selector: string): Block[] {
    const masked = mask(css);
    const opening = new RegExp(String.raw`${escapeRegex(selector)}\s*\{`, 'g');
    return Array.from(masked.matchAll(opening), match => blockAt(masked, match.index + match[0].length))
        .filter(block => block !== null);
}

/** The first rule for `selector`: the one the token commands read and edit. */
function findBlock(css: string, selector: string): Block | null {
    return findBlocks(css, selector).at(0) ?? null;
}

/**
 * The rules that style the whole page as `selector`: top-level ones whose selector list
 * names it on its own (or on `html` / `:root`), so `.card.dark` is not one of them.
 */
function pageRules(css: string, selector: string): Block[] {
    const masked = mask(css);
    const names = new Set([selector, `html${selector}`, `:root${selector}`]);
    const rules: Block[] = [];
    let depth = 0;
    // Where the selector list of the next rule starts: one pass, however large the stylesheet.
    let preludeStart = 0;
    for (const { 0: char, index } of masked.matchAll(/[{};]/g)) {
        const opensPageRule = char === '{' && depth === 0
            && masked.slice(preludeStart, index).split(',').some(part => names.has(part.trim()));
        const block = opensPageRule ? blockAt(masked, index + 1) : null;
        if (block) rules.push(block);
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        preludeStart = index + 1;
    }
    return rules;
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
function reviveCommented(css: string, block: Block, name: string, value: string): string | null {
    const commented = new RegExp(String.raw`^/\*\s*(${escapeRegex(name)}\s*:\s*)[^;]*;\s*\*/$`);
    // Whole comments only: a `/* */` written inside a line comment is not one of them.
    const comments = Array.from(css.slice(block.start, block.end).matchAll(COMMENT_OR_STRING));
    for (const comment of comments) {
        const declaration = commented.exec(comment[0]);
        if (!declaration || depthAt(block.body, comment.index) !== 0) continue;
        const at = block.start + comment.index;
        const revived = `${css.slice(0, at)}${declaration[1]}${value};${css.slice(at + comment[0].length)}`;
        return closeOpenDeclaration(revived, block, comment.index);
    }
    return null;
}

/** Adds a declaration at the end of the block. */
function appendDeclaration(css: string, block: Block, name: string, value: string): string {
    const closed = closeOpenDeclaration(css, block, block.body.length);
    const end = block.end + closed.length - css.length;
    const head = closed.slice(0, end);
    const newline = head.endsWith('\n') ? '' : '\n';
    return `${head}${newline}    ${name}: ${value};\n${closed.slice(end)}`;
}

function setVar(css: string, block: Block, name: string, value: string): string {
    const spans = valueSpans(block.body, name);
    if (spans.length > 0) {
        // Last first, so the earlier positions stay valid.
        return spans.reduceRight(
            (out, span) => out.slice(0, block.start + span.from) + value + out.slice(block.start + span.to),
            css,
        );
    }
    return reviveCommented(css, block, name, value) ?? appendDeclaration(css, block, name, value);
}

/** True when the stylesheet has a rule for `selector`. */
export function hasBlock(css: string, selector: string): boolean {
    return findBlock(css, selector) !== null;
}

/** The value in effect for `name` in the rule, or null when the rule or the variable is absent. */
export function readVarInBlock(css: string, selector: string, name: string): string | null {
    const block = findBlock(css, selector);
    if (!block) return null;
    const span = valueSpans(block.body, name).at(-1);
    return span ? css.slice(block.start + span.from, block.start + span.to) : null;
}

/**
 * The value of `name` from the page-wide rules for `selector`, the later one winning.
 * Rules inside `@media` apply only sometimes and `@layer` rules lose to unlayered
 * ones, so neither is counted.
 */
export function readPageVar(css: string, selector: string, name: string): string | null {
    const span = pageRules(css, selector)
        .flatMap(block => valueSpans(block.body, name)
            .map(({ from, to }) => ({ from: block.start + from, to: block.start + to })))
        .at(-1);
    return span ? css.slice(span.from, span.to) : null;
}

/** The stylesheet with every variable set in the rule, or null when there is no such rule. */
export function setVarsInBlock(css: string, selector: string, vars: Record<string, string>): string | null {
    let result = css;
    for (const [name, value] of Object.entries(vars)) {
        const block = findBlock(result, selector);
        if (!block) return null;
        result = setVar(result, block, name, value);
    }
    return result;
}

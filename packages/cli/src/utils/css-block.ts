/**
 * Reading and editing custom properties of one CSS rule without a CSS parser.
 * Everything is located on a copy of the source with comments, strings and nested
 * rules blanked out, so none of them can pass for the rule or its declarations;
 * edits are then made to the original by position.
 */

/** Block comments, whole-line SCSS comments, and quoted strings. */
const COMMENT_OR_STRING = new RegExp(
    [
        String.raw`\/\*[\s\S]*?\*\/`,
        String.raw`^[ \t]*\/\/[^\n]*`,
        String.raw`"(?:[^"\\\n]|\\.)*"`,
        String.raw`'(?:[^'\\\n]|\\.)*'`,
    ].join('|'),
    'gm',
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

/** Same length as the source: comments become spaces, strings become filler. */
function mask(css: string): string {
    return css.replace(COMMENT_OR_STRING, (match) => {
        const quoted = match.startsWith('"') || match.startsWith("'");
        return (quoted ? 'x' : ' ').repeat(match.length);
    });
}

function findBlock(css: string, selector: string): Block | null {
    const masked = mask(css);
    const opening = new RegExp(String.raw`${escapeRegex(selector)}\s*\{`).exec(masked);
    if (!opening) return null;

    const start = opening.index + opening[0].length;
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

/** Where the values of every live declaration of `name` sit, relative to the block. */
function valueSpans(body: string, name: string): Span[] {
    const declaration = new RegExp(String.raw`(?<![\w-])${escapeRegex(name)}\s*:\s*`, 'g');
    return Array.from(body.matchAll(declaration), (match) => {
        const from = match.index + match[0].length;
        const [value] = body.slice(from).split(/[;{}]/, 1);
        return { from, to: from + value.trimEnd().length };
    });
}

/** Turns `/* --name: old; *\/` into a live declaration, or returns null. */
function reviveCommented(inner: string, name: string, value: string): string | null {
    const commented = new RegExp(String.raw`\/\*\s*(${escapeRegex(name)}\s*:\s*)(?:(?!\*\/)[^;])*;\s*\*\/`);
    if (!commented.test(inner)) return null;
    return inner.replace(commented, (...[, prefix]) => `${prefix}${value};`);
}

/** Adds a declaration at the end of the block, closing the one before it if it was left open. */
function appendDeclaration(css: string, block: Block, name: string, value: string): string {
    const used = block.body.trimEnd();
    const semicolon = used === '' || /[;{}]$/.test(used) ? '' : ';';
    const cut = block.start + used.length;
    const head = css.slice(0, cut) + semicolon + css.slice(cut, block.end);
    const newline = head.endsWith('\n') ? '' : '\n';
    return `${head}${newline}    ${name}: ${value};\n${css.slice(block.end)}`;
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
    const revived = reviveCommented(css.slice(block.start, block.end), name, value);
    if (revived !== null) return css.slice(0, block.start) + revived + css.slice(block.end);
    return appendDeclaration(css, block, name, value);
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

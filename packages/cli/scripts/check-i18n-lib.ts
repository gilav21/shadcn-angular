/**
 * The i18n gate's detector, as pure functions over template text so it can be
 * unit-tested without touching the tree.
 *
 * The rule it enforces: every accessible name or `sr-only` text a component
 * renders by default comes from a locale dictionary the consumer can override,
 * never a literal in the template. A literal there is announced in English to
 * a Hebrew or Japanese screen-reader user no matter which locale is active.
 *
 * Three template shapes carry an accessible name or description:
 * - a static attribute: `aria-label="Close"`, `aria-description="…"`, or the
 *   `ariaLabel="Close"` input our wrapper components (`ui-button`,
 *   `ui-checkbox`, `ui-select-trigger`) forward to their inner element;
 * - a property binding whose expression contains a string literal:
 *   `[attr.aria-label]="'Remove ' + chip"`, `[ariaLabel]="x ?? 'Row actions'"`;
 * - text inside an element whose class list contains `sr-only`.
 *
 * Text counts as a literal when it holds a letter (`\p{L}`), so punctuation
 * joining bound values (`a + ': ' + b`) passes while any word fails.
 */

/** One literal found in a template. */
export interface I18nViolation {
    /** Repo-relative path of the file the template lives in. */
    readonly file: string;
    /** 1-based line of the attribute or element in that file. */
    readonly line: number;
    /** The literal text that should come from a locale dictionary. */
    readonly text: string;
    /** Where it sits: the attribute name, or `sr-only`. */
    readonly where: string;
}

/** A documented exception: the literal is not language, or is not ours to translate. */
export interface I18nAllowance {
    /** Repo-relative path, as reported in {@link I18nViolation.file}. */
    readonly file: string;
    /** The exact literal allowed in that file. */
    readonly text: string;
    /** Why this literal needs no dictionary entry. Required, so every exception is explained. */
    readonly reason: string;
}

/**
 * The opt-outs. Kept here rather than as a DOM attribute because an attribute
 * would ship into every consumer's copy of the component.
 */
export const I18N_ALLOWLIST: readonly I18nAllowance[] = [
    {
        file: 'packages/components/ui/rich-text-editor/addons/tables/rich-text-tables-button.component.html',
        text: 'x',
        reason: 'The table-size grid names each cell "3x4": a dimension separator between two numbers, not a word.',
    },
];

const LETTER = /\p{L}/u;

/** Attributes whose static value is an accessible name or description. */
const STATIC_ATTRIBUTE = /(?<=[\s<])(aria-label|aria-description|ariaLabel|ariaDescription)="([^"]*)"/g;

/** Property bindings whose expression yields an accessible name or description. */
const BOUND_ATTRIBUTE = /\[(attr\.aria-label|attr\.aria-description|ariaLabel|ariaDescription)\]="([^"]*)"/g;

/** A single-quoted string literal inside a double-quoted binding expression. */
const STRING_LITERAL = /'((?:[^'\\]|\\.)*)'/g;

const CLASS_ATTRIBUTE = /\sclass="([^"]*)"/;

/** `value` with each `{{ … }}` replaced by a space. Scanned, not matched, so a `}` inside the binding is harmless. */
function withoutInterpolation(value: string): string {
    let out = '';
    let from = 0;
    for (let open = value.indexOf('{{'); open !== -1; open = value.indexOf('{{', from)) {
        out += `${value.slice(from, open)} `;
        const close = value.indexOf('}}', open + 2);
        if (close === -1) return out;
        from = close + 2;
    }
    return out + value.slice(from);
}

/** Each `<…>` tag in `text` with its start offset. */
function* tags(text: string): Generator<{ readonly tag: string; readonly index: number }> {
    for (let start = text.indexOf('<'); start !== -1;) {
        const end = text.indexOf('>', start);
        if (end === -1) return;
        yield { tag: text.slice(start, end + 1), index: start };
        start = text.indexOf('<', end);
    }
}

/** Blank out `<!-- … -->` comments, keeping their newlines so line numbers still match the file. */
function stripComments(template: string): string {
    return template.replaceAll(/<!--[\s\S]*?-->/g, (comment) => comment.replaceAll(/[^\n]/g, ' '));
}

function lineAt(text: string, index: number): number {
    let line = 1;
    for (let i = 0; i < index; i++) if (text[i] === '\n') line++;
    return line;
}

/** `@if (…) {`, `@for (…) {`, `} @else {` and the closing braces: template syntax, not text. */
const CONTROL_FLOW = /@[a-z]+\b[^{]*\{|\}/gi;

/** The literal words in a static value or text run, with interpolation and control flow removed. */
function staticLiteral(value: string): string | null {
    const literal = withoutInterpolation(value).replaceAll(CONTROL_FLOW, ' ').replaceAll(/\s+/g, ' ').trim();
    return LETTER.test(literal) ? literal : null;
}

/**
 * Whether the literal at `[start, end)` of `expression` becomes part of the
 * rendered text. A literal that is concatenated, is the whole expression, or
 * is a branch of `?:` / `??` / `||` does. A literal compared against
 * (`type() === 'mention'`) or passed as an argument (`handleLabel('nw')`) is
 * a key, not text — its function or comparison is where the label comes from.
 */
function isRenderedLiteral(expression: string, start: number, end: number): boolean {
    const before = expression.slice(0, start).trimEnd();
    const after = expression.slice(end).trimStart();
    if (before.endsWith('+') || after.startsWith('+')) return true;
    if (/[=!]=$/.test(before) || /^[=!]=/.test(after)) return false;
    return !(before.endsWith('(') || before.endsWith(','));
}

/** The string literals in a binding expression that hold a letter and reach the rendered text. */
function boundLiterals(expression: string): string[] {
    return [...expression.matchAll(STRING_LITERAL)]
        .filter((m) => LETTER.test(m[1]) && isRenderedLiteral(expression, m.index, m.index + m[0].length))
        .map((m) => m[1]);
}

/**
 * Every literal accessible name in one template.
 *
 * @param template the template text (an `.html` file, or an inline `template:`)
 * @param file repo-relative path reported in each violation
 * @param lineOffset lines before the template starts in `file` (0 for an `.html` file)
 */
export function findTemplateLiterals(template: string, file: string, lineOffset = 0): I18nViolation[] {
    const text = stripComments(template);
    const out: I18nViolation[] = [];
    const at = (index: number): number => lineOffset + lineAt(text, index);

    for (const m of text.matchAll(STATIC_ATTRIBUTE)) {
        const literal = staticLiteral(m[2]);
        if (literal) out.push({ file, line: at(m.index), text: literal, where: m[1] });
    }
    for (const m of text.matchAll(BOUND_ATTRIBUTE)) {
        for (const literal of boundLiterals(m[2])) {
            out.push({ file, line: at(m.index), text: literal, where: `[${m[1]}]` });
        }
    }
    for (const { tag, index } of tags(text)) {
        const literal = srOnlyText(text, tag, index + tag.length);
        if (literal) out.push({ file, line: at(index), text: literal, where: 'sr-only' });
    }
    return out.sort((a, b) => a.line - b.line);
}

/** The literal text right after `tag` (up to the next tag), when `tag`'s class list holds `sr-only`. */
function srOnlyText(text: string, tag: string, end: number): string | null {
    const classes = CLASS_ATTRIBUTE.exec(tag)?.[1].split(/\s+/) ?? [];
    if (!classes.includes('sr-only')) return null;
    const next = text.indexOf('<', end);
    return staticLiteral(text.slice(end, next === -1 ? text.length : next));
}

/** A `template:` backtick literal in a component's TypeScript source. */
const INLINE_TEMPLATE = /\btemplate:\s*`((?:[^`\\]|\\.)*)`/g;

/** Every literal accessible name in a component `.ts` file's inline templates. */
export function findInlineTemplateLiterals(source: string, file: string): I18nViolation[] {
    const out: I18nViolation[] = [];
    for (const m of source.matchAll(INLINE_TEMPLATE)) {
        const start = m.index + m[0].indexOf('`') + 1;
        out.push(...findTemplateLiterals(m[1], file, lineAt(source, start) - 1));
    }
    return out;
}

/** Drop the violations the allowlist documents. */
export function withoutAllowed(
    violations: readonly I18nViolation[],
    allowlist: readonly I18nAllowance[] = I18N_ALLOWLIST,
): I18nViolation[] {
    return violations.filter((v) => !allowlist.some((a) => a.file === v.file && a.text === v.text));
}

/** Whether a repo-relative path is a shipped template source the gate scans. */
export function isScannedTemplate(file: string): boolean {
    if (!file.startsWith('packages/components/ui/')) return false;
    if (file.includes('/__screenshots__/')) return false;
    if (/\.(spec|stories)\.ts$/.test(file)) return false;
    return file.endsWith('.html') || file.endsWith('.ts');
}

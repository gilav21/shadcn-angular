/**
 * The i18n gate's detector, as pure functions over template text so it can be
 * unit-tested without touching the tree.
 *
 * The rule it enforces: every accessible name or `sr-only` text a component
 * renders by default comes from a locale dictionary the consumer can override,
 * never a literal in the template. A literal there is announced in English to
 * a Hebrew or Japanese screen-reader user no matter which locale is active.
 *
 * Template shapes that carry an accessible name, description, role
 * description or value text:
 * - a static attribute: `aria-label="Close"`, `aria-description="…"`,
 *   `aria-roledescription="slide"`, `aria-valuetext="…"`, or the
 *   `ariaLabel="Close"` input our wrapper components (`ui-button`,
 *   `ui-checkbox`, `ui-select-trigger`) forward to their inner element, or a
 *   tooltip (`uiTooltip`, `title`), whose text describes its trigger;
 * - a property binding whose expression contains a string literal:
 *   `[attr.aria-label]="'Remove ' + chip"`, `[ariaLabel]="x ?? 'Row actions'"`;
 * - a `{{ … }}` interpolation, inside either of the above or inside sr-only
 *   text, whose expression renders a string literal;
 * - text anywhere inside an element whose class list contains `sr-only`,
 *   child elements and control-flow blocks included.
 *
 * And two TypeScript shapes, because a default set in the class renders just
 * as surely as one in the template: an accessible-name input (a member named
 * `…Label`, `…label` or `…Description`) whose default is a literal,
 * `readonly ariaLabel = input('Canvas')`, and a literal fallback after one,
 * `this.ariaLabel() ?? 'Select'`.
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
    /** Where it sits: the attribute name, `sr-only`, or the input it defaults. */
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
    {
        file: 'packages/components/ui/rich-text-editor/addons/history/rich-text-history-panel.component.html',
        text: 'Ctrl/Cmd + Shift + H',
        reason: 'A keyboard-shortcut tooltip in key notation, written the way the toolbar writes every shortcut (`Ctrl+B`, `Ctrl+Shift+Z`). Localizing key names is one change for all of them, not this one alone.',
    },
];

const LETTER = /\p{L}/u;

/**
 * Attributes whose static value is an accessible name, description, role
 * description or value text. `uiTooltip` and `title` are in the list because
 * a tooltip's text is also the trigger's accessible description.
 */
const STATIC_ATTRIBUTE =
    /(?<=[\s<])(aria-label|aria-description|aria-roledescription|aria-valuetext|ariaLabel|ariaDescription|uiTooltip|title)="([^"]*)"/g;

/** Property bindings whose expression yields one of the {@link STATIC_ATTRIBUTE} values. */
const BOUND_ATTRIBUTE =
    /\[(attr\.aria-label|attr\.aria-description|attr\.aria-roledescription|attr\.aria-valuetext|ariaLabel|ariaDescription|uiTooltip|attr\.title|title)\]="([^"]*)"/g;

/**
 * A string literal in an expression. A binding sits in a double-quoted
 * attribute, so only `'…'` occurs there, but a `{{ … }}` in text or a line of
 * TypeScript may use either quote.
 */
const STRING_LITERAL = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;

const CLASS_ATTRIBUTE = /\sclass="([^"]*)"/;

/**
 * `value` split into its text (each `{{ … }}` replaced by a space) and the
 * expressions inside those interpolations. Scanned, not matched, so a `}`
 * inside the binding is harmless.
 */
function splitInterpolation(value: string): { readonly text: string; readonly expressions: string[] } {
    let text = '';
    const expressions: string[] = [];
    let from = 0;
    for (let open = value.indexOf('{{'); open !== -1; open = value.indexOf('{{', from)) {
        text += `${value.slice(from, open)} `;
        const close = value.indexOf('}}', open + 2);
        if (close === -1) return { text, expressions };
        expressions.push(value.slice(open + 2, close));
        from = close + 2;
    }
    return { text: text + value.slice(from), expressions };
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

/** Blank `match`, keeping its newlines so line numbers still match the file. */
function blank(match: string): string {
    return match.replaceAll(/[^\n]/g, ' ');
}

/** Blank out `<!-- … -->` comments. */
function stripComments(template: string): string {
    return template.replaceAll(/<!--[\s\S]*?-->/g, blank);
}

function lineAt(text: string, index: number): number {
    let line = 1;
    for (let i = 0; i < index; i++) if (text[i] === '\n') line++;
    return line;
}

/** `@if (…) {`, `@for (…) {`, `} @else {` and the closing braces: template syntax, not text. */
const CONTROL_FLOW = /@[a-z]+\b[^{]*\{|\}/gi;

/**
 * The literal words in a static value or text run: the text outside
 * interpolation and control flow, then each string literal an interpolation
 * renders (`{{ open ? 'output' : 'input' }}`).
 */
function staticLiterals(value: string): string[] {
    const { text, expressions } = splitInterpolation(value);
    const literal = text.replaceAll(CONTROL_FLOW, ' ').replaceAll(/\s+/g, ' ').trim();
    return [...(LETTER.test(literal) ? [literal] : []), ...expressions.flatMap(boundLiterals)];
}

/**
 * Whether the literal at `[start, end)` of `expression` becomes part of the
 * rendered text. A literal that is concatenated, is the whole expression, or
 * is a branch of `?:` / `??` / `||` does. A literal compared against
 * (`type() === 'mention'`), passed as an argument (`handleLabel('nw')`) or
 * used as an index (`LOCALES['en']`) is a key, not text — its function,
 * comparison or dictionary is where the label comes from.
 */
function isRenderedLiteral(expression: string, start: number, end: number): boolean {
    const before = expression.slice(0, start).trimEnd();
    const after = expression.slice(end).trimStart();
    if (before.endsWith('+') || after.startsWith('+')) return true;
    if (/[=!]=$/.test(before) || /^[=!]=/.test(after)) return false;
    return !['(', ',', '['].some((opener) => before.endsWith(opener));
}

/** The string literals in a binding expression that hold a letter and reach the rendered text. */
function boundLiterals(expression: string): string[] {
    return [...expression.matchAll(STRING_LITERAL)]
        .map((m) => ({ text: m[1] ?? m[2], start: m.index, end: m.index + m[0].length }))
        .filter((l) => LETTER.test(l.text) && isRenderedLiteral(expression, l.start, l.end))
        .map((l) => l.text);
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
        for (const literal of staticLiterals(m[2])) {
            out.push({ file, line: at(m.index), text: literal, where: m[1] });
        }
    }
    for (const m of text.matchAll(BOUND_ATTRIBUTE)) {
        for (const literal of boundLiterals(m[2])) {
            out.push({ file, line: at(m.index), text: literal, where: `[${m[1]}]` });
        }
    }
    for (const { tag, index } of tags(text)) {
        if (!isSrOnly(tag)) continue;
        for (const literal of staticLiterals(textOf(elementBody(text, tag, index + tag.length)))) {
            out.push({ file, line: at(index), text: literal, where: 'sr-only' });
        }
    }
    return out.sort((a, b) => a.line - b.line);
}

function isSrOnly(tag: string): boolean {
    return (CLASS_ATTRIBUTE.exec(tag)?.[1].split(/\s+/) ?? []).includes('sr-only');
}

/** Elements with no closing tag: their content ends at the opening tag. */
const VOID_ELEMENT = /^<(?:area|br|col|embed|hr|img|input|link|meta|source|track|wbr)\b/i;

/**
 * Everything between an opening tag (ending at `end`) and its matching close
 * tag, so text in child elements and `@if` blocks counts as the sr-only text
 * it is. Nested elements of the same name are counted, so an inner close tag
 * does not end the element early.
 */
function elementBody(text: string, open: string, end: number): string {
    if (open.endsWith('/>') || VOID_ELEMENT.test(open)) return '';
    const name = /^<([\w-]+)/.exec(open)?.[1];
    if (!name) return '';
    const same = new RegExp(String.raw`<(/?)${name}(?=[\s/>])[^>]*>`, 'g');
    same.lastIndex = end;
    let depth = 1;
    for (let m = same.exec(text); m; m = same.exec(text)) {
        if (m[1]) depth--;
        else if (!m[0].endsWith('/>')) depth++;
        if (depth === 0) return text.slice(end, m.index);
    }
    return text.slice(end);
}

/** `html` with every tag replaced by a space: the text a screen reader reads of it. */
function textOf(html: string): string {
    let out = '';
    let from = 0;
    for (const { tag, index } of tags(html)) {
        out += `${html.slice(from, index)} `;
        from = index + tag.length;
    }
    return out + html.slice(from);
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

/** A name that holds an accessible name: `ariaLabel`, `dragHandleLabel`, `label`, `ariaDescription`. */
const NAME = String.raw`\w*(?:[lL]abel|Description)`;

/** `ariaLabel = input('Canvas')`, `label = input<string>("Loading")`, `x = model(…)`: the default as the first argument. */
const NAME_INPUT_DEFAULT = new RegExp(
    String.raw`\b(${NAME})\s*=\s*(?:input|model)\s*(?:<[^>(]*>)?\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")`,
    'g',
);

/**
 * The rest of the statement after a fallback operator that follows an input
 * read, `this.ariaLabel() ?? this.placeholder() ?? 'Select'`, or a dictionary
 * key read guarded against a partial locale, `this.t().monthLabel ?? 'Month'`.
 * A plain property such as an options bag's `o.label ?? 'Open dialog'` is
 * neither, and is not matched.
 */
const NAME_FALLBACK = new RegExp(String.raw`(?:\b(${NAME})\(\)|\)\.(${NAME})\b)\s*(?:\?\?|\|\|)([^;\n]*)`, 'g');

/**
 * Every English default an accessible-name input renders when the consumer
 * sets nothing, in a component `.ts` file. Inline templates are skipped: the
 * template scan already covers them, and the visible text there is not an
 * accessible name of its own.
 */
export function findInputDefaultLiterals(source: string, file: string): I18nViolation[] {
    const code = source.replaceAll(INLINE_TEMPLATE, blank);
    const out: I18nViolation[] = [];
    for (const m of code.matchAll(NAME_INPUT_DEFAULT)) {
        const text = m[2].slice(1, -1);
        if (LETTER.test(text)) out.push({ file, line: lineAt(code, m.index), text, where: `${m[1]} default` });
    }
    for (const m of code.matchAll(NAME_FALLBACK)) {
        for (const text of boundLiterals(m[3])) {
            out.push({ file, line: lineAt(code, m.index), text, where: `${m[1] ?? m[2]} fallback` });
        }
    }
    return out.sort((a, b) => a.line - b.line);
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

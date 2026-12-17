/**
 * The i18n gate's detector, as pure functions over template and component
 * source so it can be unit-tested without touching the tree.
 *
 * The rule it enforces: every accessible name or `sr-only` text a component
 * renders by default comes from a locale dictionary the consumer can override,
 * never a literal in the template. A literal there is announced in English to
 * a Hebrew or Japanese screen-reader user no matter which locale is active.
 *
 * Template shapes that carry an accessible name, description, role
 * description or value text:
 * - a static attribute, in either quote: `aria-label="Close"`,
 *   `aria-description='…'`, `aria-roledescription="slide"`,
 *   `aria-valuetext="…"`, an image's `alt`, or the `ariaLabel="Close"` input
 *   our wrapper components (`ui-button`, `ui-checkbox`, `ui-select-trigger`)
 *   forward to their inner element, or a tooltip (`uiTooltip`, `title`), whose
 *   text describes its trigger;
 * - a property binding whose expression contains a string literal, written as
 *   an attribute binding, `[attr.aria-label]="'Remove ' + chip"`, as Angular's
 *   direct ARIA property binding, `[aria-label]="…"`, or as a wrapper input,
 *   `[ariaLabel]="x ?? 'Row actions'"`;
 * - a `{{ … }}` interpolation, inside either of the above or inside sr-only
 *   text, whose expression renders a string literal;
 * - text anywhere inside an element that is `sr-only`, by its class list or by
 *   a `[class.sr-only]` binding, child elements and control-flow blocks
 *   included.
 *
 * And three TypeScript shapes, because a default set in the class renders just
 * as surely as one in the template: an accessible-name input (a member named
 * `…Label`, `…label`, `…Description` or an `alt`) whose default is a literal,
 * `readonly ariaLabel = input('Canvas')`; a literal such a member's
 * `input`/`model`/`computed` initializer renders itself, such as a default
 * label function, `ariaItemLabel = input((…[, i]) => \`item ${i + 1}\`)`; and a
 * literal fallback after one, `this.ariaLabel() ?? 'Select'`, read to the end
 * of its expression however many lines it spans, a ternary's branches and
 * backtick literals included.
 *
 * Expressions are read with the TypeScript parser, so parentheses, an array
 * that is joined into text and the values inside `${…}` are seen for what they
 * are, and a comment is a comment.
 *
 * And one helper: `getChartSummary`, which composes an English sentence around
 * whatever it is given, so any use of it by a component is a literal name,
 * literal argument or not.
 *
 * Every {@link I18N_ALLOWLIST} entry must still match a literal.
 *
 * Known limits, each a literal the gate cannot tell from a key without
 * following code it does not parse: a literal passed to any other helper that
 * renders it, and one built in a member whose name says nothing about labels
 * (`summary = computed(() => \`${n} nodes\`)`) and reaches an `aria-label`
 * through a binding.
 *
 * Text counts as a literal when it holds a letter (`\p{L}`), so punctuation
 * joining bound values (`a + ': ' + b`) passes while any word fails.
 */
import ts from 'typescript';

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
    {
        file: 'packages/components/ui/diff-viewer/diff-viewer.component.ts',
        text: 'a',
        reason: 'The copied patch\'s `--- a` file name when no `oldLabel` is given: git\'s path prefix, which patch tools read, not a word.',
    },
    {
        file: 'packages/components/ui/diff-viewer/diff-viewer.component.ts',
        text: 'b',
        reason: 'The copied patch\'s `+++ b` file name when no `newLabel` is given: git\'s path prefix, which patch tools read, not a word.',
    },
];

const LETTER = /\p{L}/u;

/**
 * Attributes whose value is an accessible name, description, role
 * description or value text. `title` is here because a tooltip's text is also
 * the trigger's accessible description; `alt` because it is an image's name.
 */
const NAMING_ATTRIBUTES = ['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'alt', 'title'];

/** Our wrapper components' inputs that end up as one of {@link NAMING_ATTRIBUTES}. */
const NAMING_INPUTS = ['ariaLabel', 'ariaDescription', 'uiTooltip'];

/** Names that are a literal accessible name when written as a static attribute. */
const STATIC_NAMES = new Set([...NAMING_ATTRIBUTES, ...NAMING_INPUTS]);

/**
 * Names that render an accessible name when bound: `[attr.aria-label]`,
 * Angular's direct ARIA property binding `[aria-label]`, and the inputs.
 */
const BOUND_NAMES = new Set([...NAMING_ATTRIBUTES.flatMap((name) => [name, `attr.${name}`]), ...NAMING_INPUTS]);

/** One attribute of a tag: its name, its value without the quotes, and its offset in the tag. */
interface Attribute {
    readonly name: string;
    readonly value: string | undefined;
    readonly offset: number;
}

/** `name`, `name="…"`, `name='…'` or `name=bare`. */
const ATTRIBUTE = /([^\s=>/]+)(?:\s*=\s*(?:(["'])([\s\S]*?)\2|([^\s>]+)))?/g;

/** The element name of a `<name …>` or `</name>` tag. */
function tagName(tag: string): string | undefined {
    return /^<\/?([\w-]+)/.exec(tag)?.[1];
}

/** Every attribute of `tag`, its value read with whichever quote delimits it. */
function attributes(tag: string): Attribute[] {
    const nameEnd = /^<\/?[\w-]*/.exec(tag)?.[0].length ?? 1;
    return [...tag.slice(nameEnd).matchAll(ATTRIBUTE)].map((m) => ({
        name: m[1],
        value: m[3] ?? m[4],
        offset: nameEnd + m.index,
    }));
}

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

/** Where the next tag starts at or after `from`: a `<` followed by a letter or `/`, so `a < b` in text is not one. */
function nextTagStart(text: string, from: number): number {
    const start = /<[a-z/]/gi;
    start.lastIndex = from;
    return start.exec(text)?.index ?? -1;
}

/**
 * The `>` that closes the tag opened at `start`, skipping any inside a quoted
 * attribute value, so `(click)="go(x => x)"` does not end the tag early.
 */
function tagEnd(text: string, start: number): number {
    let quote = '';
    let i = start + 1;
    while (i < text.length) {
        const c = text[i];
        if (quote) {
            if (c === quote) quote = '';
        } else if (c === '"' || c === "'") {
            quote = c;
        } else if (c === '>') {
            return i;
        }
        i++;
    }
    return -1;
}

/** Each `<…>` tag in `text` from `from` on, with its start offset. */
function* tags(text: string, from = 0): Generator<{ readonly tag: string; readonly index: number }> {
    for (let start = nextTagStart(text, from); start !== -1;) {
        const end = tagEnd(text, start);
        if (end === -1) return;
        yield { tag: text.slice(start, end + 1), index: start };
        start = nextTagStart(text, end + 1);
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

/** Syntax around an expression that changes nothing about what its value is used for. */
function isWrapper(node: ts.Node): boolean {
    return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node);
}

const COMPARISONS: ReadonlySet<ts.SyntaxKind> = new Set([
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.InKeyword,
]);

/** Array methods that answer about the elements without handing one back. */
const SEARCHES: ReadonlySet<string> = new Set(['includes', 'indexOf', 'findIndex', 'some', 'every']);

/** An array only searched, `['grid', 'list'].includes(view)`: its elements are values to match. */
function isSearched(array: ts.Node): boolean {
    const parent = array.parent;
    return ts.isPropertyAccessExpression(parent) && SEARCHES.has(parent.name.text);
}

/**
 * Whether a literal is a key rather than text: an argument (`handleLabel('nw')`,
 * `new Intl.NumberFormat('en-US')`),
 * an index (`LOCALES['en']`), a side of a comparison (`type() === 'mention'`),
 * a property name, a type, or an element of an array used in one of those ways.
 * Its function, comparison or dictionary is where the label comes from. An
 * array that is itself rendered (`['Remove', chip].join(' ')`) is not a key.
 */
function isKey(node: ts.Node): boolean {
    let value = node;
    while (isWrapper(value.parent)) value = value.parent;
    const parent = value.parent;
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
        const args: readonly ts.Node[] = parent.arguments ?? [];
        return args.includes(value);
    }
    if (ts.isElementAccessExpression(parent)) return parent.argumentExpression === value;
    if (ts.isBinaryExpression(parent)) return COMPARISONS.has(parent.operatorToken.kind);
    if (ts.isArrayLiteralExpression(parent)) return isSearched(parent) || isKey(parent);
    if (ts.isPropertyAssignment(parent)) return parent.name === value;
    return ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent);
}

/** The words a string or template literal spells itself, its `${…}` values left out. */
function literalText(node: ts.Node): string | undefined {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (!ts.isTemplateExpression(node)) return undefined;
    const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
    return parts.join(' ').replaceAll(/\s+/g, ' ').trim();
}

/**
 * The literals in an expression that hold a letter and reach the rendered
 * text, with their offsets. `prefix` is code the expression was cut from, so
 * what follows it parses as it did in place.
 */
function renderedLiterals(expression: string, prefix = ''): { readonly text: string; readonly start: number }[] {
    const code = `(${prefix}${expression}\n)`;
    const tree = ts.createSourceFile('expression.ts', code, ts.ScriptTarget.Latest, true);
    const out: { text: string; start: number }[] = [];
    const visit = (node: ts.Node): void => {
        const text = literalText(node);
        if (text !== undefined && LETTER.test(text) && !isKey(node)) {
            out.push({ text, start: node.getStart(tree) - prefix.length - 1 });
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return out;
}

/** The string literals in a binding expression that hold a letter and reach the rendered text. */
function boundLiterals(expression: string): string[] {
    return renderedLiterals(expression).map((l) => l.text);
}

/** The literal accessible names one attribute renders, with the name to report them under. */
function attributeLiterals({ name, value }: Attribute): { readonly where: string; readonly texts: string[] } {
    if (value === undefined) return { where: name, texts: [] };
    if (STATIC_NAMES.has(name)) return { where: name, texts: staticLiterals(value) };
    const bound = /^\[(.+)\]$/.exec(name)?.[1];
    if (bound !== undefined && BOUND_NAMES.has(bound)) return { where: name, texts: boundLiterals(value) };
    return { where: name, texts: [] };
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

    for (const { tag, index } of tags(text)) {
        for (const attribute of attributes(tag)) {
            const { where, texts } = attributeLiterals(attribute);
            for (const literal of texts) out.push({ file, line: at(index + attribute.offset), text: literal, where });
        }
        if (!isSrOnly(tag)) continue;
        for (const literal of staticLiterals(textOf(elementBody(text, tag, index + tag.length)))) {
            out.push({ file, line: at(index), text: literal, where: 'sr-only' });
        }
    }
    return out.sort((a, b) => a.line - b.line);
}

/** Whether `tag` is visually hidden text: `sr-only` in its class list, or a `[class.sr-only]` binding. */
function isSrOnly(tag: string): boolean {
    return attributes(tag).some(
        ({ name, value }) => name === '[class.sr-only]' || (name === 'class' && (value?.split(/\s+/) ?? []).includes('sr-only')),
    );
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
    const name = tagName(open);
    if (!name) return '';
    let depth = 1;
    for (const { tag, index } of tags(text, end)) {
        if (tagName(tag) !== name) continue;
        if (tag.startsWith('</')) depth--;
        else if (!tag.endsWith('/>')) depth++;
        if (depth === 0) return text.slice(end, index);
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

/** A name that holds an accessible name: `ariaLabel`, `dragHandleLabel`, `label`, `ariaDescription`, an image's `alt` / `beforeAlt`. */
const NAME = String.raw`\w*(?:[lL]abel|Description|[aA]lt)`;

/** `ariaLabel = input('Canvas')`, `label = input<string>("Loading")`, `x = model(…)`: the default as the first argument. */
const NAME_INPUT_DEFAULT = new RegExp(
    String.raw`\b(${NAME})\s*=\s*(?:input|model)\s*(?:<[^>(]*>)?\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")`,
    'g',
);

/**
 * `ariaItemLabel = input<…>(…)`, `ariaLabel = computed(…)`: an accessible-name
 * member's initializer, whose rendered literals are scanned to its end. A
 * literal it passes as an argument is a key, as everywhere in this gate, so
 * `input('Canvas')` stays {@link NAME_INPUT_DEFAULT}'s to report.
 */
const NAME_INITIALIZER = new RegExp(String.raw`\b(${NAME})\s*=\s*(?:input|model|computed)\b(?:\.required)?`, 'g');

/**
 * A fallback operator after an input read, `this.ariaLabel() ?? …`, after a
 * name-like key read, `this.activeLocale().monthLabel ?? …`, or after any key
 * of the resolved dictionary, `this.t().copied ?? …`: `??`, `||`, or a
 * ternary's `?` (not `?.`). The dictionary is already laid over its English
 * entry, so a literal there is a second English copy that drifts from it.
 * A plain property such as an options bag's `o.label ?? 'Open dialog'` is
 * none of these, and is not matched.
 */
const NAME_FALLBACK = new RegExp(
    String.raw`(?:\b(${NAME})\(\)|\)\.(${NAME})\b|\b(?:t|activeLocale|resolvedLocale)\(\)\.(\w+))\s*(?:\?\?|\|\||\?(?![.?]))`,
    'g',
);

/** The offset just past the string literal that opens at `start` (any of the three quotes). */
function stringEnd(code: string, start: number): number {
    const quote = code[start];
    let i = start + 1;
    while (i < code.length && code[i] !== quote) i += code[i] === '\\' ? 2 : 1;
    return i + 1;
}

const OPENERS = '([{';
const CLOSERS = ')]}';

/**
 * The rest of the expression that starts at `from`: up to the `;` or `,` at
 * its own depth, or the bracket that closes the one it sits in. Strings are
 * skipped whole, so a `;` or `)` inside one does not end it, and newlines do
 * not either: a `??` chain or ternary split over lines is read to its end.
 */
function expressionRest(code: string, from: number): string {
    let depth = 0;
    let i = from;
    while (i < code.length) {
        const c = code[i];
        if (c === "'" || c === '"' || c === '`') {
            i = stringEnd(code, i);
            continue;
        }
        if (OPENERS.includes(c)) {
            depth++;
        } else if (CLOSERS.includes(c)) {
            if (depth === 0) break;
            depth--;
        } else if (depth === 0 && (c === ';' || c === ',')) {
            break;
        }
        i++;
    }
    return code.slice(from, i);
}

/**
 * The offset just past the type arguments that open at `from` (`<string>`,
 * `<(item: T, index: number) => string>`), or `from` when there are none. A
 * union of string literals there (`<'start' | 'end'>`) is a type, not text.
 */
function skipTypeArguments(code: string, from: number): number {
    if (code[from] !== '<') return from;
    let depth = 0;
    for (let i = from; i < code.length; i++) {
        if (code[i] === '<') depth++;
        else if (code[i] === '>' && code[i - 1] !== '=' && --depth === 0) return i + 1;
    }
    return code.length;
}

/**
 * The literals an accessible-name member's initializer renders, reported at
 * the member, except those at an offset in `reported`.
 */
function initializerLiterals(code: string, file: string, reported: ReadonlySet<number>): I18nViolation[] {
    const out: I18nViolation[] = [];
    for (const m of code.matchAll(NAME_INITIALIZER)) {
        const from = skipTypeArguments(code, m.index + m[0].length);
        for (const { text, start } of renderedLiterals(expressionRest(code, from), 'f')) {
            if (!reported.has(from + start)) out.push({ file, line: lineAt(code, m.index), text, where: `${m[1]} initializer` });
        }
    }
    return out;
}

/**
 * `source` with its comments blanked, so an apostrophe in one does not read as
 * the start of a string. Read from the syntax tree, which knows a `//` inside
 * a string or a regular expression is not a comment.
 */
function withoutCodeComments(source: string): string {
    const tree = ts.createSourceFile('component.ts', source, ts.ScriptTarget.Latest, true);
    const chars = source.split('');
    const visit = (node: ts.Node): void => {
        for (const { pos, end } of [
            ...(ts.getLeadingCommentRanges(source, node.pos) ?? []),
            ...(ts.getTrailingCommentRanges(source, node.pos) ?? []),
        ]) {
            chars.splice(pos, end - pos, ...blank(source.slice(pos, end)).split(''));
        }
        node.getChildren(tree).forEach(visit);
    };
    visit(tree);
    return chars.join('');
}

/**
 * Every English default an accessible-name input renders when the consumer
 * sets nothing, in a component `.ts` file. Inline templates are skipped: the
 * template scan already covers them, and the visible text there is not an
 * accessible name of its own.
 */
export function findInputDefaultLiterals(source: string, file: string): I18nViolation[] {
    const code = withoutCodeComments(source).replaceAll(INLINE_TEMPLATE, blank);
    const out: I18nViolation[] = [];
    for (const m of code.matchAll(NAME_INPUT_DEFAULT)) {
        const text = m[2].slice(1, -1);
        if (LETTER.test(text)) out.push({ file, line: lineAt(code, m.index), text, where: `${m[1]} default` });
    }
    // A fallback inside a label's initializer is found by both scans; the
    // fallback names the read it follows, so it is the one reported.
    const fallbackOffsets = new Set<number>();
    for (const m of code.matchAll(NAME_FALLBACK)) {
        const from = m.index + m[0].length;
        const operator = m[0].endsWith('??') || m[0].endsWith('||') ? m[0].slice(-2) : '?';
        for (const { text, start } of renderedLiterals(expressionRest(code, from), `_ ${operator}`)) {
            fallbackOffsets.add(from + start);
            out.push({ file, line: lineAt(code, m.index), text, where: `${m[1] ?? m[2] ?? m[3]} fallback` });
        }
    }
    out.push(...initializerLiterals(code, file, fallbackOffsets));
    return out.sort((a, b) => a.line - b.line);
}

const ENGLISH_HELPER = 'getChartSummary';

/**
 * A member or function a component declares under the helper's name, or reads
 * off `this`, is its own, not a use of the helper.
 */
function isOwnName(node: ts.Identifier): boolean {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.expression.kind === ts.SyntaxKind.ThisKeyword) {
        return parent.name === node;
    }
    const declares =
        ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)
        || ts.isFunctionDeclaration(parent) || ts.isPropertyAssignment(parent);
    return declares && parent.name === node;
}

/** An import renaming the helper, or an export handing it on; a plain import is neither. */
function renamedHelper(node: ts.ImportSpecifier | ts.ExportSpecifier): string | undefined {
    const source = ts.isImportSpecifier(node) ? node.propertyName : (node.propertyName ?? node.name);
    return source?.getText() === ENGLISH_HELPER ? node.getText() : undefined;
}

/**
 * What `node` shows of the English helper: the first argument of a call to it,
 * by name or through a namespace; an import or export that renames it, after
 * which its calls could not be told apart from any other function's; or the
 * helper itself, handed on to be called elsewhere.
 */
function englishHelperUse(node: ts.Node): string | undefined {
    if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) return renamedHelper(node);
    if (!ts.isIdentifier(node) || node.text !== ENGLISH_HELPER) return undefined;
    const parent = node.parent;
    if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || isOwnName(node)) return undefined;
    const reference = ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node;
    const call = reference.parent;
    if (ts.isCallExpression(call) && call.expression === reference) return call.arguments[0]?.getText() ?? '';
    return reference.getText();
}

/**
 * Every use of the English `getChartSummary` helper in a component `.ts`
 * file. A component builds its summary from its own dictionary and
 * `withChartTitle` instead. Read from the syntax tree, so a comment or string
 * naming the helper is not a use of it.
 */
export function findEnglishHelperCalls(source: string, file: string): I18nViolation[] {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const out: I18nViolation[] = [];
    const visit = (node: ts.Node): void => {
        const text = englishHelperUse(node);
        if (text !== undefined) {
            const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            out.push({ file, line, text, where: ENGLISH_HELPER });
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return out;
}

/** Drop the violations the allowlist documents. */
export function withoutAllowed(
    violations: readonly I18nViolation[],
    allowlist: readonly I18nAllowance[] = I18N_ALLOWLIST,
): I18nViolation[] {
    return violations.filter((v) => !allowlist.some((a) => a.file === v.file && a.text === v.text));
}

/**
 * The allowances no literal matches any more, each reported as a violation:
 * left in place it would let that literal come back unnoticed.
 */
export function staleAllowances(
    violations: readonly I18nViolation[],
    allowlist: readonly I18nAllowance[] = I18N_ALLOWLIST,
): I18nViolation[] {
    return allowlist
        .filter((a) => !violations.some((v) => v.file === a.file && v.text === a.text))
        .map((a) => ({ file: a.file, line: 1, text: a.text, where: 'stale allowance' }));
}

/** Whether a repo-relative path is a shipped template source the gate scans. */
export function isScannedTemplate(file: string): boolean {
    if (!file.startsWith('packages/components/ui/')) return false;
    if (file.includes('/__screenshots__/')) return false;
    if (/\.(spec|stories)\.ts$/.test(file)) return false;
    return file.endsWith('.html') || file.endsWith('.ts');
}

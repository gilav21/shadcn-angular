/**
 * The `@Component` classes of an app's `.ts` file, read with the TypeScript the app installs: which
 * text is code, a comment or a string is a parser's job, and every hand-written stand-in could skip
 * a real component.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import type TypeScript from 'typescript';

type Ts = typeof TypeScript;

/** A stretch of a source file, end excluded. */
export interface Range {
    readonly start: number;
    readonly end: number;
}

export interface SourceComponent {
    readonly className: string;
    readonly templateUrl?: string;
    /** The inline template's text, between its quotes. */
    readonly template?: Range;
    /** A `template` or `templateUrl` that is not a literal in this file, so its text cannot be told. */
    readonly opaqueTemplate: boolean;
    /** The decorator's `imports` array: between its brackets, and each entry as written. */
    readonly imports?: Range & { readonly names: readonly string[] };
}

export interface ComponentSource {
    readonly components: readonly SourceComponent[];
    /** Every name an import statement brings in. */
    readonly imported: ReadonlySet<string>;
    /** Just past the last import statement; 0 without one. */
    readonly importsEnd: number;
}

/**
 * The app's own TypeScript, else one the CLI can resolve; null when neither has it.
 * `requireFromCli` is the CLI's own resolution, a parameter so a test can take it away.
 */
export function loadTypeScript(root: string, requireFromCli: NodeJS.Require = createRequire(import.meta.url)): Ts | null {
    for (const load of [createRequire(path.join(root, 'package.json')), requireFromCli]) {
        try {
            return load('typescript') as Ts;
        } catch {
            // Not installed where this one looks.
        }
    }
    return null;
}

/** The text of a string or template literal, inside its quotes. */
function literalRange(ts: Ts, file: TypeScript.SourceFile, node: TypeScript.Expression): Range | undefined {
    const literal = ts.isTaggedTemplateExpression(node) ? node.template : node;
    if (!ts.isStringLiteralLike(literal) && !ts.isTemplateExpression(literal)) return undefined;
    return { start: literal.getStart(file) + 1, end: literal.getEnd() - 1 };
}

/** The `const` strings of the file, for a decorator that names one as its template. */
function constantsOf(ts: Ts, file: TypeScript.SourceFile): Map<string, TypeScript.Expression> {
    const constants = new Map<string, TypeScript.Expression>();
    for (const statement of file.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const { name, initializer } of statement.declarationList.declarations) {
            if (ts.isIdentifier(name) && initializer) constants.set(name.text, initializer);
        }
    }
    return constants;
}

/** The object passed to `@Component(…)` on `node`, if that is what decorates it. */
function componentMetadata(ts: Ts, node: TypeScript.ClassLikeDeclaration): TypeScript.ObjectLiteralExpression | undefined {
    for (const { expression } of ts.getDecorators(node) ?? []) {
        if (!ts.isCallExpression(expression)) continue;
        const callee = expression.expression;
        const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
        const [metadata] = expression.arguments;
        if (ts.isIdentifier(name) && name.text === 'Component' && metadata && ts.isObjectLiteralExpression(metadata)) {
            return metadata;
        }
    }
    return undefined;
}

function readComponent(
    ts: Ts, file: TypeScript.SourceFile, node: TypeScript.ClassLikeDeclaration,
    constants: ReadonlyMap<string, TypeScript.Expression>,
): SourceComponent | null {
    const metadata = componentMetadata(ts, node);
    if (!metadata) return null;
    const values = new Map<string, TypeScript.Expression>();
    for (const property of metadata.properties) {
        if (ts.isPropertyAssignment(property)) values.set(property.name.getText(file), property.initializer);
        else if (ts.isShorthandPropertyAssignment(property)) values.set(property.name.text, property.name);
    }

    const url = values.get('templateUrl');
    const written = values.get('template');
    const named = written && ts.isIdentifier(written) ? constants.get(written.text) : written;
    const template = named ? literalRange(ts, file, named) : undefined;
    const imports = values.get('imports');
    const templateUrl = url && ts.isStringLiteralLike(url) ? url.text : undefined;
    return {
        className: node.name?.text ?? '',
        templateUrl,
        template,
        opaqueTemplate: (written !== undefined && template === undefined) || (url !== undefined && templateUrl === undefined),
        imports: imports && ts.isArrayLiteralExpression(imports)
            ? {
                start: imports.getStart(file) + 1,
                end: imports.getEnd() - 1,
                names: imports.elements.map((element) => element.getText(file)),
            }
            : undefined,
    };
}

/** The names an import statement binds. */
function boundNames(ts: Ts, { importClause }: TypeScript.ImportDeclaration): string[] {
    if (!importClause) return [];
    const names = importClause.name ? [importClause.name.text] : [];
    const bindings = importClause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map((element) => element.name.text));
    return names;
}

export function readComponentSource(ts: Ts, fileName: string, source: string): ComponentSource {
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
    const constants = constantsOf(ts, file);
    const components: SourceComponent[] = [];
    const visit = (node: TypeScript.Node): void => {
        if (ts.isClassLike(node)) {
            const component = readComponent(ts, file, node, constants);
            if (component) components.push(component);
        }
        ts.forEachChild(node, visit);
    };
    visit(file);

    const imports = file.statements.filter((statement) => ts.isImportDeclaration(statement));
    return {
        components,
        imported: new Set(imports.flatMap((statement) => boundNames(ts, statement))),
        importsEnd: imports.at(-1)?.getEnd() ?? 0,
    };
}

/** Every string and template literal of a script, quotes included. */
function literalRanges(ts: Ts, fileName: string, source: string): Range[] {
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
    const ranges: Range[] = [];
    const visit = (node: TypeScript.Node): void => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
            ranges.push({ start: node.getStart(file), end: node.getEnd() });
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return ranges;
}

/**
 * Where a `<!-- … -->` in `file` can be a comment of its markup: anywhere in a markup file
 * (undefined), and in a script only inside one literal. A script read without TypeScript has no
 * such place, so nothing in it is skipped.
 */
export function commentScope(root: string, file: string, source: string): readonly Range[] | undefined {
    if (!file.endsWith('.ts')) return undefined;
    const ts = loadTypeScript(root);
    return ts ? literalRanges(ts, file, source) : [];
}

/** Whether `source` has no syntax error: the last check before a rewritten file is saved. */
export function parses(ts: Ts, fileName: string, source: string): boolean {
    const { diagnostics } = ts.transpileModule(source, {
        fileName, reportDiagnostics: true, compilerOptions: { experimentalDecorators: true },
    });
    return (diagnostics?.length ?? 0) === 0;
}

/** What `apply` needs written into one component's file. */
export interface Wiring {
    readonly symbol: string;
    readonly module: string;
    /** The new text of the component's inline template; absent when the template is its own file. */
    readonly template?: string;
}

/**
 * `source` with `component`'s inline template replaced, the directive in ITS `imports` array and the
 * import statement present. Null when the component has no `imports` array to add to.
 */
export function wireComponent(
    source: string, parsed: ComponentSource, component: SourceComponent, { symbol, module, template }: Wiring,
): string | null {
    const { imports } = component;
    if (!imports) return null;

    const splices: (Range & { readonly text: string })[] = [];
    if (template !== undefined && component.template) splices.push({ ...component.template, text: template });
    if (!imports.names.includes(symbol)) {
        const text = imports.names.length > 0 ? `${symbol}, ` : symbol;
        splices.push({ start: imports.start, end: imports.start, text });
    }
    if (!parsed.imported.has(symbol)) {
        const statement = `import { ${symbol} } from '${module}';`;
        const at = parsed.importsEnd;
        splices.push({ start: at, end: at, text: at === 0 ? `${statement}\n` : `\n${statement}` });
    }

    // Back to front, so each splice's offsets still hold.
    let out = source;
    splices.sort((a, b) => b.start - a.start);
    for (const { start, end, text } of splices) {
        out = out.slice(0, start) + text + out.slice(end);
    }
    return out;
}

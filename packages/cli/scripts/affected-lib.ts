/**
 * Which component specs and stories a diff can reach, for the pre-push gate.
 *
 * Walks imports the way `sync-registry` does, then follows them backwards from
 * the changed files. Anything the imports cannot answer for selects `'all'`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseDecoratorUrls, resolveAsset, resolveImport } from './sync-registry-lib';

export type Selection = readonly string[] | 'all';

export interface Affected {
    readonly tests: Selection;
    readonly stories: Selection;
}

/** The trees whose files the browser suite and Storybook load. */
const ROOTS = ['packages', 'demo/src'];
const SKIPPED_DIRS = /^(node_modules|dist|cli|\..*|.*-package)$/;

/** `from '…'`, `import('…')` and `import '…'`. An extra match in a comment only widens the selection. */
const SPECIFIER_REGEX = /(?:\bfrom|\bimport(?:\s*\()?)\s*['"]([^'"\n]+)['"]/g;
const CONSUMER_ALIAS = /^@\/(?:components\/)?/;

/** Config and setup every browser test loads. */
const EVERY_TEST = /^(vitest(\.portable)?\.config\.ts|tsconfig[^/]*\.json|package(-lock)?\.json|packages\/test-setup[^/]*\.ts)$/;
/** What can change what axe sees without any story importing it. */
const EVERY_STORY = /(^\.storybook\/|\.css$|^tsconfig[^/]*\.json$|^package(-lock)?\.json$)/;

/** Never loaded by the browser: notes, and the data files only the CLI reads. */
const INERT = /(\.md|^packages\/components\/[^/]+\.json)$/;
const WALKED = /^(packages\/(?!cli\/)|demo\/src\/)/;

function sourceFiles(root: string, dir: string): string[] {
    if (!existsSync(path.join(root, dir))) return [];
    return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
        const file = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIPPED_DIRS.test(entry.name) ? [] : sourceFiles(root, file);
        return file.endsWith('.ts') ? [file] : [];
    });
}

/** What `file` loads, as repo-relative paths. */
function dependenciesOf(file: string, content: string, root: string): string[] {
    const imports = [...content.matchAll(SPECIFIER_REGEX)].map(match => {
        const specifier = match[1].split('?')[0];
        if (CONSUMER_ALIAS.test(specifier)) {
            const target = specifier.replace(CONSUMER_ALIAS, 'packages/components/');
            const relative = path.posix.relative(path.posix.dirname(file), target);
            return resolveImport(`./${relative}`, file, root);
        }
        return specifier.startsWith('.') ? resolveImport(specifier, file, root) : null;
    });
    const assets = parseDecoratorUrls(content).map(url => resolveAsset(url, file, root));
    return [...imports, ...assets].filter(dependency => dependency !== null);
}

/** Who loads each file, and the specs that glob the tree instead of naming files. */
function reverseGraph(root: string): { importers: Map<string, string[]>; globbing: string[] } {
    const importers = new Map<string, string[]>();
    const globbing: string[] = [];
    // Grows as imports lead outside the roots (recipes, CLI templates, scripts).
    const files = new Set(ROOTS.flatMap(dir => sourceFiles(root, dir)));
    for (const file of files) {
        const content = readFileSync(path.join(root, file), 'utf8');
        if (file.endsWith('.spec.ts') && content.includes('import.meta.glob')) globbing.push(file);
        for (const dependency of dependenciesOf(file, content, root)) {
            if (dependency.endsWith('.ts')) files.add(dependency);
            const known = importers.get(dependency);
            if (known) known.push(file);
            else importers.set(dependency, [file]);
        }
    }
    return { importers, globbing };
}

function closure(changed: readonly string[], importers: ReadonlyMap<string, string[]>): Set<string> {
    const reached = new Set(changed);
    const pending = [...changed];
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
        for (const importer of importers.get(file) ?? []) {
            if (reached.has(importer)) continue;
            reached.add(importer);
            pending.push(importer);
        }
    }
    return reached;
}

/**
 * The specs and stories that `changed` (repo-relative, forward slashes) can
 * reach. `'all'` when a file is config, deleted, or loaded by something other
 * than an import.
 */
export function selectAffected(changed: readonly string[], root: string): Affected {
    const { importers, globbing } = reverseGraph(root);
    // Anything imported counts, wherever it lives; the rest only inside the browser's trees.
    const walked = changed.filter(file => importers.has(file) || (WALKED.test(file) && !INERT.test(file)));
    const untraceable = walked.some(file => !existsSync(path.join(root, file)) || (!file.endsWith('.ts') && !importers.has(file)));
    const reached = closure(walked, importers);
    if (walked.length > 0) for (const spec of globbing) reached.add(spec);
    const ending = (suffix: string): string[] =>
        [...reached].filter(file => file.endsWith(suffix) && existsSync(path.join(root, file))).sort((a, b) => a.localeCompare(b));

    return {
        // Vitest skips benchmarks, and fails a run whose filters match nothing else.
        tests: untraceable || [...changed, ...reached].some(file => EVERY_TEST.test(file)) ? 'all' : ending('.spec.ts').filter(file => !file.endsWith('.workload.spec.ts')),
        stories: untraceable || changed.some(file => EVERY_STORY.test(file)) ? 'all' : ending('.stories.ts'),
    };
}

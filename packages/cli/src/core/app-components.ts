/**
 * The consumer's own components, as `update` and `doctor` read them for breaking
 * changes. Nothing here parses TypeScript, so every choice leans towards reading
 * one file too many: a missed file is reported as "no usages found".
 */
import path from 'node:path';
import fs from 'fs-extra';
import { collectAppFiles } from './apply-core.js';

/** A `@Component(` that starts a line. A code sample can match too. */
const DECORATOR = /^[ \t]*@(?:[\w$]+\.)?Component\s*\(/m;
const TEMPLATE_URL = /\btemplateUrl\s*:\s*['"`]([^'"`]+)['"`]/g;
const INLINE_TEMPLATE = /\btemplate\s*:\s*[`'"]/;

export interface AppComponent {
    readonly tsPath: string;
    /** Whether the `.ts` file holds a template itself. */
    readonly inline: boolean;
    /** The template files it names, without those listed for another file. */
    readonly templatePaths: readonly string[];
    /** Whether `--fix` may write the `.ts` file; otherwise its changes are only listed. */
    readonly writable: boolean;
    /** Whether it names no template file. Beside one, a `template:` may as well be a sample. */
    readonly bodyIsTemplate: boolean;
}

const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/**
 * Whether the decorator at `at` is certainly code: a sample needs a backtick or a
 * block comment opened before it.
 */
function isCode(source: string, at: number): boolean {
    const before = source.slice(0, at);
    return !before.includes('`') && before.lastIndexOf('/*') <= before.lastIndexOf('*/');
}

/**
 * Every app `.ts` file that declares a component, whatever it is named (Angular 20
 * writes `app.ts`), with each template it holds or names. A name that leads to no
 * file, as in a comment or a generator, is left out.
 */
export async function collectAppComponents(root: string, managed: string[]): Promise<AppComponent[]> {
    const listed = new Set<string>();
    const components: AppComponent[] = [];
    for (const tsPath of await collectAppFiles(root, managed, '.ts')) {
        // An editor's lock is a dead link whose name ends in `.ts`.
        if (!isFile(tsPath)) continue;
        const source = await fs.readFile(tsPath, 'utf-8');
        const suffixed = tsPath.endsWith('.component.ts');
        const decorator = DECORATOR.exec(source);
        if (!suffixed && !decorator) continue;
        const named = [...source.matchAll(TEMPLATE_URL)]
            .map(([, url]) => path.resolve(path.dirname(tsPath), url))
            .filter(isFile);
        const inline = INLINE_TEMPLATE.test(source);
        if (!inline && named.length === 0) continue;
        const templatePaths = [...new Set(named)].filter((file) => !listed.has(file));
        for (const file of templatePaths) listed.add(file);
        const writable = suffixed || (decorator !== null && isCode(source, decorator.index));
        components.push({ tsPath, inline, templatePaths, writable, bodyIsTemplate: named.length === 0 });
    }
    return components;
}

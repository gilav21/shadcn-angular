/**
 * The consumer's own components, as `update` and `doctor` read them for breaking
 * changes. Nothing here parses TypeScript, so every choice leans towards reading
 * one file too many: a missed file is reported as "no usages found".
 */
import path from 'node:path';
import fs from 'fs-extra';
import { walkAppFiles } from './app-files.js';

/** A `@Component(` that starts a line. A code sample can match too. */
const DECORATOR = /^[ \t]*@(?:[\w$]+\.)?Component\s*\(/m;
const TEMPLATE_URL = /\btemplateUrl\s*:\s*['"`]([^'"`\r\n]+)['"`]/g;
// A comment (`/* html */`) or a tag (`html`) may stand before the quote.
const INLINE_TEMPLATE = /\btemplate\s*:\s*(?:\/\*[^*]*\*\/\s*)?(?:html\s*)?[`'"]/;

export interface AppComponent {
    readonly tsPath: string;
    /** Whether the `.ts` file holds a template itself. */
    readonly inline: boolean;
    /** The template files it names, without those listed for another file. */
    readonly templatePaths: readonly string[];
    /**
     * Whether `--fix` may write the `.ts` file, which it does for a `*.component.ts`
     * only. In any other file the decorator may be part of a code sample.
     */
    readonly writable: boolean;
    /** Whether it names no template file. Beside one, a `template:` may as well be a sample. */
    readonly bodyIsTemplate: boolean;
}

/** False for anything that cannot be read, whatever the path holds: it may be any text in a file. */
function isFile(file: string): boolean {
    try {
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

/** Told of a file that is there but cannot be read, so it is not passed over in silence. */
export type OnUnreadable = (file: string) => void;

const warnUnreadable: OnUnreadable = (file) => console.warn(`  Not checked, could not be read: ${file}`);

/** The file's text, or null for one that cannot be read. */
export async function readSource(file: string, onUnreadable: OnUnreadable = warnUnreadable): Promise<string | null> {
    // An editor's lock is a dead link whose name ends in `.ts`: there is nothing to name.
    if (!isFile(file)) return null;
    try {
        return await fs.readFile(file, 'utf-8');
    } catch {
        onUnreadable(file);
        return null;
    }
}

/** The app's own `.ts` files: the library's managed directories are not the app's. */
export function collectAppScripts(root: string, managed: string[]): Promise<string[]> {
    return walkAppFiles(root, (name) => name.endsWith('.ts'), (dir) => managed.includes(dir));
}

/**
 * Every app `.ts` file that declares a component, whatever it is named (Angular 20
 * writes `app.ts`), with each template it holds or names. A name that leads to no
 * file, as in a comment or a generator, is left out.
 */
export async function collectAppComponents(
    root: string, managed: string[], onUnreadable: OnUnreadable = warnUnreadable,
): Promise<AppComponent[]> {
    const listed = new Set<string>();
    const components: AppComponent[] = [];
    // The library's own templates are not the app's, whoever names them.
    const isManaged = (file: string): boolean => managed.some((dir) => file.startsWith(dir + path.sep));
    for (const tsPath of await collectAppScripts(root, managed)) {
        const source = await readSource(tsPath, onUnreadable);
        if (source === null) continue;
        const suffixed = tsPath.endsWith('.component.ts');
        if (!suffixed && !DECORATOR.test(source)) continue;
        const named = [...source.matchAll(TEMPLATE_URL)]
            .map(([, url]) => path.resolve(path.dirname(tsPath), url))
            .filter(isFile);
        const inline = INLINE_TEMPLATE.test(source);
        if (!inline && named.length === 0) continue;
        const templatePaths = [...new Set(named)].filter((file) => !listed.has(file) && !isManaged(file));
        for (const file of templatePaths) listed.add(file);
        components.push({ tsPath, inline, templatePaths, writable: suffixed, bodyIsTemplate: named.length === 0 });
    }
    return components;
}

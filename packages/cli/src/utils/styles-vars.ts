import fs from 'fs-extra';
import path from 'node:path';

import { hasBlock, readPageVar, setVarsInBlock, syntaxOf, withoutComments, type Syntax } from './css-block.js';

/** A stylesheet's source with the syntax its file is written in, which decides what a `//` is. */
export interface Sheet {
    readonly css: string;
    readonly syntax: Syntax;
}

async function readIfPresent(file: string): Promise<string | null> {
    return await fs.pathExists(file) ? fs.readFile(file, 'utf-8') : null;
}

/** A `:root` of your own variables is not the token block; the palette is what marks that one. */
function holdsPalette({ css, syntax }: Sheet): boolean {
    return ['--background', '--primary'].every(name => readPageVar(css, ':root', name, syntax) !== null);
}

/** A stylesheet that imports the generated `tailwind.css` takes its tokens from there, whatever it sets itself. */
function importsGeneratedFile({ css, syntax }: Sheet): boolean {
    return /@import\s+(?:url\(\s*["']?|["'])(?:\.\/)?_?tailwind(?:\.s?css)?(?=["')\s;])/.test(withoutComments(css, syntax));
}

/**
 * Resolve the CSS file that actually holds the design-token blocks.
 *
 * `init` writes the `:root` / `.dark` token blocks into a `tailwind.css`
 * generated next to the user's configured global styles file, and only adds
 * an `@import "./tailwind.css"` line to the configured file. Commands that
 * read or write tokens therefore can't target `config.tailwind.css` blindly:
 * a sibling `tailwind.css` with a `:root` rule is the token file, unless the
 * configured file holds the palette itself and does not import that sibling.
 *
 * @param configuredCssPath - Absolute path of the configured global styles file.
 * @returns The absolute path of the file containing the token blocks.
 */
export async function resolveTokenCssPath(configuredCssPath: string): Promise<string> {
    const sibling = path.join(path.dirname(configuredCssPath), 'tailwind.css');
    const generated = sibling === configuredCssPath ? null : await readIfPresent(sibling);
    const siblingHoldsTokens = generated !== null && hasBlock(generated, ':root', syntaxOf(sibling));

    const own = await readIfPresent(configuredCssPath);
    const ownSheet = own === null ? null : { css: own, syntax: syntaxOf(configuredCssPath) };
    const ownIsTokenFile = ownSheet !== null && holdsPalette(ownSheet)
        && !(siblingHoldsTokens && importsGeneratedFile(ownSheet));
    return siblingHoldsTokens && !ownIsTokenFile ? sibling : configuredCssPath;
}

/**
 * Read a CSS custom property value from a named rule in a stylesheet.
 * Commented-out declarations are ignored. Returns the value, or null when the
 * rule or the var is not found.
 *
 * @param sheet    - The stylesheet.
 * @param selector - CSS selector for the rule (e.g. ":root", ".dark").
 * @param varName  - CSS custom property name (e.g. "--density").
 */
export function readBlockVar({ css, syntax }: Sheet, selector: string, varName: string): string | null {
    return readPageVar(css, selector, varName, syntax);
}

/**
 * Read a CSS custom property value from the :root rule of a stylesheet.
 * Commented-out declarations are ignored. Returns null when not set.
 */
export function readRootVar(sheet: Sheet, varName: string): string | null {
    return readBlockVar(sheet, ':root', varName);
}

/**
 * The `:root` value the app ends up with: your own stylesheet imports the token
 * file first, so what it sets itself wins.
 *
 * @param own   - The configured global styles file.
 * @param token - The token file.
 */
export function readEffectiveVar(own: Sheet, token: Sheet, varName: string): string | null {
    return readRootVar(own, varName) ?? readRootVar(token, varName);
}

/**
 * Set a CSS custom property in the :root rule of a CSS file.
 * Updates the live declaration, else uncomments a commented-out one, else
 * appends it to the rule.
 *
 * @param cssPath - Absolute path to the CSS file.
 * @param varName - CSS custom property name (e.g. "--density").
 * @param value   - New value (e.g. "1.25").
 */
export async function setRootVar(cssPath: string, varName: string, value: string): Promise<void> {
    const content = await readIfPresent(cssPath);
    if (content === null) {
        throw new Error(`CSS file not found: ${cssPath}`);
    }
    const updated = setVarsInBlock(content, ':root', { [varName]: value }, syntaxOf(cssPath));
    if (updated === null) {
        throw new Error(`Could not find :root { } block in ${cssPath}`);
    }
    await fs.writeFile(cssPath, updated, 'utf-8');
}

/**
 * A note to append to a command's result when the configured stylesheet sets any of
 * `names` itself: it imports the token file first, so its own value wins over it.
 */
export async function overrideNote(
    configuredCssPath: string,
    tokenCssPath: string,
    names: readonly string[],
): Promise<string> {
    if (configuredCssPath === tokenCssPath) return '';
    const own = await readIfPresent(configuredCssPath);
    if (own === null) return '';
    const sheet = { css: own, syntax: syntaxOf(configuredCssPath) };
    const shadowing = names.filter(name => [':root', '.dark'].some(selector => readBlockVar(sheet, selector, name) !== null));
    if (shadowing.length === 0) return '';
    return `\nNote: ${path.basename(configuredCssPath)} also sets ${shadowing.join(', ')}, which can override this.`;
}

/**
 * Set `:root` variables in the project's token file.
 *
 * @returns The {@link overrideNote} for them, empty when nothing overrides the values.
 */
export async function setTokenVars(configuredCssPath: string, vars: Record<string, string>): Promise<string> {
    const cssPath = await resolveTokenCssPath(configuredCssPath);
    for (const [name, value] of Object.entries(vars)) {
        await setRootVar(cssPath, name, value);
    }
    return overrideNote(configuredCssPath, cssPath, Object.keys(vars));
}

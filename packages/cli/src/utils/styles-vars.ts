import fs from 'fs-extra';
import path from 'node:path';

import { hasBlock, readVarInAnyBlock, readVarInBlock, setVarsInBlock } from './css-block.js';

async function readIfPresent(file: string): Promise<string | null> {
    return await fs.pathExists(file) ? fs.readFile(file, 'utf-8') : null;
}

/** A `:root` of your own variables is not the token block; the palette is what marks that one. */
function holdsPalette(css: string): boolean {
    return ['--background', '--primary'].every(name => readVarInBlock(css, ':root', name) !== null);
}

/**
 * Resolve the CSS file that actually holds the design-token blocks.
 *
 * `init` writes the `:root` / `.dark` token blocks into a `tailwind.css`
 * generated next to the user's configured global styles file, and only adds
 * an `@import "./tailwind.css"` line to the configured file. Commands that
 * read or write tokens therefore can't target `config.tailwind.css` blindly:
 * unless the configured file holds the palette itself, a sibling `tailwind.css`
 * with a `:root` block is the token file.
 *
 * @param configuredCssPath - Absolute path of the configured global styles file.
 * @returns The absolute path of the file containing the token blocks.
 */
export async function resolveTokenCssPath(configuredCssPath: string): Promise<string> {
    const own = await readIfPresent(configuredCssPath);
    if (own !== null && holdsPalette(own)) return configuredCssPath;

    const sibling = path.join(path.dirname(configuredCssPath), 'tailwind.css');
    if (sibling === configuredCssPath) return configuredCssPath;
    const generated = await readIfPresent(sibling);
    return generated !== null && hasBlock(generated, ':root') ? sibling : configuredCssPath;
}

/**
 * Read a CSS custom property value from a named block in a CSS string.
 * Commented-out declarations are ignored. Returns the value, or null when the
 * block or the var is not found.
 *
 * @param css      - Full CSS source string.
 * @param selector - CSS selector for the block (e.g. ":root", ".dark").
 * @param varName  - CSS custom property name (e.g. "--density").
 */
export function readBlockVar(css: string, selector: string, varName: string): string | null {
    return readVarInBlock(css, selector, varName);
}

/**
 * Read a CSS custom property value from the :root block of a CSS string.
 * Commented-out declarations are ignored. Returns null when not set.
 */
export function readRootVar(css: string, varName: string): string | null {
    return readVarInBlock(css, ':root', varName);
}

/**
 * The `:root` value the app ends up with: your own stylesheet imports the token
 * file first, so what it sets itself wins.
 *
 * @param ownCss   - Source of the configured global styles file.
 * @param tokenCss - Source of the token file.
 */
export function readEffectiveVar(ownCss: string, tokenCss: string, varName: string): string | null {
    return readVarInAnyBlock(ownCss, ':root', varName) ?? readRootVar(tokenCss, varName);
}

/**
 * Set a CSS custom property in the :root block of a CSS file.
 * Updates the live declaration, else uncomments a commented-out one, else
 * appends it to the block.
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
    const updated = setVarsInBlock(content, ':root', { [varName]: value });
    if (updated === null) {
        throw new Error(`Could not find :root { } block in ${cssPath}`);
    }
    await fs.writeFile(cssPath, updated, 'utf-8');
}

/**
 * A note to append to a command's result when the configured stylesheet sets any of
 * `names` itself: it imports the token file first, so its own value still wins.
 */
export async function overrideNote(
    configuredCssPath: string,
    tokenCssPath: string,
    names: readonly string[],
): Promise<string> {
    if (configuredCssPath === tokenCssPath) return '';
    const own = await readIfPresent(configuredCssPath);
    if (own === null) return '';
    const shadowing = names.filter(name => [':root', '.dark'].some(selector => readVarInAnyBlock(own, selector, name) !== null));
    if (shadowing.length === 0) return '';
    return `\nNote: ${path.basename(configuredCssPath)} also sets ${shadowing.join(', ')}, which still overrides this.`;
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

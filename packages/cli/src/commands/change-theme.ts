import chalk from 'chalk';
import ora from 'ora';
import fs from 'fs-extra';
import path from 'node:path';
import { getConfig } from '../utils/config.js';
import { resolveProjectPath, aliasToProjectPath } from '../utils/paths.js';
import { resolveTokenCssPath, overrideNote } from '../utils/styles-vars.js';
import { setVarsInBlock, syntaxOf } from '../utils/css-block.js';
import { baseColors, themeColors, type ThemeColor, type BaseColor } from '../templates/styles.js';
import { buildBrandTriplet, isValidHex } from '../utils/color.js';

export const VALID_THEMES: [ThemeColor, ...ThemeColor[]] = [
    'zinc', 'slate', 'stone', 'gray', 'neutral',
    'red', 'rose', 'orange', 'green', 'blue', 'yellow', 'violet', 'amber',
];

function validateThemeArgs(themeName: string | null, opts: { from?: string }): void {
    if (themeName && opts.from) {
        throw new Error('Pass either a theme name or --from <hex>, not both.');
    }
    if (!themeName && !opts.from) {
        throw new Error(
            `Missing theme. Pass a preset name (${VALID_THEMES.join(', ')}) or --from "#hex".`,
        );
    }
    if (themeName && !VALID_THEMES.includes(themeName as ThemeColor)) {
        throw new Error(
            `Unknown theme "${themeName}". Valid themes: ${VALID_THEMES.join(', ')}`,
        );
    }
    if (opts.from && !isValidHex(opts.from)) {
        throw new Error(`Invalid hex color "${opts.from}" — expected #rgb or #rrggbb.`);
    }
}

function buildThemeVars(
    theme: ThemeColor | null,
    fromHex: string | undefined,
): { lightVars: Record<string, string>; darkVars: Record<string, string>; triplet: ReturnType<typeof buildBrandTriplet> } {
    // Only a base theme carries base colors: anything else leaves the ones you have alone.
    const base = theme !== null && theme in baseColors ? baseColors[theme as BaseColor] : undefined;
    const triplet = theme ? themeColors[theme] : buildBrandTriplet(fromHex as string);
    return {
        lightVars: { ...base?.light, ...triplet.light },
        darkVars: { ...base?.dark, ...triplet.dark },
        triplet,
    };
}

/**
 * Core change-theme logic — no chalk/ora.
 *
 * Strategy: replace ONLY the color CSS custom properties in :root and .dark.
 * Does NOT touch --radius, --density, --motion, --chart-*, --sidebar-*.
 *
 * For themes with a baseColors entry (neutral, slate, stone, gray, zinc):
 *   - replaces both base colors + theme triplet
 * For accent-only themes (red, rose, orange, green, blue, yellow, violet, amber)
 * and for `opts.from` (a brand hex color, from which the triplet is generated):
 *   - replaces only the theme triplet (--primary, --primary-foreground, --ring)
 */
export async function changeThemeCore(
    themeName: string | null,
    cwd: string,
    opts: { from?: string } = {},
): Promise<string> {
    validateThemeArgs(themeName, opts);

    const config = await getConfig(cwd);
    if (!config) {
        throw new Error('Project not initialized — run shadcn-angular init first.');
    }

    const configuredPath = resolveProjectPath(cwd, aliasToProjectPath(config.tailwind.css));
    const cssPath = await resolveTokenCssPath(configuredPath);
    if (!await fs.pathExists(cssPath)) {
        throw new Error(`CSS file not found: ${cssPath}`);
    }

    const theme = themeName as ThemeColor | null;
    const { lightVars, darkVars, triplet } = buildThemeVars(theme, opts.from);

    const syntax = syntaxOf(cssPath);
    const light = setVarsInBlock(await fs.readFile(cssPath, 'utf-8'), ':root', lightVars, syntax);
    if (light === null) {
        throw new Error(`Could not find :root { } block in ${cssPath}`);
    }
    const dark = setVarsInBlock(light, '.dark', darkVars, syntax);
    await fs.writeFile(cssPath, dark ?? light, 'utf-8');

    const darkNote = dark === null
        ? `\nNote: no .dark block in ${path.basename(cssPath)}, so dark colors are unchanged.`
        : '';
    const notes = darkNote + await overrideNote(configuredPath, cssPath, Object.keys(lightVars));
    const done = theme
        ? `Changed theme to "${theme}"`
        : `Changed theme to brand color ${opts.from} (${triplet.light['--primary']})`;
    return done + notes;
}

interface ChangeThemeOptions {
    readonly from?: string;
}

export async function changeTheme(
    name: string | undefined,
    options: ChangeThemeOptions = {},
    cwd = process.cwd(),
): Promise<void> {
    const label = name ?? options.from ?? '';
    const spinner = ora(`Applying theme "${label}"…`).start();
    try {
        const message = await changeThemeCore(name ?? null, cwd, { from: options.from });
        spinner.succeed(chalk.green(message));
    } catch (error) {
        spinner.fail(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
    }
}

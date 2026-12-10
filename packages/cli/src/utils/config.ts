import fs from 'fs-extra';
import path from 'node:path';
import { DEFAULT_PREFIX, isValidPrefix } from './prefix.js';

export interface Config {
    style: 'default';
    registry?: string;
    /**
     * Component selector prefix used when components are copied into the
     * user's project. Defaults to `'ui'` (matches the source library).
     * Set this to e.g. `'acme'` to make `<ui-button>` render as
     * `<acme-button>` in the copied source.
     */
    prefix?: string;
    tailwind: {
        css: string;
        baseColor: 'neutral' | 'slate' | 'stone' | 'gray' | 'zinc';
        theme?: 'zinc' | 'slate' | 'stone' | 'gray' | 'neutral' | 'red' | 'rose' | 'orange' | 'green' | 'blue' | 'yellow' | 'violet' | 'amber';
        cssVariables: boolean;
    };
    aliases: {
        components: string;
        utils: string;
        ui: string;
        /** Destination for installed blocks. Defaults to `@/blocks`. */
        blocks?: string;
    };
    /**
     * Update-command defaults. `overwrite: true` makes `update`/`apply` take the
     * upstream version whole-file (no 3-way merge) unless a CLI flag overrides it.
     */
    update?: {
        overwrite?: boolean;
    };
    /**
     * Test-shipping defaults for `add`/`update`. `include: true` makes every
     * install also copy the component's portable spec files; `runner` selects
     * the consumer test runner the specs are transformed for (`'jest'` rewrites
     * the vitest import to the installed vitest-compat shim).
     */
    tests?: {
        include?: boolean;
        runner?: TestRunner;
    };
}

/** Consumer test runners the shipped specs support. */
export type TestRunner = 'vitest' | 'jest';

export const TEST_RUNNERS: readonly TestRunner[] = ['vitest', 'jest'];

export function isTestRunner(value: unknown): value is TestRunner {
    return TEST_RUNNERS.includes(value as TestRunner);
}

/** Returns the configured prefix or the default when none is set. */
export function getPrefix(config: Pick<Config, 'prefix'>): string {
    return config.prefix ?? DEFAULT_PREFIX;
}

/** Returns the configured blocks alias or the default when none is set. */
export function getBlocksAlias(config: Pick<Config, 'aliases'>): string {
    return config.aliases.blocks ?? '@/blocks';
}

export function getDefaultConfig(): Config {
    return {
        style: 'default',
        tailwind: {
            css: 'src/styles.scss',
            baseColor: 'neutral',
            theme: 'zinc',
            cssVariables: true,
        },
        aliases: {
            components: '@/components',
            utils: '@/components/lib',
            ui: '@/components/ui',
            blocks: '@/blocks',
        },
    };
}

function tailwindProblem(obj: Record<string, unknown>): string | null {
    if (!obj['tailwind'] || typeof obj['tailwind'] !== 'object') return 'tailwind must be an object with css and baseColor';
    const tw = obj['tailwind'] as Record<string, unknown>;
    if (typeof tw['css'] !== 'string') return 'tailwind.css must be a string';
    return typeof tw['baseColor'] === 'string' ? null : 'tailwind.baseColor must be a string';
}

function aliasesProblem(obj: Record<string, unknown>): string | null {
    if (!obj['aliases'] || typeof obj['aliases'] !== 'object') return 'aliases must be an object';
    const aliases = obj['aliases'] as Record<string, unknown>;
    for (const key of ['components', 'utils', 'ui']) {
        if (typeof aliases[key] !== 'string') return `aliases.${key} must be a string`;
    }
    if ('blocks' in aliases && aliases['blocks'] !== undefined && typeof aliases['blocks'] !== 'string') return 'aliases.blocks must be a string';
    return null;
}

function updateProblem(obj: Record<string, unknown>): string | null {
    if (!('update' in obj) || obj['update'] === undefined) return null;
    if (typeof obj['update'] !== 'object' || obj['update'] === null) return 'update must be an object';
    const upd = obj['update'] as Record<string, unknown>;
    const ok = !('overwrite' in upd) || upd['overwrite'] === undefined || typeof upd['overwrite'] === 'boolean';
    return ok ? null : 'update.overwrite must be true or false';
}

function testsProblem(obj: Record<string, unknown>): string | null {
    if (!('tests' in obj) || obj['tests'] === undefined) return null;
    if (typeof obj['tests'] !== 'object' || obj['tests'] === null) return 'tests must be an object';
    const tests = obj['tests'] as Record<string, unknown>;
    if ('include' in tests && tests['include'] !== undefined && typeof tests['include'] !== 'boolean') return 'tests.include must be true or false';
    const ok = !('runner' in tests) || tests['runner'] === undefined || isTestRunner(tests['runner']);
    return ok ? null : `tests.runner must be one of ${TEST_RUNNERS.join(', ')}`;
}

/** The first thing wrong with a parsed components.json, named by key, or `null` when it is valid. */
function configProblem(data: unknown): string | null {
    if (!data || typeof data !== 'object') return 'it must be a JSON object';
    const obj = data as Record<string, unknown>;
    const prefixOk = !('prefix' in obj) || obj['prefix'] === undefined || isValidPrefix(obj['prefix']);
    return tailwindProblem(obj) ?? aliasesProblem(obj)
        ?? (prefixOk ? null : 'prefix is not a valid selector prefix (lowercase letters, digits and dashes, starting with a letter)')
        ?? updateProblem(obj) ?? testsProblem(obj);
}

/**
 * The project's config, or `null` when there is no `components.json` (the project was never
 * initialized). A file that exists but cannot be used throws with the reason, so it is never
 * mistaken for "not initialized" (whose advice, running init, would overwrite it).
 */
export async function getConfig(cwd: string): Promise<Config | null> {
    const configPath = path.join(cwd, 'components.json');

    if (!await fs.pathExists(configPath)) {
        return null;
    }

    let data: unknown;
    try {
        data = await fs.readJson(configPath);
    } catch (error) {
        throw new Error(`components.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const problem = configProblem(data);
    if (problem !== null) throw new Error(`components.json is invalid: ${problem}.`);
    return data as Config;
}

/**
 * The `registry` a project pins in components.json, or `undefined` when there
 * is none. Reads quietly: no validation and no printing, because the caller is
 * a hook that runs before the command and the command reports an invalid file
 * itself (via {@link getConfig}) — doing both would print the error twice.
 */
export async function readConfiguredRegistry(cwd: string): Promise<string | undefined> {
    try {
        const data: unknown = await fs.readJson(path.join(cwd, 'components.json'));
        const registry = (data as { registry?: unknown } | null)?.registry;
        return typeof registry === 'string' && registry !== '' ? registry : undefined;
    } catch {
        return undefined;
    }
}

export async function writeConfig(cwd: string, config: Config): Promise<void> {
    const configPath = path.join(cwd, 'components.json');
    await fs.writeJson(configPath, config, { spaces: 2 });
}

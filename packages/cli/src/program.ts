import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { init } from './commands/init.js';
import { add } from './commands/add.js';
import { apply } from './commands/apply.js';
import { diff } from './commands/diff.js';
import { list } from './commands/list.js';
import { why } from './commands/why.js';
import { help } from './commands/help.js';
import { search } from './commands/search.js';
import { doctor } from './commands/doctor.js';
import { status } from './commands/status.js';
import { update } from './commands/update.js';
import { migrate } from './commands/migrate.js';
import { refreshLib } from './commands/refresh-lib.js';
import { setDensity } from './commands/set-density.js';
import { setRadius } from './commands/set-radius.js';
import { setMotion } from './commands/set-motion.js';
import { setLocale } from './commands/set-locale.js';
import { setTestRunner } from './commands/set-test-runner.js';
import { changeTheme } from './commands/change-theme.js';
import { loadRegistry } from './registry/load.js';
import { readConfiguredRegistry } from './utils/config.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version: string };

/** Commands that install or reconcile component files. */
function registerInstallCommands(program: Command): void {
    program
        .command('init')
        .description('Initialize shadcn-angular in your project')
        .option('-y, --yes', 'Skip confirmation prompt')
        .option('-d, --defaults', 'Use default configuration')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch components from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL (e.g., https://gitlab.com/org/repo/-/raw/main/packages/components)')
        .option('--prefix <prefix>', 'Component selector prefix to use (default: "ui")')
        .option('--density <level>', 'Initial density level 1-5 (default: 3)')
        .option('--radius <value>', 'Initial border radius (none, sm, md, lg, xl, full, or a raw value like 0.5rem)')
        .option('--motion <level>', 'Initial motion level 0-2 (default: 1)')
        .option('--theme <name>', 'Initial color theme (zinc, slate, ..., amber)')
        .option('--theme-from <hex>', 'Generate the initial theme from a brand hex color (e.g. "#3b82f6")')
        .option('--locale <code>', 'Default UI locale baked into the installed i18n files (e.g. "he")')
        .action(init);

    program
        .command('add')
        .description('Add a component to your project')
        .argument('[components...]', 'The components to add')
        .option('-y, --yes', 'Skip confirmation prompt')
        .option('-o, --overwrite', 'Overwrite existing files whole-file (add never 3-way merges; see update/apply)')
        .option('-a, --all', 'Add all available components')
        .option('--with <addons>', 'Comma-separated addon keys (parent/addon) to include, or "all"')
        .option('--preset <name>', 'Pre-select a named addon bundle (see `why <component>` → Presets)')
        .option('--no-addons', 'Skip optional addons (do not prompt)')
        .option('-p, --path <path>', 'The path to add the component to')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('--dry-run', 'Show what would be installed without making changes')
        .option('--include-tests', 'Also install each component\'s unit tests (persists tests.include in components.json)')
        .option('--no-tests', 'Skip test files for this invocation (overrides tests.include)')
        .option('-b, --branch <branch>', 'GitHub branch to fetch components from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL (overrides components.json)')
        .action(add);

    registerApplyCommand(program);
}

/** The `apply` command — install an addon and wire it into consumer usage. */
function registerApplyCommand(program: Command): void {
    program
        .command('apply')
        .description('Install an addon (if missing) and wire it into your component(s); an import-only addon prints its import line instead')
        .argument('<addon>', 'Addon key, e.g. data-table/context-menu')
        .argument('[components...]', 'Component class name(s) to wire (else: current dir or scan)')
        .option('-y, --yes', 'Non-interactive: wire all found, snippet-fallback when ambiguous')
        .option('-o, --overwrite', 'Overwrite a locally-edited base/addon whole-file instead of 3-way merging')
        .option('--scan', 'Scan the whole app for usages and choose interactively')
        .option('--all', 'Wire every matching instance in the selected files')
        .option('--class <token>', 'Wire instances whose tag class contains this token')
        .option('--id <token>', 'Wire instances matching this id / template-ref / data-testid')
        .option('--dry-run', 'Show what would be wired without writing')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch components from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL (overrides components.json)')
        .action(apply);
}

/** Commands that reconcile already-installed components with the registry. */
function registerSyncCommands(program: Command): void {
    program
        .command('diff')
        .description('Show differences between local and remote component versions')
        .argument('[components...]', 'Components to diff (all installed if omitted)')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(diff);

    program
        .command('update')
        .description('Update installed components to the latest registry version')
        .argument('[components...]', 'Components to update (all installed if omitted)')
        .option('-y, --yes', 'Install newly-required dependencies without prompting')
        .option('-o, --overwrite', 'Overwrite local changes whole-file instead of 3-way merging')
        .option('--dry-run', 'Show what would update without writing')
        .option('--fix', 'Rewrite your templates for inputs/outputs the update renamed, merged or removed')
        .option('--include-tests', 'Also refresh each component\'s unit tests (persists tests.include in components.json)')
        .option('--no-tests', 'Skip test files for this invocation (overrides tests.include)')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(update);
}

/** Read-only registry / project introspection. */
function registerInspectCommands(program: Command): void {
    program
        .command('list')
        .description('List all components and their install status')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to read the registry from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(list);

    program
        .command('why')
        .description('Print a component\'s registry record (files, deps, reverse-dependents)')
        .argument('<components...>', 'One or more component names')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to read the registry from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(why);

    program
        .command('help')
        .description('Show detailed usage information')
        .action(help);

    program
        .command('search')
        .description('Search components by name, tag, or description')
        .argument('[query...]', 'Search terms')
        .option('--json', 'Output raw JSON')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to read the registry from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action((query: string[], options: { json?: boolean }) => search(query, options));

    program
        .command('status')
        .description('Show project status: design tokens, component health, and config')
        .option('--json', 'Output the raw status report as JSON')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(status);

    program
        .command('doctor')
        .description('Check installed components for drift, missing files, and missing deps')
        .option('--fix', 'Repair missing files, stale components, and missing npm deps (never touches your edits)')
        .option('--dry-run', 'Show what --fix would do without making changes')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(doctor);
}

/** Repo maintenance and the MCP server entrypoint. */
function registerMaintenanceCommands(program: Command): void {
    program
        .command('migrate')
        .description('Migrate legacy single-file components to the folder/trio layout')
        .option('-y, --yes', 'Overwrite locally-customized components without prompting')
        .option('--dry-run', 'Show the migration plan without writing')
        .option('--force', 'Proceed even if the git working tree is dirty / not a repo')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(migrate);

    program
        .command('refresh-lib')
        .description('Reconcile the shared lib/ files (utils.ts, i18n, parsers, …) with the registry')
        .option('-y, --yes', 'Skip the --force confirmation prompt')
        .option('--files <files>', 'Comma-separated lib file paths to refresh (default: stale + missing)')
        .option('--force', 'Also overwrite lib files you customized (normally protected)')
        .option('--dry-run', 'Show what would be refreshed without writing')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action(refreshLib);

    program
        .command('mcp')
        .description('Start the MCP server (stdio) for AI agents')
        .action(async () => {
            // Loaded here, not at the top: the MCP SDK and its zod cost a few hundred ms that no other command should pay.
            const { startMcpServer } = await import('./mcp/server.js');
            await startMcpServer(process.cwd());
        });
}

/** Design-token setters (density, radius, motion, locale, theme). */
function registerSettingsCommands(program: Command): void {
    program
        .command('set-density')
        .description('Set the global density level (1=compact to 5=spacious)')
        .argument('<level>', 'Density level 1-5')
        .option('-c, --component <components>', 'Comma-separated component names to set individually (e.g. card,button)')
        .action((level: string, options: { component?: string }) => setDensity(level, options));

    program
        .command('set-radius')
        .description('Set the global border radius (none, sm, md, lg, xl, full, or a raw value like 0.5rem)')
        .argument('<value>', 'Radius name or raw CSS value')
        .action((value: string) => setRadius(value));

    program
        .command('set-motion')
        .description('Set the global motion level (0=none, 1=default, 2=expressive)')
        .argument('<level>', 'Motion level 0-2')
        .action((level: string) => setMotion(level));

    program
        .command('set-locale')
        .description('Set the default UI locale baked into your installed i18n files (e.g. "en", "he", "pt-BR")')
        .argument('<code>', 'BCP-47 locale code')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action((code: string, options: { remote?: boolean; branch: string; registry?: string }) => setLocale(code, options));

    program
        .command('change-theme')
        .description('Change the color theme (zinc, slate, stone, gray, neutral, red, rose, orange, green, blue, yellow, violet, amber) or generate one from a brand color')
        .argument('[name]', 'Theme name')
        .option('--from <hex>', 'Generate the theme from a brand hex color (e.g. "#3b82f6")')
        .action((name: string | undefined, options: { from?: string }) => changeTheme(name, options));

    program
        .command('set-test-runner')
        .description('Switch installed component tests between vitest and jest (rewrites spec imports, manages the compat shim)')
        .argument('<runner>', 'Target test runner: vitest or jest')
        .option('--dry-run', 'Show what would change without writing')
        .option('--remote', 'Force remote fetch from GitHub registry')
        .option('-b, --branch <branch>', 'GitHub branch to fetch the shim from', 'master')
        .option('-r, --registry <url>', 'Custom registry base URL')
        .action((runner: string, options: { dryRun?: boolean; remote?: boolean; branch: string; registry?: string }) => setTestRunner(runner, options));
}

/**
 * The registry a command reads from: its `--registry` flag, else the one the
 * project pins in components.json. Only commands that declare `--registry`
 * adopt the project's; `init` is excluded because its registry is an output
 * (written into the new components.json), not an input.
 */
async function resolveRegistry(command: Command, flag: string | undefined): Promise<string | undefined> {
    if (flag !== undefined) return flag;
    const declaresRegistry = command.options.some(o => o.long === '--registry');
    if (!declaresRegistry || command.name() === 'init') return undefined;
    return readConfiguredRegistry(process.cwd());
}

/**
 * Build the fully-configured commander program.
 *
 * Kept separate from the bin entrypoint (`index.ts`) so the program — its
 * commands and their options — can be introspected without parsing argv.
 * The CLI<->MCP parity spec relies on this.
 */
export function createProgram(): Command {
    const program = new Command();

    program
        .name('shadcn-angular')
        .description('CLI for adding shadcn-angular components to your Angular project')
        .version(pkg.version);

    // Refresh the component registry from GitHub before any command runs, honoring
    // the command's --branch / --registry / --remote when present. This lets
    // component, dependency, and lib-file changes ship without an npm republish —
    // only the CLI code or registry schema does. Falls back to the bundled
    // snapshot (with a warning) when the fetch fails.
    program.hook('preAction', async (...[, actionCommand]) => {
        const opts = actionCommand.opts<{ branch?: string; registry?: string; remote?: boolean }>();
        const registry = await resolveRegistry(actionCommand, opts.registry);
        await loadRegistry({ branch: opts.branch, registry, remote: opts.remote });
        // The action reads its options after this hook, so the same source
        // reaches the code that fetches the files (I1: manifest and files
        // always come from one registry).
        if (registry !== opts.registry) actionCommand.setOptionValue('registry', registry);
    });

    registerInstallCommands(program);
    registerSyncCommands(program);
    registerInspectCommands(program);
    registerMaintenanceCommands(program);
    registerSettingsCommands(program);

    return program;
}

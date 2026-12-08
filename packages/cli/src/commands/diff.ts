import chalk from 'chalk';
import { getConfig, getPrefix } from '../utils/config.js';
import { isComponentName, type ComponentName } from '../registry/index.js';
import { installedComponents, resolveInstallTargets } from '../core/plan.js';
import { diffComponentFiles, type FileDiff } from '../core/diff-core.js';

interface DiffOptions {
    branch: string;
    remote?: boolean;
    registry?: string;
}

function printFileDiffs(files: FileDiff[]): void {
    for (const f of files) {
        if (f.diff) console.log(colorizeDiff(f.diff));
        if (f.missing) console.log(chalk.yellow(`  Missing locally: ${f.file}`));
        if (f.error) console.log(chalk.yellow(`  Could not fetch remote version of ${f.file}`));
    }
}

/** Re-apply the CLI's colors to the plain unified diff produced by core. */
function colorizeDiff(diff: string): string {
    return diff.split('\n').map(line => {
        if (line.startsWith('--- ') || line.startsWith('+++ ')) return chalk.bold(line);
        if (line.startsWith('@@')) return chalk.cyan(line);
        if (line.startsWith('-')) return chalk.red(line);
        if (line.startsWith('+')) return chalk.green(line);
        return line;
    }).join('\n');
}

export async function diff(components: string[], options: DiffOptions): Promise<void> {
    const cwd = process.cwd();

    const config = await getConfig(cwd);
    if (!config) {
        console.log(chalk.red('Error: components.json not found.'));
        console.log(chalk.dim('Run `npx @gilav21/shadcn-angular init` first.'));
        process.exit(1);
    }

    if (!options.registry && config.registry) {
        options.registry = config.registry;
    }

    const targets = resolveInstallTargets(cwd, config);
    const utilsAlias = config.aliases.utils;

    const names = components.length > 0
        ? components as ComponentName[]
        : await installedComponents(cwd, targets);

    let differing = 0;
    let unknown = 0;
    let unchecked = 0;

    for (const name of names) {
        if (!isComponentName(name)) {
            console.log(chalk.red(`Unknown component: ${name}`));
            unknown++;
            continue;
        }

        const cd = await diffComponentFiles(
            name, targets,
            { branch: options.branch, remote: options.remote, registry: options.registry },
            utilsAlias, getPrefix(config),
        );

        if (cd.hasChanges) {
            console.log(chalk.bold.cyan(`\n${name}:`));
            printFileDiffs(cd.files);
            if (cd.files.some(f => f.error)) unchecked++;
            if (cd.files.some(f => f.diff || f.missing)) differing++;
        }
    }

    reportOutcome({ differing, unknown, unchecked });
}

/** "Up to date" is claimed only when no requested name was unknown and no comparison failed. */
function reportOutcome(counts: { differing: number; unknown: number; unchecked: number }): void {
    const { differing, unknown, unchecked } = counts;
    if (differing > 0) console.log(chalk.dim(`\n${differing} component(s) have differences.`));
    if (unchecked > 0) console.log(chalk.red(`\n${unchecked} component(s) could not be compared with the registry.`));
    if (differing + unknown + unchecked === 0) {
        console.log(chalk.green('\nAll installed components are up to date.'));
    }
    if (unknown + unchecked > 0) process.exitCode = 1;
}

import chalk from 'chalk';
import {
    registry,
    isComponentName,
    suggestComponentName,
    type ComponentName,
    type ComponentDefinition,
} from '../registry/index.js';
import { parseAttachSymbol } from '../core/apply-wire.js';
import { printable } from '../registry/load.js';
import { buildComponentRecord } from '../core/why-core.js';
import {
    formatBytes,
    loadFileSizes,
    summarizeInstallSize,
    type FileSizes,
    type SizeSourceOptions,
} from '../core/sizes.js';

/**
 * `why <component> [<component> …]` — registry introspection.
 *
 * For each name, prints what the component is made of (files,
 * libFiles, peerFiles), what it depends on directly, and what
 * transitively depends on it. Useful for spotting why `add X` pulls
 * a particular companion in, or for sizing the blast radius of
 * renaming/removing a primitive.
 *
 * Also prints what `add`ing it would actually write — bytes, lines and file
 * count across the resolved closure — because "what does this cost me" is the
 * question a developer is really asking when they run `why` before installing.
 *
 * Unknown names suggest the nearest registry key via Levenshtein and
 * exit non-zero so the command is scriptable.
 */
export async function why(names: string[], options: SizeSourceOptions = {}): Promise<void> {
    if (names.length === 0) {
        console.log(chalk.red('Usage: shadcn-angular why <component> [<component> …]'));
        process.exit(2);
    }

    // One fetch for the whole invocation, and a null result simply drops the
    // size lines — an introspection command must still work offline.
    const sizes = await loadFileSizes(options);

    let failed = false;
    for (const name of names) {
        if (!isComponentName(name)) {
            failed = true;
            const suggestion = suggestComponentName(name);
            console.log(chalk.red(`Unknown component: ${name}`) +
                (suggestion ? chalk.dim(`  — did you mean `) + chalk.cyan(suggestion) + chalk.dim('?') : ''));
            continue;
        }
        printComponent(name, sizes);
    }

    if (failed) process.exit(1);
}

/** One labelled line for `why`'s addon output. */
export interface AddonMetaLine {
    readonly label: string;
    readonly value: string;
}

/**
 * `core (0 addons), writing (4), media (3)` — the unit is spelled out once on
 * the first entry and implied by the bare counts after it.
 */
function formatPresets(presets: Readonly<Record<string, readonly string[]>>): string {
    return Object.entries(presets)
        .map(([name, keys], i) => `${name} (${keys.length}${i === 0 ? ' addons' : ''})`)
        .join(', ');
}

/**
 * Addon-related lines for `why`, mirroring what MCP `get_component` surfaces: a
 * base lists its opt-in `addons` and any `presets` that bundle them; an `addon`
 * entry shows the parent it attaches to and how
 * (`Attach: <selector> (import <symbol>)`, or `Attach: import <symbol> (no
 * template wiring)` for an import-only addon). Returned uncolored so it is
 * unit-testable independent of the terminal styling.
 */
/**
 * How `apply` treats the addon, in words. A kind this CLI does not know is one
 * `apply` refuses, so it must not read as an attribute to wire. The kind comes
 * from the untrusted live manifest, hence `printable`.
 */
function attachDescription(kind: string | undefined, selector: string, symbol: string): string {
    if (kind === undefined || kind === 'directive') return `${selector} (import ${symbol})`;
    if (kind === 'import') return `import ${symbol} (no template wiring)`;
    return `import ${symbol} (kind "${printable(kind)}" needs a newer CLI to apply)`;
}

export function formatAddonMeta(def: ComponentDefinition): AddonMetaLine[] {
    const lines: AddonMetaLine[] = [];
    const addons = def.addons ?? [];
    if (addons.length > 0) lines.push({ label: 'Addons', value: addons.join(', ') });
    if (def.presets) lines.push({ label: 'Presets', value: formatPresets(def.presets) });
    if (def.type === 'addon' && def.parent) {
        lines.push({ label: 'Addon of', value: def.parent });
        if (def.attach) {
            const symbol = parseAttachSymbol(def.attach.import);
            lines.push({ label: 'Attach', value: attachDescription(def.attach.kind, def.attach.selector, symbol) });
        }
    }
    return lines;
}

/**
 * One labelled line describing an install's footprint, or null when no size
 * manifest was available. Returned uncolored so it is unit-testable independent
 * of the terminal styling.
 */
export function formatInstallSize(
    name: ComponentName, sizes: FileSizes | null,
): string | null {
    const size = summarizeInstallSize([name], sizes);
    if (size.files === 0 || (size.bytes === 0 && size.unmeasured === size.files)) return null;
    const measured = size.files - size.unmeasured;
    const suffix = size.unmeasured > 0
        ? ` (${size.unmeasured} of ${size.files} files unmeasured — this is a floor)`
        : '';
    return `${formatBytes(size.bytes)} · ${size.lines.toLocaleString('en-US')} lines · ` +
        `${measured} files, including dependencies${suffix}`;
}

function printComponent(name: ComponentName, sizes: FileSizes | null): void {
    const def = registry[name];
    // Same record the MCP `why` / `get_component` tools return — one source of
    // truth for the reverse-dependent traversal and the file/dep listings.
    const record = buildComponentRecord(name);

    console.log('\n' + chalk.bold.cyan(name));

    console.log('\n  ' + chalk.bold(`Files (${record.files.length}):`));
    for (const f of record.files) {
        console.log('    ' + chalk.dim(f));
    }

    const installSize = formatInstallSize(name, sizes);
    if (installSize) {
        console.log('\n  ' + chalk.bold('Install size:') + ' ' + chalk.yellow(installSize));
    }

    const direct = record.directDependencies;
    if (direct.length > 0) {
        console.log('\n  ' + chalk.bold('Direct dependencies:') + ' ' +
            direct.map(d => chalk.cyan(d)).join(chalk.dim(', ')));
    } else {
        console.log('\n  ' + chalk.bold('Direct dependencies:') + chalk.dim(' none'));
    }

    for (const { label, value } of formatAddonMeta(def)) {
        console.log('\n  ' + chalk.bold(`${label}:`) + ' ' + chalk.cyan(value));
    }

    const reverse = record.reverseDependents;
    if (reverse.length > 0) {
        console.log('  ' + chalk.bold(`Reverse dependents (${reverse.length}):`));
        printWrappedList(reverse, 4);
    } else {
        console.log('  ' + chalk.bold('Reverse dependents:') + chalk.dim(' none'));
    }

    const libs = record.libFiles;
    if (libs.length > 0) {
        console.log('\n  ' + chalk.bold(`Lib files (${libs.length}):`));
        for (const f of libs) console.log('    ' + chalk.dim(f));
    }

    const peers = record.peerFiles;
    if (peers.length > 0) {
        console.log('\n  ' + chalk.bold(`Peer files (${peers.length}):`));
        for (const f of peers) console.log('    ' + chalk.dim(f));
    }

    const npm = def.npmDependencies ?? [];
    if (npm.length > 0) {
        console.log('\n  ' + chalk.bold('npm dependencies:') + ' ' +
            npm.map(n => chalk.yellow(n)).join(chalk.dim(', ')));
    }

    console.log('');
}

/**
 * Print a list of names wrapped to ~72 plain chars per line, indented.
 * Width is computed on the raw (uncolored) strings so chalk escape codes
 * don't bias the wrap.
 */
function printWrappedList(items: readonly string[], indent: number): void {
    const pad = ' '.repeat(indent);
    const max = 72;
    let plain = pad;
    let colored = pad;
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const sep = i === 0 ? '' : ', ';
        if (plain.length + sep.length + item.length > max && plain !== pad) {
            console.log(colored + chalk.dim(','));
            plain = pad + item;
            colored = pad + chalk.cyan(item);
        } else {
            plain += sep + item;
            colored += chalk.dim(sep) + chalk.cyan(item);
        }
    }
    if (plain !== pad) console.log(colored);
}

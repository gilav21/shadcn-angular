import { errorMessage } from '../utils/error-message.js';
import path from 'node:path';
import fs from 'fs-extra';
import chalk from 'chalk';
import ora from 'ora';
import prompts from 'prompts';
import { getConfig, getPrefix, type Config } from '../utils/config.js';
import { aliasToProjectPath, resolveProjectPath } from '../utils/paths.js';
import { performInstall } from '../core/install.js';
import { printable } from '../registry/load.js';
import { resolveTestInstall } from '../utils/test-runner.js';
import { reportMergeSummary, printUnchecked, printFailures, exitIfIncomplete, type RunOutcome } from './merge-report.js';
import {
    findTemplateInstances,
    insertSelectorAtInstances,
    wireDirectiveImport,
    decideInstances,
    type ApplyOptions,
    type TemplateInstance,
} from '../core/apply-wire.js';
import {
    ApplyError,
    addonImportLine,
    ignoredOptions,
    managedDirs,
    resolveAddonInfo,
    collectComponentFiles,
    toTarget,
    readTemplate,
    componentsUsingTag,
    missingBaseFilesFor,
    type AddonInfo,
    type Target,
} from '../core/apply-core.js';

export type { ApplyOptions };

function onCancel(): never {
    console.log(chalk.dim('Cancelled.'));
    process.exit(0);
}

function fail(message: string): never {
    console.log(chalk.red(message));
    process.exit(1);
}

/** Resolve an addon for the CLI, turning an {@link ApplyError} into an exit. */
function resolveAddon(addonName: string, uiAlias: string, prefix: string): AddonInfo {
    try {
        return resolveAddonInfo(addonName, uiAlias, prefix);
    } catch (e) {
        if (e instanceof ApplyError) fail(e.message);
        throw e;
    }
}

/** File selection by explicit component class name(s). */
async function matchByClassName(files: string[], components: string[]): Promise<Target[]> {
    const wanted = new Set(components);
    const matched: Target[] = [];
    for (const file of files) {
        const t = await toTarget(file);
        if (t && wanted.has(t.className)) matched.push(t);
    }
    const missing = [...wanted].filter(c => !matched.some(t => t.className === c));
    if (missing.length > 0) console.log(chalk.yellow(`No component class found for: ${missing.join(', ')}`));
    return matched;
}

/** File selection by scanning the app for usages (interactive unless --yes). */
async function selectByScan(addon: AddonInfo, files: string[], options: ApplyOptions, root: string): Promise<Target[]> {
    const usages = await componentsUsingTag(files, addon.tag);
    if (usages.length === 0) {
        console.log(chalk.dim(`No <${addon.tag}> usages found in your app code.`));
        return [];
    }
    if (usages.length === 1 && !options.scan) return [usages[0].target];
    if (options.yes) return usages.map(u => u.target);

    const { picked } = await prompts({
        type: 'multiselect',
        name: 'picked',
        message: `Wire ${addon.name} into which component(s)?`,
        choices: usages.map(u => {
            const meta = `(${u.count} <${addon.tag}>, ${path.relative(root, u.target.tsPath)})`;
            return { title: `${u.target.className} ${chalk.dim(meta)}`, value: u.target };
        }),
        hint: '- Space to select, Enter to confirm',
    }, { onCancel });
    return (picked as Target[] | undefined) ?? [];
}

/** Resolve which component files to wire (named args, single-dir, or scan). */
async function selectTargets(
    addon: AddonInfo, components: string[], options: ApplyOptions, root: string, managed: string[],
): Promise<Target[]> {
    const files = await collectComponentFiles(root, managed);
    if (components.length > 0 && options.scan) {
        console.log(chalk.yellow(`--scan ignores the named component(s): ${components.join(', ')}`));
    }
    if (components.length > 0 && !options.scan) return matchByClassName(files, components);
    return selectByScan(addon, files, options, root);
}

function printSnippet(addon: AddonInfo, className: string): void {
    console.log(chalk.yellow(`\nCould not auto-wire ${className} — add this manually:`));
    console.log(chalk.dim(`  ${addonImportLine(addon)}`));
    console.log(chalk.dim(`  // @Component imports: [ … ${addon.symbol} ]`));
    console.log(chalk.dim(`  // on the <${addon.tag}> tag: ${addon.selector}`));
}

/**
 * An import-only addon is code the consumer calls or places, never an attribute
 * on the parent's tag, so the only thing to hand over is its import line.
 */
function printImportOnly(addon: AddonInfo, components: string[], options: ApplyOptions): void {
    const ignored = [...components, ...ignoredOptions(options).map(f => `--${f}`)];
    if (ignored.length > 0) {
        console.log(chalk.yellow(`${addon.name} is not wired into components; ignoring: ${ignored.join(', ')}`));
    }
    const dryRun = options.dryRun ? '[dry-run] would install if missing; ' : '';
    console.log(`\n${dryRun}${addon.name} is imported where you use it — apply edits no template or imports[]. Add:`);
    console.log(chalk.cyan(`  ${addonImportLine(addon)}`));
    if (addon.usage) console.log(chalk.dim(`  // ${printable(addon.usage)}`));
}

/** Choose the instances to wire in one component (flag / single / interactive / snippet). */
async function chooseInstances(
    addon: AddonInfo, all: TemplateInstance[], options: ApplyOptions,
): Promise<TemplateInstance[] | 'snippet'> {
    const decision = decideInstances(addon.selector, all, options);
    if (decision.kind === 'snippet') return 'snippet';
    if (decision.kind === 'instances') return decision.instances;
    const { picked } = await prompts({
        type: 'multiselect',
        name: 'picked',
        message: `Which <${addon.tag}> instance(s)?`,
        choices: all.map((inst, i) => ({
            title: `#${i + 1}${inst.ids.length ? ' ' + chalk.dim(inst.ids.join(',')) : ''}${inst.classToken ? chalk.dim(' .' + inst.classToken) : ''}`,
            value: inst,
        })),
        hint: '- Space to select, Enter to confirm',
    }, { onCancel });
    return (picked as TemplateInstance[] | undefined) ?? [];
}

async function wireTarget(addon: AddonInfo, target: Target, options: ApplyOptions): Promise<number> {
    const tsSource = await fs.readFile(target.tsPath, 'utf-8');
    const template = await readTemplate(target, tsSource);
    const instances = findTemplateInstances(template, addon.tag);

    const chosen = await chooseInstances(addon, instances, options);
    if (chosen === 'snippet') { printSnippet(addon, target.className); return 0; }
    if (chosen.length === 0) return 0;

    const edited = insertSelectorAtInstances(template, chosen, addon.selector);

    // Wire the directive import into the component .ts (always).
    const tsForImport = target.inline ? edited.content : tsSource;
    const wiredTs = wireDirectiveImport(tsForImport, addon.symbol, addon.module);
    if (!wiredTs) { printSnippet(addon, target.className); return 0; }

    if (options.dryRun) {
        console.log(chalk.dim(`  [dry-run] ${target.className}: would wire ${edited.wired} instance(s)`));
        return edited.wired;
    }

    if (target.inline) {
        await fs.writeFile(target.tsPath, wiredTs.content);
    } else {
        await fs.writeFile(target.templatePath, edited.content);
        await fs.writeFile(target.tsPath, wiredTs.content);
    }
    if (edited.wired > 0) {
        console.log(chalk.green(`  ✓ ${target.className}: wired ${edited.wired} instance(s)`));
    } else {
        console.log(chalk.dim(`  ${target.className}: already wired`));
    }
    return edited.wired;
}

/**
 * Install the addon (+ base) if missing and verify the contract is present.
 * Returns what the install left unresolved (written conflict markers from a
 * 3-way merge of an edited base, recorded failures, components it could not
 * check), so the caller can fail the run once the wiring is reported.
 */
async function installAndCheckCompat(addon: AddonInfo, cwd: string, uiAlias: string, options: ApplyOptions, config: Config): Promise<RunOutcome> {
    const spinner = ora(`Installing ${addon.name} if missing...`).start();
    try {
        // Ship the addon's tests too when the project opted into shipped tests
        // (persisted by a prior `add --include-tests`), matching `add`'s behavior.
        const { includeTests, runner } = await resolveTestInstall(config, { yes: options.yes, dryRun: options.dryRun }, cwd);
        const result = await performInstall({ components: [addon.name], cwd, config, options, includeTests, testRunner: runner });

        // Verify the contract BEFORE declaring success, so a base that predates
        // the addon fails the spinner outright instead of the jarring
        // "✔ installed" immediately followed by a hard contract error.
        const uiDir = resolveProjectPath(cwd, aliasToProjectPath(uiAlias));
        const missing = missingBaseFilesFor(addon, uiDir);
        if (missing.length > 0) {
            spinner.fail(
                `Your ${addon.parent} predates the ${addon.name} addon — it is missing the contract file(s): ${missing.join(', ')}.\n` +
                `Run \`npx @gilav21/shadcn-angular update ${addon.parent}\` (you own the source — review the changes), then re-run apply.`,
            );
            // A contract file that is missing because its write failed must not hide that cause.
            printUnchecked(result.unchecked);
            printFailures(result.failures);
            process.exit(1);
        }

        if (result.failures.length > 0 || result.unchecked.length > 0) spinner.fail(`${addon.name} was not fully installed.`);
        else spinner.succeed(`${addon.name} installed.`);
        for (const w of result.warnings) console.log(chalk.yellow('  ' + w));
        printUnchecked(result.unchecked);
        printFailures(result.failures);
        return { hadConflicts: reportMergeSummary(result.mergeReport), failures: result.failures, unchecked: result.unchecked };
    } catch (error) {
        spinner.fail('Install failed');
        console.error(chalk.red(errorMessage(error)));
        process.exit(1);
    }
}

/** Select the app components to wire (outside the managed ui/blocks folders) and wire each. */
async function wireIntoApp(addon: AddonInfo, components: string[], options: ApplyOptions, cwd: string, config: Config): Promise<void> {
    const targets = await selectTargets(addon, components, options, cwd, managedDirs(config, cwd));
    if (targets.length === 0) { console.log(chalk.dim('Nothing to wire.')); return; }
    let total = 0;
    for (const target of targets) total += await wireTarget(addon, target, options);
    if (total === 0) console.log(chalk.dim('No instances wired (already wired or none selected).'));
}

export async function apply(addonName: string, components: string[], options: ApplyOptions): Promise<void> {
    const cwd = process.cwd();
    const config = await getConfig(cwd);
    if (!config) fail('components.json not found. Run `npx @gilav21/shadcn-angular init` first.');
    if (!options.registry && config.registry) options.registry = config.registry;
    options.overwrite ??= config.update?.overwrite;

    const uiAlias = config.aliases.ui || 'src/components/ui';
    const addon = resolveAddon(addonName, uiAlias, getPrefix(config));

    const outcome: RunOutcome = options.dryRun ? {} : await installAndCheckCompat(addon, cwd, uiAlias, options, config);

    if ((outcome.failures?.length ?? 0) > 0 || (outcome.unchecked?.length ?? 0) > 0) {
        // Wiring a directive into app code whose addon is only partly on disk would break the build.
        console.log(chalk.dim('Not wiring: the install above did not complete.'));
        exitIfIncomplete(outcome, options);
        return;
    }

    if (addon.kind === 'import') printImportOnly(addon, components, options);
    else await wireIntoApp(addon, components, options, cwd, config);

    // Incomplete installs and unattended conflict markers fail the command so a
    // pipeline notices (mirrors `add` and `update`).
    exitIfIncomplete(outcome, options);
}

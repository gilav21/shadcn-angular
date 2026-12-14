import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import prompts from 'prompts';
import { getConfig, getPrefix, type Config, type TestRunner } from '../utils/config.js';
import { registry, isComponentName, type ComponentName } from '../registry/index.js';
import { resolveProjectPath, aliasToProjectPath } from '../utils/paths.js';
import { resolveDependencies } from '../core/resolve.js';
import {
    detectConflicts, collectBreakingChanges, collectSuggestedAddons, printBreakingChanges,
    componentsWithConflictMarkers, installedComponents, resolveInstallTargets, kindOf, targetDirFor,
    type AddOptions, type ConflictCheckResult, type InstallTargets,
} from '../core/plan.js';
import { performInstall, previewComponentMerges, type InstallResult, type MergePreview } from '../core/install.js';
import { resolveTestInstall } from '../utils/test-runner.js';
import { printBreakingUsages } from '../core/breaking-scan.js';
import { printBindingCodemodReport, printHandEdits, rewriteBreakingBindings } from '../core/binding-codemod.js';
import { scanLayouts } from '../core/layout.js';
import { readManifest, fileStatus, getComponentRef, type Manifest } from '../core/manifest.js';
import { reportMergeSummary, printUnchecked, printFailures, isNonInteractive, exitIfIncomplete } from './merge-report.js';
import { apply } from './apply.js';

export async function resolveUpdateTargets(
    names: string[], cwd: string, config: Config,
): Promise<ComponentName[]> {
    if (names.length > 0) {
        const invalid = names.filter(n => !isComponentName(n));
        if (invalid.length) throw new Error(`Unknown component(s): ${invalid.join(', ')}`);
        return names as ComponentName[];
    }
    return installedComponents(cwd, resolveInstallTargets(cwd, config));
}

export interface ClosurePartition {
    alreadyInstalled: ComponentName[];
    newlyRequired: ComponentName[];
}

/** Split a dependency closure into already-installed vs newly-required deps. */
export function partitionClosure(
    targets: ComponentName[], installed: Set<ComponentName>, closure: Set<ComponentName>,
): ClosurePartition {
    const targetSet = new Set(targets);
    const alreadyInstalled: ComponentName[] = [];
    const newlyRequired: ComponentName[] = [];
    for (const name of closure) {
        if (targetSet.has(name) || installed.has(name)) alreadyInstalled.push(name);
        else newlyRequired.push(name);
    }
    return { alreadyInstalled, newlyRequired };
}

function onCancel(): never {
    console.log(chalk.dim('Cancelled.'));
    process.exit(0);
}

/**
 * Whether to interactively offer `apply <addon>`. Suppressed under `--yes` and
 * on a non-TTY stdin (piped input / CI): a non-interactive run can't be asked,
 * and `prompts` would otherwise auto-accept the `initial: true` confirm and
 * silently install the addon — the opposite of the conservative default.
 * Installing an addon (new files, new template wiring) is a bigger action than
 * the file merge `update` already performs, so when we can't ask, we don't.
 */
export function shouldOfferAddonApply(env: { readonly yes?: boolean; readonly isTTY: boolean }): boolean {
    return !isNonInteractive(env);
}

const applyLaterHint = (addonName: string): string =>
    chalk.dim(`Skipped — run \`npx @gilav21/shadcn-angular apply ${addonName}\` later.`);

/**
 * Offer to run `apply <addon>` for any breaking change that names one. When the
 * offer is suppressed (see {@link shouldOfferAddonApply}) the addons are left
 * uninstalled and the "apply later" hint is printed for each.
 *
 * Deliberately calls the *interactive* `apply()` (not the silent, non-prompting
 * `core/apply-core.ts` `applyCore()`): once the user has opted in here, they
 * still get `apply`'s own per-usage target-selection prompt. This only runs on
 * the interactive path (a terminal and no `--yes`), where `apply` does not
 * treat written conflict markers as fatal.
 */
async function promptApplyAddons(addons: readonly string[], options: AddOptions): Promise<void> {
    if (!shouldOfferAddonApply({ yes: options.yes, isTTY: !!process.stdin.isTTY })) {
        for (const addonName of addons) console.log(applyLaterHint(addonName));
        return;
    }
    for (const addonName of addons) {
        const { run } = await prompts({
            type: 'confirm',
            name: 'run',
            message: `Run \`apply ${addonName}\` now to fix this?`,
            initial: true,
        }, { onCancel });
        if (run) await apply(addonName, [], options);
        else console.log(applyLaterHint(addonName));
    }
}

/**
 * Drop addons already installed on disk (their first registry file exists) so
 * the post-update offer doesn't re-nag about a fix the user has already applied.
 * `exists` receives the addon's first registry-relative file path.
 */
export async function filterUninstalledAddons(
    addons: readonly string[], exists: (registryFile: string) => Promise<boolean>,
): Promise<string[]> {
    const result: string[] = [];
    for (const name of addons) {
        const first = isComponentName(name) ? registry[name].files[0] : undefined;
        if (!first || !(await exists(first))) result.push(name);
    }
    return result;
}

function abortConfig(): never {
    console.log(chalk.red('Error: components.json not found.'));
    console.log(chalk.dim('Run `npx @gilav21/shadcn-angular init` first.'));
    process.exit(1);
}

async function resolveTargetsOrExit(
    names: string[], cwd: string, config: Config,
): Promise<ComponentName[]> {
    try {
        return await resolveUpdateTargets(names, cwd, config);
    } catch (e: unknown) {
        console.log(chalk.red(e instanceof Error ? e.message : String(e)));
        process.exit(1);
    }
}

/**
 * Route to `migrate` when any component in the closure is installed in the
 * legacy flat layout: the new folder versions import sibling components via
 * their folder barrel (`../button`), which won't resolve while a dependency is
 * still a flat `button.component.ts`. Patching in place would break the build
 * or write a duplicate folder copy.
 */
function abortIfLegacy(legacyInClosure: ComponentName[]): void {
    if (legacyInClosure.length === 0) return;
    console.log(chalk.yellow('\nThis project has components in the legacy single-file layout.'));
    console.log(chalk.yellow(`Affected: ${legacyInClosure.join(', ')}`));
    console.log(chalk.dim('`update` cannot safely patch the new folder layout in place.'));
    console.log(chalk.dim('Run `npx @gilav21/shadcn-angular migrate` first.'));
    process.exit(1);
}

/**
 * New dependencies need consent (`--yes`), but a dry run installs nothing, so it previews
 * them instead of refusing: a preview that demands the flag that makes it a real run is no preview.
 */
function abortIfNewDepsWithoutConsent(newlyRequired: ComponentName[], options: AddOptions): void {
    if (newlyRequired.length === 0 || options.yes) return;
    console.log(chalk.yellow('\nThese updates require new dependencies not yet installed:'));
    for (const n of newlyRequired) console.log(chalk.yellow('  + ') + n);
    if (options.dryRun) {
        console.log(chalk.dim('\nA real run needs --yes to install them (skipping would break the build).'));
        return;
    }
    console.log(chalk.dim('\nRe-run with --yes to install them (skipping would break the build).'));
    process.exit(1);
}

function printUpdatePlan(modified: ComponentName[], created: ComponentName[]): void {
    console.log(chalk.bold('\nUpdate plan:'));
    for (const n of modified) console.log(chalk.yellow('  ~ ') + n + chalk.dim(' (modified)'));
    for (const n of created) console.log(chalk.green('  + ') + n + chalk.dim(' (new dependency)'));
}

/** Components (among `names`) with at least one locally-modified file vs the baseline. */
export function customizedAmong(
    names: ComponentName[], manifest: Manifest,
    localContent: Map<string, string>, filesOf: (n: ComponentName) => readonly string[],
): ComponentName[] {
    return names.filter(n =>
        filesOf(n).some(f => {
            const local = localContent.get(f);
            return local !== undefined && fileStatus(manifest, f, local) === 'modified';
        }),
    );
}

interface CustomizedBuckets {
    readonly overwrite: ComponentName[];
    readonly merge: ComponentName[];
    readonly noBaseline: ComponentName[];
}

/**
 * Classify customized components by the advice `update` can honestly give:
 * `--overwrite` replaces every one whole-file; otherwise a component with a
 * recorded baseline is 3-way merged, while one WITHOUT a baseline cannot be
 * merged (its edits are kept and warned — no merge is promised).
 */
export function classifyCustomized(
    customized: readonly ComponentName[], overwrite: boolean, hasRef: (n: ComponentName) => boolean,
): CustomizedBuckets {
    if (overwrite) return { overwrite: [...customized], merge: [], noBaseline: [] };
    const merge: ComponentName[] = [];
    const noBaseline: ComponentName[] = [];
    for (const n of customized) (hasRef(n) ? merge : noBaseline).push(n);
    return { overwrite: [], merge, noBaseline };
}

function printCustomizedAdvice(buckets: CustomizedBuckets): void {
    if (buckets.overwrite.length > 0) {
        console.log(chalk.yellow('\nThese components have local edits — --overwrite will replace them whole-file (no merge):'));
        for (const n of buckets.overwrite) console.log(chalk.yellow('  ~ ') + n);
    }
    if (buckets.merge.length > 0) {
        console.log(chalk.yellow('\nThese components have local edits — update will 3-way merge the upstream changes into them:'));
        for (const n of buckets.merge) console.log(chalk.yellow('  ~ ') + n);
        console.log(chalk.dim('Conflicts (if any) are written as <<<<<<< markers; re-run with --overwrite to take upstream whole-file instead.'));
    }
    if (buckets.noBaseline.length > 0) {
        console.log(chalk.yellow('\nThese components have local edits but no recorded baseline — your edited files will be kept and warned:'));
        for (const n of buckets.noBaseline) console.log(chalk.yellow('  ~ ') + n);
        console.log(chalk.dim('Use --overwrite to take the upstream version whole-file instead.'));
    }
}

async function warnCustomized(
    modified: ComponentName[], cwd: string, targets: InstallTargets, options: AddOptions,
): Promise<ComponentName[]> {
    if (modified.length === 0) return [];
    const held = options.overwrite ? [] : await componentsWithConflictMarkers(targets, modified);
    if (held.length > 0) {
        console.log(chalk.yellow(`\nNot updated until you resolve their conflict markers: ${held.join(', ')}`));
    }
    const mergeable = modified.filter(name => !held.includes(name));
    const manifest = await readManifest(cwd);
    const localContent = new Map<string, string>();
    for (const name of mergeable) {
        const dir = targetDirFor(targets, kindOf(name));
        for (const file of registry[name].files) {
            const p = path.join(dir, file);
            if (await fs.pathExists(p)) localContent.set(file, await fs.readFile(p, 'utf-8'));
        }
    }
    const customized = customizedAmong(mergeable, manifest, localContent, n => registry[n].files);
    if (customized.length > 0) {
        printCustomizedAdvice(classifyCustomized(
            customized, !!options.overwrite, n => getComponentRef(manifest, n) !== undefined,
        ));
    }
    return held;
}

async function detectUpdates(
    universe: Set<ComponentName>, targets: InstallTargets, options: AddOptions, config: Config,
): Promise<ConflictCheckResult> {
    const spinner = ora('Checking for updates...').start();
    const conflicts = await detectConflicts(
        universe, targets, options, config.aliases.utils, getPrefix(config),
    );
    spinner.stop();
    return conflicts;
}

const PREVIEW_LABELS: Readonly<Partial<Record<MergePreview['outcome'], string>>> = {
    // `error` is printed with its reason; see printMergePreview.
    'merged-clean': 'would merge cleanly',
    'merged-conflict': 'WOULD CONFLICT (<<<<<<< markers)',
    unresolved: 'STILL CONFLICTED (resolve the <<<<<<< markers first; nothing is written)',
    'fellback-kept': 'would keep your file (no baseline)',
    overwritten: 'would overwrite (local edits discarded)',
    refreshed: 'would refresh (unedited)',
    skipped: 'already up to date',
    created: 'would add',
};

/** Print `update --dry-run`'s per-file merge prediction for the components it would write. */
function printMergePreview(previews: MergePreview[]): void {
    if (previews.length === 0) return;
    console.log(chalk.bold('\nDry-run merge preview (files):'));
    for (const p of previews) {
        if (p.outcome === 'error') {
            console.log(chalk.red(`  could not preview: ${p.file} (${p.reason ?? 'unknown error'})`));
            continue;
        }
        const label = PREVIEW_LABELS[p.outcome] ?? p.outcome;
        const color = p.outcome === 'merged-conflict' || p.outcome === 'unresolved' ? chalk.red : chalk.dim;
        console.log(color(`  ${label}: ${p.file}`));
    }
}

async function applyUpdates(
    universe: Set<ComponentName>, conflicts: ConflictCheckResult,
    cwd: string, config: Config, options: AddOptions,
    tests: { includeTests: boolean; runner: TestRunner },
): Promise<InstallResult> {
    // The write set is the `universe` (precomputedConflicts is computed over
    // exactly that set — no re-resolution). Edited files 3-way merge against
    // their recorded baseline by default; `--overwrite` (preserved in `options`)
    // clobbers whole-file instead. Pristine shared lib files refresh either way.
    const result = await performInstall({
        components: [...universe],
        overwrite: [...universe],
        cwd, config,
        options,
        precomputedConflicts: conflicts,
        includeTests: tests.includeTests,
        testRunner: tests.runner,
    });
    console.log(chalk.green(`\nUpdated ${result.installed.length} component(s).`));
    for (const w of result.warnings) console.log(chalk.yellow('  ' + w));
    printFailures(result.failures);
    return result;
}

/** Which of the components an update touched reached the new version in full, and which did not. */
interface UpdateOutcome {
    readonly current: ComponentName[];
    readonly behind: ComponentName[];
}

/**
 * The breaking-change notes, the consumer's own call sites, and the template
 * rewrites: written only on an explicit `--fix`, never on `--dry-run`.
 *
 * Only a component that took the new version in full gets its templates rewritten: one that kept a
 * file of yours (or failed to write one) may already carry some of the new inputs, so rewriting for
 * it would guess. Those are reported for hand edits instead.
 */
async function reportBreaking(
    outcome: UpdateOutcome, cwd: string, config: Config, options: AddOptions,
): Promise<void> {
    const managed = [config.aliases.ui, config.aliases.blocks]
        .filter((a): a is string => Boolean(a))
        .map(a => resolveProjectPath(cwd, aliasToProjectPath(a)));
    const prefix = getPrefix(config);
    printBreakingChanges(outcome.current);
    await printBreakingUsages(outcome.current, cwd, managed, prefix);
    const codemods = await rewriteBreakingBindings(outcome.current, cwd, managed, {
        write: Boolean(options.fix) && !options.dryRun, prefix,
    });
    printBindingCodemodReport(codemods, cwd, { fix: Boolean(options.fix), dryRun: Boolean(options.dryRun) });
    if (outcome.behind.length === 0) return;

    const verb = options.dryRun ? 'would not take' : 'did not take';
    console.log(chalk.yellow(
        `\nNot fully updated: ${outcome.behind.join(', ')} — ${verb} every file of the new version, ` +
        'so the new API may already be partly in place. Check their templates by hand (--fix leaves them alone):',
    ));
    printBreakingChanges(outcome.behind);
    await printBreakingUsages(outcome.behind, cwd, managed, prefix);
    printHandEdits(await rewriteBreakingBindings(outcome.behind, cwd, managed, { write: false, prefix }), cwd);
}

/** `update --dry-run`: the per-file merge prediction, then the notes for what each component would or would not take. */
async function reportDryRun(
    conflicts: ConflictCheckResult, universe: Set<ComponentName>, touched: ComponentName[],
    run: { cwd: string; config: Config; options: AddOptions },
): Promise<void> {
    const { previews, behind } = await previewComponentMerges(
        [...conflicts.toInstall, ...conflicts.conflicting], conflicts, { components: [...universe], ...run },
    );
    printMergePreview(previews);
    await reportBreaking({
        current: touched.filter(name => !behind.includes(name)),
        behind: touched.filter(name => behind.includes(name)),
    }, run.cwd, run.config, run.options);
    console.log(chalk.dim('\n[Dry Run] No changes written.'));
}

export async function update(names: string[], options: AddOptions): Promise<void> {
    const cwd = process.cwd();
    const config = await getConfig(cwd);
    if (!config) abortConfig();
    if (!options.registry && config.registry) options.registry = config.registry;
    options.overwrite ??= config.update?.overwrite;
    const tests = await resolveTestInstall(config, options, cwd);

    const installTargets = resolveInstallTargets(cwd, config);
    const targetDir = installTargets.uiDir;
    const scan = await scanLayouts(targetDir, getPrefix(config));
    const targets = await resolveTargetsOrExit(names, cwd, config);

    if (targets.length === 0) {
        console.log(chalk.dim('No installed components to update.'));
        return;
    }

    const closure = resolveDependencies(targets);
    abortIfLegacy([...closure].filter(c => scan.legacy.includes(c)));

    const installedSet = new Set<ComponentName>([...scan.current, ...targets]);
    const { alreadyInstalled, newlyRequired } = partitionClosure(targets, installedSet, closure);
    abortIfNewDepsWithoutConsent(newlyRequired, options);

    const universe = new Set<ComponentName>([...alreadyInstalled, ...(options.yes || options.dryRun ? newlyRequired : [])]);
    const conflicts = await detectUpdates(universe, installTargets, options, config);

    printUnchecked(conflicts.unchecked);
    if (conflicts.toInstall.length === 0 && conflicts.conflicting.length === 0) {
        // Components that could not be checked are not "up to date".
        if (conflicts.unchecked.length === 0) console.log(chalk.green('Everything is up to date.'));
        exitIfIncomplete({ unchecked: conflicts.unchecked });
        return;
    }

    printUpdatePlan(conflicts.conflicting, conflicts.toInstall);
    const held = await warnCustomized(conflicts.conflicting, cwd, installTargets, options);
    // A held component stays at its old API, so its breaking changes (and `--fix` rewrites) wait.
    const touched = [...conflicts.conflicting, ...conflicts.toInstall].filter(name => !held.includes(name));

    if (options.dryRun) {
        await reportDryRun(conflicts, universe, touched, { cwd, config, options });
        exitIfIncomplete({ unchecked: conflicts.unchecked });
        return;
    }

    const result = await applyUpdates(universe, conflicts, cwd, config, options, tests);
    const hadConflicts = reportMergeSummary(result.mergeReport);
    await reportBreaking({
        current: result.current,
        behind: result.behind.filter(name => !held.includes(name)),
    }, cwd, config, options);

    // Only a component that took the new version can need the addon that fixes its API change.
    const suggestedAddons = collectSuggestedAddons(collectBreakingChanges(result.current));
    const uninstalledAddons = await filterUninstalledAddons(
        suggestedAddons, f => fs.pathExists(path.join(targetDir, f)),
    );
    await promptApplyAddons(uninstalledAddons, options);

    // After everything is reported (incl. the addon offer): a failure, a component
    // that could not be checked, or markers nobody can resolve (unattended)
    // must fail the command so a pipeline notices.
    exitIfIncomplete({ unchecked: result.unchecked, failures: result.failures, hadConflicts }, options);
}

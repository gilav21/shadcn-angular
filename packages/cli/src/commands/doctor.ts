import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { getConfig, getPrefix, type Config } from '../utils/config.js';
import { registry, type ComponentName } from '../registry/index.js';
import { resolveProjectPath, aliasToProjectPath, PATH_GUARD } from '../utils/paths.js';
import {
    componentsWithConflictMarkers, detectConflicts, installedComponents, kindOf, printBreakingChanges, resolveInstallTargets, targetDirFor,
    type AddOptions,
} from '../core/plan.js';
import { readManifest, writeManifest, recordFile, removeFiles, fileStatus, hashContent, type FileStatus, type Manifest } from '../core/manifest.js';
import { isUnedited } from '../core/published-files.js';
import { resolveDependencies } from '../core/resolve.js';
import { fetchAndTransform } from '../core/fetch.js';
import { scanLayouts } from '../core/layout.js';
import { performInstall, type InstallResult } from '../core/install.js';
import { FELL_BACK_ADVICE, LIB_DIFFERS_ADVICE } from '../core/install-advice.js';
import { collectLibDrift, refreshLibFiles, classifyLibFile } from '../core/lib-reconcile.js';
import { printBreakingUsages } from '../core/breaking-scan.js';
import { collectStaleReport, isStillImported, rewriteMovedImports, type ComponentMove, type StaleEntry } from '../core/clean-reinstall.js';
import { installPackages } from '../utils/package-manager.js';

export interface DoctorReport {
    missingFiles: string[];
    /** Components whose installed files differ from the registry. */
    modified: string[];
    /** Subset of `modified` the user edited locally (drift from manifest baseline). */
    userEdited: string[];
    /** Subset of `modified` that simply has a newer registry version. */
    updateAvailable: string[];
    /** Folderized components installed in the legacy flat layout. */
    legacy: string[];
    /** Installed components with files still holding conflict markers: the project will not build. */
    conflicted: string[];
    /** Installed components whose registry copy could not be fetched: neither healthy nor drifted. */
    unchecked: string[];
    missingNpmDeps: string[];
    /** Shared lib files behind the registry but safe to refresh. */
    libStale: string[];
    /** Shared lib files required by installed components but absent on disk. */
    libMissing: string[];
    /** Shared lib files that differ from the registry but are user-edited (protected). */
    libUserEdited: string[];
    /** Pristine ui files the registry no longer ships (prune / migrate / keep-warn). */
    stale: StaleEntry[];
    ok: boolean;
}

export interface DriftSplit {
    userEdited: string[];
    updateAvailable: string[];
}

/**
 * Split components that differ from the registry into "you edited it" vs "a
 * newer version exists", using each component's local-vs-manifest status.
 * Only a `modified` baseline status counts as a user edit; `clean` and
 * `untracked` (no baseline) are treated as an available update.
 */
export function classifyDrift(
    differsFromRegistry: string[], localStatus: Record<string, FileStatus>,
): DriftSplit {
    const userEdited: string[] = [];
    const updateAvailable: string[] = [];
    for (const name of differsFromRegistry) {
        if (localStatus[name] === 'modified') userEdited.push(name);
        else updateAvailable.push(name);
    }
    return { userEdited, updateAvailable };
}

async function collectMissingNpmDeps(installed: ComponentName[], cwd: string): Promise<string[]> {
    const required = new Set<string>();
    for (const name of installed) {
        for (const dep of registry[name].npmDependencies ?? []) required.add(dep);
    }
    if (required.size === 0) return [];
    const pkgPath = path.join(cwd, 'package.json');
    if (!await fs.pathExists(pkgPath)) return [...required];
    const pkg = await fs.readJson(pkgPath) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
    };
    const have = { ...pkg.dependencies, ...pkg.devDependencies };
    return [...required].filter(d => !have[d]);
}

export async function collectDoctorReport(
    cwd: string, config: Config, options: AddOptions,
): Promise<DoctorReport> {
    const targets = resolveInstallTargets(cwd, config);
    const targetDir = targets.uiDir;
    const installed = await installedComponents(cwd, targets);
    const conflicted = await componentsWithConflictMarkers(targets, installed);

    const { conflicting, toInstall, unchecked } = await detectConflicts(
        new Set(installed), targets, options, config.aliases.utils, getPrefix(config),
    );
    // Among installed components: "toInstall" means some files are missing
    // (partial install); "conflicting" means local files differ from remote.
    const missingFiles = installed.filter(c => toInstall.includes(c));
    const modified = installed.filter(c => conflicting.includes(c));
    const missingNpmDeps = await collectMissingNpmDeps(installed, cwd);

    const manifest = await readManifest(cwd);
    const localStatus: Record<string, FileStatus> = {};
    for (const name of modified) {
        localStatus[name] = await worstLocalStatus(manifest, targetDirFor(targets, kindOf(name)), name);
    }
    const drift = classifyDrift(modified, localStatus);
    // An install leaves a conflicted component alone, so it is not listed as one it would write.
    const writable = (name: string): boolean => !conflicted.includes(name as ComponentName);
    const userEdited = drift.userEdited.filter(writable);
    const updateAvailable = drift.updateAvailable.filter(writable);
    const { legacy } = await scanLayouts(targetDir, getPrefix(config));

    const libDir = resolveProjectPath(cwd, aliasToProjectPath(config.aliases.utils));
    const lib = await collectLibDrift(libDir, installed, manifest, options);

    const { entries: stale } = await collectStaleReport(
        targetDir, cwd, getPrefix(config), config.aliases.utils, config.aliases.ui || 'src/components/ui',
    );
    const staleActionable = stale.some(e => e.action === 'prune' || e.action === 'migrate');

    const ok = missingFiles.length === 0 && modified.length === 0 && unchecked.length === 0 && conflicted.length === 0
        && missingNpmDeps.length === 0 && legacy.length === 0
        && lib.stale.length === 0 && lib.missing.length === 0 && !staleActionable;
    return {
        missingFiles, modified, userEdited, updateAvailable, legacy, missingNpmDeps, conflicted,
        unchecked: unchecked.map(u => u.name),
        libStale: lib.stale, libMissing: lib.missing, libUserEdited: lib.userEdited, stale, ok,
    };
}

/** Worst local-vs-manifest status across a component's files (modified > untracked > clean). */
async function worstLocalStatus(
    manifest: Manifest, targetDir: string, name: ComponentName,
): Promise<FileStatus> {
    let worst: FileStatus = 'clean';
    for (const file of registry[name].files) {
        const p = path.join(targetDir, file);
        if (!await fs.pathExists(p)) continue;
        const status = fileStatus(manifest, file, await fs.readFile(p, 'utf-8'));
        if (status === 'modified') return 'modified';
        if (status === 'untracked') worst = 'untracked';
    }
    return worst;
}

export interface DoctorFixPlan {
    /** Components to re-install / overwrite from the registry. */
    reinstall: ComponentName[];
    /** npm packages to install. */
    npmDeps: string[];
    /** Components whose conflict markers only the person can resolve. */
    conflicted: string[];
    /** Components protected from auto-fix because the user edited them. */
    protected: string[];
    /** Legacy-layout components — fixing requires `migrate` (not run automatically). */
    legacy: string[];
    /** Shared lib files to refresh from the registry (missing or pristine-but-stale). */
    refreshLib: string[];
    /** Shared lib files protected from auto-fix because the user customized them. */
    libProtected: string[];
    /** Pristine stale ui files to delete (registry no longer ships them). */
    stalePrune: string[];
    /** Files relocated to a new component — install it, re-point imports, prune the old. */
    staleMigrate: StaleEntry[];
    /** Pristine stale files the consumer still imports but which have no declared move (manual). */
    staleKeepWarn: string[];
    /** True when the plan contains at least one automatic action. */
    hasActions: boolean;
}

/** Map a doctor report to the repair actions `--fix` would take. */
export function buildFixPlan(report: DoctorReport): DoctorFixPlan {
    const reinstall = [...new Set([...report.missingFiles, ...report.updateAvailable])]
        .filter(name => !report.conflicted.includes(name)) as ComponentName[];
    const refreshLib = [...new Set([...report.libMissing, ...report.libStale])];
    const stalePrune = report.stale.filter(e => e.action === 'prune').map(e => e.file);
    const staleMigrate = report.stale.filter(e => e.action === 'migrate');
    const staleKeepWarn = report.stale.filter(e => e.action === 'keep-warn').map(e => e.file);
    return {
        reinstall,
        npmDeps: report.missingNpmDeps,
        conflicted: report.conflicted,
        protected: report.userEdited,
        legacy: report.legacy,
        refreshLib,
        libProtected: report.libUserEdited,
        stalePrune,
        staleMigrate,
        staleKeepWarn,
        hasActions: reinstall.length > 0 || report.missingNpmDeps.length > 0 || refreshLib.length > 0
            || stalePrune.length > 0 || staleMigrate.length > 0,
    };
}

/**
 * An install warning as a doctor action line. The install's own advice to re-run with
 * `--overwrite` is dropped here: this command never writes over what a person edited, and
 * that flag would, so the advice would send them to the loss it exists to prevent.
 */
function doctorWarning(warning: string): string {
    const kept = warning
        .replace(FELL_BACK_ADVICE, ' — your changes are kept; merge the upstream version by hand.')
        .replace(LIB_DIFFERS_ADVICE, ' (your changes are kept; merge the upstream version by hand)');
    return `Warning: ${kept}`;
}

/**
 * Components whose edits hold a migration back. The advice names only the read-only `diff`: what
 * `update` would do to them depends on the project's overwrite setting and on whether a baseline
 * was recorded, so recommending it could cost the very edits being protected.
 */
function describeDeclined(declined: readonly string[], fromFile: string): string[] {
    if (declined.length === 0) return [];
    return [`Warning: left unchanged because of local differences from upstream: ${declined.join(', ')}. See what upstream changed with \`diff ${declined.join(' ')}\`, bring in what you need, then move ${fromFile} to the new component yourself: re-point its imports and delete it.`];
}

/** An incomplete install as action lines, so `doctor --fix` never loses the cause of a failed file. */
function describeProblems(result: Pick<InstallResult, 'failures' | 'unchecked'>): string[] {
    return [
        ...result.failures.map(f => `Warning: ${f.file ?? f.stage} — ${f.message}`),
        ...result.unchecked.map(u => `Warning: could not check ${u.name}: ${u.reason}`),
    ];
}

/**
 * Apply a fix plan: re-install missing/stale components (overwriting the stale
 * ones) and install missing npm dependencies. User-edited components are never
 * touched and legacy layouts are surfaced as a `migrate` action item rather
 * than migrated silently (migrate has its own git-clean safety guard).
 * Silent (no console output) so the MCP server can reuse it. Returns
 * human-readable descriptions of the actions taken.
 */
export async function doctorFixCore(
    cwd: string, config: Config, options: AddOptions, plan: DoctorFixPlan,
): Promise<string[]> {
    const actions: string[] = [];
    if (plan.reinstall.length > 0) {
        const result = await performInstall({
            components: plan.reinstall,
            overwrite: plan.reinstall,
            cwd, config,
            options: { ...options, yes: true },
        });
        if (result.installed.length > 0) actions.push(`Re-installed ${result.installed.length} component(s): ${result.installed.join(', ')}`);
        if (result.pruned.length > 0) actions.push(`Pruned ${result.pruned.length} obsolete file(s): ${result.pruned.join(', ')}`);
        for (const warning of result.warnings) actions.push(doctorWarning(warning));
        actions.push(...describeProblems(result));
    }
    if (plan.npmDeps.length > 0) {
        await installPackages(plan.npmDeps, { cwd });
        actions.push(`Installed npm dependencies: ${plan.npmDeps.join(', ')}`);
    }
    if (plan.refreshLib.length > 0) {
        const libDir = resolveProjectPath(cwd, aliasToProjectPath(config.aliases.utils));
        const { refreshed, warnings } = await refreshLibFiles(plan.refreshLib, libDir, cwd, options);
        if (refreshed.length > 0) actions.push(`Refreshed ${refreshed.length} lib file(s): ${refreshed.join(', ')}`);
        for (const warning of warnings) actions.push(doctorWarning(warning));
    }
    await applyStaleActions(cwd, config, options, actions);
    return actions;
}

/** The files of `name` that are on disk, with their contents. */
async function presentFiles(dir: string, name: ComponentName): Promise<[file: string, content: string][]> {
    const present: [string, string][] = [];
    for (const file of registry[name].files) {
        const p = path.join(dir, file);
        if (await fs.pathExists(p)) present.push([file, await fs.readFile(p, 'utf-8')]);
    }
    return present;
}

/**
 * True when nothing of the person's is in `name`. Files the lockfile has no record of are then
 * recorded as their own baseline, which is what lets the install refresh them.
 */
async function adoptUnedited(manifest: Manifest, dir: string, name: ComponentName, config: Config): Promise<boolean> {
    const unrecorded: [string, string][] = [];
    for (const [file, content] of await presentFiles(dir, name)) {
        if (!isUnedited(manifest, file, content, getPrefix(config), config.aliases.utils)) return false;
        if (fileStatus(manifest, file, content) === 'untracked') unrecorded.push([file, content]);
    }
    for (const [file, content] of unrecorded) recordFile(manifest, file, content, name);
    return true;
}

/**
 * What a migration may do about the components its install declined. `refresh`: nothing of the
 * person's is in them, they are only outdated.
 * `blocking`: upstream has moved past what they were built on, or nothing records what that was.
 * The rest carry the person's edits on top of what upstream ships today, so the move proceeds
 * around them, as `add` would.
 */
async function sortDeclined(
    names: readonly ComponentName[], cwd: string, config: Config, options: AddOptions,
): Promise<{ refresh: ComponentName[]; blocking: ComponentName[] }> {
    const refresh: ComponentName[] = [];
    const blocking: ComponentName[] = [];
    if (names.length === 0) return { refresh, blocking };
    const manifest = await readManifest(cwd);
    const targets = resolveInstallTargets(cwd, config);
    for (const name of names) {
        const dir = targetDirFor(targets, kindOf(name));
        if (await adoptUnedited(manifest, dir, name, config)) refresh.push(name);
        else if (!await builtOnCurrentUpstream(manifest, dir, name, config, options)) blocking.push(name);
    }
    if (refresh.length > 0) await writeManifest(cwd, manifest);
    return { refresh, blocking };
}

/** True when every file of `name` is present and its recorded baseline is what upstream ships now. */
async function builtOnCurrentUpstream(
    manifest: Manifest, dir: string, name: ComponentName, config: Config, options: AddOptions,
): Promise<boolean> {
    for (const file of registry[name].files) {
        const baseline = manifest.files[file]?.sha256;
        if (!baseline || !await fs.pathExists(path.join(dir, file))) return false;
        try {
            const upstream = await fetchAndTransform(file, options, config.aliases.utils, getPrefix(config), kindOf(name));
            if (hashContent(upstream) !== baseline) return false;
        } catch {
            // An upstream that cannot be fetched cannot vouch for the file.
            return false;
        }
    }
    return true;
}

/** The old file is deleted by a migration, so one that may carry edits is left for the person to move. */
async function describeEditedSource(
    move: ComponentMove, cwd: string, config: Config, targetDir: string,
): Promise<string[]> {
    const source = path.join(targetDir, move.fromFile);
    if (!await fs.pathExists(source)) return [];
    const content = await fs.readFile(source, 'utf-8');
    if (isUnedited(await readManifest(cwd), move.fromFile, content, getPrefix(config), config.aliases.utils)) return [];
    return [`Warning: ${move.fromFile} has your changes. Bring them into ${move.toComponent}, then re-point its imports and delete it yourself.`];
}

/**
 * Migrate relocated components (install the new component, re-point consumer
 * imports, prune the old file) and delete pristine stale files the registry no
 * longer ships. Re-collects the stale report HERE — after the component
 * reinstalls above — so the import graph it classifies against is current (a
 * just-reinstalled component importing `sub/x` no longer protects the old `x`).
 * Stale files are removed from the manifest too so a later run doesn't re-detect
 * them.
 */
async function migrateOneMove(
    move: StaleEntry['move'], cwd: string, config: Config, options: AddOptions, targetDir: string, actions: string[],
): Promise<void> {
    if (!move) return;
    // An overwrite writes the whole closure, so the first pass overwrites nothing; a second one
    // then names only the declined components that are merely outdated.
    const request = { components: [move.toComponent], cwd, config, options: { ...options, yes: true } };
    let result = await performInstall(request);
    const { refresh, blocking } = await sortDeclined(result.declined, cwd, config, options);
    if (refresh.length > 0) {
        const first = result;
        const second = await performInstall({ ...request, overwrite: refresh });
        // The second pass does not retry what it finds already present, so a lib or npm failure of
        // the first one is still a failure of this move.
        result = {
            ...second,
            installed: [...first.installed, ...second.installed],
            warnings: [...new Set([...first.warnings, ...second.warnings])],
            failures: [...first.failures, ...second.failures],
            unchecked: [...first.unchecked, ...second.unchecked],
        };
    }
    const conflicted = await componentsWithConflictMarkers(resolveInstallTargets(cwd, config), resolveDependencies([move.toComponent]));
    const problems = [...new Set([
        ...await describeEditedSource(move, cwd, config, targetDir),
        ...describeProblems(result),
        ...describeDeclined(blocking.filter(name => !conflicted.includes(name)), move.fromFile),
        ...conflicted.map(name => `Warning: ${name} still holds conflict markers. Resolve them, then run \`doctor --fix\` again.`),
    ])];
    const warnings = result.warnings.map(doctorWarning);
    if (problems.length > 0) {
        // The replacement cannot be relied on yet: keep the old file and its imports.
        actions.push(`Did not migrate ${move.fromFile} → ${move.toComponent}; the old file and its imports are unchanged.`, ...problems, ...warnings);
        return;
    }
    const rewritten = await rewriteMovedImports(cwd, move);
    if (await isStillImported(cwd, targetDir, config.aliases.ui || 'src/components/ui', move.fromFile)) {
        const repointed = rewritten.length ? ` (already re-pointed: ${rewritten.join(', ')})` : '';
        actions.push(`Did not remove ${move.fromFile}: something still imports it${repointed}. Point that import at ${move.toComponent}, then delete the file.`, ...warnings);
        return;
    }
    await fs.remove(path.join(targetDir, move.fromFile));
    actions.push(
        `Migrated ${move.fromFile} → ${move.toComponent} component` +
        (result.installed.includes(move.toComponent) ? ` (installed ${move.toComponent})` : '') +
        (rewritten.length ? `; re-pointed ${rewritten.length} import(s)` : '') +
        `; removed the old file.`,
        ...warnings,
    );
}

async function pruneStaleFiles(toPrune: string[], cwd: string, targetDir: string, actions: string[]): Promise<void> {
    if (toPrune.length === 0) return;
    const manifest = await readManifest(cwd);
    for (const file of toPrune) {
        await fs.remove(path.join(targetDir, file));
        removeFiles(manifest, [file]);
    }
    try {
        await writeManifest(cwd, manifest);
    } catch (err: unknown) {
        actions.push(`Warning: could not update components.lock.json: ${err instanceof Error ? err.message : String(err)}`);
    }
    actions.push(`Removed ${toPrune.length} stale file(s) the registry no longer ships: ${toPrune.join(', ')}`);
}

async function applyStaleActions(
    cwd: string, config: Config, options: AddOptions, actions: string[],
): Promise<void> {
    const targetDir = resolveProjectPath(cwd, aliasToProjectPath(config.aliases.ui || 'src/components/ui'));
    const uiAlias = config.aliases.ui || 'src/components/ui';
    const scan = (): ReturnType<typeof collectStaleReport> =>
        collectStaleReport(targetDir, cwd, getPrefix(config), config.aliases.utils, uiAlias);

    // Migrate moves first (they install + re-point imports), then re-scan so the
    // prune list reflects the post-migration import graph.
    let { entries } = await scan();
    for (const entry of entries.filter(e => e.action === 'migrate')) {
        await migrateOneMove(entry.move, cwd, config, options, targetDir, actions);
    }

    ({ entries } = await scan());
    await pruneStaleFiles(entries.filter(e => e.action === 'prune').map(e => e.file), cwd, targetDir, actions);
    for (const entry of entries.filter(e => e.action === 'keep-warn')) {
        actions.push(`Warning: ${entry.file} is a stale shadcn file you still import — update the import to its new location, then delete it.`);
    }
}

export interface RefreshLibInput {
    /** Specific lib file paths to refresh (default: all required by installed components + core). */
    files?: string[];
    /** Also overwrite lib files the user customized (normally protected). */
    force?: boolean;
    /** Report the target set without writing. */
    dryRun?: boolean;
}

export interface RefreshLibResult {
    refreshed: string[];
    /** Files that would be refreshed (always populated; equals `refreshed` unless dryRun). */
    targets: string[];
    /** Customized lib files left untouched (only when not forcing). */
    protectedFiles: string[];
    warnings: string[];
}

/**
 * Split an explicit `files` list by the same rule the drift scan uses: a
 * customized file is protected unless `force`, however the target set was
 * chosen (I7). A path that escapes the lib dir stays a target so
 * `refreshLibFiles` refuses it with its path-guard warning; a file that could
 * not be read for any other reason is protected, never overwritten blind.
 */
async function splitExplicitFiles(
    files: readonly string[], libDir: string, manifest: Manifest, options: AddOptions, force: boolean | undefined,
): Promise<{ targets: string[]; protectedFiles: string[] }> {
    const targets: string[] = [];
    const protectedFiles: string[] = [];
    for (const file of files) {
        if (await isProtectedExplicit(file, libDir, manifest, options, force)) protectedFiles.push(file);
        else targets.push(file);
    }
    return { targets, protectedFiles };
}

async function isProtectedExplicit(
    file: string, libDir: string, manifest: Manifest, options: AddOptions, force: boolean | undefined,
): Promise<boolean> {
    try {
        return await classifyLibFile(file, libDir, manifest, options) === 'userEdited' && !force;
    } catch (err: unknown) {
        return !(err instanceof Error && err.message.startsWith(PATH_GUARD));
    }
}

/**
 * Reconcile shared lib files with the registry. Without `files`, refreshes the
 * safe set (pristine-but-stale + missing) and, with `force`, also the customized
 * ones. An explicit `files` list only chooses WHICH files to consider: a
 * customized one in it is still protected unless `force` — the same contract the
 * README, `--help` and the MCP description promise. Powers the `refresh_lib` MCP
 * verb so the "lib file differs" warning is actionable through the tooling
 * (report B3).
 */
export async function refreshLibCore(
    cwd: string, config: Config, options: AddOptions, input: RefreshLibInput,
): Promise<RefreshLibResult> {
    const libDir = resolveProjectPath(cwd, aliasToProjectPath(config.aliases.utils));
    const manifest = await readManifest(cwd);

    let targets: string[];
    let protectedFiles: string[];
    if (input.files && input.files.length > 0) {
        ({ targets, protectedFiles } = await splitExplicitFiles(input.files, libDir, manifest, options, input.force));
    } else {
        const installed = await installedComponents(cwd, resolveInstallTargets(cwd, config));
        const drift = await collectLibDrift(libDir, installed, manifest, options);
        targets = [...new Set([...drift.stale, ...drift.missing, ...(input.force ? drift.userEdited : [])])];
        protectedFiles = input.force ? [] : drift.userEdited;
    }

    if (input.dryRun) {
        return { refreshed: [], targets, protectedFiles, warnings: [] };
    }
    const { refreshed, warnings } = await refreshLibFiles(targets, libDir, cwd, options);
    return { refreshed, targets, protectedFiles, warnings };
}

function printSection(title: string, items: string[], colorFn: (s: string) => string): void {
    if (items.length === 0) return;
    console.log('\n' + chalk.bold(title) + chalk.gray(` (${items.length})`));
    for (const item of items) console.log('  ' + colorFn(item));
}

const CONFLICT_SECTION = 'Unresolved conflict markers (resolve them before building):';

function printReport(report: DoctorReport): void {
    printSection(CONFLICT_SECTION, report.conflicted, chalk.red);
    printSection('Partially installed (missing files):', report.missingFiles, chalk.yellow);
    printSection('Locally modified (your edits — `update` will 3-way merge upstream changes into them):', report.userEdited, chalk.yellow);
    printSection('Update available (newer registry version):', report.updateAvailable, chalk.cyan);
    printSection('Legacy single-file layout — run `migrate`:', report.legacy, chalk.magenta);
    printSection('Could not check (registry unreachable):', report.unchecked, chalk.red);
    printSection('Missing npm dependencies:', report.missingNpmDeps, chalk.red);
    printSection('Shared lib files behind the registry:', report.libStale, chalk.cyan);
    printSection('Shared lib files missing:', report.libMissing, chalk.yellow);
    printSection('Shared lib files you customized (protected):', report.libUserEdited, chalk.yellow);
    printSection('Stale files the registry no longer ships (will be removed):',
        report.stale.filter(e => e.action === 'prune').map(e => e.file), chalk.cyan);
    printSection('Relocated to a new component (will be migrated):',
        report.stale.filter(e => e.action === 'migrate').map(e => `${e.file} → ${e.move?.toComponent}`), chalk.cyan);
    printSection('Stale files you still import (update the import, then delete):',
        report.stale.filter(e => e.action === 'keep-warn').map(e => e.file), chalk.yellow);
    printBreakingChanges(report.updateAvailable as ComponentName[]);
    console.log('');
}

function printFixPlan(plan: DoctorFixPlan): void {
    printSection(CONFLICT_SECTION, plan.conflicted, chalk.red);
    printSection('Would re-install from the registry:', plan.reinstall, chalk.cyan);
    printSection('Would install npm dependencies:', plan.npmDeps, chalk.cyan);
    printSection('Would refresh shared lib files:', plan.refreshLib, chalk.cyan);
    printSection('Would remove stale files:', plan.stalePrune, chalk.cyan);
    printSection('Would migrate relocated components:', plan.staleMigrate.map(e => `${e.file} → ${e.move?.toComponent}`), chalk.cyan);
    printSection('Protected (your edits — review with `diff <name>`):', plan.protected, chalk.yellow);
    printSection('Protected lib files (your edits):', plan.libProtected, chalk.yellow);
    printSection('Stale files you still import (manual):', plan.staleKeepWarn, chalk.yellow);
    printSection('Legacy layout — run `npx @gilav21/shadcn-angular migrate`:', plan.legacy, chalk.magenta);
    console.log('');
}

/** Healthy apart from user edits (which `--fix` deliberately never repairs). */
function cleanExceptUserEdits(report: DoctorReport): boolean {
    return report.missingFiles.length === 0 && report.updateAvailable.length === 0
        && report.unchecked.length === 0 && report.missingNpmDeps.length === 0 && report.legacy.length === 0
        && report.conflicted.length === 0
        && report.libStale.length === 0 && report.libMissing.length === 0
        && !report.stale.some(e => e.action === 'prune' || e.action === 'migrate');
}

export interface DoctorOptions extends AddOptions {
    fix?: boolean;
}

async function runFix(
    cwd: string, config: Config, options: DoctorOptions, report: DoctorReport,
): Promise<void> {
    const plan = buildFixPlan(report);
    if (!plan.hasActions) {
        // "Nothing to repair" holds only when nothing is wrong beyond edits kept on purpose: a
        // component that could not be checked is a problem --fix cannot act on, not a clean bill.
        if (cleanExceptUserEdits(report)) {
            console.log(chalk.green('\nNothing to repair — only locally modified components remain (protected).'));
            printFixPlan(plan);
            return;
        }
        console.log(chalk.yellow('\nNothing doctor --fix can repair automatically.'));
        printFixPlan(plan);
        printSection('Could not check (registry unreachable):', report.unchecked, chalk.red);
        process.exit(1);
    }
    const actions = await doctorFixCore(cwd, config, options, plan);
    for (const action of actions) console.log(chalk.green('  ✔ ') + action);

    const after = await collectDoctorReport(cwd, config, options);
    if (cleanExceptUserEdits(after)) {
        console.log(chalk.green('\nAll repairable issues fixed.'));
        if (after.userEdited.length > 0) {
            printSection('Still locally modified (protected):', after.userEdited, chalk.yellow);
            console.log('');
        }
        return;
    }
    console.log(chalk.red('\nSome issues remain after fixing:'));
    printReport(after);
    process.exit(1);
}

export async function doctor(options: DoctorOptions): Promise<void> {
    const cwd = process.cwd();
    const config = await getConfig(cwd);
    if (!config) {
        console.log(chalk.red('Error: components.json not found.'));
        console.log(chalk.dim('Run `npx @gilav21/shadcn-angular init` first.'));
        process.exit(1);
    }
    if (!options.registry && config.registry) options.registry = config.registry;

    const report = await collectDoctorReport(cwd, config, options);

    if (report.ok) {
        console.log(chalk.green('\nAll installed components are healthy.'));
        return;
    }
    if (options.dryRun) {
        console.log(chalk.bold('\nDry run — doctor --fix would do the following:'));
        printFixPlan(buildFixPlan(report));
        return;
    }
    if (options.fix) {
        await runFix(cwd, config, options, report);
        return;
    }
    printReport(report);
    const managed = [config.aliases.ui, config.aliases.blocks]
        .filter((a): a is string => Boolean(a))
        .map(a => resolveProjectPath(cwd, aliasToProjectPath(a)));
    await printBreakingUsages(report.updateAvailable as ComponentName[], cwd, managed, getPrefix(config));
    process.exit(1);
}

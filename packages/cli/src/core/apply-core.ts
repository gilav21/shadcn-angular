/**
 * Silent, non-exiting engine behind the `apply` command. Everything here is
 * safe to call from a non-TTY context (the MCP `apply_addon` tool): it performs
 * no prompts, writes nothing to stdout, and signals failure by throwing
 * {@link ApplyError} instead of `process.exit`. The interactive CLI layer
 * (`commands/apply.ts`) reuses these helpers and adds prompts/printing on top.
 */
import path from 'node:path';
import fs from 'fs-extra';
import { registry, type AddonAttachKind, type ComponentName } from '../registry/index.js';
import { getPrefix, type Config } from '../utils/config.js';
import { DEFAULT_PREFIX, rewriteTemplateTags } from '../utils/prefix.js';
import { printable } from '../registry/load.js';
import { aliasToProjectPath, resolveProjectPath } from '../utils/paths.js';
import { performInstall, type InstallFailure } from './install.js';
import type { UncheckedComponent } from './plan.js';
import { resolveTestInstall } from '../utils/test-runner.js';
import { emptyMergeReport, type MergeReport } from './merge.js';
import {
    parseAttachSymbol,
    addonImportModule,
    missingBaseFiles,
    findTemplateInstances,
    insertSelectorAtInstances,
    decideInstances,
    type ApplyOptions,
    type TemplateInstance,
} from './apply-wire.js';
import { collectAppScripts, readSource } from './app-components.js';
import {
    loadTypeScript,
    readComponentSource,
    wireComponent,
    type ComponentSource,
    type SourceComponent,
} from './component-source.js';

/** Hard failure in the apply pipeline (bad addon, incompatible base). */
export class ApplyError extends Error {}

export interface AddonInfo {
    readonly name: ComponentName;
    readonly parent: string;
    readonly tag: string;
    readonly selector: string;
    /** Whether `apply` wires the addon into templates or only reports its import. */
    readonly kind: AddonAttachKind;
    /** For an import-only addon: how to use the symbol (`attach.snippet`), as the manifest wrote it. */
    readonly usage?: string;
    readonly symbol: string;
    readonly module: string;
    readonly requiresBaseFiles: readonly string[];
}

/** A component targeted for wiring + where its template is. A file can hold more than one. */
export interface Target {
    readonly className: string;
    readonly tsPath: string;
    readonly templatePath: string; // === tsPath for inline templates
    readonly inline: boolean;
}

/** Per-component wiring outcome. `snippet` means it fell back to manual wiring. */
export interface WiredTarget {
    readonly className: string;
    readonly wired: number;
    readonly snippet: boolean;
}

export interface WireResult {
    readonly targets: WiredTarget[];
    readonly totalWired: number;
}

/**
 * Resolve an addon key to its attach metadata, throwing on a non-addon. The
 * base tag carries the consumer's configured `prefix` (from `init --prefix`),
 * because a prefixed install rewrites `<ui-{parent}>` to `<{prefix}-{parent}>`
 * — otherwise the app scan finds nothing and `apply` is a silent no-op. The
 * `attach.selector` is a camelCase attribute directive selector that the prefix
 * transform never touches, so it stays canonical regardless of prefix.
 */
export function resolveAddonInfo(addonName: string, uiAlias: string, prefix: string = DEFAULT_PREFIX): AddonInfo {
    const entry = registry[addonName as ComponentName];
    if (entry?.type !== 'addon' || !entry.attach || !entry.parent) {
        const available = Object.values(registry).filter(c => c.type === 'addon').map(c => c.name);
        throw new ApplyError(`"${addonName}" is not an addon. Available addons: ${available.join(', ') || '(none)'}`);
    }
    return {
        kind: attachKind(addonName, entry.attach.kind),
        // The installed files' tags carry the prefix; the manifest's usage text names `<ui-…>`.
        usage: entry.attach.snippet === undefined ? undefined : rewriteTemplateTags(entry.attach.snippet, prefix),
        name: addonName as ComponentName,
        parent: entry.parent,
        tag: `${prefix}-${entry.parent}`,
        selector: entry.attach.selector,
        symbol: parseAttachSymbol(entry.attach.import),
        module: addonImportModule(uiAlias, entry.parent, addonName),
        requiresBaseFiles: entry.requiresBaseFiles ?? [],
    };
}

/**
 * The attach kind of a manifest entry. The live manifest can name a kind a
 * newer CLI introduced; this one must not guess how to wire it, so it refuses
 * the addon (and only the addon: the registry stays loadable).
 */
function attachKind(addonName: string, kind: string | undefined): AddonAttachKind {
    if (kind === undefined || kind === 'directive') return 'directive';
    if (kind === 'import') return 'import';
    throw new ApplyError(
        `"${addonName}" needs a newer CLI: this version does not know how to apply an addon of kind "${printable(kind)}". ` +
        `Run \`npx @gilav21/shadcn-angular@latest apply ${addonName}\` instead.`,
    );
}

/** An apply option that only selects where a directive addon is wired. */
export type TargetingOption = 'scan' | 'all' | 'class' | 'id';

/**
 * The targeting options an import-only addon ignores: it is wired into no
 * component, so setting one is a mistake worth reporting rather than silently
 * dropping. Bare option names; the CLI prints them as `--flag`s.
 */
export function ignoredOptions(options: Pick<ApplyOptions, TargetingOption>): TargetingOption[] {
    return (['scan', 'all', 'class', 'id'] as const).filter(f => options[f]);
}

/** The line a consumer adds to use the addon's exported symbol. */
export function addonImportLine(addon: AddonInfo): string {
    return `import { ${addon.symbol} } from '${addon.module}';`;
}

/**
 * The addon's required contract files that the installed base is missing.
 * Compatibility is a capability check (file presence), not a version/hash — an
 * edited base is still compatible while it ships the contract.
 */
export function missingBaseFilesFor(addon: AddonInfo, uiDir: string): string[] {
    return missingBaseFiles(addon.requiresBaseFiles, f => fs.existsSync(path.join(uiDir, f)));
}

type Ts = NonNullable<ReturnType<typeof loadTypeScript>>;

/** The TypeScript that reads the app's components; {@link ApplyError} when there is none. */
export function requireTypeScript(root: string): Ts {
    const ts = loadTypeScript(root);
    if (ts) return ts;
    throw new ApplyError('apply reads your components with TypeScript, and none could be loaded. Install it (npm i -D typescript) and re-run.');
}

/** Every file that may declare an app component, whatever it is named (Angular 20 writes `app.ts`). */
export async function collectComponentFiles(root: string, managed: string[]): Promise<string[]> {
    const files = await collectAppScripts(root, managed);
    return files.filter(file => !/\.(spec|stories|d)\.ts$/.test(file));
}

/** Every component `tsPath` declares that has a template; none for a file that cannot be read. */
export async function toTargets(ts: Ts, tsPath: string): Promise<Target[]> {
    const source = await readSource(tsPath);
    if (!source?.includes('Component')) return [];
    const targets: Target[] = [];
    for (const component of readComponentSource(ts, tsPath, source).components) {
        const { className, templateUrl } = component;
        if (!templateUrl && !component.template && !component.opaqueTemplate) continue;
        const templatePath = templateUrl ? path.resolve(path.dirname(tsPath), templateUrl) : tsPath;
        targets.push({ className, tsPath, templatePath, inline: !templateUrl });
    }
    return targets;
}

async function allTargets(ts: Ts, files: string[]): Promise<Target[]> {
    const targets: Target[] = [];
    for (const file of files) targets.push(...await toTargets(ts, file));
    return targets;
}

/** A target as its files read now: an earlier one in the same file may have rewritten it. */
export interface OpenTarget {
    readonly source: string;
    readonly parsed: ComponentSource;
    readonly component: SourceComponent;
    /** Undefined when the template's text cannot be told or read. */
    readonly template: string | undefined;
}

export async function openTarget(ts: Ts, target: Target): Promise<OpenTarget | null> {
    const source = await readSource(target.tsPath);
    if (source === null) return null;
    const parsed = readComponentSource(ts, target.tsPath, source);
    const component = parsed.components.find(c => c.className === target.className);
    if (!component) return null;

    let template: string | undefined;
    if (!target.inline) template = await readSource(target.templatePath) ?? undefined;
    else if (component.template) template = source.slice(component.template.start, component.template.end);
    return { source, parsed, component, template };
}

/** What wiring one target writes: nothing when it is already wired. */
export interface TargetEdit {
    readonly files: readonly (readonly [file: string, content: string])[];
    readonly wired: number;
}

/** Null when it cannot be wired: no readable template, or no `imports` array to add the directive to. */
export function editTarget(
    addon: AddonInfo, target: Target, open: OpenTarget, instances: TemplateInstance[],
): TargetEdit | null {
    const { source, parsed, component, template } = open;
    if (template === undefined) return null;
    const edited = insertSelectorAtInstances(template, instances, addon.selector);
    const wiredSource = wireComponent(source, parsed, component, {
        symbol: addon.symbol, module: addon.module, template: target.inline ? edited.content : undefined,
    });
    if (wiredSource === null) return null;

    const files: (readonly [string, string])[] = [];
    if (!target.inline && edited.content !== template) files.push([target.templatePath, edited.content]);
    if (wiredSource !== source) files.push([target.tsPath, wiredSource]);
    return { files, wired: edited.wired };
}

export async function saveTargetEdit({ files }: TargetEdit): Promise<void> {
    for (const [file, content] of files) await fs.writeFile(file, content);
}

export interface TagScan {
    readonly usages: { readonly target: Target; readonly count: number }[];
    /** Components whose template could not be read: whether they use the tag is not known. */
    readonly unread: Target[];
}

export async function componentsUsingTag(ts: Ts, files: string[], tag: string): Promise<TagScan> {
    const scan: TagScan = { usages: [], unread: [] };
    for (const target of await allTargets(ts, files)) {
        const template = (await openTarget(ts, target))?.template;
        if (template === undefined) {
            scan.unread.push(target);
            continue;
        }
        const count = findTemplateInstances(template, tag).length;
        if (count > 0) scan.usages.push({ target, count });
    }
    return scan;
}

/** The targets whose class is one of `names`. */
export async function targetsNamed(ts: Ts, files: string[], names: ReadonlySet<string>): Promise<Target[]> {
    return (await allTargets(ts, files)).filter(target => names.has(target.className));
}

/**
 * Select target files non-interactively: explicit class names if given, else
 * every app-code component that uses the base tag (the `--yes`/scan-all path), and every one whose
 * template cannot be read, so its outcome says to wire it by hand.
 */
async function selectTargetsSilent(
    ts: Ts, addon: AddonInfo, components: string[], root: string, managed: string[],
): Promise<Target[]> {
    const files = await collectComponentFiles(root, managed);
    if (components.length > 0) return targetsNamed(ts, files, new Set(components));
    const { usages, unread } = await componentsUsingTag(ts, files, addon.tag);
    return [...usages.map(u => u.target), ...unread];
}

/** Wire one target silently; returns its outcome (0 wired + snippet on ambiguity). */
async function wireOneTarget(ts: Ts, addon: AddonInfo, target: Target, options: ApplyOptions): Promise<WiredTarget> {
    const byHand = { className: target.className, wired: 0, snippet: true };
    const open = await openTarget(ts, target);
    if (open?.template === undefined) return byHand;
    const instances = findTemplateInstances(open.template, addon.tag);

    // Non-interactive (`yes: true`): an explicit flag filters; otherwise every
    // unwired instance is wired (never a prompt). Snippet only when a filter
    // matched nothing or the component has no imports[] to edit.
    const decision = decideInstances(addon.selector, instances, { ...options, yes: true });
    if (decision.kind !== 'instances') return byHand;

    const edit = editTarget(addon, target, open, decision.instances);
    if (!edit) return byHand;
    // No instance of the tag means the directive would be imported for nothing.
    if (!options.dryRun && instances.length > 0) await saveTargetEdit(edit);
    return { className: target.className, wired: edit.wired, snippet: false };
}

/** Select and wire targets silently (no prompts, no stdout). */
export async function wireAddonCore(
    addon: AddonInfo, components: string[], options: ApplyOptions, root: string, managed: string[],
): Promise<WireResult> {
    // Whatever the caller: an import-only symbol on the parent tag breaks the build.
    if (addon.kind === 'import') return { targets: [], totalWired: 0 };
    const ts = requireTypeScript(root);
    const targets = await selectTargetsSilent(ts, addon, components, root, managed);
    const wired: WiredTarget[] = [];
    let totalWired = 0;
    for (const target of targets) {
        const outcome = await wireOneTarget(ts, addon, target, options);
        wired.push(outcome);
        totalWired += outcome.wired;
    }
    return { targets: wired, totalWired };
}

export interface ApplyCoreResult {
    readonly addon: string;
    /** `'import'`: nothing was wired (by design); `snippet.import` is the line to add. */
    readonly kind: AddonAttachKind;
    /** Import-only addons: the component names, then the `scan` / `all` / `class` / `id` option names, that were ignored, if any. */
    readonly ignored?: readonly string[];
    readonly installed: boolean;
    readonly targets: WiredTarget[];
    readonly totalWired: number;
    /** Per-file merge outcomes from installing the base/addon (conflicts surface here). */
    readonly mergeReport: MergeReport;
    /** What the install of the base/addon could not do; non-empty means the run is incomplete. */
    readonly failures: InstallFailure[];
    readonly unchecked: UncheckedComponent[];
    /** The paste snippet — always available so callers can show manual wiring. */
    readonly snippet: ApplySnippet;
}

/**
 * Manual wiring: the import line, plus for a directive addon the attribute
 * (`selector`) to put on the base tag (`tag`). An import-only addon has neither,
 * and may say how to use the symbol (`usage`).
 */
export interface ApplySnippet {
    readonly import: string;
    /** Import-only addons that declare it: how to use the symbol once imported. */
    readonly usage?: string;
    readonly selector?: string;
    readonly tag?: string;
}

/**
 * Full non-interactive apply: install the addon (and base) if missing, verify
 * the base provides the addon's contract, then wire it into the chosen targets.
 * Throws {@link ApplyError} for hard failures; never prompts or exits.
 */
export async function applyCore(
    addonName: string, components: string[], options: ApplyOptions, cwd: string, config: Config,
): Promise<ApplyCoreResult> {
    const uiAlias = config.aliases.ui || 'src/components/ui';
    const addon = resolveAddonInfo(addonName, uiAlias, getPrefix(config));

    // An import-only addon's selector is no attribute: handing it out with the
    // tag would invite the very template edit apply refuses to make.
    const snippet = applySnippet(addon);
    let installed = false;
    let mergeReport = emptyMergeReport();
    let failures: InstallFailure[] = [];
    let unchecked: UncheckedComponent[] = [];
    if (!options.dryRun) {
        // Ship the addon's tests when the project opted into shipped tests
        // (persisted by a prior `add --include-tests`), matching `add`.
        const { includeTests, runner } = await resolveTestInstall(config, { yes: options.yes, dryRun: options.dryRun }, cwd);
        const installResult = await performInstall({ components: [addon.name], cwd, config, options, includeTests, testRunner: runner });
        installed = true;
        mergeReport = installResult.mergeReport;
        failures = installResult.failures;
        unchecked = installResult.unchecked;
        if (failures.length > 0 || unchecked.length > 0) {
            // Wiring an addon that is only partly on disk would break the app, and the
            // missing-contract check below would blame the base for what is a failed write.
            return { addon: addon.name, kind: addon.kind, installed: false, targets: [], totalWired: 0, mergeReport, failures, unchecked, snippet };
        }

        const uiDir = resolveProjectPath(cwd, aliasToProjectPath(uiAlias));
        const missing = missingBaseFilesFor(addon, uiDir);
        if (missing.length > 0) {
            throw new ApplyError(
                `Your ${addon.parent} predates the ${addon.name} addon — it is missing the contract file(s): ${missing.join(', ')}. ` +
                `Run \`update ${addon.parent}\` (you own the source — review the changes), then re-apply.`,
            );
        }
    }

    // An import-only addon has no tag to wire; snippet.import is the whole answer.
    if (addon.kind === 'import') {
        const ignored = [...components, ...ignoredOptions(options)];
        return {
            addon: addon.name, kind: addon.kind, ...(ignored.length > 0 ? { ignored } : {}),
            installed, targets: [], totalWired: 0, mergeReport, failures, unchecked, snippet,
        };
    }
    const result = await wireAddonCore(addon, components, options, cwd, managedDirs(config, cwd));
    return { addon: addon.name, kind: addon.kind, installed, ...result, mergeReport, failures, unchecked, snippet };
}

/**
 * The manual-wiring snippet. An import-only addon's selector is no attribute:
 * handing it out with the tag would invite the very template edit apply
 * refuses to make.
 */
function applySnippet(addon: AddonInfo): ApplySnippet {
    const line = addonImportLine(addon);
    if (addon.kind === 'directive') return { import: line, selector: addon.selector, tag: addon.tag };
    return addon.usage === undefined ? { import: line } : { import: line, usage: addon.usage };
}

/** The ui/blocks folders the CLI manages, which are never wiring targets. */
export function managedDirs(config: Config, cwd: string): string[] {
    return [config.aliases.ui, config.aliases.blocks]
        .filter((a): a is string => Boolean(a))
        .map(a => resolveProjectPath(cwd, aliasToProjectPath(a)));
}

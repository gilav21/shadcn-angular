/**
 * Silent, non-exiting engine behind the `apply` command. Everything here is
 * safe to call from a non-TTY context (the MCP `apply_addon` tool): it performs
 * no prompts, writes nothing to stdout, and signals failure by throwing
 * {@link ApplyError} instead of `process.exit`. The interactive CLI layer
 * (`commands/apply.ts`) reuses these helpers and adds prompts/printing on top.
 */
import path from 'node:path';
import fs from 'fs-extra';
import { registry, type ComponentName } from '../registry/index.js';
import { getPrefix, type Config } from '../utils/config.js';
import { DEFAULT_PREFIX } from '../utils/prefix.js';
import { aliasToProjectPath, resolveProjectPath } from '../utils/paths.js';
import { performInstall, type InstallFailure } from './install.js';
import type { UncheckedComponent } from './plan.js';
import { resolveTestInstall } from '../utils/test-runner.js';
import { emptyMergeReport, type MergeReport } from './merge.js';
import type { ApplyOptions } from './apply-wire.js';
import {
    parseAttachSymbol,
    addonImportModule,
    missingBaseFiles,
    findTemplateInstances,
    insertSelectorAtInstances,
    wireDirectiveImport,
    resolveTemplateLocation,
    decideInstances,
} from './apply-wire.js';

/** Hard failure in the apply pipeline (bad addon, incompatible base). */
export class ApplyError extends Error {}

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.angular', 'coverage', '.vscode']);

/** Hosts written for tests and stories: read for breaking changes, never wired by `apply`. */
const TEST_OR_STORY = /\.(?:spec|test|cy|stories)\.ts$/;

// Comments and string literals, matched left to right so a quote inside one never opens another.
const NOT_CODE = new RegExp([
    String.raw`\/\*[\s\S]*?\*\/`,
    String.raw`\/\/[^\n]*`,
    '`[^`\\\\]*(?:\\\\[\\s\\S][^`\\\\]*)*`',
    String.raw`'[^'\\\n]*(?:\\.[^'\\\n]*)*'`,
    String.raw`"[^"\\\n]*(?:\\.[^"\\\n]*)*"`,
].join('|'), 'g');

const DECORATOR = /@(?:[\w$]+\.)?Component\s*\(/;

export interface AddonInfo {
    readonly name: ComponentName;
    readonly parent: string;
    readonly tag: string;
    readonly selector: string;
    readonly symbol: string;
    readonly module: string;
    readonly requiresBaseFiles: readonly string[];
}

/** A component file targeted for wiring + its resolved template source. */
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
 * The addon's required contract files that the installed base is missing.
 * Compatibility is a capability check (file presence), not a version/hash — an
 * edited base is still compatible while it ships the contract.
 */
export function missingBaseFilesFor(addon: AddonInfo, uiDir: string): string[] {
    return missingBaseFiles(addon.requiresBaseFiles, f => fs.existsSync(path.join(uiDir, f)));
}

/** Every `.ts` file of the app, whatever it is named: Angular 20 writes `app.ts`, not `app.component.ts`. */
export async function collectAppSources(root: string, managed: string[]): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
        let entries: fs.Dirent[];
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            return; // unreadable dir — skip
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (SKIP_DIRS.has(entry.name) || managed.includes(full)) continue;
                await walk(full);
            } else if (entry.name.endsWith('.ts')) {
                out.push(full);
            }
        }
    };
    await walk(root);
    return out;
}

/** The class under the decorator, exported or not; without one in sight, the exported class. */
function classNameOf(decorated: string, source: string): string | null {
    const declared = /\bclass\s+([A-Za-z_$][\w$]*)/.exec(decorated) ?? /export\s+class\s+([A-Za-z_$][\w$]*)/.exec(source);
    return declared?.[1] ?? null;
}

function templatePathFor(tsPath: string, source: string): { templatePath: string; inline: boolean } | null {
    const loc = resolveTemplateLocation(source);
    if (!loc) return null;
    if (loc.inline) return { templatePath: tsPath, inline: true };
    const external = path.resolve(path.dirname(tsPath), loc.templateUrl);
    // Generators and code samples name templates that are not there; the file itself still reads.
    if (!fs.existsSync(external)) return { templatePath: tsPath, inline: true };
    return { templatePath: external, inline: false };
}

/** Build a Target from a `.ts` path, or null if it declares no component with a template. */
export async function toTarget(tsPath: string): Promise<Target | null> {
    const source = await fs.readFile(tsPath, 'utf-8');
    const code = source.replace(NOT_CODE, '');
    const decorator = DECORATOR.exec(code);
    // A sample or a generator names `@Component` only inside a string. A `.component.ts` is always read.
    if (!decorator && !tsPath.endsWith('.component.ts')) return null;
    const className = classNameOf(decorator ? code.slice(decorator.index) : '', source);
    const tpl = templatePathFor(tsPath, source);
    if (!className || !tpl) return null;
    return { className, tsPath, templatePath: tpl.templatePath, inline: tpl.inline };
}

export async function readTemplate(target: Target, tsSource: string): Promise<string> {
    return target.inline ? tsSource : fs.readFile(target.templatePath, 'utf-8');
}

/** The files `apply` may wire an addon into: the app's own, not its test or story hosts. */
export async function collectWirableSources(root: string, managed: string[]): Promise<string[]> {
    return (await collectAppSources(root, managed)).filter((file) => !TEST_OR_STORY.test(file));
}

export async function componentsUsingTag(files: string[], tag: string): Promise<{ target: Target; count: number }[]> {
    const result: { target: Target; count: number }[] = [];
    for (const file of files) {
        const target = await toTarget(file);
        if (!target) continue;
        const source = await fs.readFile(target.tsPath, 'utf-8');
        const template = await readTemplate(target, source);
        const count = findTemplateInstances(template, tag).length;
        if (count > 0) result.push({ target, count });
    }
    return result;
}

/** Silent file selection by explicit component class name(s). */
async function matchByClassName(files: string[], components: string[]): Promise<Target[]> {
    const wanted = new Set(components);
    const matched: Target[] = [];
    for (const file of files) {
        const t = await toTarget(file);
        if (t && wanted.has(t.className)) matched.push(t);
    }
    return matched;
}

/**
 * Select target files non-interactively: explicit class names if given, else
 * every app-code component that uses the base tag (the `--yes`/scan-all path).
 */
async function selectTargetsSilent(addon: AddonInfo, components: string[], root: string, managed: string[]): Promise<Target[]> {
    const files = await collectWirableSources(root, managed);
    if (components.length > 0) return matchByClassName(files, components);
    return (await componentsUsingTag(files, addon.tag)).map(u => u.target);
}

/** Wire one target silently; returns its outcome (0 wired + snippet on ambiguity). */
async function wireOneTarget(addon: AddonInfo, target: Target, options: ApplyOptions): Promise<WiredTarget> {
    const tsSource = await fs.readFile(target.tsPath, 'utf-8');
    const template = await readTemplate(target, tsSource);
    const instances = findTemplateInstances(template, addon.tag);

    // Non-interactive (`yes: true`): an explicit flag filters; otherwise every
    // unwired instance is wired (never a prompt). Snippet only when a filter
    // matched nothing or the .ts has no imports[] to edit.
    const decision = decideInstances(addon.selector, instances, { ...options, yes: true });
    if (decision.kind !== 'instances') return { className: target.className, wired: 0, snippet: true };

    const edited = insertSelectorAtInstances(template, decision.instances, addon.selector);
    const tsForImport = target.inline ? edited.content : tsSource;
    const wiredTs = wireDirectiveImport(tsForImport, addon.symbol, addon.module);
    if (!wiredTs) return { className: target.className, wired: 0, snippet: true };

    if (!options.dryRun && edited.wired > 0) {
        if (target.inline) {
            await fs.writeFile(target.tsPath, wiredTs.content);
        } else {
            await fs.writeFile(target.templatePath, edited.content);
            await fs.writeFile(target.tsPath, wiredTs.content);
        }
    }
    return { className: target.className, wired: edited.wired, snippet: false };
}

/** Select and wire targets silently (no prompts, no stdout). */
export async function wireAddonCore(
    addon: AddonInfo, components: string[], options: ApplyOptions, root: string, managed: string[],
): Promise<WireResult> {
    const targets = await selectTargetsSilent(addon, components, root, managed);
    const wired: WiredTarget[] = [];
    let totalWired = 0;
    for (const target of targets) {
        const outcome = await wireOneTarget(addon, target, options);
        wired.push(outcome);
        totalWired += outcome.wired;
    }
    return { targets: wired, totalWired };
}

export interface ApplyCoreResult {
    readonly addon: string;
    readonly installed: boolean;
    readonly targets: WiredTarget[];
    readonly totalWired: number;
    /** Per-file merge outcomes from installing the base/addon (conflicts surface here). */
    readonly mergeReport: MergeReport;
    /** What the install of the base/addon could not do; non-empty means the run is incomplete. */
    readonly failures: InstallFailure[];
    readonly unchecked: UncheckedComponent[];
    /** The paste snippet — always available so callers can show manual wiring. */
    readonly snippet: { import: string; selector: string; tag: string };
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

    const snippet = {
        import: `import { ${addon.symbol} } from '${addon.module}';`,
        selector: addon.selector,
        tag: addon.tag,
    };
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
            return { addon: addon.name, installed: false, targets: [], totalWired: 0, mergeReport, failures, unchecked, snippet };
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

    const managed = [config.aliases.ui, config.aliases.blocks]
        .filter((a): a is string => Boolean(a))
        .map(a => resolveProjectPath(cwd, aliasToProjectPath(a)));
    const result = await wireAddonCore(addon, components, options, cwd, managed);

    return {
        addon: addon.name,
        installed,
        targets: result.targets,
        totalWired: result.totalWired,
        mergeReport,
        failures,
        unchecked,
        snippet,
    };
}

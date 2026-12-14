import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import fs from 'fs-extra';
import {
  collectDoctorReport, classifyDrift, buildFixPlan, doctorFixCore,
  doctor, refreshLibCore, type DoctorReport,
} from './doctor.js';
import { registry, getComponentNames } from '../registry/index.js';
import { getConfig, getDefaultConfig, type Config } from '../utils/config.js';
import { performInstall } from '../core/install.js';
import { installedComponents } from '../core/plan.js';
import { fetchAndTransform } from '../core/fetch.js';
import { installPackages } from '../utils/package-manager.js';
import { scanLayouts } from '../core/layout.js';
import { collectLibDrift, refreshLibFiles, classifyLibFile } from '../core/lib-reconcile.js';
import { collectStaleReport, isStillImported, rewriteMovedImports } from '../core/clean-reinstall.js';
import { hashContent, type Manifest } from '../core/manifest.js';
import { printBreakingUsages } from '../core/breaking-scan.js';

vi.mock('fs-extra', () => ({
  default: {
    pathExists: vi.fn(), readFile: vi.fn(), readJson: vi.fn(async () => ({})),
    remove: vi.fn(async () => undefined), writeJson: vi.fn(async () => undefined),
  },
}));
// The one version "we published", as far as these tests are concerned.
vi.mock('../registry/component-baselines.js', async () => {
  const { componentFileHash } = await import('../core/baseline.js');
  return { COMPONENT_BASELINES: [componentFileHash('PUBLISHED EARLIER', 'ui', '@/components/lib')] };
});
vi.mock('../core/fetch.js', () => ({
  fetchAndTransform: vi.fn(async () => 'REMOTE'),
  normalizeContent: (s: string) => s.replaceAll('\r\n', '\n').trim(),
}));
vi.mock('../core/install.js', () => ({
  performInstall: vi.fn(async () => ({ installed: ['button', 'card'], skipped: [], declined: [], pruned: [], warnings: [], failures: [], unchecked: [] })),
}));
vi.mock('../utils/package-manager.js', () => ({
  installPackages: vi.fn(async () => undefined),
}));
vi.mock('../utils/config.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/config.js')>(),
  getConfig: vi.fn(),
}));
vi.mock('../core/layout.js', () => ({
  scanLayouts: vi.fn(async () => ({ legacy: [], current: [] })),
}));
vi.mock('../core/lib-reconcile.js', () => ({
  collectLibDrift: vi.fn(async () => ({ stale: [], missing: [], userEdited: [] })),
  refreshLibFiles: vi.fn(async () => ({ refreshed: [], warnings: [] })),
  classifyLibFile: vi.fn(async () => 'stale'),
}));
vi.mock('../core/clean-reinstall.js', () => ({
  collectStaleReport: vi.fn(async () => ({ entries: [] })),
  rewriteMovedImports: vi.fn(async () => []),
  isStillImported: vi.fn(async () => false),
}));
vi.mock('../core/breaking-scan.js', () => ({
  printBreakingUsages: vi.fn(async () => undefined),
}));

const cfg = getDefaultConfig();

/** Exactly button's own files and spec (a looser match also installs `button-group` and the like). */
function isButtonFile(p: string): boolean {
  const norm = String(p).replaceAll('\\', '/');
  return [...registry['button'].files, ...registry['button'].testFiles ?? []].some(f => norm.endsWith('/ui/' + f));
}

type AnyMock = ReturnType<typeof vi.fn>;
/** Narrow a mocked module export to its mock handle (the module IS mocked above). */
const asMock = (fn: unknown): AnyMock => fn as AnyMock;

// `vi.clearAllMocks()` clears call history but NOT implementations, so a
// `mockResolvedValue` set by one test would otherwise leak into the next.
beforeEach(() => {
  asMock(fs.pathExists).mockResolvedValue(false);
  asMock(fs.readFile).mockResolvedValue('LOCAL EDIT');
  asMock(fs.readJson).mockResolvedValue({});
  asMock(fs.remove).mockResolvedValue(undefined);
  asMock(fs.writeJson).mockResolvedValue(undefined);
  asMock(getConfig).mockResolvedValue(cfg);
  asMock(installPackages).mockResolvedValue(undefined);
  asMock(performInstall).mockResolvedValue({
    installed: ['button', 'card'], skipped: [], declined: [], pruned: [], warnings: [], failures: [], unchecked: [],
  });
  asMock(scanLayouts).mockResolvedValue({ legacy: [], current: [] });
  asMock(collectLibDrift).mockResolvedValue({ stale: [], missing: [], userEdited: [] });
  asMock(refreshLibFiles).mockResolvedValue({ refreshed: [], warnings: [] });
  asMock(collectStaleReport).mockResolvedValue({ entries: [] });
  asMock(rewriteMovedImports).mockResolvedValue([]);
  asMock(isStillImported).mockResolvedValue(false);
});

describe('collectDoctorReport', () => {
  beforeEach(() => vi.clearAllMocks());

  it('flags a component whose installed files were modified', async () => {
    // button present but changed: pathExists true, local != remote
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (p: string) =>
      String(p).includes('button'));
    (fs.readFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('LOCAL EDIT');
    const report = await collectDoctorReport('/proj', cfg, { branch: 'master' });
    expect(report.modified).toContain('button');
    expect(report.ok).toBe(false);
  });

  it('is not healthy while a shipped spec holds conflict markers, though every source file is current', async () => {
    const spec = registry['button'].testFiles![0];
    asMock(fs.pathExists).mockImplementation(async (p: string) => isButtonFile(p));
    asMock(fs.readFile).mockImplementation(async (p: string) =>
      String(p).replaceAll('\\', '/').endsWith(spec) ? '<<<<<<< ours\nmine\n=======\ntheirs\n>>>>>>> theirs\n' : 'REMOTE');

    const report = await collectDoctorReport('/proj', cfg, { branch: 'master' });

    // Nothing else is wrong, so the markers alone decide the verdict.
    expect([report.modified, report.missingFiles, report.missingNpmDeps]).toEqual([[], [], []]);
    expect(report.conflicted).toEqual(['button']);
    expect(report.ok).toBe(false);
  });

  it('does not offer to update a component whose spec still holds conflict markers', async () => {
    const spec = registry['button'].testFiles![0];
    asMock(fs.pathExists).mockImplementation(async (p: string) => isButtonFile(p));
    asMock(fs.readFile).mockImplementation(async (p: string) =>
      String(p).replaceAll('\\', '/').endsWith(spec) ? '<<<<<<< ours\nmine\n=======\ntheirs\n>>>>>>> theirs\n' : 'OLDER');

    const report = await collectDoctorReport('/proj', cfg, { branch: 'master' });

    expect(report.modified).toEqual(['button']);
    expect(report.updateAvailable).toEqual([]);
  });

  it('does not call an installed component healthy when the registry cannot be reached', async () => {
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (p: string) =>
      String(p).includes('button'));
    (fs.readFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('LOCAL');
    (fetchAndTransform as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('fetch failed'));
    try {
      const report = await collectDoctorReport('/proj', cfg, { branch: 'master' });
      expect(report.unchecked).toContain('button');
      expect(report.modified).not.toContain('button');
      expect(report.ok).toBe(false);
    } finally {
      (fetchAndTransform as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('REMOTE');
    }
  });
});

describe('installedComponents', () => {
  beforeEach(() => vi.clearAllMocks());

  it('detects a component by ANY of its files, not only files[0] (B6b)', async () => {
    // A multi-file component whose ENTRY file (files[0]) is absent but a later
    // file is present — the stale-after-rename case that must not go invisible.
    const multi = getComponentNames().find(n => registry[n].files.length > 1)!;
    const laterFile = registry[multi].files[1];
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (p: string) => String(p).replaceAll('\\', '/').endsWith(laterFile),
    );
    const installed = await installedComponents('/proj', { uiDir: '/proj/ui', blocksDir: '/proj/blocks' });
    expect(installed).toContain(multi);
  });

  it('relies on every registry entry shipping at least one file no other entry ships', () => {
    const owners = new Map<string, number>();
    for (const name of getComponentNames()) for (const f of registry[name].files) owners.set(f, (owners.get(f) ?? 0) + 1);
    const withoutOwnFile = getComponentNames().filter(n => registry[n].files.every(f => owners.get(f)! > 1));
    expect(withoutOwnFile).toEqual([]);
  });

  it('does not read an addon as installed because it shares files with its installed base', async () => {
    const base = registry['rich-text-editor'].files;
    expect(registry['rich-text-editor/history'].files.some(f => base.includes(f))).toBe(true);
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (p: string) => base.some(f => String(p).replaceAll('\\', '/').endsWith('/' + f)),
    );
    const installed = await installedComponents('/proj', { uiDir: '/proj/ui', blocksDir: '/proj/blocks' });
    expect(installed).toContain('rich-text-editor');
    expect(installed).not.toContain('rich-text-editor/history');
    expect(installed).not.toContain('rich-text-editor/slash-commands');
  });

  it.each([
    ['the lockfile records it', true],
    ['it is the person\'s own page under the same name', false],
  ])('finds a block in the blocks directory only when %s', async (...[, recorded]: [string, boolean]) => {
    const block = getComponentNames().find(n => registry[n].type === 'block')!;
    const blockFile = registry[block].files[0];
    asMock(fs.pathExists).mockImplementation(async (p: string) => {
      const norm = String(p).replaceAll('\\', '/');
      return norm === `/proj/blocks/${blockFile}` || norm.endsWith('components.lock.json');
    });
    asMock(fs.readJson).mockResolvedValue({
      version: 2, files: recorded ? { [blockFile]: { sha256: 'abc', component: block } } : {},
    } satisfies Manifest);
    const installed = await installedComponents('/proj', { uiDir: '/proj/ui', blocksDir: '/proj/blocks' });
    expect(installed).toEqual(recorded ? [block] : []);
  });
});

describe('classifyDrift', () => {
  it('flags user-edited when local differs from the manifest baseline', () => {
    const out = classifyDrift(['button'], { button: 'modified' });
    expect(out.userEdited).toEqual(['button']);
    expect(out.updateAvailable).toEqual([]);
  });

  it('flags update-available when local matches the manifest, or no baseline exists (untracked)', () => {
    const out = classifyDrift(['button', 'card'], { button: 'clean', card: 'untracked' });
    expect(out.updateAvailable).toEqual(['button', 'card']);
    expect(out.userEdited).toEqual([]);
  });
});

function makeReport(partial: Partial<DoctorReport>): DoctorReport {
  return {
    missingFiles: [], modified: [], userEdited: [], updateAvailable: [],
    legacy: [], missingNpmDeps: [], libStale: [], libMissing: [], libUserEdited: [],
    unchecked: [], conflicted: [], stale: [], ok: false, ...partial,
  };
}

describe('buildFixPlan', () => {
  it('merges missing-files and update-available into one reinstall list', () => {
    const plan = buildFixPlan(makeReport({
      missingFiles: ['button'], updateAvailable: ['card', 'button'],
    }));
    expect(plan.reinstall).toEqual(['button', 'card']);
    expect(plan.hasActions).toBe(true);
  });

  it('never schedules a component with conflict markers for reinstall', () => {
    const plan = buildFixPlan(makeReport({ missingFiles: ['badge', 'card'], conflicted: ['badge'] }));
    expect(plan.reinstall).toEqual(['card']);
  });

  it('never schedules user-edited components for reinstall', () => {
    const plan = buildFixPlan(makeReport({
      modified: ['badge'], userEdited: ['badge'],
    }));
    expect(plan.reinstall).toEqual([]);
    expect(plan.protected).toEqual(['badge']);
    expect(plan.hasActions).toBe(false);
  });

  it('lists npm deps and legacy components without auto-fixing legacy', () => {
    const plan = buildFixPlan(makeReport({
      missingNpmDeps: ['date-fns'], legacy: ['alert'],
    }));
    expect(plan.npmDeps).toEqual(['date-fns']);
    expect(plan.legacy).toEqual(['alert']);
    expect(plan.hasActions).toBe(true);
  });
});

describe('doctorFixCore', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reinstalls components with overwrite authorization and --yes', async () => {
    const plan = buildFixPlan(makeReport({ missingFiles: ['button'], updateAvailable: ['card'] }));
    const actions = await doctorFixCore('/proj', cfg, { branch: 'master' }, plan);
    expect(performInstall).toHaveBeenCalledWith(expect.objectContaining({
      components: ['button', 'card'],
      overwrite: ['button', 'card'],
      options: expect.objectContaining({ yes: true }),
    }));
    expect(actions.some(a => a.includes('Re-installed 2'))).toBe(true);
  });

  it('installs missing npm dependencies', async () => {
    const plan = buildFixPlan(makeReport({ missingNpmDeps: ['date-fns', 'embla-carousel'] }));
    const actions = await doctorFixCore('/proj', cfg, { branch: 'master' }, plan);
    expect(installPackages).toHaveBeenCalledWith(['date-fns', 'embla-carousel'], { cwd: '/proj' });
    expect(performInstall).not.toHaveBeenCalled();
    expect(actions.some(a => a.includes('date-fns'))).toBe(true);
  });

  it('does nothing when the plan has no actions', async () => {
    const plan = buildFixPlan(makeReport({ userEdited: ['badge'], modified: ['badge'] }));
    const actions = await doctorFixCore('/proj', cfg, { branch: 'master' }, plan);
    expect(performInstall).not.toHaveBeenCalled();
    expect(installPackages).not.toHaveBeenCalled();
    expect(actions).toEqual([]);
  });

  it('surfaces install warnings as actions', async () => {
    (performInstall as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      installed: ['button'], skipped: [], declined: [], pruned: [], warnings: ['peer file skipped'], failures: [], unchecked: [],
    });
    const plan = buildFixPlan(makeReport({ missingFiles: ['button'] }));
    const actions = await doctorFixCore('/proj', cfg, { branch: 'master' }, plan);
    expect(actions.some(a => a.includes('peer file skipped'))).toBe(true);
  });

  it('refreshes stale lib files and surfaces refresh warnings', async () => {
    asMock(refreshLibFiles).mockResolvedValueOnce({
      refreshed: ['utils.ts'], warnings: ['Could not refresh lib file i18n/index.ts: 404'],
    });
    const plan = buildFixPlan(makeReport({ libStale: ['utils.ts'], libMissing: ['i18n/index.ts'] }));
    const actions = await doctorFixCore('/proj', cfg, { branch: 'master' }, plan);
    expect(refreshLibFiles).toHaveBeenCalledWith(
      ['i18n/index.ts', 'utils.ts'], expect.stringContaining('lib'), '/proj', expect.anything(),
    );
    expect(actions).toContain('Refreshed 1 lib file(s): utils.ts');
    expect(actions).toContain('Warning: Could not refresh lib file i18n/index.ts: 404');
  });

  it('migrates a relocated file: installs the new component, re-points imports, deletes the old file', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    asMock(collectStaleReport)
      .mockResolvedValueOnce({ entries: [{ file: move.fromFile, action: 'migrate', move }] })
      .mockResolvedValueOnce({ entries: [] });
    asMock(rewriteMovedImports).mockResolvedValueOnce(['src/app/app.component.ts']);

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    // Whole-file overwrite would write the new component's dependencies over the person's edits too.
    const call = asMock(performInstall).mock.calls.at(-1)![0];
    expect(call.components).toEqual(['page-renderer']);
    expect(call.overwrite).toBeUndefined();
    expect(call.options.overwrite).toBeUndefined();
    expect(fs.remove).toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(actions.some(a =>
      a.includes('Migrated page-builder/page-renderer.component.ts → page-renderer')
      && a.includes('re-pointed 1 import(s)'))).toBe(true);
  });

  /** bento-grid on disk as `diskContent`; the lockfile records `baseline` for each file, or nothing when it is null. */
  function bentoGridInstalled(baseline: string | null, diskContent: string): void {
    const files = registry['bento-grid'].files;
    const manifest: Manifest = { version: 2, files: {} };
    if (baseline !== null) for (const f of files) manifest.files[f] = { sha256: hashContent(baseline), component: 'bento-grid' };
    asMock(fs.pathExists).mockImplementation(async (p: string) => {
      const norm = String(p).replaceAll('\\', '/');
      return norm.endsWith('components.lock.json') || files.some(f => norm.endsWith('/' + f));
    });
    asMock(fs.readJson).mockResolvedValue(manifest);
    asMock(fs.readFile).mockResolvedValue(diskContent);
  }

  it('refreshes an outdated, unedited dependency of the new component so the move can finish', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    bentoGridInstalled('OLD UPSTREAM', 'OLD UPSTREAM');
    asMock(collectStaleReport)
      .mockResolvedValueOnce({ entries: [{ file: move.fromFile, action: 'migrate', move }] })
      .mockResolvedValueOnce({ entries: [] });
    asMock(performInstall)
      .mockResolvedValueOnce({
        installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], warnings: [], failures: [], unchecked: [],
      })
      // The second pass finds the new component already there, so it installs only the refreshed dependency.
      .mockResolvedValueOnce({
        installed: ['bento-grid'], skipped: ['page-renderer'], declined: [], pruned: [], warnings: [], failures: [], unchecked: [],
      });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    const calls = asMock(performInstall).mock.calls.map(c => c[0]);
    expect(calls.map(c => c.overwrite)).toEqual([undefined, ['bento-grid']]);
    expect(calls.every(c => c.options.overwrite === undefined)).toBe(true);
    expect(fs.remove).toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(actions.some(a => a.startsWith('Migrated') && a.includes('(installed page-renderer)'))).toBe(true);
  });

  it('treats an unrecorded copy of a published version as outdated, not edited', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    bentoGridInstalled(null, 'PUBLISHED EARLIER'); // installed before components.lock.json existed
    asMock(collectStaleReport)
      .mockResolvedValueOnce({ entries: [{ file: move.fromFile, action: 'migrate', move }] })
      .mockResolvedValueOnce({ entries: [] });
    asMock(performInstall)
      .mockResolvedValueOnce({
        installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], warnings: [], failures: [], unchecked: [],
      })
      .mockResolvedValueOnce({
        installed: ['bento-grid'], skipped: ['page-renderer'], declined: [], pruned: [], warnings: [], failures: [], unchecked: [],
      });

    await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    // Without a recorded baseline the second install would keep the file as "locally edited".
    const written = asMock(fs.writeJson).mock.calls[0][1] as Manifest;
    expect(written.files[registry['bento-grid'].files[0]].sha256).toBe(hashContent('PUBLISHED EARLIER'));
    expect(asMock(performInstall).mock.calls.map(c => c[0].overwrite)).toEqual([undefined, ['bento-grid']]);
    expect(fs.remove).toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
  });

  it('leaves an old file the person changed, rather than deleting it with their changes', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    asMock(fs.pathExists).mockImplementation(async (p: string) =>
      String(p).replaceAll('\\', '/').endsWith(move.fromFile));
    asMock(fs.readFile).mockResolvedValue('MY RENDERER');
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalled();
    expect(rewriteMovedImports).not.toHaveBeenCalled();
    expect(actions.some(a => a.includes(`${move.fromFile} has your changes`))).toBe(true);
  });

  it('keeps the old file while something still imports it', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });
    asMock(isStillImported).mockResolvedValue(true);
    asMock(rewriteMovedImports).mockResolvedValue(['src/app/app.component.ts']);

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalled();
    expect(actions.some(a => a.startsWith(`Did not remove ${move.fromFile}`) && a.includes('src/app/app.component.ts'))).toBe(true);
  });

  it('does not move while a dependency still holds conflict markers', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    // A conflicted merge records the upstream it merged, so by baseline alone the edit looks safe.
    bentoGridInstalled('REMOTE', '<<<<<<< ours\nmine\n=======\ntheirs\n>>>>>>> theirs\n');
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });
    asMock(performInstall).mockResolvedValueOnce({
      installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], warnings: [], failures: [], unchecked: [],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(rewriteMovedImports).not.toHaveBeenCalled();
    expect(actions.some(a => a.includes('bento-grid still holds conflict markers'))).toBe(true);
  });

  it('keeps the old file when the first pass failed on something the second does not retry', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    bentoGridInstalled('OLD UPSTREAM', 'OLD UPSTREAM');
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });
    asMock(performInstall).mockResolvedValueOnce({
      installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], warnings: [], unchecked: [],
      failures: [{ stage: 'lib', component: null, file: 'color.ts', message: 'fetch failed' }],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(actions).toContain('Warning: color.ts — fetch failed');
  });

  it('moves past a dependency the person customised when upstream has not changed it since', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    bentoGridInstalled('REMOTE', 'LOCAL EDIT'); // the baseline is what upstream still ships
    asMock(collectStaleReport)
      .mockResolvedValueOnce({ entries: [{ file: move.fromFile, action: 'migrate', move }] })
      .mockResolvedValueOnce({ entries: [] });
    asMock(performInstall).mockResolvedValueOnce({
      installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], warnings: [], failures: [], unchecked: [],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(asMock(performInstall)).toHaveBeenCalledTimes(1);
    expect(fs.remove).toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(actions.some(a => a.startsWith('Migrated'))).toBe(true);
  });

  it.each([
    ['was edited', 'ORIGINAL'],
    ['has no recorded baseline (an edit nobody recorded)', null],
  ])('keeps the old file when a dependency of the new component %s, and never advises --overwrite', async (...[, baseline]: [string, string | null]) => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    bentoGridInstalled(baseline, 'LOCAL EDIT');
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });
    asMock(performInstall).mockResolvedValueOnce({
      installed: ['page-renderer'], skipped: [], declined: ['bento-grid'], pruned: [], failures: [], unchecked: [],
      warnings: [
        'Skipped bento-grid/index.ts: locally edited and no recorded baseline to 3-way merge — your changes are kept. Re-running with --overwrite would replace them with the upstream version.',
        'Lib file i18n/index.ts differs from remote (run doctor_fix or update --overwrite to refresh)',
      ],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(rewriteMovedImports).not.toHaveBeenCalled();
    expect(asMock(performInstall)).toHaveBeenCalledTimes(1);
    expect(actions.some(a => a.startsWith('Did not migrate'))).toBe(true);
    expect(actions.some(a => a.includes('`diff bento-grid`') && a.includes('yourself'))).toBe(true);
    // `update` can overwrite these edits (config.update.overwrite), so it is never recommended.
    expect(actions.filter(a => a.includes('`update '))).toEqual([]);
    expect(actions.some(a => a.includes('Skipped bento-grid/index.ts') && a.includes('merge the upstream version by hand'))).toBe(true);
    expect(actions.filter(a => a.includes('--overwrite'))).toEqual([]);
  });

  it('keeps the cause of a failed file in the actions instead of dropping it', async () => {
    asMock(performInstall).mockResolvedValueOnce({
      installed: [], skipped: [], declined: [], pruned: [], warnings: [], unchecked: [],
      failures: [{ stage: 'component', component: 'button', file: 'button/button.component.html', message: 'ECONNRESET' }],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' }, buildFixPlan(makeReport({ missingFiles: ['button'] })),
    );

    expect(actions).toContain('Warning: button/button.component.html — ECONNRESET');
  });

  it('does not delete the old file of a relocated component whose replacement failed to install', async () => {
    const move = {
      fromFile: 'page-builder/page-renderer.component.ts',
      toComponent: 'page-renderer' as const,
      fromImport: 'page-builder/page-renderer.component',
      toImport: 'page-renderer',
    };
    asMock(collectStaleReport).mockResolvedValue({ entries: [{ file: move.fromFile, action: 'migrate', move }] });
    asMock(performInstall).mockResolvedValueOnce({
      installed: [], skipped: [], declined: [], pruned: [], warnings: [], unchecked: [],
      failures: [{ stage: 'component', component: 'page-renderer', file: 'page-renderer/page-renderer.component.ts', message: 'ECONNRESET' }],
    });

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' },
      buildFixPlan(makeReport({ stale: [{ file: move.fromFile, action: 'migrate', move }] })),
    );

    expect(fs.remove).not.toHaveBeenCalledWith(expect.stringContaining('page-renderer.component.ts'));
    expect(rewriteMovedImports).not.toHaveBeenCalled();
    expect(actions.some(a => a.startsWith('Did not migrate'))).toBe(true);
  });

  it('prunes stale files and drops them from the lockfile', async () => {
    const stale = { file: 'chart/legacy-chart.component.ts', action: 'prune' as const };
    asMock(collectStaleReport).mockResolvedValue({ entries: [stale] });
    asMock(fs.pathExists).mockResolvedValue(true);
    asMock(fs.readJson).mockResolvedValue({
      version: 2,
      files: { [stale.file]: { sha256: 'abc', component: 'chart' }, 'button/index.ts': { sha256: 'def', component: 'button' } },
    } satisfies Manifest);

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' }, buildFixPlan(makeReport({ stale: [stale] })),
    );

    expect(fs.remove).toHaveBeenCalledWith(expect.stringContaining('legacy-chart.component.ts'));
    const written = asMock(fs.writeJson).mock.calls[0][1] as Manifest;
    expect(written.files).not.toHaveProperty(stale.file);
    expect(written.files).toHaveProperty('button/index.ts');
    expect(actions.some(a => a.startsWith('Removed 1 stale file(s)'))).toBe(true);
  });

  it('warns instead of deleting a stale file the consumer still imports', async () => {
    const stale = { file: 'chart/legacy-chart.component.ts', action: 'keep-warn' as const };
    asMock(collectStaleReport).mockResolvedValue({ entries: [stale] });
    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' }, buildFixPlan(makeReport({ stale: [stale], missingFiles: ['button'] })),
    );
    expect(fs.remove).not.toHaveBeenCalled();
    expect(actions.some(a => a.includes(`Warning: ${stale.file} is a stale shadcn file you still import`))).toBe(true);
  });

  it('warns (does not throw) when the lockfile cannot be rewritten after a prune', async () => {
    const stale = { file: 'chart/legacy-chart.component.ts', action: 'prune' as const };
    asMock(collectStaleReport).mockResolvedValue({ entries: [stale] });
    asMock(fs.pathExists).mockResolvedValue(true);
    asMock(fs.readJson).mockResolvedValue({ version: 2, files: {} } satisfies Manifest);
    asMock(fs.writeJson).mockRejectedValueOnce(new Error('EACCES: read-only fs'));

    const actions = await doctorFixCore(
      '/proj', cfg, { branch: 'master' }, buildFixPlan(makeReport({ stale: [stale] })),
    );
    expect(actions.some(a =>
      a.includes('Warning: could not update components.lock.json: EACCES: read-only fs'))).toBe(true);
    expect(actions.some(a => a.startsWith('Removed 1 stale file(s)'))).toBe(true);
  });
});

describe('refreshLibCore', () => {
  const drift = { stale: ['utils.ts'], missing: ['i18n/index.ts'], userEdited: ['i18n/i18n.token.ts'] };

  beforeEach(() => {
    vi.clearAllMocks();
    asMock(fs.pathExists).mockResolvedValue(false);
    asMock(collectLibDrift).mockResolvedValue(drift);
    asMock(refreshLibFiles).mockImplementation(
      async (files: string[]) => ({ refreshed: files, warnings: [] }),
    );
  });

  it('refreshes the stale + missing lib files and protects the customized ones', async () => {
    const result = await refreshLibCore('/proj', cfg, { branch: 'master' }, {});
    const sorted = [...result.targets].sort((a, b) => a.localeCompare(b));
    expect(sorted).toEqual(['i18n/index.ts', 'utils.ts']);
    expect(result.refreshed).toEqual(result.targets);
    expect(result.protectedFiles).toEqual(['i18n/i18n.token.ts']);
  });

  it('also overwrites customized lib files under force (nothing left protected)', async () => {
    const result = await refreshLibCore('/proj', cfg, { branch: 'master' }, { force: true });
    expect(result.targets).toContain('i18n/i18n.token.ts');
    expect(result.protectedFiles).toEqual([]);
  });

  it('dry run reports the targets and writes nothing', async () => {
    const result = await refreshLibCore('/proj', cfg, { branch: 'master' }, { dryRun: true });
    expect(refreshLibFiles).not.toHaveBeenCalled();
    expect(result.refreshed).toEqual([]);
    expect(result.targets).toContain('utils.ts');
    expect(result.protectedFiles).toEqual(['i18n/i18n.token.ts']);
  });

  it.each([
    { row: 'a path that escapes the lib dir stays a target for the guard warning', error: new Error('Path must stay inside the project directory: ../x.ts'), protectedFile: false },
    { row: 'a file that could not be read is protected, never overwritten blind', error: new Error('EACCES: permission denied'), protectedFile: true },
  ])('an explicit file that cannot be classified: $row', async ({ error, protectedFile }) => {
    asMock(classifyLibFile).mockRejectedValue(error);

    const result = await refreshLibCore('/proj', cfg, { branch: 'master' }, { files: ['x.ts'] });

    expect(result.targets).toEqual(protectedFile ? [] : ['x.ts']);
    expect(result.protectedFiles).toEqual(protectedFile ? ['x.ts'] : []);
  });

  it('an explicit file list picks which files to consider and still protects a customized one', async () => {
    asMock(classifyLibFile).mockImplementation(async (f: string) => (f === 'utils.ts' ? 'stale' : 'userEdited'));

    const result = await refreshLibCore(
      '/proj', cfg, { branch: 'master' }, { files: ['utils.ts', 'i18n/i18n.token.ts'] },
    );

    expect(result.targets).toEqual(['utils.ts']);
    expect(result.refreshed).toEqual(['utils.ts']);
    expect(result.protectedFiles).toEqual(['i18n/i18n.token.ts']);
    expect(collectLibDrift).not.toHaveBeenCalled();
  });
});

class ProcessExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`process.exit(${code})`);
  }
}

const BUTTON_FILES = registry['button'].files;
const ANSI = new RegExp(String.fromCodePoint(27) + String.raw`\[\d+(?:;\d+)*m`, 'g');

/**
 * pathExists impl: only `button`'s registry files are on disk. The leading `/`
 * matters — without it `split-button/index.ts` would match `button/index.ts`.
 */
const buttonOnDisk = async (p: string): Promise<boolean> => {
  const norm = String(p).replaceAll('\\', '/');
  return BUTTON_FILES.some(f => norm.endsWith('/' + f));
};

/** A lockfile recording `content` as the installed baseline for every button file. */
function buttonManifest(content: string): Manifest {
  const files: Manifest['files'] = {};
  for (const f of BUTTON_FILES) files[f] = { sha256: hashContent(content), component: 'button' };
  return { version: 2, files };
}

describe('doctor (command)', () => {
  let logged: string[];
  let logSpy: MockInstance<typeof console.log>;
  let exitSpy: MockInstance<typeof process.exit>;

  const output = (): string => logged.join('\n').replaceAll(ANSI, '');

  beforeEach(() => {
    vi.clearAllMocks();
    logged = [];
    logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(a => String(a)).join(' '));
    });
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: number | string | null): never => {
      throw new ProcessExitError(typeof code === 'number' ? code : undefined);
    });
    asMock(getConfig).mockResolvedValue(cfg);
    asMock(fs.pathExists).mockResolvedValue(false);
    asMock(fs.readFile).mockResolvedValue('LOCAL EDIT');
    asMock(fs.readJson).mockResolvedValue({});
  });

  afterEach(() => {
    logSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it('exits 1 and points at `init` when components.json is missing', async () => {
    asMock(getConfig).mockResolvedValue(null);
    await expect(doctor({ branch: 'master' })).rejects.toThrow(ProcessExitError);
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(output()).toContain('components.json not found');
    expect(output()).toContain('init');
  });

  it('reports a healthy project and does not exit', async () => {
    await doctor({ branch: 'master' });
    expect(output()).toContain('All installed components are healthy.');
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('inherits the registry from components.json when no --registry flag is given', async () => {
    const configured: Config = { ...cfg, registry: 'https://example.test/registry' };
    asMock(getConfig).mockResolvedValue(configured);
    const options = { branch: 'master' };
    await doctor(options);
    expect(options).toMatchObject({ registry: 'https://example.test/registry' });
  });

  it('--fix does not call a component with unresolved markers "only your edits": it names it and fails', async () => {
    asMock(fs.pathExists).mockImplementation(async (p: string) =>
      isButtonFile(p) || String(p).endsWith('components.lock.json'));
    asMock(fs.readJson).mockResolvedValue({
      version: 2,
      files: Object.fromEntries(registry['button'].files.map(f => [f, { sha256: hashContent('ORIGINAL'), component: 'button' }])),
    } satisfies Manifest);
    asMock(fs.readFile).mockResolvedValue('<<<<<<< ours\nmine\n=======\ntheirs\n>>>>>>> theirs\n');

    await expect(doctor({ branch: 'master', fix: true })).rejects.toThrow(ProcessExitError);

    expect(output()).toContain('Unresolved conflict markers (resolve them before building):');
    // Listing it as "your edits" too would promise a merge `update` will not do.
    expect(output()).not.toContain('Protected (your edits');
    expect(output()).not.toContain('Nothing to repair');
  });

  it('looks for breaking usages under the configured prefix', async () => {
    asMock(getConfig).mockResolvedValue({ ...cfg, prefix: 'acme' });
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);

    await expect(doctor({ branch: 'master' })).rejects.toThrow(ProcessExitError);

    expect(asMock(printBreakingUsages).mock.calls[0][3]).toBe('acme');
  });

  it('--dry-run prints the fix plan and writes nothing', async () => {
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);
    await doctor({ branch: 'master', dryRun: true });
    expect(output()).toContain('doctor --fix would do the following');
    expect(output()).toContain('Would re-install from the registry:');
    expect(output()).toContain('button');
    expect(performInstall).not.toHaveBeenCalled();
    expect(installPackages).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('without --fix prints the report and exits 1', async () => {
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);
    await expect(doctor({ branch: 'master' })).rejects.toThrow(ProcessExitError);
    expect(output()).toContain('Update available (newer registry version):');
    expect(output()).toContain('button');
    expect(performInstall).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('--fix reinstalls the drifted component and reports success once the re-check is clean', async () => {
    let repaired = false;
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);
    asMock(fs.readFile).mockImplementation(async () => (repaired ? 'REMOTE' : 'LOCAL EDIT'));
    asMock(performInstall).mockImplementation(async () => {
      repaired = true;
      return { installed: ['button'], skipped: [], declined: [], pruned: [], warnings: [], failures: [], unchecked: [] };
    });

    await doctor({ branch: 'master', fix: true });

    expect(performInstall).toHaveBeenCalledWith(expect.objectContaining({
      components: ['button'], overwrite: ['button'],
      options: expect.objectContaining({ yes: true }),
    }));
    expect(output()).toContain('Re-installed 1 component(s): button');
    expect(output()).toContain('All repairable issues fixed.');
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('--fix exits 1 when the issue survives the repair', async () => {
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);
    asMock(performInstall).mockResolvedValue({
      installed: [], skipped: [], declined: ['button'], pruned: [], warnings: [], failures: [], unchecked: [],
    });
    await expect(doctor({ branch: 'master', fix: true })).rejects.toThrow(ProcessExitError);
    expect(output()).toContain('Some issues remain after fixing:');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('--fix exits 1 when the only defect is a legacy layout it cannot repair automatically', async () => {
    asMock(scanLayouts).mockResolvedValue({ legacy: ['alert'], current: [] });
    await expect(doctor({ branch: 'master', fix: true })).rejects.toThrow(ProcessExitError);
    expect(output()).toContain('Nothing doctor --fix can repair automatically.');
    expect(output()).toContain('migrate');
    expect(performInstall).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('--fix exits 1 and names the component it could not check when the registry is unreachable', async () => {
    asMock(fs.pathExists).mockImplementation(buttonOnDisk);
    asMock(fetchAndTransform).mockRejectedValue(new Error('fetch failed'));
    try {
      await expect(doctor({ branch: 'master', fix: true })).rejects.toThrow(ProcessExitError);
    } finally {
      asMock(fetchAndTransform).mockResolvedValue('REMOTE');
    }
    expect(output()).not.toContain('Nothing to repair');
    expect(output()).toContain('Could not check (registry unreachable):');
    expect(output()).toContain('button');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('--fix never touches user-edited components and exits 0', async () => {
    asMock(fs.pathExists).mockImplementation(async (p: string) =>
      String(p).endsWith('components.lock.json') || buttonOnDisk(p));
    asMock(fs.readJson).mockResolvedValue(buttonManifest('ORIGINAL'));
    asMock(fs.readFile).mockResolvedValue('LOCAL EDIT');

    await doctor({ branch: 'master', fix: true });

    expect(output()).toContain('only locally modified components remain (protected)');
    expect(output()).toContain('Protected (your edits');
    expect(performInstall).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();
  });
});

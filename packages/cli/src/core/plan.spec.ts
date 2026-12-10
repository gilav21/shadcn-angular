import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs-extra';
import { classifyComponent, summarizePlan, collectBreakingChanges, collectSuggestedAddons, buildInstallSummary } from './plan.js';
import { registry } from '../registry/index.js';

vi.mock('fs-extra', () => ({
  default: {
    pathExists: vi.fn(),
    readFile: vi.fn(),
    existsSync: vi.fn(() => false),
  },
}));
vi.mock('./fetch.js', () => ({
  fetchAndTransform: vi.fn(async () => 'REMOTE'),
  normalizeContent: (s: string) => s.replaceAll('\r\n', '\n').trim(),
}));

const opts = { branch: 'master' } as const;
const targets = { uiDir: '/proj/ui', blocksDir: '/proj/blocks' };
const scanState = (peerFilesToUpdate = new Set<string>()) => ({ contentCache: new Map<string, string>(), peerFilesToUpdate, unchecked: [] });

describe('classifyComponent', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns "install" when files are missing', async () => {
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const result = await classifyComponent(
      'badge', targets, opts, '@/lib', scanState(),
    );
    expect(result).toBe('install');
  });

  it('returns "skip" when present and identical', async () => {
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    (fs.readFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('REMOTE');
    const result = await classifyComponent(
      'badge', targets, opts, '@/lib', scanState(),
    );
    expect(result).toBe('skip');
  });

  it('returns "conflict" when present but changed', async () => {
    (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    (fs.readFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('LOCAL EDIT');
    const result = await classifyComponent(
      'badge', targets, opts, '@/lib', scanState(),
    );
    expect(result).toBe('conflict');
  });

  it('queues a peer file that is MISSING on disk, not just changed (Bug 2)', async () => {
    // peerFiles is an opt-in mechanism; no shipped component currently declares
    // any, so inject a fixture to exercise the missing-file path. With nothing
    // on disk, every peer file reads as "missing". This is now the sole
    // regression guard for Bug 2 — the former e2e/cli-specs/peerfiles-missing.ts
    // asserted against data-table's real peerFiles, which were retired when
    // context-menu moved to an opt-in addon (commit 511514e); it was retired
    // rather than kept failing against data that no longer exists.
    const entry = registry['data-table'] as { peerFiles?: readonly string[] };
    const original = entry.peerFiles;
    entry.peerFiles = ['alpha.directive.ts', 'beta.directive.ts'];
    try {
      (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      const peerSet = new Set<string>();
      await classifyComponent(
        'data-table', targets, opts, '@/lib', scanState(peerSet),
      );
      // Before the fix, "missing" peer files were skipped (only "changed" queued),
      // so peer directives never installed and the build broke. All declared peer
      // files must now be queued.
      expect([...peerSet].sort((a, b) => a.localeCompare(b))).toEqual([
        'alpha.directive.ts',
        'beta.directive.ts',
      ]);
    } finally {
      entry.peerFiles = original;
    }
  });

  it('queues a peer file that changed but does not turn the component into a conflict', async () => {
    // Only the peer differs: the component's own files match the remote, so the
    // developer has no edits of their own to protect.
    const entry = registry['data-table'] as { peerFiles?: readonly string[] };
    const original = entry.peerFiles;
    entry.peerFiles = ['alpha.directive.ts'];
    try {
      (fs.pathExists as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(true);
      (fs.readFile as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        async (p: string) => (p.includes('alpha') ? 'LOCAL PEER EDIT' : 'REMOTE'),
      );
      const peerSet = new Set<string>();
      const verdict = await classifyComponent(
        'data-table', targets, opts, '@/lib', scanState(peerSet),
      );
      expect(verdict).toBe('skip');
      expect([...peerSet]).toEqual(['alpha.directive.ts']);
    } finally {
      entry.peerFiles = original;
    }
  });
});

describe('collectBreakingChanges (data-table context-menu migration)', () => {
  it('surfaces the rowActions / enableColumnMenu input breaking changes for data-table', () => {
    const breaking = collectBreakingChanges(['data-table']);
    expect(breaking).toHaveLength(1);
    const { component, changes } = breaking[0];
    expect(component).toBe('data-table');
    // the context-menu migration entries are input-kind (other addons add their own)
    expect(changes.some(c => c.kind === 'input')).toBe(true);
    expect(changes.some(c => c.from.includes('rowActions'))).toBe(true);
    expect(changes.some(c => c.from.includes('enableColumnMenu'))).toBe(true);
    // every addon-migration note must point the dev at the migration (an `apply` or the uiDtContextMenu directive)
    const addonMoves = changes.filter(c => c.to?.includes('uiDt'));
    expect(addonMoves.length).toBeGreaterThan(0);
    expect(addonMoves.every(c => c.note.includes('uiDtContextMenu') || c.note.toLowerCase().includes('apply'))).toBe(true);
    // the advanced filter's move to ui-query-builder is announced too (query-builder spec UC-14)
    expect(changes).toContainEqual(expect.objectContaining({ kind: 'selector', from: 'ui-data-table-filter-builder', to: 'ui-query-builder' }));
    expect(changes.some(c => c.kind === 'type' && c.from.includes('FilterGroup') && c.to?.includes('QueryGroup'))).toBe(true);
  });

  it('returns [] for a component with no breaking changes', () => {
    expect(collectBreakingChanges(['button'])).toEqual([]);
  });
});

describe('collectSuggestedAddons', () => {
  it('dedupes the addon suggested by multiple breaking changes on the same component', () => {
    const breaking = collectBreakingChanges(['data-table']);
    expect(collectSuggestedAddons(breaking)).toEqual(['data-table/context-menu', 'data-table/export', 'data-table/pivot']);
  });

  it('returns [] when no breaking change suggests an addon', () => {
    const breaking = collectBreakingChanges(['file-viewer']);
    expect(collectSuggestedAddons(breaking)).toEqual([]);
  });

  it('sorts and dedupes across multiple components', () => {
    const breaking = [
      { component: 'b', changes: [{ kind: 'input' as const, from: 'x', note: 'n', suggestedAddon: 'z/addon' }] },
      { component: 'a', changes: [{ kind: 'input' as const, from: 'y', note: 'n', suggestedAddon: 'z/addon' }] },
      { component: 'c', changes: [{ kind: 'input' as const, from: 'w', note: 'n', suggestedAddon: 'a/addon' }] },
    ];
    expect(collectSuggestedAddons(breaking)).toEqual(['a/addon', 'z/addon']);
  });
});

describe('summarizePlan', () => {
  it('flattens sets and collects npm deps', () => {
    const plan = summarizePlan(
      { toInstall: ['badge'], toSkip: [], conflicting: [], peerFilesToUpdate: new Set(['p.ts']), contentCache: new Map(), unchecked: [] },
      new Set(['badge']),
    );
    expect(plan.toInstall).toEqual(['badge']);
    expect(plan.peerFilesToUpdate).toEqual(['p.ts']);
    expect(Array.isArray(plan.npmDependencies)).toBe(true);
  });

  it('carries the components it could not check through to the plan (get_install_plan)', () => {
    const unchecked = [{ name: 'badge' as const, file: 'badge/badge.component.ts', reason: 'fetch failed' }];
    const plan = summarizePlan(
      { toInstall: [], toSkip: [], conflicting: [], peerFilesToUpdate: new Set(), contentCache: new Map(), unchecked },
      new Set(['badge']),
    );
    expect(plan.unchecked).toEqual(unchecked);
    expect(plan.toInstall).toEqual([]);
  });

  it('surfaces suggestedAddons for a plan whose breaking changes recommend one (C12)', () => {
    const plan = summarizePlan(
      { toInstall: ['data-table'], toSkip: [], conflicting: [], peerFilesToUpdate: new Set(), contentCache: new Map(), unchecked: [] },
      new Set(['data-table']),
    );
    expect(plan.suggestedAddons).toEqual(['data-table/context-menu', 'data-table/export', 'data-table/pivot']);
  });

  it('reports an empty suggestedAddons list when nothing recommends an addon (C12)', () => {
    const plan = summarizePlan(
      { toInstall: ['badge'], toSkip: [], conflicting: [], peerFilesToUpdate: new Set(), contentCache: new Map(), unchecked: [] },
      new Set(['badge']),
    );
    expect(plan.suggestedAddons).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// buildInstallSummary — the grouped install summary (UC-1 … UC-7)
// ---------------------------------------------------------------------------

describe('buildInstallSummary', () => {
  const names = (group: { components: readonly { name: string }[] }): string[] =>
    group.components.map(c => c.name);

  it('groups a lone requested base and its shared deps (T-1)', () => {
    const summary = buildInstallSummary({
      requested: ['rich-text-editor'],
      chosen: [],
      written: ['rich-text-editor', 'separator'],
      skipped: [],
      declined: [],
    });

    expect(names(summary.requested)).toEqual(['rich-text-editor']);
    expect(names(summary.shared)).toEqual(['separator']);
    expect(names(summary.addons)).toEqual([]);
  });

  it('counts files per component from registry.files and totals them (T-2)', () => {
    const summary = buildInstallSummary({
      requested: ['rich-text-editor'],
      chosen: [],
      written: ['rich-text-editor', 'separator'],
      skipped: [],
      declined: [],
    });

    const rteFiles = registry['rich-text-editor'].files.length;
    const sepFiles = registry['separator'].files.length;
    expect(summary.requested.components[0]).toEqual({ name: 'rich-text-editor', files: rteFiles });
    expect(summary.requested.files).toBe(rteFiles);
    expect(summary.shared.files).toBe(sepFiles);
    expect(summary.totalFiles).toBe(rteFiles + sepFiles);
  });

  it('dedupes shared lib files across the written set (T-3)', () => {
    const summary = buildInstallSummary({
      requested: ['rich-text-editor'],
      chosen: ['rich-text-editor/links'],
      written: ['rich-text-editor', 'rich-text-editor/links'],
      skipped: [],
      declined: [],
    });

    const union = new Set([
      ...(registry['rich-text-editor'].libFiles ?? []),
      ...(registry['rich-text-editor/links'].libFiles ?? []),
    ]);
    expect(summary.libFiles).toBe(union.size);
    const summed = (registry['rich-text-editor'].libFiles ?? []).length
      + (registry['rich-text-editor/links'].libFiles ?? []).length;
    expect(summary.libFiles).toBeLessThan(summed);
  });

  it('puts chosen addons under addons and an addon-only dep under shared (T-4)', () => {
    const summary = buildInstallSummary({
      requested: ['rich-text-editor'],
      chosen: ['rich-text-editor/links'],
      written: ['rich-text-editor', 'rich-text-editor/links', 'popover', 'separator'],
      skipped: [],
      declined: [],
    });

    expect(names(summary.requested)).toEqual(['rich-text-editor']);
    expect(names(summary.addons)).toEqual(['rich-text-editor/links']);
    expect(names(summary.shared)).toEqual(['popover', 'separator']);
    expect(summary.hasCompanions).toBe(false);
  });

  it('flags hasCompanions when a non-addon companion was chosen (T-4)', () => {
    const summary = buildInstallSummary({
      requested: ['tree'],
      chosen: ['context-menu'],
      written: ['tree', 'context-menu'],
      skipped: [],
      declined: [],
    });

    expect(names(summary.addons)).toEqual(['context-menu']);
    expect(summary.hasCompanions).toBe(true);
  });

  it('treats a directly requested addon as Requested and its base as shared (T-4)', () => {
    const summary = buildInstallSummary({
      requested: ['rich-text-editor/links'],
      chosen: [],
      written: ['rich-text-editor/links', 'rich-text-editor'],
      skipped: [],
      declined: [],
    });

    expect(names(summary.requested)).toEqual(['rich-text-editor/links']);
    expect(names(summary.shared)).toEqual(['rich-text-editor']);
  });

  it('puts skipped components under skipped and excludes them from totalFiles (T-5)', () => {
    const summary = buildInstallSummary({
      requested: ['badge'],
      chosen: [],
      written: [],
      skipped: ['badge', 'skeleton'],
      declined: [],
    });

    expect(names(summary.skipped)).toEqual(['badge', 'skeleton']);
    expect(summary.skipped.files).toBe(
      registry['badge'].files.length + registry['skeleton'].files.length,
    );
    expect(summary.totalFiles).toBe(0);
    expect(summary.requested.components).toEqual([]);
  });

  it('reports declined components without counting their files (T-5)', () => {
    const summary = buildInstallSummary({
      requested: ['badge'],
      chosen: [],
      written: [],
      skipped: [],
      declined: ['badge'],
    });

    expect(summary.declined).toEqual(['badge']);
    expect(summary.totalFiles).toBe(0);
  });
});

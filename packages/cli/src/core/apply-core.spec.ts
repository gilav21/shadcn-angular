import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { ApplyError, resolveAddonInfo, wireAddonCore, applyCore } from './apply-core.js';
import { getDefaultConfig } from '../utils/config.js';
import { emptyMergeReport } from './merge.js';
import { performInstall } from './install.js';
import { registry, type AddonAttach, type ComponentDefinition } from '../registry/index.js';

const STDLIB = 'infinite-canvas/node-editor-stdlib';

// The real installer, except where a test scripts its result.
vi.mock('./install.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./install.js')>();
  return { ...actual, performInstall: vi.fn(actual.performInstall) };
});

describe('resolveAddonInfo', () => {
  it('resolves a real addon entry to its attach metadata', () => {
    const info = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    expect(info.parent).toBe('data-table');
    expect(info.tag).toBe('ui-data-table');
    expect(info.selector).toBe('uiDtContextMenu');
    expect(info.requiresBaseFiles).toContain('data-table/data-table.host.ts');
  });

  it('defaults the tag to the ui- prefix when none is given', () => {
    expect(resolveAddonInfo('data-table/context-menu', 'src/app/ui').tag).toBe('ui-data-table');
  });

  it('uses the configured prefix for the base tag (prefixed install)', () => {
    const info = resolveAddonInfo('data-table/context-menu', 'src/app/ui', 'acme');
    expect(info.tag).toBe('acme-data-table');
    // The attribute selector is a camelCase directive selector — the prefix
    // rewrite never touches it, so it stays canonical regardless of prefix.
    expect(info.selector).toBe('uiDtContextMenu');
  });

  it('throws ApplyError (not process.exit) for a non-addon component', () => {
    expect(() => resolveAddonInfo('button', 'src/app/ui')).toThrow(ApplyError);
  });

  it('refuses an addon whose attach kind this CLI does not know, without wiring it as a directive', () => {
    const mutable = registry as unknown as Record<string, ComponentDefinition>;
    const real = registry[STDLIB];
    const attach = { ...real.attach, kind: 'route\u001b[2J' } as unknown as AddonAttach;
    mutable[STDLIB] = { ...real, attach };
    try {
      expect(() => resolveAddonInfo(STDLIB, 'src/app/ui')).toThrow(ApplyError);
      const message = (() => { try { resolveAddonInfo(STDLIB, 'src/app/ui'); return ''; } catch (e) { return (e as Error).message; } })();
      // The kind comes from the untrusted live manifest: printed escaped, never raw.
      expect(message).toContain(String.raw`addon of kind "route\u001b[2J"`);
      expect(message).toContain(`npx @gilav21/shadcn-angular@latest apply ${STDLIB}`);
    } finally {
      mutable[STDLIB] = real;
    }
  });
});

describe('wireAddonCore (silent, non-interactive)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apply-core-'));
  });
  afterEach(async () => {
    await fs.remove(dir);
  });

  const COMPONENT = (template: string, className = 'FooComponent') => `import { Component } from '@angular/core';

@Component({
  selector: 'app-foo',
  standalone: true,
  imports: [],
  template: \`${template}\`,
})
export class ${className} {}
`;

  it('wires the addon attribute + import into a target chosen by class name', async () => {
    const file = path.join(dir, 'foo.component.ts');
    await fs.writeFile(file, COMPONENT('<ui-data-table></ui-data-table>'));

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, ['FooComponent'], { branch: 'master' }, dir, []);

    expect(result.totalWired).toBe(1);
    const after = await fs.readFile(file, 'utf-8');
    expect(after).toContain('uiDtContextMenu');
    expect(after).toContain("DataTableContextMenuDirective");
    expect(after).toMatch(/imports:\s*\[DataTableContextMenuDirective/);
  });

  it('finds the usage by project scan when no component is named', async () => {
    const file = path.join(dir, 'bar.component.ts');
    await fs.writeFile(file, COMPONENT('<ui-data-table />', 'BarComponent'));

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, [], { branch: 'master' }, dir, []);

    expect(result.totalWired).toBe(1);
    expect(result.targets[0].className).toBe('BarComponent');
    expect(await fs.readFile(file, 'utf-8')).toContain('uiDtContextMenu');
  });

  it('wires nothing for an import-only addon, even when called directly', async () => {
    const file = path.join(dir, 'graph.component.ts');
    const original = COMPONENT('<ui-infinite-canvas class="h-96" />', 'GraphComponent');
    await fs.writeFile(file, original);

    const addon = resolveAddonInfo(STDLIB, 'src/app/ui');
    const result = await wireAddonCore(addon, ['GraphComponent'], { branch: 'master', all: true }, dir, []);

    expect(result).toEqual({ targets: [], totalWired: 0 });
    expect(await fs.readFile(file, 'utf-8')).toBe(original);
  });

  it('wires every component that uses the base, in any file and each in its own imports', async () => {
    const app = path.join(dir, 'app.ts');
    const grid = (className: string, template: string) => `@Component({ imports: [], ${template} })\nexport class ${className} {}\n`;
    await fs.writeFile(app, grid('First', 'template: `<ui-data-table />`') + grid('Second', "templateUrl: './second.html'"));
    await fs.writeFile(path.join(dir, 'second.html'), '<ui-data-table />');
    const spec = grid('Host', 'template: `<ui-data-table />`');
    await fs.writeFile(path.join(dir, 'app.spec.ts'), spec);

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, [], { branch: 'master' }, dir, []);

    expect(result.targets.map(t => [t.className, t.wired])).toEqual([['First', 1], ['Second', 1]]);
    const after = await fs.readFile(app, 'utf-8');
    expect(after.match(/imports: \[DataTableContextMenuDirective\]/g)).toHaveLength(2);
    expect(after).toContain('template: `<ui-data-table uiDtContextMenu />`');
    expect(after.match(/^import /gm)).toHaveLength(1);
    expect(await fs.readFile(path.join(dir, 'second.html'), 'utf-8')).toBe('<ui-data-table uiDtContextMenu />');
    expect(await fs.readFile(path.join(dir, 'app.spec.ts'), 'utf-8')).toBe(spec);
  });

  it('asks for a hand where a scan cannot read a component\'s template', async () => {
    const file = path.join(dir, 'app.ts');
    const source = '@Component({ imports: [], template: build() })\nexport class Built {}\n';
    await fs.writeFile(file, source);

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, [], { branch: 'master' }, dir, []);

    expect(result.targets).toEqual([{ className: 'Built', wired: 0, snippet: true }]);
    expect(await fs.readFile(file, 'utf-8')).toBe(source);
  });

  it('leaves a named component that has no usage of the base as it was', async () => {
    const file = path.join(dir, 'foo.component.ts');
    const original = COMPONENT('<p>no table here</p>');
    await fs.writeFile(file, original);

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, ['FooComponent'], { branch: 'master' }, dir, []);

    expect(result.totalWired).toBe(0);
    expect(await fs.readFile(file, 'utf-8')).toBe(original);
  });

  it('dry-run reports the wiring count without touching the file', async () => {
    const file = path.join(dir, 'foo.component.ts');
    const original = COMPONENT('<ui-data-table></ui-data-table>');
    await fs.writeFile(file, original);

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    const result = await wireAddonCore(addon, ['FooComponent'], { dryRun: true, branch: 'master' }, dir, []);

    expect(result.totalWired).toBe(1);
    expect(await fs.readFile(file, 'utf-8')).toBe(original);
  });

  it('is idempotent — re-wiring an already-wired target changes nothing', async () => {
    const file = path.join(dir, 'foo.component.ts');
    await fs.writeFile(file, COMPONENT('<ui-data-table></ui-data-table>'));

    const addon = resolveAddonInfo('data-table/context-menu', 'src/app/ui');
    await wireAddonCore(addon, ['FooComponent'], { branch: 'master' }, dir, []);
    const afterFirst = await fs.readFile(file, 'utf-8');
    const second = await wireAddonCore(addon, ['FooComponent'], { branch: 'master' }, dir, []);

    expect(second.totalWired).toBe(0);
    expect(await fs.readFile(file, 'utf-8')).toBe(afterFirst);
  });
});

describe('applyCore on an import-only addon', () => {
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apply-core-import-')); });
  afterEach(async () => { await fs.remove(dir); });

  it('leaves every usage of the parent untouched and returns the import line', async () => {
    const file = path.join(dir, 'graph.component.ts');
    const original = `import { Component } from '@angular/core';
import { InfiniteCanvasComponent } from './ui/infinite-canvas';

@Component({
  selector: 'app-graph',
  standalone: true,
  imports: [InfiniteCanvasComponent],
  template: \`<ui-infinite-canvas class="h-96" />\`,
})
export class GraphComponent {}
`;
    await fs.writeFile(file, original);
    vi.mocked(performInstall).mockResolvedValueOnce({
      installed: [], current: [], behind: [], skipped: [], declined: [], pruned: [], warnings: [],
      mergeReport: emptyMergeReport(), failures: [], unchecked: [],
    });

    const result = await applyCore(STDLIB, ['GraphComponent'], { branch: 'master', yes: true, all: true, class: 'h-96' }, dir, getDefaultConfig());

    expect(await fs.readFile(file, 'utf-8')).toBe(original);
    expect(result).toMatchObject({ kind: 'import', installed: true, targets: [], totalWired: 0 });
    // An MCP caller cannot see a console warning: the result names what had no effect.
    expect(result.ignored).toEqual(['GraphComponent', 'all', 'class']);
    // No selector/tag: they would read as "put STDLIB_NODE_TYPES on <ui-infinite-canvas>".
    expect(result.snippet).toEqual({ import: "import { STDLIB_NODE_TYPES } from '@/components/ui/infinite-canvas/addons/node-editor-stdlib';" });
  });

  it('says where an import-only component or directive goes, in the tags of the configured prefix', async () => {
    const config = { ...getDefaultConfig(), prefix: 'acme' };

    const result = await applyCore('infinite-canvas/node-editor-context-menu', [], { branch: 'master', dryRun: true }, dir, config);

    // A prefixed install renames the tags but never the attribute selectors.
    expect(result.snippet.usage).toBe('add NodeEditorContextMenuDirective to @Component imports, then add a <acme-context-menu #menu> (ContextMenuComponent and its parts in imports too) and put [uiNodeEditorContextMenu]="menu" on <acme-node-editor>');
    expect(result).not.toHaveProperty('ignored');
  });
});

describe('applyCore merge reporting', () => {
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apply-core-merge-')); });
  afterEach(async () => { await fs.remove(dir); });

  it('threads a mergeReport through the result (empty on a dry-run, no install)', async () => {
    const result = await applyCore('data-table/context-menu', [], { branch: 'master', dryRun: true }, dir, getDefaultConfig());
    // The field must exist so the MCP apply_addon tool can surface install conflicts
    // (previously the performInstall result was discarded).
    expect(result.mergeReport).toEqual(emptyMergeReport());
    expect(result.installed).toBe(false);
  });
});

describe('applyCore on an install that did not complete', () => {
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apply-core-incomplete-')); });
  afterEach(async () => { await fs.remove(dir); });

  it('returns the failure instead of blaming the base for a missing contract file, and wires nothing', async () => {
    const failure = { stage: 'component', component: 'data-table', file: 'data-table/data-table.host.ts', message: 'ECONNRESET' } as const;
    vi.mocked(performInstall).mockResolvedValueOnce({
      installed: [], current: [], behind: [], skipped: [], declined: [], pruned: [], warnings: [],
      mergeReport: emptyMergeReport(), failures: [failure], unchecked: [],
    });

    const result = await applyCore('data-table/context-menu', [], { branch: 'master', yes: true }, dir, getDefaultConfig());

    expect(result.failures).toEqual([failure]);
    expect(result.installed).toBe(false);
    expect(result.totalWired).toBe(0);
  });
});

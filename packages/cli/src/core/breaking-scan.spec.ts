import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { extractBreakingTokens, scanTargets, scanFilesForTokens, printBreakingUsages } from './breaking-scan.js';
import { registry, type ComponentName } from '../registry/index.js';
import type { BreakingChange } from '../registry/index.js';

/** The two real data-table input breaking entries the M4/L8 fix targets. */
function dataTableInputBreaking(): BreakingChange[] {
    return (registry['data-table'].breaking ?? []).filter(c => c.kind === 'input');
}

describe('extractBreakingTokens', () => {
    it('extracts every bracketed input name from a multi-input entry', () => {
        const change: BreakingChange = {
            kind: 'input',
            from: '[rowActions] / [showRowActionsColumn] / [showRowActionsContextMenu] on <ui-data-table>',
            to: 'the uiDtContextMenu directive', note: '', codemod: 'none',
        };
        expect(extractBreakingTokens(change)).toEqual([
            'rowActions', 'showRowActionsColumn', 'showRowActionsContextMenu',
        ]);
    });

    it('extracts a single bracketed input', () => {
        const change: BreakingChange = {
            kind: 'input', from: '[enableColumnMenu] on <ui-data-table>', note: '', codemod: 'none',
        };
        expect(extractBreakingTokens(change)).toEqual(['enableColumnMenu']);
    });

    it('uses the raw from token for a selector change with no brackets', () => {
        const change: BreakingChange = {
            kind: 'selector', from: 'virtualItem', to: 'uiVirtualItem', note: '', codemod: 'selector',
        };
        expect(extractBreakingTokens(change)).toEqual(['virtualItem']);
    });

    it('ignores kinds with no bracketed tokens (output rename, type change)', () => {
        expect(extractBreakingTokens({ kind: 'output', from: 'error', to: 'loadError', note: '' })).toEqual([]);
        expect(extractBreakingTokens({ kind: 'type', from: 'items: T[]', to: 'items: T[] where T', note: '' })).toEqual([]);
    });

    it('matches the real registry data-table entries', () => {
        const tokens = dataTableInputBreaking().flatMap(extractBreakingTokens);
        expect(tokens).toContain('rowActions');
        expect(tokens).toContain('showRowActionsColumn');
        expect(tokens).toContain('enableColumnMenu');
    });
});

describe('scanFilesForTokens', () => {
    const tokens = ['rowActions', 'showRowActionsColumn', 'enableColumnMenu'].map(token => ({ token }));

    it('finds a property binding form [token] with a 1-based line number', () => {
        const content = [
            '<ui-data-table',
            '  [data]="rows"',
            '  [rowActions]="actions" />',
        ].join('\n');
        const usages = scanFilesForTokens([{ path: 'a.html', content }], tokens);
        expect(usages).toEqual([{ path: 'a.html', line: 3, token: 'rowActions', binding: '[rowActions]' }]);
    });

    it('finds banana-box [(token)] and event (token) forms without double-counting', () => {
        const banana = scanFilesForTokens(
            [{ path: 'a.html', content: '<x [(enableColumnMenu)]="v" />' }], tokens,
        );
        expect(banana).toEqual([{ path: 'a.html', line: 1, token: 'enableColumnMenu', binding: '[(enableColumnMenu)]' }]);
        const event = scanFilesForTokens(
            [{ path: 'b.html', content: '<x (rowActions)="onit()" />' }], tokens,
        );
        expect(event).toEqual([{ path: 'b.html', line: 1, token: 'rowActions', binding: '(rowActions)' }]);
    });

    it('does not match a longer token that merely contains a shorter one', () => {
        // scanning only for [rowActions] must NOT report [showRowActionsColumn]
        const usages = scanFilesForTokens(
            [{ path: 'a.html', content: '<x [showRowActionsColumn]="true" />' }], [{ token: 'rowActions' }],
        );
        expect(usages).toEqual([]);
    });

    it('counts a plain attribute as a use only on the element the change names', () => {
        const content = '<ui-data-table enableColumnMenu/>\n<x enableColumnMenu />';

        const usages = scanFilesForTokens([{ path: 'a.html', content }], [{ token: 'enableColumnMenu', on: 'ui-data-table' }]);
        const unscoped = scanFilesForTokens([{ path: 'a.html', content }], tokens);

        expect(usages).toEqual([{ path: 'a.html', line: 1, token: 'enableColumnMenu', binding: 'enableColumnMenu' }]);
        expect(unscoped).toEqual([]);
    });

    it('reports one usage per line per token across multiple files', () => {
        const usages = scanFilesForTokens([
            { path: 'a.html', content: '<x [rowActions]="a" /><x [rowActions]="c" />\n<y [enableColumnMenu]="b" />' },
            { path: 'b.html', content: 'nothing here' },
        ], tokens);
        expect(usages).toEqual([
            { path: 'a.html', line: 1, token: 'rowActions', binding: '[rowActions]' },
            { path: 'a.html', line: 2, token: 'enableColumnMenu', binding: '[enableColumnMenu]' },
        ]);
    });

    it('counts a binding only on the element its change names, under the consumer prefix', () => {
        const content = [
            '<img (error)="fallback()" />',
            '<ui-file-viewer (error)="a()" />',
            '<acme-file-viewer [file]="f"',
            '  (error)="b()" />',
        ].join('\n');

        const usages = scanFilesForTokens([{ path: 'a.html', content }], [{ token: 'error', on: 'ui-file-viewer' }], 'acme');

        expect(usages).toEqual([{ path: 'a.html', line: 4, token: 'error', binding: '(error)' }]);
    });

    it('still sees a tag after a stray < earlier in an inline template\'s TypeScript', () => {
        const content = [
            'for (let i = 0; i<n; i++) {}',
            'const template = `<ui-data-table [rowActions]="a" />`;',
        ].join('\n');

        const usages = scanFilesForTokens([{ path: 'a.ts', content }], [{ token: 'rowActions', on: 'ui-data-table' }]);

        expect(usages.map(u => u.line)).toEqual([2]);
    });

    it('reads a binding whose = sits on a line of its own', () => {
        const content = '<ui-data-table\n  [rowActions]\n  =\n  "actions" />';

        const usages = scanFilesForTokens([{ path: 'a.html', content }], tokens);

        expect(usages.map(u => u.line)).toEqual([2]);
    });

    it('counts a directive written as a plain or structural attribute', () => {
        const content = [
            '<ng-template virtualItem let-item />',
            '<li *virtualItem="let item" />',
            '<div uiRichTextResourcePolicy="example.com" />',
        ].join('\n');
        const targets = [
            ...scanTargets({ kind: 'selector', from: 'virtualItem', note: '', codemod: 'selector' }),
            ...scanTargets({ kind: 'input', from: '[uiRichTextResourcePolicy]="hosts"', note: '' }),
        ];

        const usages = scanFilesForTokens([{ path: 'a.html', content }], targets);

        expect(usages.map(u => u.line)).toEqual([1, 2, 3]);
        // `*name` is listed as `name`, so both spellings on one line are one usage.
        expect(usages.map(u => u.token)).toEqual(['virtualItem', 'virtualItem', 'uiRichTextResourcePolicy']);
    });

    it('lists a binding the parser did not read as an attribute, but no comparison or arrow like one', () => {
        const content = [
            'const [error] = take(); try { go(); } catch (error) { log(error); }',
            'const report = (error) => (error) == null;',
            String.raw`template: "<ui-file-viewer (error)=\"f()\" [x]=\"i == 3\" />",`,
            String.raw`template: "<ui-data-table [rowActions]=\"a\" [(sort)]=\"s\" [x]=\"i == 3\" />",`,
            '<ui-data-table [rowActions]="a" />',
            `template: '<ui-data-table ' + '[rowActions]="a"></ui-data-table>',`,
            // The unclosed quote makes one bogus `<img>` of this line and the next.
            '<!-- <img src=" -->',
            '<ui-file-viewer [file]="f" (error)="f()" />',
        ].join('\n');
        const targets = [{ token: 'sort' }, { token: 'rowActions' }, { token: 'error', on: 'ui-file-viewer', event: true }];

        const usages = scanFilesForTokens([{ path: 'a.ts', content }], targets);

        expect(usages.map(u => `${u.line} ${u.binding}`)).toEqual(['3 (error)', '4 [(sort)]', '4 [rowActions]', '5 [rowActions]', '6 [rowActions]', '8 (error)']);
    });

    it('takes only the event binding as a use of an output', () => {
        const content = '<ui-file-viewer [error]="x" />\n<ui-file-viewer error="y" />\n<ui-file-viewer (error)="f()" />';
        const targets = (registry['file-viewer'].breaking ?? []).flatMap(scanTargets);

        const usages = scanFilesForTokens([{ path: 'a.html', content }], targets);

        expect(usages.map(u => `${u.line} ${u.binding}`)).toEqual(['3 (error)']);
    });

    it('leaves alone an input that lives on in the directive already on the element', () => {
        const content = [
            '<ui-data-table uiDtContextMenu [rowActions]="a" [enableColumnMenu]="true" />',
            '<ui-data-table uiDtExport [exportDataProvider]="p" />',
            '<ui-data-table [rowActions]="a" />',
            '<ui-data-table uiDtContextMenu [showRowActionsColumn]="true" />',
        ].join('\n');

        const usages = scanFilesForTokens(
            [{ path: 'a.html', content }], (registry['data-table'].breaking ?? []).flatMap(scanTargets),
        );

        expect(usages.map(u => `${u.line} ${u.token}`)).toEqual(['3 rowActions', '4 showRowActionsColumn']);
    });

    it('reads a tag whose class bindings hold a slash or a bracketed >', () => {
        const content = [
            '<ui-data-table [class.border-primary/50]="on" [rowActions]="a" />',
            '<ui-data-table [class.[& > td]:p-0]="on" [rowActions]="a"/>',
            '<ui-data-table disabled/><ui-data-table [rowActions]="a"></ui-data-table>',
            `<ui-data-table [class.after:content-['[']]="on"\n [rowActions]="a" />`,
        ].join('\n');

        const usages = scanFilesForTokens([{ path: 'a.html', content }], tokens);

        expect(usages.map(u => u.line)).toEqual([1, 2, 3, 5]);
    });

    it('reports a removed element by its tag, under the consumer prefix', () => {
        const change = (registry['data-table'].breaking ?? []).find(c => c.from === 'ui-data-table-filter-builder');
        const content = '<div></div>\n<acme-data-table-filter-builder [columns]="c" />';

        const usages = scanFilesForTokens([{ path: 'a.html', content }], scanTargets(change as BreakingChange), 'acme');

        expect(usages).toEqual([
            { path: 'a.html', line: 2, token: 'ui-data-table-filter-builder', binding: '<acme-data-table-filter-builder>' },
        ]);
    });

    it('returns nothing when no token is bound', () => {
        expect(scanFilesForTokens([{ path: 'a.html', content: '<ui-data-table [data]="x" />' }], tokens)).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// printBreakingUsages — end-to-end against real consumer files on disk
// ---------------------------------------------------------------------------

describe('printBreakingUsages', () => {
    let root = '';
    let logged: string[] = [];

    /** Write an app component with an external `.html` template. */
    async function writeExternalTemplateComponent(dir: string, name: string, template: string): Promise<void> {
        await fs.ensureDir(dir);
        await fs.writeFile(path.join(dir, `${name}.component.ts`), [
            `import { Component } from '@angular/core';`,
            `@Component({ selector: 'app-${name}', templateUrl: './${name}.component.html' })`,
            `export class ${name}Component {}`,
        ].join('\n'));
        await fs.writeFile(path.join(dir, `${name}.component.html`), template);
    }

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'breaking-scan-'));
        logged = [];
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            logged.push(args.map(String).join(' '));
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.remove(root);
    });

    it('reports the consumer file and 1-based line that binds a removed input', async () => {
        // Angular 20 writes `app.ts`, not `app.component.ts`.
        await fs.writeFile(path.join(root, 'app.ts'), [
            `@Component({ selector: 'app-root',`,
            `  // templateUrl: './old.html',`,
            '  templateUrl: `./app.html` })',
            'export default class App {}',
        ].join('\n'));
        await fs.writeFile(path.join(root, 'app.html'), [
            '<h1>Report</h1>',
            '<ui-data-table',
            '  [rowActions]="actions" />',
        ].join('\n'));

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        const output = logged.join('\n');
        expect(output).toContain('data-table');
        expect(output).toContain('app.html:3 [rowActions]');
    });

    it('resolves an inline template to the .ts file itself', async () => {
        await fs.writeFile(path.join(root, 'main.ts'), [
            // Quotes in a regex must not hide the component below it.
            'const MARKS = /[`"\']/g;',
            '@Component({',
            '  selector: "app-inline",',
            '  template: `<ui-data-table [enableColumnMenu]="true" />`,',
            '})',
            'class App {}',
        ].join('\n'));

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        expect(logged.join('\n')).toContain('main.ts:4 [enableColumnMenu]');
    });

    it('reads each template a file names beside the ones it holds, and a shared one once', async () => {
        const use = '<ui-data-table [rowActions]="a" />';
        await fs.writeFile(path.join(root, 'main.ts'), [
            `@Component({ templateUrl: './shell.html' })`,
            'class Shell {}',
            `@Component({ template: '${use}' })`,
            'class Grid {}',
            `@Component({ templateUrl: './shell.html' })`,
            'class Aside {}',
        ].join('\n'));
        // A `.component.ts` is read however it spells its decorator.
        await fs.writeFile(path.join(root, 'old.component.ts'), `@NgComponent({ template: '${use}' })`);
        await fs.writeFile(path.join(root, 'shell.html'), use);
        await fs.writeFile(path.join(root, 'shell.spec.ts'), [
            `@Component({ templateUrl: './shell.html' })`,
            'class Host {}',
        ].join('\n'));

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        const listed = logged.join('\n').split('\n').filter((line) => line.includes('[rowActions]')).map((line) => line.trim());
        expect([...listed].sort((a, b) => a.localeCompare(b)))
            .toEqual(['main.ts:3 [rowActions]', 'old.component.ts:1 [rowActions]', 'shell.html:1 [rowActions]']);
    });

    it('names a file it cannot read and checks the rest', async () => {
        await writeExternalTemplateComponent(root, 'page', '<ui-data-table [rowActions]="a" />');
        await fs.writeFile(path.join(root, 'locked.ts'), 'export const x = 1;');
        const read = fs.readFile.bind(fs);
        vi.spyOn(fs, 'readFile').mockImplementation(((file: string, encoding: BufferEncoding) =>
            file.endsWith('locked.ts') ? Promise.reject(new Error('EACCES')) : read(file, encoding)) as typeof fs.readFile);
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        expect(logged.join('\n')).toContain('page.component.html:1 [rowActions]');
        expect(warned).toHaveBeenCalledWith(expect.stringContaining('locked.ts'));
    });

    it('reports a renamed output only where the changed component is used, under its prefix', async () => {
        await writeExternalTemplateComponent(root, 'gallery', [
            '<img (error)="fallback()" />',
            '<acme-file-viewer (error)="failed($event)" />',
        ].join('\n'));

        await printBreakingUsages(['file-viewer'] as ComponentName[], root, [], 'acme');

        const output = logged.join('\n');
        expect(output).toContain('gallery.component.html:2 (error)');
        expect(output).not.toContain('gallery.component.html:1');
    });

    it('reassures a consumer whose code binds none of the removed inputs', async () => {
        await writeExternalTemplateComponent(root, 'clean', '<ui-data-table [data]="rows" />');

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        const output = logged.join('\n');
        expect(output).toContain('no usages found in your app code');
        expect(output).not.toContain('.component.html:');
    });

    it('prints nothing when no touched component carries scannable breaking tokens', async () => {
        await writeExternalTemplateComponent(root, 'page', '<ui-data-table [rowActions]="a" />');

        await printBreakingUsages(['button', 'badge'] as ComponentName[], root, []);

        expect(logged).toEqual([]);
    });

    it('caps the listing at 10 usages and reports the remainder as "+N more"', async () => {
        const lines = Array.from({ length: 13 }, (...[, i]) => `<ui-data-table [rowActions]="a${i}" />`);
        await writeExternalTemplateComponent(root, 'many', lines.join('\n'));

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        const output = logged.join('\n');
        expect(output).toContain('many.component.html:10 [rowActions]');
        expect(output).not.toContain('many.component.html:11 [rowActions]');
        expect(output).toContain('+3 more');
    });

    it('ignores a component class that declares no template at all', async () => {
        await fs.writeFile(path.join(root, 'no-template.component.ts'), [
            `import { Component } from '@angular/core';`,
            `@Component({ selector: 'app-none' })`,
            'export class NoneComponent { readonly rowActions = []; }',
        ].join('\n'));
        await fs.writeFile(path.join(root, 'samples.ts'), [
            'export class Samples {',
            `  readonly options = { template: '<ui-data-table [rowActions]="a" />' };`,
            '}',
        ].join('\n'));
        // A template that is not there, or is a folder, stops nothing; nor does an editor's dead lock link.
        await fs.symlink(path.join(root, 'gone'), path.join(root, '.#app.ts'), 'junction');
        await fs.writeFile(path.join(root, 'broken.ts'), [
            `@Component({ templateUrl: './missing.html' })`,
            `// templateUrl: './' + name`,
            `// templateUrl: './\u0000'`,
            'export class Broken {}',
        ].join('\n'));

        await printBreakingUsages(['data-table'] as ComponentName[], root, []);

        expect(logged.join('\n')).toContain('no usages found in your app code');
    });

    it('does not scan the managed UI directory (only the consumer\'s own code)', async () => {
        const managedDir = path.join(root, 'src', 'components', 'ui');
        await writeExternalTemplateComponent(managedDir, 'data-table', '<ui-data-table [rowActions]="a" />');
        await fs.writeFile(path.join(root, 'wrapper.ts'),
            `@Component({ templateUrl: './src/components/ui/data-table.component.html' })`);
        // Editor history keeps copies of real components.
        await writeExternalTemplateComponent(path.join(root, '.history'), 'old', '<ui-data-table [rowActions]="a" />');

        await printBreakingUsages(['data-table'] as ComponentName[], root, [managedDir]);

        expect(logged.join('\n')).toContain('no usages found in your app code');
    });
});

describe('outputs that moved to a directive', () => {
    it('lists one only where neither its directive nor the full one is on the editor, comments aside', () => {
        const content = [
            '<ui-rich-text-editor (mentionInsert)="a($event)" />',
            '<ui-rich-text-editor uiRteMentions (tagInsert)="b($event)" />',
            '<ui-rich-text-editor [uiRteFull] (aiResult)="c($event)" />',
            '<!-- <ui-rich-text-editor (aiError)="d($event)" /> -->',
            '<ui-rich-text-editor uiRteImages (fileImportStart)="e($event)" />',
        ].join('\n');
        const targets = (registry['rich-text-editor'].breaking ?? []).flatMap(scanTargets);

        const found = scanFilesForTokens([{ path: 'page.html', content }], targets);

        expect(found.map(u => [u.line, u.binding])).toEqual([[1, '(mentionInsert)'], [5, '(fileImportStart)']]);
    });
});

describe('the registry breaking entries', () => {
    it('name the element of every scannable change that says which one it is on', () => {
        for (const name of Object.keys(registry) as ComponentName[]) {
            for (const change of registry[name].breaking ?? []) {
                const element = /on <(ui-[\w-]+)/.exec(change.from)?.[1];
                if (!element || extractBreakingTokens(change).length === 0) continue;
                expect(change.on, `${name}: ${change.from}`).toBe(element);
            }
        }
    });
});

describe('the merged data-table context menu', () => {
    const change = (registry['data-table'].breaking ?? []).find(c => c.from === 'uiDataTableContextMenu');

    it('is announced on the data-table entry, naming the addon to apply and the replacement binding', () => {
        expect(change?.suggestedAddon).toBe('data-table/context-menu');
        expect(change?.note).toContain('uiDtContextMenu [contextMenu]="menu"');
    });

    it('flags the old binding in a template and leaves the new one alone', () => {
        const usages = scanFilesForTokens([
            { path: 'old.html', content: '<ui-data-table [uiDataTableContextMenu]="menu" (rowContextMenu)="row($event)" />' },
            { path: 'new.html', content: '<ui-data-table uiDtContextMenu [contextMenu]="menu" (rowContextMenu)="row($event)" />' },
        ], scanTargets(change as BreakingChange));

        expect(usages).toEqual([
            { path: 'old.html', line: 1, token: 'uiDataTableContextMenu', binding: '[uiDataTableContextMenu]' },
        ]);
    });
});

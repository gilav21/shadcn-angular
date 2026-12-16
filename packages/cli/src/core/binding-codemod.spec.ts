import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { registry, type BreakingChange, type ComponentName } from '../registry/index.js';
import {
    printBindingCodemodReport,
    rewriteBreakingBindings,
    rewriteIdentifiers,
    printHandEdits,
    rewriteTemplate,
    ruleOf,
    ruleTokens,
    rulesFor,
} from './binding-codemod.js';
import { commentScope } from './component-source.js';

const rename = (map: Record<string, string>): BreakingChange =>
    ({ kind: 'input', from: 'x', note: '', codemod: 'input-rename', rename: map });
const merge = (into: string, keys: Record<string, string>): BreakingChange =>
    ({ kind: 'input', from: 'x', note: '', codemod: 'input-merge', merge: { into, keys } });
const drop = (names: string[]): BreakingChange =>
    ({ kind: 'input', from: 'x', note: '', codemod: 'input-drop', drop: names });
const counter: BreakingChange = { kind: 'input', from: 'x', note: '', codemod: 'rte-counter' };
const rules = (...changes: BreakingChange[]) => changes.map((c) => ruleOf(c)).filter((r) => r !== null);

describe('rewriteTemplate — renames', () => {
    it('renames a property, event and banana binding and keeps the expression untouched', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-editor [allowedResourceHosts]="hosts()" (remoteResource)="log($event)" [(a)]="b" />`,
            rules(rename({ allowedResourceHosts: 'allowedImageHosts', remoteResource: 'imageBlocked' })),
        );
        expect(out.content).toBe(
            `<ui-rich-text-editor [allowedImageHosts]="hosts()" (imageBlocked)="log($event)" [(a)]="b" />`,
        );
        expect(out.edits).toEqual([
            { line: 1, from: '[allowedResourceHosts]="hosts()"', to: '[allowedImageHosts]="hosts()"' },
            { line: 1, from: '(remoteResource)="log($event)"', to: '(imageBlocked)="log($event)"' },
        ]);
    });

    it('leaves a longer name that merely contains the token alone, and text outside tags', () => {
        const src = `<p>allowedResourceHosts</p><x [allowedResourceHostsExtra]="1" allowedResourceHosts="a.b" />`;
        const out = rewriteTemplate(src, rules(rename({ allowedResourceHosts: 'allowedImageHosts' })));
        expect(out.content).toBe(`<p>allowedResourceHosts</p><x [allowedResourceHostsExtra]="1" allowedImageHosts="a.b" />`);
    });

    it('preserves multi-line tags, indentation and single-quoted values', () => {
        const src = [
            '<ui-rich-text-view',
            "    [value]='doc'",
            "    [allowedResourceHosts]='hosts'",
            '    class="px-4">',
            '</ui-rich-text-view>',
        ].join('\n');
        const out = rewriteTemplate(src, rules(rename({ allowedResourceHosts: 'allowedImageHosts' })));
        expect(out.content).toBe(src.replace('[allowedResourceHosts]', '[allowedImageHosts]'));
        expect(out.edits[0].line).toBe(3);
    });

    it('keeps the value of a binding whose = sits on a line of its own', () => {
        const out = rewriteTemplate('<x (remoteResource)\n=\n"seen($event)" />', rules(rename({ remoteResource: 'imageBlocked' })));
        expect(out.content).toBe('<x (imageBlocked)="seen($event)" />');
    });

    it.each(['const t = ', '@Component({ template: '])('reaches a tag after a stray < in TypeScript, past `%s`', (opening) => {
        const src = `for (let i = 0; i<n; i++) {}\n${opening}\`<ui-file-viewer (error)="a()" />\``;
        // A rule confined to its element: reached only if the tag itself is read, not a longer "tag" around it.
        const out = rewriteTemplate(src, rulesFor(['file-viewer'] as ComponentName[]));
        expect(out.content).toBe(src.replace('(error)', '(loadError)'));
    });

    it('renames an output where it is listened to, and no input or attribute of the same name', () => {
        const src = '<ui-file-viewer [error]="x" error="y" (error)="f()" />';
        const out = rewriteTemplate(src, rulesFor(['file-viewer'] as ComponentName[]));
        expect(out.content).toBe(src.replace('(error)', '(loadError)'));
    });

    it('reads a key named [ as part of an event name, not as an open bracket', () => {
        const src = '<ui-file-viewer (keydown.[)="i > 0 && prev()" (error)="f()" />';
        const out = rewriteTemplate(src, rulesFor(['file-viewer'] as ComponentName[]));
        expect(out.content).toBe(src.replace('(error)', '(loadError)'));
    });

    it('leaves an escaped-quote value of a quoted inline template as it was', () => {
        const src = String.raw`template: "<x (remoteResource)=\"seen(a, b)\" />"`;
        const out = rewriteTemplate(src, rules(rename({ remoteResource: 'imageBlocked' })));
        expect(out.content).toBe(src.replace('(remoteResource)', '(imageBlocked)'));
    });

    it('does not reformat a tag it makes no edit to', () => {
        const src = '<x [file] = "f" />';
        expect(rewriteTemplate(src, rules(rename({ allowedResourceHosts: 'allowedImageHosts' }), drop(['gone']))).content).toBe(src);
    });

    it('is a no-op on a template with nothing to rewrite, byte for byte', () => {
        const src = `<div [x]="1 > 0" title='a "b"'>{{ a < b }}</div>\n<!-- <ui-rich-text-editor> -->`;
        expect(rewriteTemplate(src, rules(rename({ allowedResourceHosts: 'allowedImageHosts' }))).content).toBe(src);
    });
});

describe('rewriteTemplate — merges', () => {
    const history = merge('history', {
        historyLimit: 'limit', historyDebounceMs: 'debounceMs', recordExternalWrites: 'recordExternalWrites',
    });

    it('folds bound and static inputs into one object binding at the first input\'s position', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-editor mode="html" [historyLimit]="200" placeholder="x" historyDebounceMs="500" [recordExternalWrites]="rec()" />`,
            rules(history),
        );
        expect(out.content).toBe(
            `<ui-rich-text-editor mode="html" [history]="{ limit: 200, debounceMs: 500, recordExternalWrites: rec() }" placeholder="x" />`,
        );
    });

    it('quotes a static string value and treats a bare attribute as true', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-editor uiRteImages uiRteImagesSources="url" uiRteImagesAutoUpload />`,
            rules(merge('uiRteImagesUpload', { uiRteImagesSources: 'sources', uiRteImagesAutoUpload: 'auto' })),
        );
        expect(out.content).toBe(
            `<ui-rich-text-editor uiRteImages [uiRteImagesUpload]="{ sources: 'url', auto: true }" />`,
        );
    });

    it('wraps the old wrapper value into the new object', () => {
        const out = rewriteTemplate(
            `<div [uiRichTextResourcePolicy]="hosts"><ui-rich-text-view [value]="a" /></div>`,
            rules(merge('uiRichTextAllow', { uiRichTextResourcePolicy: 'imageHosts' })),
        );
        expect(out.content).toBe(`<div [uiRichTextAllow]="{ imageHosts: hosts }"><ui-rich-text-view [value]="a" /></div>`);
    });

    it('absorbs a bare enable attribute into the merged object, keeping its position', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-editor mode="html" uiRteImages [uiRteImagesToolbar]="false" placeholder="x" [uiRteImagesOrder]="10" />`,
            rules(merge('uiRteImages', { uiRteImagesToolbar: 'toolbar', uiRteImagesOrder: 'order' })),
        );
        expect(out.content).toBe(
            `<ui-rich-text-editor mode="html" [uiRteImages]="{ toolbar: false, order: 10 }" placeholder="x" />`,
        );
        expect(out.manual).toEqual([]);
    });

    it('refuses to merge into an element that already binds the target, and says so', () => {
        const src = `<ui-rich-text-editor [history]="{ limit: 5 }" [historyLimit]="200" />`;
        const out = rewriteTemplate(src, rules(history));
        expect(out.content).toBe(src);
        expect(out.edits).toEqual([]);
        expect(out.manual).toHaveLength(1);
        expect(out.manual[0].to).toContain('already binds [history]');
    });
});

describe('rewriteTemplate — counter and drop', () => {
    it('turns two literal booleans into the matching counter value', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-editor [showCount]="true" [showWordCount]="true" /><ui-rich-text-editor [showWordCount]="true" /><ui-rich-text-editor [showCount]="false" />`,
            rules(counter),
        );
        expect(out.content).toBe(
            `<ui-rich-text-editor counter="both" /><ui-rich-text-editor counter="words" /><ui-rich-text-editor />`,
        );
    });

    it('turns bound booleans into an expression that yields the same counter', () => {
        const out = rewriteTemplate(`<ui-rich-text-editor [showCount]="c()" [showWordCount]="w" />`, rules(counter));
        expect(out.content).toBe(
            `<ui-rich-text-editor [counter]="(c()) && (w) ? 'both' : (c()) ? 'characters' : (w) ? 'words' : undefined" />`,
        );
    });

    it('drops a removed input and records the removal', () => {
        const out = rewriteTemplate(
            `<ui-rich-text-view [value]="a" [inheritResourcePolicy]="true" />`,
            rules(drop(['inheritResourcePolicy'])),
        );
        expect(out.content).toBe(`<ui-rich-text-view [value]="a" />`);
        expect(out.edits).toEqual([{ line: 1, from: '[inheritResourcePolicy]="true"', to: '(removed)' }]);
    });
});

describe('rewriteTemplate — what it leaves alone', () => {
    const viewer = () => rulesFor(['file-viewer'] as ComponentName[]);
    const editor = () => rulesFor(['rich-text-editor'] as ComponentName[]);

    it('skips commented-out markup, an open quote in it included, and nothing past it', () => {
        const comment = '<!-- <ui-file-viewer (error)="a()" /> <img src=" -->';

        const out = rewriteTemplate(`${comment}\n<ui-file-viewer (error)="b()" />`, viewer());

        expect(out.content).toBe(`${comment}\n<ui-file-viewer (loadError)="b()" />`);
        expect(out.edits).toHaveLength(1);
        expect(out.manual).toEqual([]);
    });

    it('takes a comment in a script only inside one literal, never from a `<!--` in a string', () => {
        const comment = '<!-- `old` <ui-file-viewer (error)="a()" /> -->';
        const script = [
            "const open = '<!--';",
            "const view = '<ui-file-viewer (error)=\"b()\" />';",
            'while (i-->0) {}',
            `const rest = \`${comment.replaceAll('`', '\\`')}\`;`,
        ].join('\n');

        const out = rewriteTemplate(script, viewer(), 'ui', commentScope(process.cwd(), 'a.ts', script));

        expect(out.content).toContain("'<ui-file-viewer (loadError)=\"b()\" />'");
        expect(out.content).toContain('<ui-file-viewer (error)="a()" /> -->');
        expect(out.edits).toHaveLength(1);
        expect(out.manual).toEqual([]);
    });

    it('renames inside an escaped string, but merges and drops nothing there', () => {
        const source = String.raw`template: "<ui-rich-text-editor [showCount]=\"a && b\" (remoteResource)=\"f()\" />",`;

        const out = rewriteTemplate(source, editor(), 'ui', []);

        expect(out.content).toBe(source.replace('remoteResource', 'imageBlocked'));
        expect(out.manual).toEqual([
            { line: 1, from: String.raw`[showCount]=\"a`, to: 'sits in an escaped string; edit by hand' },
        ]);
    });

    it('lists a rename that a `>` in an earlier escaped value hid from the parser', () => {
        const source = String.raw`template: "<ui-file-viewer [x]=\"i > 0\" (error)=\"f()\" />",`;

        const out = rewriteTemplate(source, viewer(), 'ui', []);

        expect(out.content).toBe(source);
        expect(out.manual).toEqual([{ line: 1, from: '(error)', to: 'rename to loadError by hand' }]);
    });

    it('writes a new value in the quote it leaves whole, or lists it when there is none', () => {
        const fits = rewriteTemplate(`<ui-rich-text-editor [historyLimit]='cfg["limit"]' />`, editor());
        expect(fits.content).toBe(`<ui-rich-text-editor [history]='{ limit: cfg["limit"] }' />`);

        const neither = `<ui-rich-text-editor historyLimit='a"b' />`;
        const out = rewriteTemplate(neither, editor());
        expect(out.content).toBe(neither);
        expect(out.manual.map((m) => m.to)).toEqual(['holds both kinds of quote; merge by hand']);
    });
});

describe('rewriteIdentifiers', () => {
    it('renames an exported identifier at word boundaries only', () => {
        const src = `import { RichTextResourcePolicyDirective } from '@/components/ui/rich-text-editor';\nconst x = RichTextResourcePolicyDirectiveX;`;
        const out = rewriteIdentifiers(src, rules({
            kind: 'type', from: 'x', note: '', codemod: 'identifier-rename',
            rename: { RichTextResourcePolicyDirective: 'RichTextAllowDirective' },
        }));
        expect(out.content).toBe(`import { RichTextAllowDirective } from '@/components/ui/rich-text-editor';\nconst x = RichTextResourcePolicyDirectiveX;`);
        expect(out.edits).toEqual([{ line: 1, from: 'RichTextResourcePolicyDirective', to: 'RichTextAllowDirective' }]);
    });
});

describe('the registry declares the RTE rename rules', () => {
    it('gives the editor, the view and the images addon rewritable rules', () => {
        expect(rulesFor(['rich-text-editor'] as ComponentName[]).length).toBeGreaterThanOrEqual(6);
        expect(rulesFor(['rich-text-view'] as ComponentName[]).length).toBeGreaterThanOrEqual(3);
        expect(rulesFor(['rich-text-editor/images'] as ComponentName[]).length).toBeGreaterThanOrEqual(2);
    });

    it('every rule the registry declares names at least one scannable token, except identifier renames', () => {
        for (const name of Object.keys(registry) as ComponentName[]) {
            for (const change of registry[name].breaking ?? []) {
                if (!ruleOf(change) || change.codemod === 'identifier-rename') continue;
                expect(ruleTokens(change), `${name}: ${change.from}`).not.toHaveLength(0);
            }
        }
    });

    it('confines every tag rule to the element it belongs to, except the one on a wrapper', () => {
        for (const name of Object.keys(registry) as ComponentName[]) {
            for (const change of registry[name].breaking ?? []) {
                const rule = ruleOf(change);
                if (!rule || rule.kind === 'identifier') continue;
                expect(change.on !== undefined || change.from.includes('wrapper element'), `${name}: ${change.from}`).toBe(true);
            }
        }
    });

    it('renames the file-viewer output on its own element only, from a change that carries no map', () => {
        const src = '<ui-file-viewer (error)="fail($event)" />\n<img (error)="fallback()" />';

        const out = rewriteTemplate(src, rulesFor(['file-viewer'] as ComponentName[]));

        expect(out.content).toBe('<ui-file-viewer (loadError)="fail($event)" />\n<img (error)="fallback()" />');
        // A published CLI that predates `on` applies a `rename` map to every element, so this entry must carry none.
        expect(registry['file-viewer'].breaking?.[0].rename).toBeUndefined();
        expect(ruleOf({ kind: 'output', from: 'error', to: 'loadError', note: '', codemod: 'output-rename' })).toBeNull();
    });

    it('rewrites each element by its own component\'s rules, under the consumer\'s prefix', () => {
        // Rules confined to the editor must not touch the same inputs on its siblings.
        const src = [
            '<acme-rich-text-editor [allowedResourceHosts]="h" [showCount]="true" (remoteResource)="a()" />',
            '<acme-rich-text-view [allowedResourceHosts]="h" (remoteResource)="a()" />',
            '<acme-input [showCount]="true" (remoteResource)="a()" />',
            '<ui-rich-text-editor [allowedResourceHosts]="h" />',
        ].join('\n');

        const out = rewriteTemplate(src, rulesFor(['rich-text-editor'] as ComponentName[]), 'acme');

        expect(out.content).toBe([
            '<acme-rich-text-editor [allowedImageHosts]="h" counter="characters" (imageBlocked)="a()" />',
            '<acme-rich-text-view [allowedResourceHosts]="h" (remoteResource)="a()" />',
            '<acme-input [showCount]="true" (remoteResource)="a()" />',
            '<ui-rich-text-editor [allowedResourceHosts]="h" />',
        ].join('\n'));
    });

    it('rewrites a consumer page that uses the whole old surface, end to end', () => {
        const src = [
            '<div [uiRichTextResourcePolicy]="hosts">',
            '  <ui-rich-text-editor mode="html" [allowedResourceHosts]="hosts" [inheritResourcePolicy]="true"',
            '    [showCount]="true" [showWordCount]="true" [historyLimit]="50" (remoteResource)="seen($event)"',
            '    uiRteImages [uiRteImagesUploader]="up" [uiRteImagesAutoUpload]="true" [uiRteImagesMaxWidth]="480" />',
            '</div>',
        ].join('\n');
        const all = rulesFor(['rich-text-editor', 'rich-text-view', 'rich-text-editor/images'] as ComponentName[]);
        const out = rewriteTemplate(src, all);
        expect(out.content).toBe([
            '<div [uiRichTextAllow]="{ imageHosts: hosts }">',
            '  <ui-rich-text-editor mode="html" [allowedImageHosts]="hosts"',
            '    counter="both" [history]="{ limit: 50 }" (imageBlocked)="seen($event)"',
            '    uiRteImages [uiRteImagesUpload]="{ uploader: up, auto: true }" [uiRteImagesLayout]="{ maxWidth: 480 }" />',
            '</div>',
        ].join('\n'));
        expect(out.manual).toEqual([]);
    });
});

describe('rewriteBreakingBindings', () => {
    let root = '';
    let logged: string[] = [];

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'binding-codemod-'));
        logged = [];
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            logged.push(args.map(String).join(' '));
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.remove(root);
    });

    async function externalComponent(name: string, template: string, extraTs = ''): Promise<void> {
        await fs.writeFile(path.join(root, `${name}.component.ts`), [
            `import { Component } from '@angular/core';`,
            extraTs,
            `@Component({ selector: 'app-${name}', templateUrl: './${name}.component.html' })`,
            `export class ${name}Component {}`,
        ].join('\n'));
        await fs.writeFile(path.join(root, `${name}.component.html`), template);
    }

    it('reports without writing, then writes the external template and the import rename', async () => {
        await externalComponent('page',
            `<ui-rich-text-view [value]="doc" [allowedResourceHosts]="['cdn.acme.com']" />`,
            `import { RichTextResourcePolicyDirective } from '@/components/ui/rich-text-editor';`);
        const components = ['rich-text-editor', 'rich-text-view'] as ComponentName[];

        const preview = await rewriteBreakingBindings(components, root, [], { write: false });
        expect(preview.edits.map((e) => e.to)).toEqual([
            `[allowedImageHosts]="['cdn.acme.com']"`, 'RichTextAllowDirective',
        ]);
        expect(preview.filesWritten).toBe(0);
        expect(await fs.readFile(path.join(root, 'page.component.html'), 'utf-8')).toContain('[allowedResourceHosts]');

        const applied = await rewriteBreakingBindings(components, root, [], { write: true });
        expect(applied.filesWritten).toBe(2);
        expect(await fs.readFile(path.join(root, 'page.component.html'), 'utf-8'))
            .toBe(`<ui-rich-text-view [value]="doc" [allowedImageHosts]="['cdn.acme.com']" />`);
        expect(await fs.readFile(path.join(root, 'page.component.ts'), 'utf-8')).toContain('RichTextAllowDirective');
        expect(await fs.readFile(path.join(root, 'page.component.ts'), 'utf-8')).not.toContain('ResourcePolicy');

        // Running again finds nothing left to do.
        expect((await rewriteBreakingBindings(components, root, [], { write: true })).edits).toEqual([]);
    });

    it('rewrites an inline template inside the .ts file itself', async () => {
        await fs.writeFile(path.join(root, 'inline.component.ts'), [
            `import { Component } from '@angular/core';`,
            '@Component({',
            `  selector: 'app-inline',`,
            '  template: `<ui-rich-text-editor [showCount]="true" (remoteResource)="log($event)" />`,',
            '})',
            'export class InlineComponent {}',
        ].join('\n'));
        const report = await rewriteBreakingBindings(['rich-text-editor'] as ComponentName[], root, [], { write: true });
        expect(report.filesWritten).toBe(1);
        const ts = await fs.readFile(path.join(root, 'inline.component.ts'), 'utf-8');
        expect(ts).toContain('<ui-rich-text-editor counter="characters" (imageBlocked)="log($event)" />');
    });

    it('writes into a .ts file only if it is a *.component.ts, and into every template file named', async () => {
        const old = '<ui-rich-text-view [allowedResourceHosts]="hosts" />';
        const file = (name: string, ...lines: string[]) => fs.writeFile(path.join(root, name), lines.join('\n'));
        const read = (name: string) => fs.readFile(path.join(root, name), 'utf-8');
        // Angular 20 names: the template file is written, the .ts only listed.
        await file('side.html', old);
        await file('side.ts', `@Component({ templateUrl: './side.html' })`, 'class Side {}');
        await file('app.ts',
            '@Component({ template: `<ui-rich-text-view', '  [inheritResourcePolicy]="false" />` })', 'class Grid {}',
            'const policy = RichTextResourcePolicyDirective;');
        // Beside a template file, a `template:` may be a sample.
        await file('demo.html', '<p></p>');
        await file('demo.component.ts', `@Component({ templateUrl: './demo.html' })`,
            `class Demo { readonly samples = [{ template: '${old}' }]; }`);

        // A preview counts lines in the file as it is, not as it would be saved.
        await file('page.component.ts', 'import { RichTextResourcePolicyDirective } from \'@/components/ui/rich-text-editor\';',
            '@Component({ template: `<ui-rich-text-view', '  [inheritResourcePolicy]="false" />` })',
            'class Page { policy = RichTextResourcePolicyDirective; }');

        const components = ['rich-text-editor', 'rich-text-view'] as ComponentName[];
        const preview = await rewriteBreakingBindings(components, root, [], { write: false });
        expect(preview.edits.filter((e) => e.to === 'RichTextAllowDirective').map((e) => e.line)).toEqual([1, 4]);
        await fs.remove(path.join(root, 'page.component.ts'));
        const report = await rewriteBreakingBindings(components, root, [], { write: true });

        expect(await read('side.html')).toBe('<ui-rich-text-view [allowedImageHosts]="hosts" />');
        expect(report.filesWritten).toBe(1);
        const byHand = report.manual.map((m) => `${path.basename(m.file)}:${m.line}`);
        byHand.sort((a, b) => a.localeCompare(b));
        expect(byHand).toEqual(['app.ts:2', 'app.ts:4', 'demo.component.ts:2']);
        expect(await read('app.ts')).toContain('[inheritResourcePolicy]');
        expect(await read('demo.component.ts')).toContain('[allowedResourceHosts]');
    });

    async function put(name: string, ...lines: string[]): Promise<void> {
        await fs.outputFile(path.join(root, name), lines.join('\n'));
    }
    const read = (name: string) => fs.readFile(path.join(root, name), 'utf-8');

    it('renames an export in any file that imports it, and lists a use it cannot tell', async () => {
        const from = "from '@/components/ui/rich-text-editor';";
        await put('policy.service.ts', `import { RichTextResourcePolicyHost } ${from}`, 'let host: RichTextResourcePolicyHost;');
        await put('index.ts', `export { RichTextResourcePolicyDirective as Allow } ${from}`);
        await put('spaced.ts', `import * as rte ${from}`, 'let host: rte.RichTextResourcePolicyHost;');

        const report = await rewriteBreakingBindings(['rich-text-editor'] as ComponentName[], root, [], { write: true });

        expect(await read('policy.service.ts')).toBe(`import { RichTextAllowHost } ${from}\nlet host: RichTextAllowHost;`);
        expect(await read('index.ts')).toBe(`export { RichTextAllowDirective as Allow } ${from}`);
        expect(await read('spaced.ts')).toContain('rte.RichTextResourcePolicyHost');
        expect(report.manual.map((m) => [path.basename(m.file), m.line])).toEqual([['spaced.ts', 2]]);
        expect(report.filesWritten).toBe(2);
    });

    it('rewrites a tagged template, leaves another checkout alone and never saves a file it broke', async () => {
        await put('tagged.component.ts',
            '@Component({ template: /* html */ `<ui-rich-text-editor [showCount]="true" />` })', 'class Tagged {}');
        // `{ limit: 'ten' }` cannot sit in a single-quoted TypeScript string.
        const quoted = `@Component({ template: '<ui-rich-text-editor historyLimit="ten" />' })\nclass Quoted {}`;
        await put('quoted.component.ts', quoted);
        const other = '@Component({ template: `<ui-rich-text-editor [showCount]="true" />` })\nclass Other {}';
        await put('worktrees/next/.git', 'gitdir: /repo/.git/worktrees/next');
        await put('worktrees/next/other.component.ts', other);

        const report = await rewriteBreakingBindings(['rich-text-editor'] as ComponentName[], root, [], { write: true });

        expect(await read('tagged.component.ts')).toContain('counter="characters"');
        expect(await read('quoted.component.ts')).toBe(quoted);
        expect(await read('worktrees/next/other.component.ts')).toBe(other);
        expect(report.manual.map((m) => path.basename(m.file))).toEqual(['quoted.component.ts']);
        expect(report.manual[0].to).toContain('would break the file');
    });

    it('lists a file it cannot read instead of stopping', async () => {
        await externalComponent('page', '<ui-file-viewer (error)="a()" />');
        await externalComponent('locked', '<ui-file-viewer (error)="b()" />');
        const readFile = fs.readFile.bind(fs);
        vi.spyOn(fs, 'readFile').mockImplementation(((file: string, encoding: BufferEncoding) =>
            file.endsWith('locked.component.html') ? Promise.reject(new Error('EACCES')) : readFile(file, encoding)) as typeof fs.readFile);

        const report = await rewriteBreakingBindings(['file-viewer'] as ComponentName[], root, [], { write: true });

        expect(report.filesWritten).toBe(1);
        expect(report.manual.map((m) => [path.basename(m.file), m.to])).toEqual([['locked.component.html', 'could not be read']]);
    });

    it('lists every binding left to a hand edit, however many', () => {
        const edits = Array.from({ length: 15 }, (...[, i]) => ({ file: path.join(root, 'a.html'), line: i + 1, from: 'x', to: 'y' }));

        printHandEdits({ edits, manual: [], filesWritten: 0 }, root);

        expect(logged).toHaveLength(15);
    });

    it('prints the hint without --fix, the rewrites with it, and the dry-run wording', () => {
        const report = {
            edits: [{ file: path.join(root, 'a.html'), line: 3, from: '[x]="1"', to: '[y]="1"' }],
            manual: [{ file: path.join(root, 'b.html'), line: 9, from: '[z]="2"', to: 'already binds [q]; merge by hand' }],
            filesWritten: 0,
        };
        printBindingCodemodReport(report, root, { fix: false, dryRun: false });
        expect(logged.join('\n')).toContain('update --fix');

        // With nothing to rewrite, neither mode offers or claims a rewrite; the hand edits are listed.
        for (const fix of [false, true]) {
            logged = [];
            printBindingCodemodReport({ ...report, edits: [] }, root, { fix, dryRun: false });
            expect(logged).toEqual([expect.stringContaining('Needs a hand: b.html:9')]);
        }

        logged = [];
        printBindingCodemodReport(report, root, { fix: true, dryRun: true });
        expect(logged.join('\n')).toContain('[Dry Run] Would rewrite 1 binding(s)');
        expect(logged.join('\n')).toContain('a.html:3');
        expect(logged.join('\n')).toContain('Needs a hand: b.html:9');

        logged = [];
        printBindingCodemodReport(report, root, { fix: true, dryRun: false });
        expect(logged.join('\n')).toContain('Rewrote 1 binding(s)');
    });
});

import { describe, it, expect } from 'vitest';
import os from 'node:os';
import { loadTypeScript, readComponentSource, wireComponent } from './component-source.js';

const ts = loadTypeScript(process.cwd())!;

const APP = `import { Component } from '@angular/core';
import {
  Table,
  Card,
} from './ui';

export const routes = { imports: [] };
@Injectable({ providedIn: 'root' })
export class Store {}
const sample = \`@Component({ template: '<ui-data-table />' })\`;
const TEMPLATE = '<ui-data-table />';

@Component({ selector: 'app-list', imports: [Card], templateUrl: './list.html' })
export class List {}

@Component({ selector: 'app-grid', imports: [], template: /* html */ \`<ui-data-table />\` })
export class Grid {}

@Component({ template: TEMPLATE })
export class Shared {}

@Component({ template: build() })
export class Built {}

const template = '<ui-data-table />';
@Component({ template })
export class Short {}

@Component({ templateUrl: url() })
export class Far {}
`;

const textOf = (range?: { start: number; end: number }) => range && APP.slice(range.start, range.end);

describe('readComponentSource', () => {
    it('reads each component class with its own template, and no decorator written in a string', () => {
        const { components, imported } = readComponentSource(ts, 'app.ts', APP);

        expect(components.map((c) => [c.className, c.templateUrl, textOf(c.template), c.opaqueTemplate])).toEqual([
            ['List', './list.html', undefined, false],
            ['Grid', undefined, '<ui-data-table />', false],
            ['Shared', undefined, '<ui-data-table />', false],
            ['Built', undefined, undefined, true],
            ['Short', undefined, '<ui-data-table />', false],
            ['Far', undefined, undefined, true],
        ]);
        expect([...imported]).toEqual(['Component', 'Table', 'Card']);
    });
});

describe('wireComponent', () => {
    const wiring = { symbol: 'Menu', module: '@/ui/menu' };
    const wire = (source: string, className: string, template?: string) => {
        const parsed = readComponentSource(ts, 'app.ts', source);
        const component = parsed.components.find((c) => c.className === className)!;
        return wireComponent(source, parsed, component, { ...wiring, template });
    };

    it('adds the directive to that component\'s imports, after the last import statement, once', () => {
        const wired = wire(APP, 'Grid', '<ui-data-table menu />')!;

        expect(wired).toContain("} from './ui';\nimport { Menu } from '@/ui/menu';\n");
        expect(wired).toContain('imports: [Menu], template: /* html */ `<ui-data-table menu />`');
        expect(wired).toContain("selector: 'app-list', imports: [Card]");
        expect(wired).toContain('export const routes = { imports: [] };');
        expect(wire(wired, 'Grid')).toBe(wired);
        expect(wire(wired, 'List')).toContain('imports: [Menu, Card]');
    });

    it('has nowhere to wire a component without an imports array', () => {
        expect(wire(APP, 'Shared')).toBeNull();
    });
});

describe('loadTypeScript', () => {
    it('is null when neither the app nor the CLI can load it', () => {
        const none = (() => {
            throw new Error('not found');
        }) as unknown as NodeJS.Require;

        expect(loadTypeScript(os.tmpdir(), none)).toBeNull();
    });
});

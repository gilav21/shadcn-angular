import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    findEnglishHelperCalls,
    findInlineTemplateLiterals,
    findInputDefaultLiterals,
    findTemplateLiterals,
    withoutAllowed,
} from './check-i18n-lib.js';
import { checkI18n, rootFromArgs } from './check-i18n.js';

const FILE = 'packages/components/ui/example/example.component.html';

/** One template holding every shape the gate must flag, each as a component really writes it. */
const LITERALS = `<div class="relative">
  <button type="button" aria-label="Close" (click)="close()"></button>
  <ui-checkbox ariaLabel="Select row" [checked]="selected()" />
  <button [attr.aria-label]="'Remove ' + chip" (click)="remove(chip)"></button>
  <button
    [attr.aria-label]="
      expanded() ? 'Collapse group' : 'Expand group'
    "
  ></button>
  <ui-button [ariaLabel]="slot.ariaLabel ?? 'Row actions'" />
  <span class="sr-only">Go to next page</span>
  <svg role="group" aria-label="Zoom {{ axis() }} brush"></svg>
  <div role="group" aria-roledescription="slide" [attr.aria-label]="t().slideOf"></div>
  <div role="slider" [attr.aria-valuetext]="'S ' + s() + '%, V ' + v() + '%'"></div>
  <div class="sr-only">
    @if (tree) {
      <h3>{{ ariaLabel() }} structure</h3>
      <ul>
        @for (port of ports; track port.id) {
          <li>
            {{ port.label }}, {{ port.direction === 'out' ? 'output' : 'input' }},
            @if (port.links.length === 0) {
              not connected
            }
          </li>
        }
      </ul>
    }
  </div>
  <button type="button" [uiTooltip]="copied() ? 'Copied ' + color : t().clickToCopy"></button>
  <button type="button" aria-label='Close menu'></button>
  <button type="button" [aria-label]="'Delete ' + file.name"></button>
  <img src="/logo.svg" alt="Company logo" />
  <img [src]="url()" [attr.alt]="'Photo of ' + name()" />
  <img [src]="url()" [alt]="name() ?? 'Avatar'" />
  <span (keydown)="onKey($event, (e) => e.key)" class="sr-only">Press Enter to open</span>
  <span [class.sr-only]="compact()">Show details</span>
  <button [attr.aria-label]="open() ? ('Open menu') : t().openMenu"></button>
  <button [attr.aria-label]="['Remove', chip].join(' ')"></button>
  <button [attr.aria-label]="\`\${count()} \${unit() ?? 'files'}\`"></button>
</div>`;

/** The same controls once their strings come from the locale dictionary. */
const LOCALIZED = `<div class="relative">
  <!-- aria-label="Close" in a comment is documentation, not markup -->
  <button type="button" [attr.aria-label]="t().close" (click)="close()"></button>
  <ui-checkbox [ariaLabel]="t().selectRowAriaLabel" [checked]="selected()" />
  <button [attr.aria-label]="removeChipLabel(chip)" (click)="remove(chip)"></button>
  <button [attr.aria-label]="expanded() ? t().collapseGroup : t().expandGroup"></button>
  <ui-button [ariaLabel]="slot.ariaLabel ?? t().rowActions" />
  <span class="sr-only">{{ t().goToNextPage }}</span>
  <span class="text-sm text-muted-foreground">Rows per page</span>
  <output class="sr-only" aria-live="polite">
    @if (busy()) {
      <span>{{ t().importing }}</span>
    }
  </output>
  <div class="sr-only">
    <div class="sr-only">{{ t().structure }}</div>
    {{ port.direction === 'out' ? t().output : t().input }}
  </div>
  <p>Visible text after the sr-only element is not sr-only.</p>
  <div [attr.aria-label]="handleLabel('nw')"></div>
  <ul [attr.aria-label]="type() === 'mention' ? t().selectUser : t().selectTag"></ul>
  <g [attr.aria-label]="bar.name + ': ' + bar.value"></g>
  <div role="group" [attr.aria-roledescription]="t().slide"></div>
  <img [src]="url()" [alt]="name() ?? t().avatar" />
  <img src="/divider.svg" alt="" />
  <button (click)="items.forEach((i) => i.close())" [aria-label]="t().closeAll"></button>
  <span [class.sr-only]="compact()">{{ t().showDetails }}</span>
  <button [attr.aria-label]="['grid', 'list'].includes(view()) ? (t().switchView) : t().close"></button>
  <button [attr.aria-label]="format(('short'), [id(), 'name'])"></button>
  <button [attr.aria-label]="\`\${t().page} \${labels['next']}\`"></button>
</div>`;

describe('findTemplateLiterals', () => {
    it('flags every literal accessible name, with the line it sits on', () => {
        expect(findTemplateLiterals(LITERALS, FILE).map((v) => [v.line, v.where, v.text])).toEqual([
            [2, 'aria-label', 'Close'],
            [3, 'ariaLabel', 'Select row'],
            [4, '[attr.aria-label]', 'Remove '],
            [6, '[attr.aria-label]', 'Collapse group'],
            [6, '[attr.aria-label]', 'Expand group'],
            [10, '[ariaLabel]', 'Row actions'],
            [11, 'sr-only', 'Go to next page'],
            [12, 'aria-label', 'Zoom brush'],
            [13, 'aria-roledescription', 'slide'],
            [14, '[attr.aria-valuetext]', 'S '],
            [14, '[attr.aria-valuetext]', '%, V '],
            [15, 'sr-only', 'structure , , not connected'],
            [15, 'sr-only', 'output'],
            [15, 'sr-only', 'input'],
            [30, '[uiTooltip]', 'Copied '],
            [31, 'aria-label', 'Close menu'],
            [32, '[aria-label]', 'Delete '],
            [33, 'alt', 'Company logo'],
            [34, '[attr.alt]', 'Photo of '],
            [35, '[alt]', 'Avatar'],
            [36, 'sr-only', 'Press Enter to open'],
            [37, 'sr-only', 'Show details'],
            [38, '[attr.aria-label]', 'Open menu'],
            [39, '[attr.aria-label]', 'Remove'],
            [40, '[attr.aria-label]', 'files'],
        ]);
    });

    it('passes dictionary lookups, argument and comparison keys, punctuation and comments', () => {
        expect(findTemplateLiterals(LOCALIZED, FILE)).toEqual([]);
    });
});

describe('findInlineTemplateLiterals', () => {
    it('reports a literal in an inline template at its line in the .ts file', () => {
        const source = [
            "import { Component } from '@angular/core';",
            '',
            '/** Shows `aria-label="Close"` in its docs, outside the template. */',
            '@Component({',
            "    selector: 'ui-example',",
            '    template: `',
            '        <button type="button" [attr.aria-label]="t().close"></button>',
            '        <span class="sr-only">Toggle Sidebar</span>',
            '    `,',
            '})',
            'export class ExampleComponent {}',
        ].join('\n');
        expect(findInlineTemplateLiterals(source, 'packages/components/ui/example/example.component.ts'))
            .toEqual([{ file: 'packages/components/ui/example/example.component.ts', line: 8, text: 'Toggle Sidebar', where: 'sr-only' }]);
    });
});

describe('findInputDefaultLiterals', () => {
    it('flags a literal default of an accessible-name input and a literal fallback after one or after a dictionary key, to the end of its expression', () => {
        const source = [
            "import { Component, computed, input } from '@angular/core';",
            '',
            '@Component({',
            "    selector: 'ui-example',",
            '    template: `<ui-button>{{ confirmLabel() || \'OK\' }}</ui-button>`,',
            '})',
            'export class ExampleComponent {',
            "    readonly ariaLabel = input('Canvas');",
            "    readonly dragHandleLabel = input<string>(\"Drag to reorder\");",
            "    readonly variant = input<'default' | 'outline'>('default');",
            '    readonly rowsPerPageLabel = input<string>();',
            '    protected readonly resolvedAriaLabel = computed(',
            "        () => this.ariaLabel() ?? this.placeholder() ?? 'Select',",
            '    );',
            "    protected readonly badgeLabel = computed(() => this.label() ?? '');",
            "    protected readonly handleName = computed(() => this.dragHandleLabel() ?? this.t().dragToReorder);",
            "    protected readonly pickLabel = computed(() => this.label() ?? this.t().pickColor ?? LOCALES['en'].pickColor);",
            "    readonly monthSelectLabel = computed(() => this.activeLocale().monthLabel ?? 'Month');",
            '    protected readonly triggerLabel = computed(',
            '        () => this.ariaLabel()',
            '            ?? this.placeholder()',
            "            ?? 'Select an option',",
            '    );',
            '    protected readonly countLabel = computed(() => this.ariaLabel() ?? `${this.count()} selected`);',
            "    protected readonly toggleLabel = computed(() => this.expandLabel() ? this.expandLabel() : 'Expand');",
            '    protected readonly chipLabel = computed(() => this.ariaLabel() ?? `${this.t().remove} ${this.chip()}`);',
            "    readonly logoAlt = input('Company logo');",
            "    readonly copyAriaLabel = computed(() => (this.copied() ? (this.t().copied ?? 'Copied') : this.t().copy));",
            '}',
            'export function openDialogAction(o: Options = {}): ActionDefinition {',
            "    return { id: o.id ?? DEFAULT_ID, label: o.label ?? 'Open dialog' };",
            '}',
            'export class MoreComponent {',
            "    readonly menuName = computed(() => this.ariaLabel() ?? ('Menu'));",
            "    readonly pickerName = computed(() => this.ariaLabel() ?? // unset; the picker's own",
            "        'Picker');",
            "    readonly zoomLabel = input(/* the host's */ 'Zoom');",
            '}',
        ].join('\n');
        expect(findInputDefaultLiterals(source, FILE).map((v) => [v.line, v.where, v.text])).toEqual([
            [8, 'ariaLabel default', 'Canvas'],
            [9, 'dragHandleLabel default', 'Drag to reorder'],
            [13, 'ariaLabel fallback', 'Select'],
            [18, 'monthLabel fallback', 'Month'],
            [20, 'ariaLabel fallback', 'Select an option'],
            [24, 'ariaLabel fallback', 'selected'],
            [25, 'expandLabel fallback', 'Expand'],
            [27, 'logoAlt default', 'Company logo'],
            [28, 'copied fallback', 'Copied'],
            [34, 'ariaLabel fallback', 'Menu'],
            [35, 'ariaLabel fallback', 'Picker'],
            [37, 'zoomLabel default', 'Zoom'],
        ]);
    });

    it('flags a literal an accessible-name initializer renders itself, but not a type, a key or a helper argument', () => {
        const source = [
            'export class ExampleComponent<T> {',
            '    readonly ariaItemLabel = input<(item: T, index: number) => string>((...[, i]) => `item ${i + 1}`);',
            "    readonly labelPosition = input<'start' | 'end'>('end');",
            "    readonly ariaLabel = input<'compact' | 'full'>();",
            '    readonly sortAriaLabel = computed(() => {',
            '        const title = this.title();',
            "        if (this.direction() === 'asc') return `${title}, sorted ascending.`;",
            '        return `${title}, not sorted.`;',
            '    });',
            "    readonly chartAriaLabel = computed(() => getChartSummary('Waterfall chart', this.data().length));",
            "    readonly resolvedLabel = computed(() => this.ariaLabel() ?? 'Select');",
            '    readonly frameLabel = computed(() => this.labels()[this.index()] ?? this.t().frame(this.index() + 1));',
            "    readonly countLabel = computed(() => new Intl.NumberFormat('en-US').format(this.count()));",
            "    readonly orderLabel = computed(() => new Set(['asc', 'desc']).has(this.direction()) ? this.t().ordered : this.t().unordered);",
            "    readonly kindLabel = computed(() => ['up'].some(this.is) || ['down'].every(this.is) || ['left'].findIndex(this.is) > 0 ? this.t().a : this.t().b);",
            '}',
        ].join('\n');
        expect(findInputDefaultLiterals(source, FILE).map((v) => [v.line, v.where, v.text])).toEqual([
            [2, 'ariaItemLabel initializer', 'item'],
            [5, 'sortAriaLabel initializer', ', sorted ascending.'],
            [5, 'sortAriaLabel initializer', ', not sorted.'],
            [11, 'ariaLabel fallback', 'Select'],
        ]);
    });
});

describe('findEnglishHelperCalls', () => {
    it('flags every call of getChartSummary, whatever it is passed, but not the import or a comment naming it', () => {
        const source = [
            "import { getChartSummary, withChartTitle } from '../../lib/chart.utils';",
            "/** Not getChartSummary('Doc', 1), which is English. */",
            'export class ExampleComponent {',
            "    readonly ariaLabel = computed(() => getChartSummary('Waterfall chart', this.data().length));",
            '    readonly summary = computed(() =>',
            '        getChartSummary(',
            '            this.kind(),',
            '            this.data().length));',
            "    // getChartSummary('Line chart', 2)",
            '    readonly name = computed(() => withChartTitle(this.t().summary(2), this.title())); // not getChartSummary(type, n)',
            "    /* a11y */ readonly spoken = computed(() => getChartSummary('Pareto chart', 2));",
            '}',
        ].join('\n');
        expect(findEnglishHelperCalls(source, FILE).map((v) => [v.line, v.where, v.text])).toEqual([
            [4, 'getChartSummary', "'Waterfall chart'"],
            [6, 'getChartSummary', 'this.kind()'],
            [11, 'getChartSummary', "'Pareto chart'"],
        ]);
        const renamed = [
            "import { getChartSummary as summarize } from '../../lib/chart.utils';",
            "import * as chart from '../../lib/chart.utils';",
            "export const name = chart.getChartSummary('Funnel chart', 4);",
        ].join('\n');
        expect(findEnglishHelperCalls(renamed, FILE).map((v) => [v.line, v.text])).toEqual([
            [1, 'getChartSummary as summarize'],
            [3, "'Funnel chart'"],
        ]);
        const handedOn = [
            "import { getChartSummary } from '../../lib/chart.utils';",
            "export { getChartSummary as summarize } from '../../lib/chart.utils';",
            'const summarize = getChartSummary;',
            'export class ExampleComponent {',
            '    readonly summary = getChartSummary;',
            '}',
        ].join('\n');
        expect(findEnglishHelperCalls(handedOn, FILE).map((v) => v.line)).toEqual([2, 3, 5]);
        const own = [
            'export class ExampleComponent {',
            "    getChartSummary(): string { return this.t().summary; }",
            '    readonly name = computed(() => this.getChartSummary());',
            '}',
        ].join('\n');
        expect(findEnglishHelperCalls(own, FILE)).toEqual([]);
    });
});

describe('checkI18n', () => {
    it('fails on an allowance that no longer matches a literal', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'check-i18n-'));
        const dir = path.join(root, 'packages/components/ui/grid');
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'grid.component.html'), '<button [attr.aria-label]="row + \'x\' + col"></button>\n');
        const file = 'packages/components/ui/grid/grid.component.html';
        const allowlist = [
            { file, text: 'x', reason: 'dimension separator' },
            { file, text: 'Close', reason: 'was removed from the template' },
        ];
        try {
            expect(checkI18n(root, allowlist).map((v) => [v.file, v.where, v.text])).toEqual([[file, 'stale allowance', 'Close']]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('fails a component whose summary comes from the English helper', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'check-i18n-'));
        const dir = path.join(root, 'packages/components/ui/pareto-chart');
        mkdirSync(dir, { recursive: true });
        writeFileSync(
            path.join(dir, 'pareto-chart.component.ts'),
            "export class ParetoChartComponent {\n    readonly ariaLabel = computed(() => getChartSummary('Pareto chart', 3));\n}\n",
        );
        try {
            expect(checkI18n(root, []).map((v) => [v.line, v.where, v.text])).toEqual([[2, 'getChartSummary', "'Pareto chart'"]]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('withoutAllowed', () => {
    it('drops only the documented literal in the documented file', () => {
        const dimension = '<button [attr.aria-label]="row + \'x\' + col"></button>';
        const allowlist = [{ file: FILE, text: 'x', reason: 'dimension separator' }];
        expect(withoutAllowed(findTemplateLiterals(dimension, FILE), allowlist)).toEqual([]);
        expect(withoutAllowed(findTemplateLiterals(dimension, 'packages/components/ui/other/other.component.html'), allowlist))
            .toHaveLength(1);
    });
});

describe('rootFromArgs', () => {
    it('rejects --root without a directory instead of resolving undefined', () => {
        expect(rootFromArgs(['--root'])).toBeNull();
        expect(rootFromArgs(['--root', '--verbose'])).toBeNull();
    });
});

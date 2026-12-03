import { describe, expect, it } from 'vitest';
import {
    findInlineTemplateLiterals,
    findInputDefaultLiterals,
    findTemplateLiterals,
    withoutAllowed,
} from './check-i18n-lib.js';
import { rootFromArgs } from './check-i18n.js';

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
    it('flags a literal default of an accessible-name input and a literal fallback after one or after a dictionary key', () => {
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
            '}',
            'export function openDialogAction(o: Options = {}): ActionDefinition {',
            "    return { id: o.id ?? DEFAULT_ID, label: o.label ?? 'Open dialog' };",
            '}',
        ].join('\n');
        expect(findInputDefaultLiterals(source, FILE).map((v) => [v.line, v.where, v.text])).toEqual([
            [8, 'ariaLabel default', 'Canvas'],
            [9, 'dragHandleLabel default', 'Drag to reorder'],
            [13, 'ariaLabel fallback', 'Select'],
            [18, 'monthLabel fallback', 'Month'],
        ]);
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

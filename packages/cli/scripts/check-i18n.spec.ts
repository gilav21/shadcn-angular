import { describe, expect, it } from 'vitest';
import { findInlineTemplateLiterals, findTemplateLiterals, withoutAllowed } from './check-i18n-lib.js';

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
  <div [attr.aria-label]="handleLabel('nw')"></div>
  <ul [attr.aria-label]="type() === 'mention' ? t().selectUser : t().selectTag"></ul>
  <g [attr.aria-label]="bar.name + ': ' + bar.value"></g>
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

describe('withoutAllowed', () => {
    it('drops only the documented literal in the documented file', () => {
        const dimension = '<button [attr.aria-label]="row + \'x\' + col"></button>';
        const allowlist = [{ file: FILE, text: 'x', reason: 'dimension separator' }];
        expect(withoutAllowed(findTemplateLiterals(dimension, FILE), allowlist)).toEqual([]);
        expect(withoutAllowed(findTemplateLiterals(dimension, 'packages/components/ui/other/other.component.html'), allowlist))
            .toHaveLength(1);
    });
});

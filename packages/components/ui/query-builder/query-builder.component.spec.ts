import { Component, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyQuery, type QueryCondition, type QueryField, type QueryGroup, type QueryOperator, type QueryRule } from '../../lib/query';
import { AutocompleteComponent } from '../autocomplete';
import { DatePickerComponent } from '../date-picker';
import { NumberInputComponent } from '../number-input';
import { QueryBuilderComponent, QueryFieldLabelDirective, QueryValueEditorDirective } from '../query-builder';

const COUNTRIES = ['US', 'GB', 'DE', 'FR', 'IL', 'JP', 'BR', 'IN', 'CA', 'AU', 'ES', 'IT', 'NL', 'SE', 'NO', 'PL', 'MX', 'KR', 'ZA', 'AR']
    .map((code) => ({ value: code, label: code }));

/** The CRM contacts schema. */
const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'active', label: 'Active', type: 'boolean' },
    { name: 'country', label: 'Country', type: 'select', options: COUNTRIES },
    { name: 'tags', label: 'Tags', type: 'multiselect', options: ['vip', 'lead', 'churned', 'beta'].map((t) => ({ value: t, label: t })) },
    { name: 'stars', label: 'Stars', type: 'rating' },
];

let nextId = 0;
const cond = (field: string, operator: QueryOperator, value?: unknown): QueryCondition =>
    ({ type: 'condition', id: `c${++nextId}`, field, operator, value });
const group = (combinator: 'and' | 'or', rules: QueryRule[], not = false): QueryGroup =>
    ({ type: 'group', id: `g${++nextId}`, combinator, ...(not ? { not } : {}), rules });

@Component({
    imports: [QueryBuilderComponent],
    template: `
        <ui-query-builder
            [fields]="fields()"
            [(query)]="query"
            [maxDepth]="maxDepth()"
            [allowNot]="allowNot()"
            [allowGroups]="allowGroups()"
            [combinators]="combinators()"
            class="custom-class"
        />
    `,
})
class SimpleHost {
    readonly fields = signal<QueryField[]>(FIELDS);
    readonly query = signal<QueryGroup>(emptyQuery());
    readonly maxDepth = signal(3);
    readonly allowNot = signal(true);
    readonly allowGroups = signal(true);
    readonly combinators = signal<('and' | 'or')[]>(['and', 'or']);
}

@Component({
    imports: [QueryBuilderComponent, QueryValueEditorDirective, QueryFieldLabelDirective],
    template: `
        <ui-query-builder [fields]="fields" [(query)]="query">
            <ng-template uiQueryValueEditor="rating" let-ctx>
                <span data-testid="rating-editor" [attr.data-operator]="ctx.operator" [attr.data-field]="ctx.field.name">{{ ctx.value }}</span>
                <button type="button" data-testid="rate-4" (click)="ctx.setValue(4)">4 stars</button>
            </ng-template>
            <ng-template uiQueryFieldLabel let-field>
                <span data-testid="field-label">{{ field.label }} ({{ field.type }})</span>
            </ng-template>
        </ui-query-builder>
    `,
})
class CustomHost {
    readonly fields = FIELDS;
    readonly query = signal<QueryGroup>(group('and', [cond('stars', 'equals', 2)]));
}

afterEach(() => {
    vi.restoreAllMocks();
});

async function render<T>(host: Type<T>, setup?: (component: T) => void): Promise<ComponentFixture<T>> {
    const fixture = TestBed.createComponent(host);
    setup?.(fixture.componentInstance);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const all = (fixture: ComponentFixture<unknown>, selector: string): HTMLElement[] =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector));

/** The button whose accessible name is `name`, by its `aria-label` or else its text. */
function button(fixture: ComponentFixture<unknown>, name: string, index = 0): HTMLButtonElement {
    const matches = all(fixture, 'button').filter((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === name);
    const found = matches[index];
    if (!found) throw new Error(`no button named "${name}" (#${index})`);
    return found as HTMLButtonElement;
}

async function click(fixture: ComponentFixture<unknown>, element: HTMLElement): Promise<void> {
    element.click();
    await settle(fixture);
}

/** Opens a `ui-select` by its trigger and picks the option whose text is `text`. */
async function choose(fixture: ComponentFixture<unknown>, trigger: HTMLElement, text: string): Promise<void> {
    await click(fixture, trigger);
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => o.textContent?.trim() === text);
    if (!option) throw new Error(`no option "${text}"`);
    await click(fixture, option);
}

const trigger = (fixture: ComponentFixture<unknown>, label: string): HTMLElement => {
    const found = all(fixture, '[role="combobox"]').find((el) => el.getAttribute('aria-label') === label);
    if (!found) throw new Error(`no combobox "${label}"`);
    return found;
};

const rootRules = (host: { query: () => QueryGroup }): readonly QueryRule[] => host.query().rules;

describe('ui-query-builder — editing (T-8)', () => {
    it('adds conditions and groups, switches the combinator, negates and removes; every edit emits a new tree and keeps untouched subtrees', async () => {
        const fixture = await render(SimpleHost);
        const host = fixture.componentInstance;
        const initial = host.query();

        await click(fixture, button(fixture, 'Add condition'));
        const afterAdd = host.query();
        expect(afterAdd).not.toBe(initial);
        expect(initial.rules).toEqual([]);
        expect(afterAdd.rules).toEqual([{ type: 'condition', id: expect.any(String), field: 'name', operator: 'contains', value: null }]);

        await click(fixture, button(fixture, 'Add group'));
        const afterGroup = host.query();
        expect(afterGroup.rules[0]).toBe(afterAdd.rules[0]);
        expect(afterGroup.rules[1]).toEqual({ type: 'group', id: expect.any(String), combinator: 'and', rules: [] });

        // The nested group's actions come first in document order.
        await click(fixture, button(fixture, 'Add condition', 0));
        const nested = host.query().rules[1] as QueryGroup;
        expect(nested.rules).toEqual([expect.objectContaining({ type: 'condition', field: 'name', operator: 'contains' })]);
        expect(host.query().rules[0]).toBe(afterAdd.rules[0]);

        await click(fixture, all(fixture, '[data-slot="query-combinator"] button')[1]);
        expect(host.query().combinator).toBe('or');
        expect(host.query().rules[1]).toBe(nested);

        await click(fixture, all(fixture, '[data-slot="query-not"] button')[1]);
        expect((host.query().rules[1] as QueryGroup).not).toBe(true);
        expect(host.query().not).toBeFalsy();

        await choose(fixture, trigger(fixture, 'Field for condition 1'), 'Age');
        expect(rootRules(host)[0]).toEqual(expect.objectContaining({ field: 'age', operator: 'equals', value: null }));
        await choose(fixture, trigger(fixture, 'Operator for condition 1'), 'greater than');
        expect(rootRules(host)[0]).toEqual(expect.objectContaining({ field: 'age', operator: 'gt' }));

        await click(fixture, button(fixture, 'Remove condition 2'));
        expect((host.query().rules[1] as QueryGroup).rules).toEqual([]);
        await click(fixture, button(fixture, 'Remove group 2'));
        expect(host.query().rules).toHaveLength(1);
        await click(fixture, button(fixture, 'Remove condition 1'));
        expect(host.query()).toEqual({ type: 'group', combinator: 'or', rules: [] });
    });

    it('gives id-less rules from outside stable ids on the first edit, and leaves the input tree untouched', async () => {
        const plain: QueryGroup = { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'name', operator: 'contains', value: 'ada' }] };
        const fixture = await render(SimpleHost, (h) => h.query.set(plain));
        await click(fixture, button(fixture, 'Add condition'));
        const [first, second] = fixture.componentInstance.query().rules;
        expect(first).toEqual({ type: 'condition', id: expect.any(String), field: 'name', operator: 'contains', value: 'ada' });
        expect(second.id).toEqual(expect.any(String));
        expect(second.id).not.toBe(first.id);
        expect(plain.rules[0]).not.toHaveProperty('id');
    });
});

describe('ui-query-builder — typed value editors (T-9)', () => {
    const editorOf = (fixture: ComponentFixture<unknown>, index: number): string | undefined =>
        all(fixture, '[data-slot="query-value"]')[index]?.dataset['editor'];

    it('renders the editor matched to the field type and operator', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('name', 'contains', 'ada'),
            cond('name', 'in', ['ada']),
            cond('age', 'equals', 4),
            cond('age', 'between', [1, 2]),
            cond('signupDate', 'lt', '2027-03-14'),
            cond('signupDate', 'between', ['2027-03-01', '2027-03-14']),
            cond('active', 'isTrue'),
            cond('country', 'equals', 'US'),
            cond('country', 'notIn', ['US']),
            cond('tags', 'containsAll', ['vip']),
            cond('name', 'isEmpty'),
            cond('stars', 'equals', 3),
        ])));
        const conditions = all(fixture, '[data-slot="query-condition"]');
        expect(conditions).toHaveLength(12);
        expect(conditions.map((c) => c.querySelector<HTMLElement>('[data-slot="query-value"]')?.dataset['editor'] ?? 'none')).toEqual([
            'text', 'chips', 'number', 'number-range', 'date', 'date-range', 'none', 'select', 'options', 'options', 'none', 'text',
        ]);
        expect(editorOf(fixture, 0)).toBe('text');
        expect(fixture.debugElement.queryAll(By.directive(NumberInputComponent))).toHaveLength(3);
        expect(fixture.debugElement.queryAll(By.directive(DatePickerComponent))).toHaveLength(3);
        expect(trigger(fixture, 'Value for condition 8').textContent?.trim()).toBe('US');
    });

    it('emits typed values: numbers stay numbers, dates are local ISO days, option lists hold option values', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('age', 'between', [null, null]),
            cond('signupDate', 'equals', null),
            cond('country', 'in', []),
            cond('name', 'equals', null),
            cond('country', 'equals', null),
            cond('signupDate', 'between', ['2027-03-01', null]),
        ])));
        const host = fixture.componentInstance;
        const [from, to] = fixture.debugElement.queryAll(By.directive(NumberInputComponent)).map((d) => d.componentInstance as NumberInputComponent);
        from.value.set(18);
        await settle(fixture);
        to.value.set(65);
        await settle(fixture);
        expect(rootRules(host)[0]).toEqual(expect.objectContaining({ value: [18, 65] }));

        const [picker, , rangeTo] = fixture.debugElement.queryAll(By.directive(DatePickerComponent)).map((d) => d.componentInstance as DatePickerComponent);
        rangeTo.dateChange.emit(new Date(2027, 2, 31));
        await settle(fixture);
        expect(rootRules(host)[5]).toEqual(expect.objectContaining({ value: ['2027-03-01', '2027-03-31'] }));
        picker.dateChange.emit(new Date(2027, 2, 14, 23, 30));
        await settle(fixture);
        expect(rootRules(host)[1]).toEqual(expect.objectContaining({ value: '2027-03-14' }));
        picker.dateChange.emit(null);
        await settle(fixture);
        expect(rootRules(host)[1]).toEqual(expect.objectContaining({ value: null }));

        const options = fixture.debugElement.query(By.directive(AutocompleteComponent)).componentInstance as AutocompleteComponent<unknown>;
        options.value.set([COUNTRIES[1], COUNTRIES[4]]);
        await settle(fixture);
        expect(rootRules(host)[2]).toEqual(expect.objectContaining({ value: ['GB', 'IL'] }));

        const text = all(fixture, '[data-slot="query-value"][data-editor="text"] input')[0] as HTMLInputElement;
        text.value = 'Ada';
        text.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(rootRules(host)[3]).toEqual(expect.objectContaining({ value: 'Ada' }));

        await choose(fixture, trigger(fixture, 'Value for condition 5'), 'JP');
        expect(rootRules(host)[4]).toEqual(expect.objectContaining({ value: 'JP' }));
    });

    it('a select field with no options says so instead of offering an empty list', async () => {
        const fixture = await render(SimpleHost, (h) => {
            h.fields.set([{ name: 'country', label: 'Country', type: 'select', options: [] }]);
            h.query.set(group('and', [cond('country', 'equals', null)]));
        });
        const valueTrigger = trigger(fixture, 'Value for condition 1');
        expect(valueTrigger.textContent?.trim()).toBe('No options');
        expect((valueTrigger as HTMLButtonElement).disabled).toBe(true);
    });
});

describe('ui-query-builder — restrictions (T-10)', () => {
    it('maxDepth hides "Add group" at the limit; allowGroups, allowNot and combinators remove their controls', async () => {
        const fixture = await render(SimpleHost, (h) => {
            h.maxDepth.set(2);
            h.query.set(group('and', [group('or', [])]));
        });
        const groups = all(fixture, '[data-slot="query-group"]');
        expect(groups).toHaveLength(2);
        const addGroupIn = (g: HTMLElement) => Array.from(g.querySelectorAll(':scope > [data-slot="query-group-actions"] button')).map((b) => b.textContent?.trim());
        expect(addGroupIn(groups[0])).toEqual(['Add condition', 'Add group']);
        expect(addGroupIn(groups[1])).toEqual(['Add condition']);

        const host = fixture.componentInstance;
        host.maxDepth.set(1);
        await settle(fixture);
        expect(addGroupIn(all(fixture, '[data-slot="query-group"]')[0])).toEqual(['Add condition']);

        host.maxDepth.set(3);
        host.allowGroups.set(false);
        await settle(fixture);
        expect(all(fixture, 'button').some((b) => b.textContent?.trim() === 'Add group')).toBe(false);

        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(2);
        host.allowNot.set(false);
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(0);

        expect(all(fixture, '[data-slot="query-combinator"]')).toHaveLength(2);
        host.combinators.set(['and']);
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-combinator"]')).toHaveLength(0);
    });
});

describe('ui-query-builder — accessibility (T-11)', () => {
    it('names every control, labels groups with their mode, and exposes the toggle state', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('name', 'contains', 'ada'),
            group('or', [cond('age', 'between', [1, 2]), cond('signupDate', 'equals', '2027-03-14')], true),
            cond('tags', 'containsAny', ['vip']),
            cond('name', 'in', ['x']),
        ])));
        expect(all(fixture, '[role="group"][data-slot="query-group"]').map((g) => g.getAttribute('aria-label')))
            .toEqual(['Group 1 (match all)', 'Group 2 (match none)']);

        const combinator = all(fixture, '[data-slot="query-combinator"]')[0];
        expect(combinator.getAttribute('role')).toBe('group');
        expect(combinator.getAttribute('aria-label')).toBe('Combine rules with');
        expect(Array.from(combinator.querySelectorAll('button')).map((b) => [b.textContent?.trim(), b.getAttribute('aria-pressed')]))
            .toEqual([['AND', 'true'], ['OR', 'false']]);
        expect(all(fixture, '[data-slot="query-not"] button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);

        for (const n of [1, 2, 3, 4, 5]) {
            trigger(fixture, `Field for condition ${n}`);
            trigger(fixture, `Operator for condition ${n}`);
        }
        const named = (selector: string) => all(fixture, selector).map((el) => el.getAttribute('aria-label'));
        expect(named('[data-slot="query-value"] input[aria-label]')).toEqual([
            'Value for condition 1',
            'From, condition 2',
            'To, condition 2',
            'Value for condition 4',
            'Value for condition 5',
        ]);
        expect(named('[data-slot="query-value"] button[aria-haspopup="dialog"]')).toEqual(['Value for condition 3']);
        expect(button(fixture, 'Remove group 2')).toBeTruthy();
    });

    it('moves focus to the new or neighbouring rule and announces each add and remove', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [cond('name', 'contains', 'a'), cond('age', 'gt', 1)])));
        document.body.append(fixture.nativeElement);
        const live = () => all(fixture, '[aria-live="polite"]')[0].textContent?.trim();
        const focusedLabel = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim();

        await click(fixture, button(fixture, 'Add condition'));
        expect(focusedLabel()).toBe('Field for condition 3');
        expect(live()).toBe('Condition added');

        await click(fixture, button(fixture, 'Remove condition 1'));
        expect(live()).toBe('Condition removed');
        expect(focusedLabel()).toBe('Field for condition 1');

        await click(fixture, button(fixture, 'Remove condition 2'));
        expect(focusedLabel()).toBe('Field for condition 1');

        await click(fixture, button(fixture, 'Add group'));
        expect(live()).toBe('Group added');
        expect(focusedLabel()).toBe('Add condition');
        expect(all(fixture, '[data-slot="query-group"]')[1].contains(document.activeElement)).toBe(true);

        await click(fixture, button(fixture, 'Remove group 2'));
        expect(live()).toBe('Group removed');
        expect(focusedLabel()).toBe('Field for condition 1');

        await click(fixture, button(fixture, 'Remove condition 1'));
        expect(focusedLabel()).toBe('Add condition');
        fixture.nativeElement.remove();
    });

    it('marks incomplete rules inline and reports them through valid() and issues(); a rule on an undeclared field is shown invalid, with a dev warning', async () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('name', 'contains', 'ada'),
            cond('age', 'between', [65, 18]),
            cond('emial', 'contains', 'x'),
            cond('country', 'in', []),
        ])));
        const builder = fixture.debugElement.query(By.directive(QueryBuilderComponent)).componentInstance as QueryBuilderComponent;
        expect(builder.valid()).toBe(false);
        expect(builder.issues().map((i) => i.code)).toEqual(['reversedRange', 'unknownField', 'missingValue']);

        const conditions = all(fixture, '[data-slot="query-condition"]');
        expect(conditions.map((c) => c.getAttribute('aria-invalid'))).toEqual([null, 'true', 'true', 'true']);
        const message = (c: HTMLElement) => {
            const id = c.getAttribute('aria-describedby');
            return id ? document.getElementById(id)?.textContent?.trim() ?? fixture.nativeElement.querySelector(`#${id}`)?.textContent?.trim() : undefined;
        };
        expect(conditions.map(message)).toEqual([undefined, 'The first bound is after the second', 'Unknown field "emial"', 'Enter a value']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown field "emial"'));

        fixture.componentInstance.query.set(group('and', [cond('name', 'contains', 'ada'), group('or', [])]));
        await settle(fixture);
        expect(builder.valid()).toBe(true);
        expect(builder.issues()).toEqual([]);
    });
});

describe('ui-query-builder — custom mode (T-14)', () => {
    it('renders a registered value editor for a custom type, with a context that edits the value; custom field labels render in the field picker', async () => {
        const fixture = await render(CustomHost);
        const editor = all(fixture, '[data-testid="rating-editor"]')[0];
        expect(editor.textContent?.trim()).toBe('2');
        expect(editor.dataset['operator']).toBe('equals');
        expect(editor.dataset['field']).toBe('stars');

        await click(fixture, all(fixture, '[data-testid="rate-4"]')[0]);
        expect(fixture.componentInstance.query().rules[0]).toEqual(expect.objectContaining({ value: 4 }));
        expect(all(fixture, '[data-testid="rating-editor"]')[0].textContent?.trim()).toBe('4');

        await click(fixture, trigger(fixture, 'Field for condition 1'));
        const labels = Array.from(document.querySelectorAll('[role="option"] [data-testid="field-label"]')).map((l) => l.textContent?.trim());
        expect(labels).toEqual(FIELDS.map((f) => `${f.label} (${f.type})`));
    });

    it('merges the host class', async () => {
        const fixture = await render(SimpleHost);
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder');
        expect(root?.classList.contains('custom-class')).toBe(true);
        expect(root?.dataset['slot']).toBe('query-builder');
    });
});

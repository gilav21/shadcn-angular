import { Component, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyQuery, MAX_QUERY_DEPTH, type QueryCondition, type QueryField, type QueryGroup, type QueryOperator, type QueryRule } from '../../lib/query';
import { AutocompleteComponent } from '../autocomplete';
import { ChipListComponent } from '../chip-list';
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
                <span data-testid="rating-editor" [attr.data-operator]="ctx.operator" [attr.data-field]="ctx.field.name" [attr.data-label]="ctx.label"
                    [attr.aria-describedby]="ctx.issueId">{{ ctx.value }}</span>
                <button type="button" data-testid="rate-4" (click)="ctx.setValue(4)">4 stars</button>
                <input data-testid="rating-note" aria-describedby="rating-hint" />
            </ng-template>
            <ng-template uiQueryValueEditor="number" let-ctx>
                <span data-testid="number-editor">{{ ctx.value }}</span>
            </ng-template>
            <ng-template uiQueryFieldLabel let-field>
                <span data-testid="field-label">{{ field.label }} ({{ field.type }})</span>
            </ng-template>
        </ui-query-builder>
    `,
})
class CustomHost {
    readonly fields = FIELDS;
    readonly query = signal<QueryGroup>(group('and', [cond('stars', 'equals', 2), cond('age', 'gt', 30), cond('stars', 'equals', null)]));
}

@Component({
    imports: [QueryBuilderComponent, ReactiveFormsModule],
    template: `<ui-query-builder [fields]="fields" [formControl]="control" (queryChange)="changes.push($event)" />`,
})
class FormHost {
    readonly fields = FIELDS;
    readonly control = new FormControl<QueryGroup>(group('and', [cond('name', 'contains', 'ada')]), { nonNullable: true });
    readonly changes: QueryGroup[] = [];
}

@Component({
    imports: [QueryBuilderComponent],
    template: `<ui-query-builder [fields]="fields" [query]="query" disabled allowNot="false" />`,
})
class AttributeHost {
    readonly fields = FIELDS;
    readonly query = group('and', [cond('name', 'contains', 'ada'), group('or', [cond('age', 'gt', 30)])]);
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

/** Focuses then clicks, as a pointer does: focus-management assertions must not pass on focus left from an earlier step. */
async function click(fixture: ComponentFixture<unknown>, element: HTMLElement): Promise<void> {
    element.focus();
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
        let previous = initial;
        /** Every edit emits a new root: an in-place mutation would leave the bound signal holding the same object. */
        const expectNewRoot = () => {
            expect(host.query()).not.toBe(previous);
            previous = host.query();
        };

        await click(fixture, button(fixture, 'Add condition'));
        const afterAdd = host.query();
        expectNewRoot();
        expect(initial.rules).toEqual([]);
        expect(afterAdd.rules).toEqual([{ type: 'condition', id: expect.any(String), field: 'name', operator: 'contains', value: null }]);

        await click(fixture, button(fixture, 'Add group'));
        const afterGroup = host.query();
        expectNewRoot();
        expect(afterGroup.rules[0]).toBe(afterAdd.rules[0]);
        expect(afterGroup.rules[1]).toEqual({ type: 'group', id: expect.any(String), combinator: 'and', rules: [] });

        // The nested group's actions come first in document order.
        await click(fixture, button(fixture, 'Add condition', 0));
        expectNewRoot();
        const nested = host.query().rules[1] as QueryGroup;
        expect(nested.rules).toEqual([expect.objectContaining({ type: 'condition', field: 'name', operator: 'contains' })]);
        expect(host.query().rules[0]).toBe(afterAdd.rules[0]);

        await click(fixture, all(fixture, '[data-slot="query-combinator"] button')[1]);
        expectNewRoot();
        expect(host.query().combinator).toBe('or');
        expect(host.query().rules[1]).toBe(nested);

        await click(fixture, all(fixture, '[data-slot="query-not"] button')[1]);
        expectNewRoot();
        expect((host.query().rules[1] as QueryGroup).not).toBe(true);
        expect(host.query().not).toBeFalsy();

        await choose(fixture, trigger(fixture, 'Field for condition 1'), 'Age');
        expectNewRoot();
        expect(rootRules(host)[0]).toEqual(expect.objectContaining({ field: 'age', operator: 'equals', value: null }));
        await choose(fixture, trigger(fixture, 'Operator for condition 1'), 'greater than');
        expectNewRoot();
        expect(rootRules(host)[0]).toEqual(expect.objectContaining({ field: 'age', operator: 'gt' }));

        await click(fixture, button(fixture, 'Remove condition 2'));
        expectNewRoot();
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

        // A rule duplicated with its id (`{ ...rule }`) gets a fresh one: an edit by id must change one row, not both.
        const original = cond('name', 'contains', 'ada');
        fixture.componentInstance.query.set(group('and', [original, { ...original, value: 'grace' }]));
        await settle(fixture);
        await click(fixture, button(fixture, 'Remove condition 2'));
        expect(fixture.componentInstance.query().rules).toEqual([original]);

        // A rule sharing the root's id gets a fresh one too: editing it must not replace the whole query.
        const clash: QueryCondition = { ...cond('name', 'contains', 'ada'), id: 'root' };
        fixture.componentInstance.query.set({ ...group('and', [clash]), id: 'root' });
        await settle(fixture);
        const box = all(fixture, '[data-slot="query-value"] input')[0] as HTMLInputElement;
        box.value = 'Grace';
        box.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(fixture.componentInstance.query()).toEqual(expect.objectContaining({ type: 'group', id: 'root', rules: [expect.objectContaining({ value: 'Grace' })] }));

        // A new rule put before rules holding positional ids takes none of theirs: the parent's ids are kept.
        const held = [{ ...cond('name', 'contains', 'b'), id: 'rule-0' }, { ...cond('name', 'contains', 'c'), id: 'rule-1' }];
        fixture.componentInstance.query.set(group('and', [{ type: 'condition', field: 'name', operator: 'contains', value: 'a' }, ...held]));
        await settle(fixture);
        const front = all(fixture, '[data-slot="query-value"] input')[0] as HTMLInputElement;
        front.value = 'Ada';
        front.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(fixture.componentInstance.query().rules.map((rule) => [rule.id, rule.type === 'group' ? null : rule.value]))
            .toEqual([[expect.not.stringMatching(/^rule-[01]$/), 'Ada'], ['rule-0', 'b'], ['rule-1', 'c']]);

        // A served condition may carry no type: it renders and edits as a condition, never walked as a group.
        const untyped = { field: 'name', operator: 'contains', value: 'ada' } as unknown as QueryCondition;
        fixture.componentInstance.query.set(group('and', [untyped, cond('name', 'contains', 'lin')]));
        await settle(fixture);
        const edited = all(fixture, '[data-slot="query-value"] input')[1] as HTMLInputElement;
        edited.value = 'Linus';
        edited.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(fixture.componentInstance.query().rules.map((rule) => (rule.type === 'group' ? null : rule.value))).toEqual(['ada', 'Linus']);

        // A query bound back without ids after every edit (a `?q=` URL round trip drops them) keeps its rows:
        // re-reading the same tree gives the same ids, so the text box is not re-created and keeps focus.
        const withoutIds = (query: QueryGroup): QueryGroup =>
            JSON.parse(JSON.stringify(query, (key: string, value: unknown) => (key === 'id' ? undefined : value))) as QueryGroup;
        fixture.componentInstance.query.set(withoutIds(group('and', [cond('name', 'contains', 'ada'), group('or', [cond('name', 'contains', 'x')])])));
        await settle(fixture);
        const typing = all(fixture, '[data-slot="query-value"] input')[1] as HTMLInputElement;
        typing.focus();
        typing.value = 'xy';
        typing.dispatchEvent(new Event('input'));
        await settle(fixture);
        fixture.componentInstance.query.set(withoutIds(fixture.componentInstance.query()));
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-value"] input')[1]).toBe(typing);
        expect(document.activeElement).toBe(typing);

        // Adding or removing a rule through the same round trip keeps focus where the builder put it.
        const roundTrip = async (): Promise<void> => {
            fixture.componentInstance.query.set(withoutIds(fixture.componentInstance.query()));
            await settle(fixture);
        };
        const host = fixture.nativeElement as HTMLElement;
        await click(fixture, button(fixture, 'Add condition'));
        await roundTrip();
        expect(document.activeElement?.getAttribute('aria-label')).toBe('Field for condition 3');
        await click(fixture, button(fixture, 'Remove condition 1'));
        await roundTrip();
        expect(host.contains(document.activeElement)).toBe(true);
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

        // Values from a URL or a server, valid for the evaluator, show as it reads them.
        const host = fixture.componentInstance;
        host.fields.set([...FIELDS, { name: 'priority', label: 'Priority', type: 'select', options: [1, 2, 3].map((n) => ({ value: n, label: `P${n}` })) }]);
        host.query.set(group('and', [cond('age', 'equals', '18'), cond('signupDate', 'equals', '2027-03-14T22:41Z'), cond('priority', 'equals', '2'), cond('tags', 'containsAny', ['vip'])]));
        await settle(fixture);
        expect((fixture.debugElement.query(By.directive(NumberInputComponent)).componentInstance as NumberInputComponent).value()).toBe(18);
        expect((fixture.debugElement.query(By.directive(DatePickerComponent)).componentInstance as DatePickerComponent).date()).toEqual(new Date(2027, 2, 14));
        expect(trigger(fixture, 'Value for condition 3').textContent?.trim()).toBe('P2');
        expect((fixture.debugElement.query(By.directive(AutocompleteComponent)).componentInstance as AutocompleteComponent<unknown>).value())
            .toEqual([{ value: 'vip', label: 'vip' }]);
        // An epoch number is no day the evaluator reads: the picker is empty, not showing a date the row calls invalid.
        host.query.set(group('and', [cond('signupDate', 'equals', new Date(2027, 2, 14).getTime())]));
        await settle(fixture);
        expect((fixture.debugElement.query(By.directive(DatePickerComponent)).componentInstance as DatePickerComponent).date()).toBeNull();

        // A field's own `operators` can give any type a list or a range: the editor follows the value's shape.
        host.fields.set([
            { name: 'score', label: 'Score', type: 'number', operators: ['in', 'equals'] },
            { name: 'code', label: 'Code', type: 'text', operators: ['between'] },
            { name: 'level', label: 'Level', type: 'select', operators: ['between'], options: [{ value: 'a', label: 'A' }] },
        ]);
        host.query.set(group('and', [cond('score', 'in', [18]), cond('code', 'between', ['A', null]), cond('level', 'between', [null, null])]));
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-value"]').map((v) => v.dataset['editor'])).toEqual(['chips', 'text-range', 'text-range']);
        const [codeFrom, codeTo] = all(fixture, '[data-editor="text-range"]')[0].querySelectorAll('input');
        expect([codeFrom.value, codeFrom.getAttribute('aria-label')]).toEqual(['A', 'From, condition 2']);
        codeTo.value = 'M';
        codeTo.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(rootRules(host)[1]).toEqual(expect.objectContaining({ value: ['A', 'M'] }));

        // An object value (a tampered URL or view state) has no text form: the box is empty, not "[object Object]".
        host.fields.set(FIELDS);
        host.query.set(group('and', [cond('name', 'contains', { $ne: null }), cond('name', 'in', ['ada', { $ne: null }])]));
        await settle(fixture);
        const shown = all(fixture, '[data-slot="query-value"]').map((v) => `${v.textContent}|${[...v.querySelectorAll('input')].map((i) => i.value).join('|')}`).join('\n');
        expect(shown).toContain('ada');
        expect(shown).not.toContain('[object Object]');
    });

    it('emits typed values: numbers stay numbers, dates are local ISO days, option lists hold option values', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('age', 'between', [null, null]),
            cond('signupDate', 'equals', null),
            cond('country', 'in', []),
            cond('name', 'equals', null),
            cond('country', 'equals', null),
            cond('signupDate', 'between', ['2027-03-01', null]),
            cond('name', 'in', ['Ada']),
            cond('tags', 'containsAll', []),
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
        // …and the picker shows the day the value names, 29 February included.
        picker.dateChange.emit(new Date(2028, 1, 29));
        await settle(fixture);
        expect([picker.date()?.getFullYear(), picker.date()?.getMonth(), picker.date()?.getDate()]).toEqual([2028, 1, 29]);
        picker.dateChange.emit(null);
        await settle(fixture);
        expect(rootRules(host)[1]).toEqual(expect.objectContaining({ value: null }));

        const [options, tags] = fixture.debugElement.queryAll(By.directive(AutocompleteComponent)).map((d) => d.componentInstance as AutocompleteComponent<unknown>);
        options.value.set([COUNTRIES[1], COUNTRIES[4]]);
        await settle(fixture);
        expect(rootRules(host)[2]).toEqual(expect.objectContaining({ value: ['GB', 'IL'] }));
        tags.value.set([{ value: 'vip', label: 'vip' }, { value: 'beta', label: 'beta' }]);
        await settle(fixture);
        expect(rootRules(host)[7]).toEqual(expect.objectContaining({ value: ['vip', 'beta'] }));

        (fixture.debugElement.query(By.directive(ChipListComponent)).componentInstance as ChipListComponent).addChip('Grace');
        await settle(fixture);
        expect(rootRules(host)[6]).toEqual(expect.objectContaining({ value: ['Ada', 'Grace'] }));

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
    it('maxDepth hides "Add group" at the limit; allowGroups, allowNot and combinators remove their controls; no fields disables "Add condition"', async () => {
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

        // However high maxDepth is set, groups stop at the depth every reader takes.
        host.maxDepth.set(Infinity);
        let deepest = group('and', []);
        for (let level = 1; level < MAX_QUERY_DEPTH; level++) deepest = group('and', [deepest]);
        host.query.set(deepest);
        await settle(fixture);
        const levels = all(fixture, '[data-slot="query-group"]');
        expect([levels.length, addGroupIn(levels.at(-2)!), addGroupIn(levels.at(-1)!)]).toEqual([MAX_QUERY_DEPTH, ['Add condition', 'Add group'], ['Add condition']]);
        host.query.set(group('and', [group('or', [])]));

        host.maxDepth.set(3);
        host.allowGroups.set(false);
        await settle(fixture);
        expect(all(fixture, 'button').some((b) => b.textContent?.trim() === 'Add group')).toBe(false);

        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(2);
        host.allowNot.set(false);
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(0);
        // A negation that arrived with the query stays visible, so it can be undone, and then the toggle goes.
        host.query.set(group('and', [group('or', [], true)]));
        await settle(fixture);
        const negated = all(fixture, '[data-slot="query-not"] button');
        expect(negated.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true']);
        await click(fixture, negated[0]);
        expect((host.query().rules[0] as QueryGroup).not).toBe(false);
        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(0);

        expect(all(fixture, '[data-slot="query-combinator"]')).toHaveLength(2);
        // Only AND allowed: the root (AND) has no choice to make; the nested OR group keeps a lone AND to fix itself.
        host.combinators.set(['and']);
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-group"]').map((g) => g.querySelector(':scope > [data-slot="query-group-header"] > [data-slot="query-combinator"]')?.textContent?.trim() ?? null))
            .toEqual([null, 'AND']);

        // With only OR allowed, a new group is OR, and a group still holding AND shows the toggle so it can be fixed.
        host.combinators.set(['or']);
        host.allowGroups.set(true);
        host.query.set(group('or', [], false));
        await settle(fixture);
        await click(fixture, button(fixture, 'Add group'));
        expect((host.query().rules[0] as QueryGroup).combinator).toBe('or');
        expect(all(fixture, '[data-slot="query-combinator"]')).toHaveLength(0);
        host.query.set(group('and', []));
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-combinator"] button').map((b) => [b.textContent?.trim(), b.getAttribute('aria-pressed')])).toEqual([['OR', 'false']]);
        // A root the builder makes itself, unbound or after a form reset, follows the combinators too.
        const unbound = TestBed.createComponent(QueryBuilderComponent);
        unbound.componentRef.setInput('fields', FIELDS);
        unbound.componentRef.setInput('combinators', ['or']);
        await settle(unbound);
        await click(unbound, button(unbound, 'Add condition'));
        unbound.componentInstance.writeValue(null);
        expect([unbound.componentInstance.query().combinator, unbound.componentInstance.tree().combinator]).toEqual(['or', 'or']);
        // No combinators at all: no empty toggle group.
        host.combinators.set([]);
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-combinator"]')).toEqual([]);

        // No fields yet (columns still loading): a condition could never be completed, so none can be added.
        host.fields.set([]);
        await settle(fixture);
        expect(button(fixture, 'Add condition').disabled).toBe(true);
        host.fields.set(FIELDS);
        await settle(fixture);
        expect(button(fixture, 'Add condition').disabled).toBe(false);
    });
});

describe('ui-query-builder — accessibility (T-11)', () => {
    it('names every control, labels groups with their mode, and exposes the toggle state', async () => {
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('name', 'contains', 'ada'),
            group('or', [cond('age', 'between', [1, 2]), cond('signupDate', 'equals', '2027-03-14')], true),
            cond('tags', 'containsAny', ['vip']),
            cond('name', 'in', ['x']),
            cond('signupDate', 'between', ['2027-03-01', '2027-03-14']),
        ])));
        expect(all(fixture, 'fieldset[data-slot="query-group"]').map((g) => g.getAttribute('aria-label')))
            .toEqual(['Group 1 (match all)', 'Group 2 (match none)']);

        const combinator = all(fixture, '[data-slot="query-combinator"]')[0];
        expect(combinator.tagName).toBe('FIELDSET'); // a native group, named by aria-label
        expect(combinator.getAttribute('aria-label')).toBe('Combine rules with');
        expect(Array.from(combinator.querySelectorAll('button')).map((b) => [b.textContent?.trim(), b.getAttribute('aria-pressed')]))
            .toEqual([['AND', 'true'], ['OR', 'false']]);
        // The visible "NOT" is the accessible name (label in name); the group's own name gives the context.
        expect(all(fixture, '[data-slot="query-not"] button').map((b) => [b.getAttribute('aria-label') ?? b.textContent?.trim(), b.getAttribute('aria-pressed')]))
            .toEqual([['NOT', 'false'], ['NOT', 'true']]);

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
        // A date picker's button keeps the picked date, its visible text, in its name.
        const pickers = all(fixture, '[data-slot="query-value"] button[aria-haspopup="dialog"]');
        expect(pickers.map((b) => b.textContent?.trim()).every(Boolean)).toBe(true);
        expect(pickers.map((b) => b.getAttribute('aria-label'))).toEqual(
            ['Value for condition 3', 'From, condition 6', 'To, condition 6'].map((label, i) => `${label}, ${pickers[i].textContent?.trim()}`),
        );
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

        const firstRemoval = all(fixture, '[aria-live="polite"]')[0].textContent;
        await click(fixture, button(fixture, 'Remove condition 2'));
        expect(focusedLabel()).toBe('Field for condition 1');
        // A repeated announcement still changes the live region, so it is spoken again.
        expect(live()).toBe('Condition removed');
        expect(all(fixture, '[aria-live="polite"]')[0].textContent).not.toBe(firstRemoval);

        await click(fixture, button(fixture, 'Add group'));
        expect(live()).toBe('Group added');
        expect(focusedLabel()).toBe('Add condition');
        expect(all(fixture, '[data-slot="query-group"]')[1].contains(document.activeElement)).toBe(true);

        await click(fixture, button(fixture, 'Remove group 2'));
        expect(live()).toBe('Group removed');
        expect(focusedLabel()).toBe('Field for condition 1');

        // A removed condition whose neighbour is a group hands focus to that group.
        await click(fixture, button(fixture, 'Add group'));
        await click(fixture, button(fixture, 'Remove condition 1'));
        expect(all(fixture, '[data-slot="query-group"]')[1].contains(document.activeElement)).toBe(true);

        await click(fixture, button(fixture, 'Remove group 2'));
        expect(focusedLabel()).toBe('Add condition');

        // A nested group's id is free text, `root` included: focus returns to that group, not to the root.
        fixture.componentInstance.query.set(group('and', [cond('name', 'contains', 'a'), { ...group('or', [cond('age', 'gt', 1)]), id: 'root' }]));
        await settle(fixture);
        await click(fixture, button(fixture, 'Remove condition 2'));
        expect(all(fixture, '[data-slot="query-group"]')[1].contains(document.activeElement)).toBe(true);
        fixture.nativeElement.remove();
    });

    it('marks incomplete rules inline and reports them through valid() and issues(); a rule on an undeclared field is shown invalid, with a dev warning', async () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reversed = cond('age', 'between', [65, 18]);
        const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [
            cond('name', 'contains', 'ada'),
            reversed,
            cond('emial', 'contains', 'x'),
            cond('country', 'in', []),
        ])));
        const builder = fixture.debugElement.query(By.directive(QueryBuilderComponent)).componentInstance as QueryBuilderComponent;
        expect(builder.valid()).toBe(false);
        expect(builder.issues().map((i) => i.code)).toEqual(['reversedRange', 'unknownField', 'missingValue']);

        // The message describes the focusable control the issue is about: the value's text boxes, or the field picker.
        // Resolved as assistive technology resolves it: a list of ids separated by whitespace.
        const message = (control: HTMLElement) => {
            const ids = control.getAttribute('aria-describedby');
            const text = (id: string) => (fixture.nativeElement as HTMLElement).querySelector(`#${CSS.escape(id)}`)?.textContent?.trim() ?? '';
            return ids && control.getAttribute('aria-invalid') === 'true' ? ids.split(/\s+/).map(text).join(' ') : undefined;
        };
        const valueControls = (n: number) => Array.from(all(fixture, '[data-slot="query-condition"]')[n - 1].querySelectorAll<HTMLElement>('[data-slot="query-value"] input'));
        expect(valueControls(1).map(message)).toEqual([undefined]);
        expect(valueControls(2).map(message)).toEqual(['The first bound is after the second', 'The first bound is after the second']);
        expect(message(trigger(fixture, 'Field for condition 3'))).toBe('Unknown field "emial"');
        expect(valueControls(3).map(message)).toEqual([undefined]);
        expect(valueControls(4).map(message)).toEqual(['Enter a value']);
        // A control that replaces its inner text box (an @if re-render) gets the name and the issue back.
        const fresh = document.createElement('input');
        valueControls(4)[0].replaceWith(fresh);
        await settle(fixture);
        expect([fresh.getAttribute('aria-label'), message(fresh)]).toEqual(['Value for condition 4', 'Enter a value']);

        // Fixing a rule clears the state from the very controls that carried it (the row is kept by its id).
        const [lo] = valueControls(2);
        const fixedRules = [...fixture.componentInstance.query().rules];
        fixedRules[1] = { ...reversed, value: [18, 65] };
        fixture.componentInstance.query.set({ ...fixture.componentInstance.query(), rules: fixedRules });
        await settle(fixture);
        expect(valueControls(2)[0]).toBe(lo);
        expect([lo.getAttribute('aria-invalid'), lo.getAttribute('aria-describedby')]).toEqual([null, null]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown field "emial"'));

        fixture.componentInstance.query.set(group('and', [cond('name', 'contains', 'ada'), group('or', [])]));
        await settle(fixture);
        expect(builder.valid()).toBe(true);
        expect(builder.issues()).toEqual([]);
        expect(all(fixture, '[aria-invalid]')).toEqual([]);

        // A served id may be any value, 0 or text with a space included: its row still carries its issue.
        fixture.componentInstance.query.set(group('and', [0, 'country rule'].map((id) => ({ id, type: 'condition', field: 'country', operator: 'in', value: [] }) as unknown as QueryCondition)));
        await settle(fixture);
        expect([...valueControls(1), ...valueControls(2)].map(message)).toEqual(['Enter a value', 'Enter a value']);

        // A served operator named like an Object.prototype member is shown as written, not as a function.
        fixture.componentInstance.query.set(group('and', [{ ...cond('name', 'contains', 'x'), operator: 'constructor' as QueryOperator }]));
        await settle(fixture);
        expect(trigger(fixture, 'Operator for condition 1').textContent?.trim()).toBe('constructor');

        // A tree that is no query (a posted body's unknown combinator, a null rule, no rules) renders empty and is not valid.
        for (const body of [
            { ...group('and', [cond('name', 'contains', 'ada')]), combinator: 'none' },
            { type: 'group', combinator: 'and', rules: [null] },
            { type: 'group', combinator: 'and' },
        ]) {
            fixture.componentInstance.query.set(body as unknown as QueryGroup);
            await settle(fixture);
            expect([builder.valid(), builder.issues(), all(fixture, '[data-slot="query-condition"]').length]).toEqual([false, [], 0]);
        }
    });
});

describe('ui-query-builder — custom mode (T-14)', () => {
    it('renders a registered value editor for a custom type, with a context that edits the value; custom field labels render in the field picker', async () => {
        const fixture = await render(CustomHost);
        const editor = all(fixture, '[data-testid="rating-editor"]')[0];
        expect(editor.textContent?.trim()).toBe('2');
        expect(editor.dataset['operator']).toBe('equals');
        expect(editor.dataset['field']).toBe('stars');
        expect(editor.dataset['label']).toBe('Value for condition 1');
        // A template for a built-in type wins over the built-in editor.
        expect(all(fixture, '[data-testid="number-editor"]').map((e) => e.textContent?.trim())).toEqual(['30']);
        expect(fixture.debugElement.queryAll(By.directive(NumberInputComponent))).toHaveLength(0);
        // An issue about the value reaches the custom editor as an id to describe its control with.
        const unrated = all(fixture, '[data-testid="rating-editor"]')[1];
        expect((fixture.nativeElement as HTMLElement).querySelector(`#${CSS.escape(unrated.getAttribute('aria-describedby') ?? '')}`)?.textContent?.trim()).toBe('Enter a value');
        expect(editor.getAttribute('aria-describedby')).toBeNull();
        // A control's own description is kept beside the issue, and is all that remains once the issue is fixed.
        const note = all(fixture, '[data-testid="rating-note"]')[1];
        expect(note.getAttribute('aria-describedby')).toBe(`rating-hint ${unrated.getAttribute('aria-describedby')}`);
        await click(fixture, all(fixture, '[data-testid="rate-4"]')[1]);
        expect([note.getAttribute('aria-describedby'), note.getAttribute('aria-invalid')]).toEqual(['rating-hint', null]);

        await click(fixture, all(fixture, '[data-testid="rate-4"]')[0]);
        expect(fixture.componentInstance.query().rules[0]).toEqual(expect.objectContaining({ value: 4 }));
        expect(all(fixture, '[data-testid="rating-editor"]')[0].textContent?.trim()).toBe('4');

        await click(fixture, trigger(fixture, 'Field for condition 1'));
        const labels = Array.from(document.querySelectorAll('[role="option"] [data-testid="field-label"]')).map((l) => l.textContent?.trim());
        expect(labels).toEqual(FIELDS.map((f) => `${f.label} (${f.type})`));
    });

    it('is a form control: the form writes the query, edits and leaving update it, and disabling makes it inert', async () => {
        const fixture = await render(FormHost);
        const { control, changes } = fixture.componentInstance;
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder')!;
        expect(all(fixture, '[data-slot="query-condition"]')).toHaveLength(1);

        await click(fixture, button(fixture, 'Add condition'));
        expect(control.value.rules).toHaveLength(2);
        expect(changes).toEqual([control.value]);
        const [first, second] = Array.from(root.querySelectorAll<HTMLElement>('button'));
        first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: second }));
        expect([control.dirty, control.touched]).toEqual([true, false]);
        first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
        expect([control.dirty, control.touched]).toEqual([true, true]);

        control.setValue(group('or', [cond('age', 'gt', 30), cond('age', 'lt', 60), cond('name', 'isEmpty')]));
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-condition"]')).toHaveLength(3);
        // A form write or reset is not the user's edit: (queryChange) stays quiet.
        control.reset();
        await settle(fixture);
        expect(all(fixture, '[data-slot="query-condition"]')).toHaveLength(1);
        expect(changes).toHaveLength(1);

        control.disable();
        await settle(fixture);
        expect([root.inert, root.getAttribute('aria-disabled')]).toEqual([true, 'true']);
        control.enable();
        await settle(fixture);
        expect(root.inert).toBe(false);
    });

    it('takes its flags as plain attributes, as a native control does', async () => {
        const fixture = await render(AttributeHost);
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder')!;
        expect(root.inert).toBe(true);
        expect(all(fixture, '[data-slot="query-not"] button')).toHaveLength(0);
    });

    it('renders on the server, where there is no MutationObserver', async () => {
        // Angular's server flag: render hooks do not run, as in an SSR app.
        vi.stubGlobal('ngServerMode', true);
        vi.stubGlobal('MutationObserver', undefined);
        try {
            const fixture = await render(SimpleHost, (h) => h.query.set(group('and', [cond('name', 'contains', 'ada'), cond('age', 'between', [1, 2])])));
            expect(all(fixture, '[data-slot="query-condition"]')).toHaveLength(2);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('merges the host class', async () => {
        const fixture = await render(SimpleHost);
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder');
        expect(root?.classList.contains('custom-class')).toBe(true);
        expect(root?.dataset['slot']).toBe('query-builder');
    });
});

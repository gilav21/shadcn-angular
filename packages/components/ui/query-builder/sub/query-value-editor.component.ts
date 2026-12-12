import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, type TemplateRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { conditionDay, toQueryDay, toQueryNumber, valueKind, type QueryCondition, type QueryField, type QueryFieldOption, type QueryValueKind } from '../../../lib/query';
import { cn } from '../../../lib/utils';
import { AutocompleteComponent } from '../../autocomplete';
import { ChipListComponent } from '../../chip-list';
import { DatePickerComponent } from '../../date-picker';
import { InputComponent } from '../../input';
import { NumberInputComponent } from '../../number-input';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../../select';
import { QUERY_BUILDER } from '../query-builder.context';
import type { QueryValueEditorContext } from '../query-value-editor.directive';
import { QueryControlIssueDirective } from './query-control-issue.directive';
import { QueryControlNameDirective } from './query-control-name.directive';

/** Which built-in editor a condition gets. */
type QueryEditorKind = 'none' | 'custom' | 'text' | 'text-range' | 'chips' | 'number' | 'number-range' | 'date' | 'date-range' | 'select' | 'options';

/** A picked date as a `YYYY-MM-DD` day in the local calendar, the shape a `date` value has. */
function toQueryDate(date: Date | null): string | null {
    return date ? toQueryDay(date) : null;
}

/**
 * The day a value names, as local midnight for the date picker — read as the
 * evaluator reads it ({@link conditionDay}), so `2027-03-14T22:41Z` shows the
 * 14th; anything else, an epoch number included, as no date.
 */
function fromQueryDate(value: unknown): Date | null {
    const day = conditionDay(value);
    if (day === null) return null;
    const [y, m, d] = day.split('-').map(Number);
    // Year, month and day in one call: `new Date(0, m - 1, d)` is in 1900, where 29 February rolls over to 1 March.
    const date = new Date(0);
    date.setFullYear(y, m - 1, d);
    date.setHours(0, 0, 0, 0);
    return date;
}

/** Numeric-first option identity, as the evaluator compares options: `4` and `'4'` are one option. */
function sameOption(a: unknown, b: unknown): boolean {
    const x = toQueryNumber(a);
    const y = toQueryNumber(b);
    return x !== null && y !== null ? x === y : String(a) === String(b);
}

/** A custom editor with its template context. */
interface CustomEditor {
    readonly template: TemplateRef<{ $implicit: QueryValueEditorContext }>;
    readonly context: { $implicit: QueryValueEditorContext };
}

type ValueShape = Exclude<QueryValueKind, 'none'>;

/**
 * The built-in editor for a field type and the value shape its operator takes.
 * The shape decides as much as the type: a field's own `operators` may give a
 * number field `in` (a list, typed as chips) or a text field `between`.
 */
const BUILT_IN_EDITORS: Readonly<Record<string, Readonly<Record<ValueShape, QueryEditorKind>>>> = {
    text: { single: 'text', range: 'text-range', list: 'chips' },
    number: { single: 'number', range: 'number-range', list: 'chips' },
    date: { single: 'date', range: 'date-range', list: 'chips' },
    select: { single: 'select', range: 'text-range', list: 'options' },
    multiselect: { single: 'select', range: 'text-range', list: 'options' },
};

function builtInEditor(field: QueryField | undefined, shape: ValueShape): QueryEditorKind {
    const type = field?.type ?? 'text';
    return (Object.hasOwn(BUILT_IN_EDITORS, type) ? BUILT_IN_EDITORS[type] : BUILT_IN_EDITORS['text'])[shape];
}

/** The value editor of one condition, matched to its field type and operator. */
@Component({
    selector: 'ui-query-value-editor',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgTemplateOutlet,
        FormsModule,
        AutocompleteComponent,
        ChipListComponent,
        DatePickerComponent,
        InputComponent,
        NumberInputComponent,
        SelectComponent,
        SelectTriggerComponent,
        SelectValueComponent,
        SelectContentComponent,
        SelectItemComponent,
        QueryControlNameDirective,
        QueryControlIssueDirective,
    ],
    templateUrl: './query-value-editor.component.html',
    host: { '[class]': 'classes()' },
})
export class QueryValueEditorComponent {
    /** Extra classes for the host. */
    readonly class = input('');
    protected readonly classes = computed(() => cn('block', this.class()));

    protected readonly builder = inject(QUERY_BUILDER);

    /** The condition whose value this editor shows and edits. */
    readonly condition = input.required<QueryCondition>();
    /** `undefined` when the condition's field is not declared: edited as text. */
    readonly field = input<QueryField>();
    /** The id of the condition's issue message when the issue is about the value, else `null`. */
    readonly issueId = input<string | null>(null);

    protected readonly t = this.builder.t;
    private readonly id = computed(() => this.condition().id ?? '');
    protected readonly custom = computed<CustomEditor | null>(() => {
        const field = this.field();
        const template = field ? this.builder.valueEditorFor(field.type) : undefined;
        if (!field || !template) return null;
        return {
            template,
            context: {
                $implicit: {
                    value: this.value(),
                    setValue: (value: unknown) => this.setValue(value),
                    field,
                    operator: this.condition().operator,
                    condition: this.condition(),
                    label: this.label(),
                    issueId: this.issueId(),
                },
            },
        };
    });
    protected readonly kind = computed<QueryEditorKind>(() => {
        const shape = valueKind(this.condition().operator);
        if (shape === 'none') return 'none';
        return this.custom() === null ? builtInEditor(this.field(), shape) : 'custom';
    });

    protected readonly label = computed(() => this.builder.label('value', this.id()));
    protected readonly fromLabel = computed(() => this.builder.label('valueFrom', this.id()));
    protected readonly toLabel = computed(() => this.builder.label('valueTo', this.id()));

    /** A fresh array: `ui-autocomplete` takes a mutable `T[]`. */
    protected readonly options = computed<QueryFieldOption[]>(() => [...(this.field()?.options ?? [])]);
    protected readonly value = computed(() => this.condition().value);
    protected readonly pairValue = computed(() => (Array.isArray(this.value()) ? (this.value() as unknown[]) : [null, null]));
    protected readonly listValue = computed(() => (Array.isArray(this.value()) ? (this.value() as unknown[]) : []));
    protected readonly textValue = computed(() => this.textOf(this.value()));
    /** Read as the evaluator reads it: numeric text from a URL or server (`'18'`) shows as 18. */
    protected readonly numberValue = computed(() => toQueryNumber(this.value()));
    protected readonly selectedOption = computed(() => this.options().find((o) => sameOption(o.value, this.value())));
    protected readonly selectedOptions = computed(() => this.options().filter((o) => this.listValue().some((v) => sameOption(o.value, v))));
    protected readonly selectedKey = computed(() => {
        const option = this.selectedOption();
        return option ? this.optionKey(option) : undefined;
    });
    protected readonly chips = computed(() => this.listValue().map((item) => this.textOf(item)));

    protected readonly optionLabel = (option: QueryFieldOption): string => option.label;

    protected setValue(value: unknown): void {
        this.builder.updateCondition({ ...this.condition(), value });
    }

    protected setBound(index: 0 | 1, bound: unknown): void {
        const next = [...this.pairValue()];
        next[index] = bound;
        this.setValue(next);
    }

    protected dateOf(value: unknown): Date | null {
        return fromQueryDate(value);
    }

    protected textOf(value: unknown): string {
        // An object has no text form here; String() would show "[object Object]" in the input.
        return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
    }

    protected numberOf(value: unknown): number | null {
        return toQueryNumber(value);
    }

    protected setDate(date: Date | null): void {
        this.setValue(toQueryDate(date));
    }

    protected setDateBound(index: 0 | 1, date: Date | null): void {
        this.setBound(index, toQueryDate(date));
    }

    /** The select hands back the option value as written in the item: a string, even for a numeric option. */
    protected setOption(key: string | undefined): void {
        this.setValue(this.options().find((o) => String(o.value) === key)?.value ?? null);
    }

    protected setOptions(selected: unknown): void {
        const picked = Array.isArray(selected) ? (selected as QueryFieldOption[]) : [];
        this.setValue(picked.map((o) => o.value));
    }

    protected optionKey(option: QueryFieldOption): string {
        return String(option.value);
    }
}

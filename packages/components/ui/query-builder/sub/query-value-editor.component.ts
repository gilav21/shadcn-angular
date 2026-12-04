import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { valueKind, type QueryCondition, type QueryField, type QueryFieldOption } from '../../../lib/query';
import { AutocompleteComponent } from '../../autocomplete';
import { ChipListComponent } from '../../chip-list';
import { DatePickerComponent } from '../../date-picker';
import { InputComponent } from '../../input';
import { NumberInputComponent } from '../../number-input';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../../select';
import { QUERY_BUILDER } from '../query-builder.context';
import type { QueryValueEditorContext } from '../query-value-editor.directive';
import { QueryControlNameDirective } from './query-control-name.directive';

/** Which built-in editor a condition gets. */
type QueryEditorKind = 'none' | 'custom' | 'text' | 'chips' | 'number' | 'number-range' | 'date' | 'date-range' | 'select' | 'options';

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/** A picked date as a `YYYY-MM-DD` day in the local calendar, the shape a `date` value has. */
function toQueryDate(date: Date | null): string | null {
    return date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : null;
}

/** A `YYYY-MM-DD` value as local midnight for the date picker; anything else as no date. */
function fromQueryDate(value: unknown): Date | null {
    const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function editorKind(field: QueryField | undefined, condition: QueryCondition, custom: boolean): QueryEditorKind {
    const kind = valueKind(condition.operator);
    if (kind === 'none') return 'none';
    if (custom) return 'custom';
    const type = field?.type ?? 'text';
    if (type === 'number') return kind === 'range' ? 'number-range' : 'number';
    if (type === 'date') return kind === 'range' ? 'date-range' : 'date';
    if (type === 'select' || type === 'multiselect') return kind === 'list' ? 'options' : 'select';
    return kind === 'list' ? 'chips' : 'text';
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
    ],
    templateUrl: './query-value-editor.component.html',
    host: { class: 'block' },
})
export class QueryValueEditorComponent {
    protected readonly builder = inject(QUERY_BUILDER);

    readonly condition = input.required<QueryCondition>();
    /** `undefined` when the condition's field is not declared: edited as text. */
    readonly field = input<QueryField>();

    protected readonly t = this.builder.t;
    private readonly id = computed(() => this.condition().id ?? '');
    protected readonly customTemplate = computed(() => this.builder.valueEditorFor(this.field()?.type));
    protected readonly kind = computed(() => editorKind(this.field(), this.condition(), !!this.customTemplate()));

    protected readonly label = computed(() => this.builder.label('value', this.id()));
    protected readonly fromLabel = computed(() => this.builder.label('valueFrom', this.id()));
    protected readonly toLabel = computed(() => this.builder.label('valueTo', this.id()));

    protected readonly options = computed<readonly QueryFieldOption[]>(() => this.field()?.options ?? []);
    protected readonly value = computed(() => this.condition().value);
    protected readonly pairValue = computed(() => (Array.isArray(this.value()) ? (this.value() as unknown[]) : [null, null]));
    protected readonly listValue = computed(() => (Array.isArray(this.value()) ? (this.value() as unknown[]) : []));
    protected readonly textValue = computed(() => (this.value() == null ? '' : String(this.value())));
    protected readonly numberValue = computed(() => (typeof this.value() === 'number' ? (this.value() as number) : null));
    protected readonly selectedOption = computed(() => this.options().find((o) => o.value === this.value()));
    protected readonly selectedOptions = computed(() => this.options().filter((o) => this.listValue().includes(o.value)));
    protected readonly chips = computed(() => this.listValue().map(String));

    protected readonly customContext = computed<{ $implicit: QueryValueEditorContext }>(() => ({
        $implicit: {
            value: this.value(),
            setValue: (value: unknown) => this.setValue(value),
            field: this.field() as QueryField,
            operator: this.condition().operator,
            condition: this.condition(),
            label: this.label(),
        },
    }));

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

    protected numberOf(value: unknown): number | null {
        return typeof value === 'number' ? value : null;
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

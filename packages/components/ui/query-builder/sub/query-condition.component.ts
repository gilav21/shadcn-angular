import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { changeConditionOperator, fieldOperators, operatorsFor, type QueryCondition, type QueryOperator } from '../../../lib/query';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../../select';
import { QUERY_BUILDER } from '../query-builder.context';
import { QueryValueEditorComponent } from './query-value-editor.component';

/** One condition row of a `<ui-query-builder>`: field, operator, value editor, remove. */
@Component({
    selector: 'ui-query-condition',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgTemplateOutlet,
        ButtonComponent,
        IconComponent,
        SelectComponent,
        SelectTriggerComponent,
        SelectValueComponent,
        SelectContentComponent,
        SelectItemComponent,
        QueryValueEditorComponent,
    ],
    templateUrl: './query-condition.component.html',
    host: { class: 'block' },
})
export class QueryConditionComponent {
    protected readonly builder = inject(QUERY_BUILDER);

    readonly condition = input.required<QueryCondition>();
    /** The user asked to remove this condition. */
    readonly removed = output();

    protected readonly t = this.builder.t;
    protected readonly id = computed(() => this.condition().id ?? '');
    /** `undefined` for a field missing from `fields`: the row then offers the untyped (text) operators. */
    protected readonly field = computed(() => this.builder.fieldIndex().get(this.condition().field));
    protected readonly operators = computed(() => {
        const field = this.field();
        return field ? fieldOperators(field) : operatorsFor('text');
    });
    protected readonly issue = computed(() => this.builder.issueById().get(this.id()));
    protected readonly issueText = computed(() => {
        const issue = this.issue();
        return issue ? this.builder.issueMessage(issue, this.condition()) : '';
    });
    protected readonly issueElementId = computed(() => `${this.builder.idPrefix}-issue-${this.id()}`);

    protected operatorLabel(operator: QueryOperator): string {
        return this.builder.operatorLabel(this.field()?.type, operator);
    }

    protected setOperator(operator: string): void {
        this.builder.updateCondition(changeConditionOperator(this.condition(), operator as QueryOperator));
    }
}

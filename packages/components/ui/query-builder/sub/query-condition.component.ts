import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { changeConditionOperator, fieldOperators, isQueryOperator, operatorsFor, type QueryCondition, type QueryIssueCode, type QueryOperator } from '../../../lib/query';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../../select';
import { QUERY_BUILDER } from '../query-builder.context';
import { QueryControlIssueDirective } from './query-control-issue.directive';
import { QueryValueEditorComponent } from './query-value-editor.component';

/** The control an issue is about: a screen reader voices the message when that control is focused. */
type IssueTarget = 'field' | 'operator' | 'value';

const ISSUE_TARGET: Readonly<Record<QueryIssueCode, IssueTarget>> = {
    missingField: 'field',
    unknownField: 'field',
    unknownOperator: 'operator',
    operatorNotAllowed: 'operator',
    missingValue: 'value',
    invalidValue: 'value',
    incompleteRange: 'value',
    reversedRange: 'value',
};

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
        QueryControlIssueDirective,
    ],
    templateUrl: './query-condition.component.html',
    host: { '[class]': 'classes()' },
})
export class QueryConditionComponent {
    /** Extra classes for the host. */
    readonly class = input('');
    protected readonly classes = computed(() => cn('block', this.class()));

    protected readonly builder = inject(QUERY_BUILDER);

    /** The condition this row shows and edits. */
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
    // Encoded: a rule id is free text, and a space would split aria-describedby's id list.
    protected readonly issueElementId = computed(() => `${this.builder.idPrefix}-issue-${encodeURIComponent(this.id())}`);

    protected operatorLabel(operator: QueryOperator): string {
        return this.builder.operatorLabel(this.field()?.type, operator);
    }

    /** The issue message's id for the control the issue is about, else `null`. */
    protected issueFor(target: IssueTarget): string | null {
        const issue = this.issue();
        return issue && ISSUE_TARGET[issue.code] === target ? this.issueElementId() : null;
    }

    protected setOperator(operator: string | undefined): void {
        if (operator !== undefined && isQueryOperator(operator)) this.builder.updateCondition(changeConditionOperator(this.condition(), operator));
    }
}

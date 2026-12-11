import { InjectionToken, type Signal, type TemplateRef } from '@angular/core';
import type {
    QueryCombinator,
    QueryCondition,
    QueryField,
    QueryFieldType,
    QueryGroup,
    QueryIssue,
    QueryOperator,
} from '../../lib/query';
import type { QueryBuilderLocale } from './query-builder.locales';
import type { QueryValueEditorContext } from './query-value-editor.directive';

/** What the group, condition and value-editor parts read from and write through their `<ui-query-builder>`. */
export interface QueryBuilderContext {
    /** The builder's words, in the current locale. */
    readonly t: Signal<QueryBuilderLocale>;
    /** The fields a condition can test. */
    readonly fields: Signal<readonly QueryField[]>;
    /** {@link fields} by name. */
    readonly fieldIndex: Signal<ReadonlyMap<string, QueryField>>;
    /** The most levels of groups, the root included. */
    readonly maxDepth: Signal<number>;
    /** Whether groups offer the NOT toggle. */
    readonly allowNot: Signal<boolean>;
    /** Whether groups offer "Add group". */
    readonly allowGroups: Signal<boolean>;
    /** The combinators a group may switch between. */
    readonly combinators: Signal<readonly QueryCombinator[]>;
    /** Each condition's issue, by rule id. */
    readonly issueById: Signal<ReadonlyMap<string, QueryIssue>>;
    /** A projected template for field names in the field picker, if any. */
    readonly fieldLabelTemplate: Signal<TemplateRef<{ $implicit: QueryField }> | undefined>;
    /** Prefix for element ids, unique per builder. */
    readonly idPrefix: string;

    /** The accessible name of a group: its number and how it matches. `groupKey` is `null` for the root. */
    groupLabel(groupKey: string | null, group: QueryGroup): string;
    /** A group's number in tree order (the root is 1). */
    groupNumber(groupKey: string | null): number;
    /** A control's accessible name, numbered by its condition. */
    label(key: 'field' | 'operator' | 'value' | 'valueFrom' | 'valueTo' | 'removeCondition', id: string): string;
    /** An operator's words for a field's type; an unknown operator as written. */
    operatorLabel(type: QueryFieldType | undefined, operator: QueryOperator): string;
    /** An issue's message, in the current locale. */
    issueMessage(issue: QueryIssue, condition: QueryCondition): string;
    /** The projected value editor for a field type, if any. */
    valueEditorFor(type: QueryFieldType | undefined): TemplateRef<{ $implicit: QueryValueEditorContext }> | undefined;

    /** Appends a condition on the first field to a group, and focuses it. */
    addCondition(groupKey: string | null): void;
    /** Appends an empty group, starting with the first offered combinator, and focuses it. */
    addGroup(groupKey: string | null): void;
    /** Removes a rule from a group, and moves focus to its neighbour or the group. */
    removeRule(groupKey: string | null, group: QueryGroup, id: string): void;
    /** Sets a group's combinator. */
    setCombinator(groupKey: string | null, combinator: QueryCombinator): void;
    /** Negates a group, or lifts its negation. */
    toggleNot(groupKey: string | null): void;
    /** Replaces the condition with the same id. */
    updateCondition(next: QueryCondition): void;
    /** Moves a condition to another field, keeping the operator and value where the field still takes them. */
    changeField(condition: QueryCondition, name: string | undefined): void;
}

export const QUERY_BUILDER = new InjectionToken<QueryBuilderContext>('QUERY_BUILDER');

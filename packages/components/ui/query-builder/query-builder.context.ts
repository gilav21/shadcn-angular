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
    readonly t: Signal<QueryBuilderLocale>;
    readonly fields: Signal<readonly QueryField[]>;
    readonly fieldIndex: Signal<ReadonlyMap<string, QueryField>>;
    readonly maxDepth: Signal<number>;
    readonly allowNot: Signal<boolean>;
    readonly allowGroups: Signal<boolean>;
    readonly combinators: Signal<readonly QueryCombinator[]>;
    readonly issueById: Signal<ReadonlyMap<string, QueryIssue>>;
    readonly fieldLabelTemplate: Signal<TemplateRef<{ $implicit: QueryField }> | undefined>;
    /** Prefix for element ids, unique per builder. */
    readonly idPrefix: string;

    groupLabel(groupKey: string | null, group: QueryGroup): string;
    groupNumber(groupKey: string | null): number;
    label(key: 'field' | 'operator' | 'value' | 'valueFrom' | 'valueTo' | 'removeCondition', id: string): string;
    operatorLabel(type: QueryFieldType | undefined, operator: QueryOperator): string;
    issueMessage(issue: QueryIssue, condition: QueryCondition): string;
    valueEditorFor(type: QueryFieldType | undefined): TemplateRef<{ $implicit: QueryValueEditorContext }> | undefined;

    addCondition(groupKey: string | null): void;
    addGroup(groupKey: string | null): void;
    removeRule(groupKey: string | null, group: QueryGroup, id: string): void;
    setCombinator(groupKey: string | null, combinator: QueryCombinator): void;
    toggleNot(groupKey: string | null): void;
    updateCondition(next: QueryCondition): void;
    changeField(condition: QueryCondition, name: string | undefined): void;
}

export const QUERY_BUILDER = new InjectionToken<QueryBuilderContext>('QUERY_BUILDER');

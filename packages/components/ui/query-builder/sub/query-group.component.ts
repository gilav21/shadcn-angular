import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { interpolate } from '../../../lib/i18n';
import type { QueryCombinator, QueryGroup } from '../../../lib/query';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import { QUERY_BUILDER } from '../query-builder.context';
import { QueryConditionComponent } from './query-condition.component';

/**
 * One group of a `<ui-query-builder>`: its AND / OR and NOT toggles, its
 * rules, and the add buttons. Renders nested groups recursively.
 */
@Component({
    selector: 'ui-query-group',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, IconComponent, QueryConditionComponent, QueryGroupComponent],
    templateUrl: './query-group.component.html',
    styleUrl: './query-group.component.css',
    host: { class: 'block' },
})
export class QueryGroupComponent {
    protected readonly builder = inject(QUERY_BUILDER);

    readonly group = input.required<QueryGroup>();
    /** The group's id, or `null` for the root (whose id, if any, is the consumer's). */
    readonly groupKey = input.required<string | null>();
    /** The root is depth 1. */
    readonly depth = input.required<number>();

    protected readonly t = this.builder.t;
    protected readonly label = computed(() => this.builder.groupLabel(this.groupKey(), this.group()));
    protected readonly number = computed(() => this.builder.groupNumber(this.groupKey()));
    protected readonly negateLabel = computed(() => interpolate(this.t().negate, { n: this.number() }));
    protected readonly removeLabel = computed(() => interpolate(this.t().removeGroup, { n: this.number() }));
    protected readonly showCombinator = computed(() => this.builder.combinators().length > 1);
    protected readonly canAddGroup = computed(() => this.builder.allowGroups() && this.depth() < this.builder.maxDepth());

    protected combinatorLabel(combinator: QueryCombinator): string {
        return combinator === 'or' ? this.t().or : this.t().and;
    }

    protected nestedLabel(id: string): string {
        return interpolate(this.t().removeGroup, { n: this.builder.groupNumber(id) });
    }
}

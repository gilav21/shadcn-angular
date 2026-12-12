import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { interpolate } from '../../../lib/i18n';
import { MAX_QUERY_DEPTH, type QueryCombinator, type QueryGroup } from '../../../lib/query';
import { cn } from '../../../lib/utils';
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
    host: { '[class]': 'classes()' },
})
export class QueryGroupComponent {
    /** Extra classes for the host. */
    readonly class = input('');
    protected readonly classes = computed(() => cn('block', this.class()));

    protected readonly builder = inject(QUERY_BUILDER);

    /** The group this fieldset shows and edits. */
    readonly group = input.required<QueryGroup>();
    /** The group's id, or `null` for the root (whose id, if any, is the consumer's). */
    readonly groupKey = input.required<string | null>();
    /** The root is depth 1. */
    readonly depth = input.required<number>();

    protected readonly t = this.builder.t;
    protected readonly label = computed(() => this.builder.groupLabel(this.groupKey(), this.group()));
    /** Shown when there is a choice, or when the group holds a combinator the builder no longer allows, so it can be fixed. */
    protected readonly showCombinator = computed(() => {
        const allowed = this.builder.combinators();
        return allowed.length > 1 || (allowed.length === 1 && allowed[0] !== this.group().combinator);
    });
    /** Offered, or shown on a group that is already negated, so a negation from a URL or server can be undone. */
    protected readonly showNot = computed(() => this.builder.allowNot() || !!this.group().not);
    protected readonly canAddGroup = computed(() => this.builder.allowGroups() && this.depth() < Math.min(this.builder.maxDepth(), MAX_QUERY_DEPTH));

    protected combinatorLabel(combinator: QueryCombinator): string {
        return combinator === 'or' ? this.t().or : this.t().and;
    }

    protected nestedLabel(id: string): string {
        return interpolate(this.t().removeGroup, { n: this.builder.groupNumber(id) });
    }
}

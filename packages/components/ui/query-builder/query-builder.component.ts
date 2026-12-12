import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    afterRenderEffect,
    booleanAttribute,
    computed,
    contentChild,
    contentChildren,
    effect,
    forwardRef,
    inject,
    input,
    isDevMode,
    linkedSignal,
    model,
    signal,
    type TemplateRef,
} from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { createLocaleBindings, interpolate, type LocaleInput } from '../../lib/i18n';
import {
    changeConditionField,
    createCondition,
    createGroup,
    emptyQuery,
    sameQuery,
    isQueryOperator,
    queryShapeProblem,
    validateQuery,
    type QueryCombinator,
    type QueryCondition,
    type QueryField,
    type QueryFieldType,
    type QueryGroup,
    type QueryIssue,
    type QueryOperator,
} from '../../lib/query';
import { cn } from '../../lib/utils';
import { QUERY_BUILDER, type QueryBuilderContext } from './query-builder.context';
import { QUERY_BUILDER_LOCALES, type QueryBuilderLocale } from './query-builder.locales';
import {
    ensureRuleIds,
    focusAfterRemoval,
    hasRuleIds,
    numberRules,
    removeRule as withoutRule,
    replaceRule,
    updateGroup,
    type FocusTarget,
} from './query-builder.tree';
import { QueryFieldLabelDirective } from './query-field-label.directive';
import { QueryValueEditorDirective, type QueryValueEditorContext } from './query-value-editor.directive';
import { QueryGroupComponent } from './sub/query-group.component';

let nextBuilderId = 0;

/**
 * A nested boolean query editor: groups of conditions joined by AND / OR,
 * optionally negated, over typed fields. Operators and value editors follow
 * each field's type. The query is plain JSON — evaluate it with
 * `evaluateQuery`, or convert it with `toSql` / `toMongo` / `toJsonLogic`.
 *
 * ```html
 * <ui-query-builder [fields]="fields" [(query)]="query" />
 * ```
 */
@Component({
    selector: 'ui-query-builder',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [QueryGroupComponent],
    templateUrl: './query-builder.component.html',
    styleUrl: './query-builder.component.css',
    providers: [
        { provide: QUERY_BUILDER, useExisting: QueryBuilderComponent },
        { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => QueryBuilderComponent), multi: true },
    ],
    host: {
        '[class]': 'classes()',
        '[attr.dir]': 'dir()',
        'data-slot': 'query-builder',
        '[attr.inert]': 'isDisabled() ? "" : null',
        '[attr.aria-disabled]': 'isDisabled() || null',
        '(focusout)': 'onFocusOut($event)',
    },
})
export class QueryBuilderComponent implements QueryBuilderContext, ControlValueAccessor {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** The fields a condition can test. A condition on a field missing here renders as invalid, never dropped. */
    readonly fields = input.required<readonly QueryField[]>();
    /**
     * The root shown before a query is bound or written, and after a form reset: the builder creates it, so it
     * starts with a combinator the builder offers ({@link firstCombinator}), not a fixed AND.
     */
    private readonly unbound = emptyQuery();
    /**
     * The query, two-way. Every edit emits a new tree — rules off the edited
     * path keep their identity — and gives each rule an `id` if it had none.
     */
    readonly query = model<QueryGroup>(this.unbound);
    /** The most levels of groups, the root included: at the limit "Add group" disappears. Capped at `MAX_QUERY_DEPTH`. */
    readonly maxDepth = input(3);
    /** Offers the NOT toggle on each group. */
    readonly allowNot = input(true, { transform: booleanAttribute });
    /** Offers "Add group". */
    readonly allowGroups = input(true, { transform: booleanAttribute });
    /** The combinators offered; with one, the AND / OR toggle is hidden. */
    readonly combinators = input<readonly QueryCombinator[]>(['and', 'or']);
    /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID`. */
    readonly locale = input<LocaleInput<QueryBuilderLocale>>();
    /** Disables every control: the builder is `inert`. A disabled form control does the same. */
    readonly disabled = input(false, { transform: booleanAttribute });
    /** Extra classes for the host. */
    readonly class = input('');

    private readonly formDisabled = signal(false);
    protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());
    private onChange: (value: QueryGroup) => void = () => undefined;
    protected onTouched: () => void = () => undefined;

    /** Leaving the builder touches the control; moving between its own controls is still editing. */
    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (next instanceof Node && this.host.nativeElement.contains(next)) return;
        this.onTouched();
    }

    private readonly i18n = createLocaleBindings(this.locale, QUERY_BUILDER_LOCALES);
    readonly t = this.i18n.t;
    protected readonly dir = this.i18n.dir;

    private readonly valueEditors = contentChildren(QueryValueEditorDirective);
    private readonly fieldLabel = contentChild(QueryFieldLabelDirective);

    readonly idPrefix = `query-builder-${++nextBuilderId}`;

    /**
     * The tree this builder last emitted. A parent that stores the query as a
     * URL parameter binds it back without rule ids; that is still this tree,
     * and rendering it again keeps every row, its focus and the focus target.
     */
    private lastEmitted: QueryGroup | null = null;

    /**
     * The query on screen: {@link query}, or what a form last wrote. A form write goes here and not
     * into `query`, because setting a model emits `queryChange`, and a write or reset is not an edit.
     */
    private readonly current = linkedSignal(() => this.query());

    /** Why the query on screen is not a query tree ({@link queryShapeProblem}), or null. */
    private readonly shapeProblem = computed(() => queryShapeProblem(this.current()));

    /** The combinator a group the builder creates starts with: with `['or']` it must never be AND. */
    private readonly firstCombinator = computed(() => this.combinators()[0] ?? 'and');

    /** The query with an id on every rule: what is rendered and edited. */
    readonly tree = computed(() => {
        const query = this.current();
        // A served body that is no query cannot be walked: it renders empty, as in the data table, and `valid` stays false.
        if (this.shapeProblem() !== null || query === this.unbound) return emptyQuery(this.firstCombinator());
        // A plain field, not a signal: it only changes together with `query`, in `edit`.
        const emitted = this.lastEmitted;
        // Only an id-less query is taken for it: ids a parent sets are its own, and are kept.
        return emitted !== null && !hasRuleIds(query) && sameQuery(query, emitted) ? emitted : ensureRuleIds(query);
    });
    readonly fieldIndex = computed(() => new Map(this.fields().map((f) => [f.name, f])));
    readonly numbers = computed(() => numberRules(this.tree()));
    /** Every incomplete or invalid condition, in tree order. */
    readonly issues = computed<QueryIssue[]>(() => validateQuery(this.tree(), this.fields()));
    /** True when every condition is complete (empty groups are) and the bound tree is a query ({@link queryShapeProblem}); one that is not renders empty. */
    readonly valid = computed(() => this.issues().length === 0 && this.shapeProblem() === null);
    readonly issueById = computed(() => new Map(this.issues().map((issue) => [issue.id ?? '', issue])));
    readonly fieldLabelTemplate = computed<TemplateRef<{ $implicit: QueryField }> | undefined>(() => this.fieldLabel()?.template);

    private readonly announced = signal({ text: '', count: 0 });
    /**
     * The text of the polite live region. Every other announcement ends in a
     * no-break space, so a repeat ("Condition removed" twice) still changes the
     * region and is spoken again.
     */
    readonly announcement = computed(() => {
        const { text, count } = this.announced();
        return count % 2 === 0 ? text : `${text}\u00a0`;
    });
    private readonly pendingFocus = signal<FocusTarget | null>(null);
    private readonly warnedFields = new Set<string>();

    protected readonly classes = computed(() => cn('@container block w-full', this.isDisabled() && 'opacity-50', this.class()));

    /** A dev-mode warning per undeclared field: such a rule renders invalid rather than silently disappearing. */
    protected readonly warnUndeclared = effect(() => {
        if (!isDevMode()) return;
        for (const issue of this.issues()) {
            if (issue.code === 'unknownField' && !this.warnedFields.has(issue.message)) {
                this.warnedFields.add(issue.message);
                console.error(`[query-builder] ${issue.message}`);
            }
        }
    });

    protected readonly applyFocus = afterRenderEffect(() => {
        const target = this.pendingFocus();
        if (!target) return;
        const scope = 'ruleId' in target
            ? this.ruleElement(target.ruleId)
            : this.ruleElement(target.groupKey)?.querySelector(':scope > [data-slot="query-group-actions"]');
        const control = scope?.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])');
        control?.focus();
        this.pendingFocus.set(null);
    });

    /**
     * The rendered rule with `id` (a condition row or a nested group: both carry `data-rule-id`), or the root
     * group for `null`. Matched by value, not by a selector: an id is free text, and `CSS.escape` is missing
     * where a consumer's tests run (jsdom). The root is the first group, so no rule id can stand for it.
     */
    private ruleElement(id: string | null): HTMLElement | undefined {
        const host: HTMLElement = this.host.nativeElement;
        if (id === null) return host.querySelector<HTMLElement>('[data-slot="query-group"]') ?? undefined;
        return Array.from(host.querySelectorAll<HTMLElement>('[data-rule-id]')).find((el) => el.dataset['ruleId'] === id);
    }

    // ── QueryBuilderContext ──

    groupLabel(groupKey: string | null, group: QueryGroup): string {
        const t = this.t();
        const modes = group.not ? [t.matchNotAll, t.matchNone] : [t.matchAll, t.matchAny];
        const mode = group.combinator === 'or' ? modes[1] : modes[0];
        return interpolate(t.group, { n: this.numbers().groups.get(groupKey) ?? 0, mode });
    }

    conditionNumber(id: string): number {
        return this.numbers().conditions.get(id) ?? 0;
    }

    groupNumber(groupKey: string | null): number {
        return this.numbers().groups.get(groupKey) ?? 0;
    }

    label(key: 'field' | 'operator' | 'value' | 'valueFrom' | 'valueTo' | 'removeCondition', id: string): string {
        return interpolate(this.t()[key], { n: this.conditionNumber(id) });
    }

    operatorLabel(type: QueryFieldType | undefined, operator: QueryOperator): string {
        // A served operator is any text: `constructor` must not be read off the locale's prototype.
        if (!isQueryOperator(operator)) return operator;
        const t = this.t();
        return (type === 'date' ? t.dateOperators[operator] : undefined) ?? t.operators[operator] ?? operator;
    }

    issueMessage(issue: QueryIssue, condition: QueryCondition): string {
        return interpolate(this.t().issues[issue.code], { field: condition.field });
    }

    valueEditorFor(type: QueryFieldType | undefined): TemplateRef<{ $implicit: QueryValueEditorContext }> | undefined {
        return this.valueEditors().find((editor) => editor.type() === type)?.template;
    }

    addCondition(groupKey: string | null): void {
        const condition = createCondition(this.fields()[0]);
        this.edit(updateGroup(this.tree(), groupKey, (g) => ({ ...g, rules: [...g.rules, condition] })));
        this.notify(this.t().conditionAdded, { ruleId: condition.id ?? '' });
    }

    addGroup(groupKey: string | null): void {
        const group = createGroup(this.firstCombinator());
        this.edit(updateGroup(this.tree(), groupKey, (g) => ({ ...g, rules: [...g.rules, group] })));
        this.notify(this.t().groupAdded, { groupKey: group.id ?? null });
    }

    removeRule(groupKey: string | null, group: QueryGroup, id: string): void {
        const removed = group.rules.find((r) => r.id === id);
        const focus = focusAfterRemoval(group, groupKey, id);
        this.edit(withoutRule(this.tree(), id));
        this.notify(removed?.type === 'group' ? this.t().groupRemoved : this.t().conditionRemoved, focus);
    }

    setCombinator(groupKey: string | null, combinator: QueryCombinator): void {
        this.edit(updateGroup(this.tree(), groupKey, (g) => ({ ...g, combinator })));
    }

    toggleNot(groupKey: string | null): void {
        this.edit(updateGroup(this.tree(), groupKey, (g) => ({ ...g, not: !g.not })));
    }

    updateCondition(next: QueryCondition): void {
        this.edit(replaceRule(this.tree(), next.id ?? '', next));
    }

    changeField(condition: QueryCondition, name: string | undefined): void {
        const field = name === undefined ? undefined : this.fieldIndex().get(name);
        if (field) this.updateCondition(changeConditionField(condition, field, this.fields()));
    }

    private edit(next: QueryGroup): void {
        this.lastEmitted = next;
        this.query.set(next);
        this.onChange(next);
    }

    /** A form writes the query; a null value (a reset) is the empty query. */
    writeValue(value: QueryGroup | null): void {
        this.current.set(value ?? this.unbound);
    }

    registerOnChange(fn: (value: QueryGroup) => void): void {
        this.onChange = fn;
    }

    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    setDisabledState(isDisabled: boolean): void {
        this.formDisabled.set(isDisabled);
    }

    private notify(message: string, focus: FocusTarget): void {
        this.announced.update(({ count }) => ({ text: message, count: count + 1 }));
        this.pendingFocus.set(focus);
    }
}

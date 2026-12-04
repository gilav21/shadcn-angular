import { createRuleId, type QueryGroup, type QueryRule } from '../../lib/query';

/**
 * Immutable edits of a query tree by rule id. Every edit returns a new root
 * and new objects along the path to the change; every subtree off that path
 * keeps its identity, so `@for` rows and their focus survive.
 */

function withRuleIds(rule: QueryRule): QueryRule {
    const id = rule.id ?? createRuleId();
    if (rule.type === 'condition') return rule.id ? rule : { ...rule, id };
    const rules = rule.rules.map(withRuleIds);
    const unchanged = rule.id !== undefined && rules.every((r, i) => r === rule.rules[i]);
    return unchanged ? rule : { ...rule, id, rules };
}

/**
 * The tree with an id on every rule below the root: a query from a server or a
 * URL carries none, and the builder tracks rows by id. Returns `root` itself
 * when nothing was missing.
 */
export function ensureRuleIds(root: QueryGroup): QueryGroup {
    const rules = root.rules.map(withRuleIds);
    return rules.every((r, i) => r === root.rules[i]) ? root : { ...root, rules };
}

/** Applies `edit` to the group with `id` (the root when `id` is `null`); a missing id changes nothing. */
export function updateGroup(root: QueryGroup, id: string | null, edit: (group: QueryGroup) => QueryGroup): QueryGroup {
    if (id === null) return edit(root);
    return mapRule(root, id, (rule) => (rule.type === 'group' ? edit(rule) : rule)) as QueryGroup;
}

/** Replaces the rule with `id`. */
export function replaceRule(root: QueryGroup, id: string, next: QueryRule): QueryGroup {
    return mapRule(root, id, () => next) as QueryGroup;
}

/** Removes the rule with `id`, with everything below it. */
export function removeRule(root: QueryGroup, id: string): QueryGroup {
    const index = root.rules.findIndex((r) => r.id === id);
    if (index >= 0) return { ...root, rules: root.rules.filter((...[, i]) => i !== index) };
    const rules = root.rules.map((r) => (r.type === 'group' ? removeRule(r, id) : r));
    return rules.every((r, i) => r === root.rules[i]) ? root : { ...root, rules };
}

function mapRule(rule: QueryRule, id: string, edit: (rule: QueryRule) => QueryRule): QueryRule {
    if (rule.id === id) return edit(rule);
    if (rule.type === 'condition') return rule;
    const rules = rule.rules.map((r) => mapRule(r, id, edit));
    return rules.every((r, i) => r === rule.rules[i]) ? rule : { ...rule, rules };
}

/** 1-based numbers in tree order — conditions and groups counted separately, the root being group 1. */
export interface RuleNumbers {
    readonly conditions: ReadonlyMap<string, number>;
    readonly groups: ReadonlyMap<string | null, number>;
}

export function numberRules(root: QueryGroup): RuleNumbers {
    const conditions = new Map<string, number>();
    const groups = new Map<string | null, number>([[null, 1]]);
    const walk = (group: QueryGroup): void => {
        for (const rule of group.rules) {
            if (rule.type === 'group') {
                groups.set(rule.id ?? '', groups.size + 1);
                walk(rule);
            } else {
                conditions.set(rule.id ?? '', conditions.size + 1);
            }
        }
    };
    walk(root);
    return { conditions, groups };
}

/** A focus target: a rule's first control, or a group's "Add condition" button (`null` is the root group). */
export type FocusTarget = { readonly ruleId: string } | { readonly groupKey: string | null };

/** Where focus goes once the rule with `id` is gone from the group keyed `groupKey`: the next sibling, else the previous, else the group itself. */
export function focusAfterRemoval(group: QueryGroup, groupKey: string | null, id: string): FocusTarget {
    const index = group.rules.findIndex((r) => r.id === id);
    const neighbour = group.rules[index + 1] ?? group.rules[index - 1];
    return neighbour?.id ? { ruleId: neighbour.id } : { groupKey };
}

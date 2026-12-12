import type { QueryGroup, QueryRule } from '../../lib/query';

/**
 * Immutable edits of a query tree by rule id. Every edit returns a new root
 * and new objects along the path to the change; every subtree off that path
 * keeps its identity, so `@for` rows and their focus survive.
 */

/**
 * An id for the rule at `path` that no rule seen so far holds. Derived from
 * the position, not random: a tree bound back without ids after every edit
 * (a URL round trip drops them) gets the same ids again, so its rows are not
 * re-created under the user's cursor.
 */
function positionalId(path: string, seen: ReadonlySet<string>): string {
    const base = `rule-${path}`;
    let id = base;
    let copy = 1;
    while (seen.has(id)) {
        copy++;
        id = `${base}~${copy}`;
    }
    return id;
}

/** Ids held so far while walking (`claimed`), and every id in the tree, which no positional id may take (`taken`). */
interface IdLedger {
    readonly claimed: Set<string>;
    readonly taken: Set<string>;
}

/** Every id in the tree below `group`, so a positional id given to an earlier rule cannot take a later rule's own. */
function collectIds(group: QueryGroup, into: Set<string>): Set<string> {
    for (const rule of group.rules) {
        if (rule.id !== undefined) into.add(rule.id);
        if (rule.type === 'group') collectIds(rule, into);
    }
    return into;
}

/** `rule` with an id no earlier rule holds: the first holder of an id keeps it, a later one gets a positional id. */
function withUniqueIds(rule: QueryRule, ids: IdLedger, path: string): QueryRule {
    const id = rule.id !== undefined && !ids.claimed.has(rule.id) ? rule.id : positionalId(path, ids.taken);
    const keep = id === rule.id;
    ids.claimed.add(id);
    ids.taken.add(id);
    // A rule is a group only by its type, as the evaluator reads it: a served condition may carry none.
    if (rule.type !== 'group') return keep ? rule : { ...rule, id };
    const rules = rule.rules.map((r, i) => withUniqueIds(r, ids, `${path}.${i}`));
    return keep && rules.every((r, i) => r === rule.rules[i]) ? rule : { ...rule, id, rules };
}

/** Whether any rule in the tree, the root included, carries an id: a query back from a URL carries none. */
export function hasRuleIds(rule: QueryRule): boolean {
    return rule.id !== undefined || (rule.type === 'group' && rule.rules.some(hasRuleIds));
}

/**
 * The tree with a unique id on every rule below the root: a query from a
 * server or a URL carries none, and a rule duplicated with `{ ...rule }`
 * carries its original's — edits and `@for` tracking go by id, so either
 * would edit the wrong row. Returns `root` itself when nothing was missing.
 */
export function ensureRuleIds(root: QueryGroup): QueryGroup {
    // The root's id is taken too: a child sharing it would be edited as the root.
    const own = root.id === undefined ? [] : [root.id];
    const ids: IdLedger = { claimed: new Set(own), taken: collectIds(root, new Set(own)) };
    const rules = root.rules.map((r, i) => withUniqueIds(r, ids, String(i)));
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
    if (rule.type !== 'group') return rule;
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
    return neighbour?.id === undefined ? { groupKey } : { ruleId: neighbour.id };
}

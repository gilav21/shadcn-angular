/**
 * Fixes for a refused or confirmed change (UC-47, the `suggest` action): the
 * nearest free times for the same keys and length, and the other keys free at
 * the time the user chose, ranked by what each would cost (`scoreChange`).
 */
import { findFreeSlots, keysFreeAt } from './free-slots';
import type { FreeSlot } from './free-slots';
import type { Interval, SchedulerMarking } from './markings';
import type { Occurrence } from './occurrences';
import { MINUTE, keysIn } from './rule-measures';
import { scoreChange } from './rules';
import type { RulesState, SchedulerViolation } from './rules';

/** Options of `suggestFixes`. */
export interface SuggestFixesOptions<T> {
    /** The schedule as stored: its occurrences cover the range searched. */
    state: RulesState<T>;
    /** The occurrence where the user tried to put it (its key is the stored one's). */
    occurrence: Occurrence<T>;
    /** The level instance that refused or questioned it: its dimension is the one searched. */
    violation: SchedulerViolation;
    /** The keys that could take it instead; default the rules' `keys` for the dimension. */
    keys?: readonly string[];
    /** How many of each kind of fix. Default 3. */
    n?: number;
    /** Minutes between candidate starts. Default 30. */
    step?: number;
    /** Where to look for free time. Default the state's range. */
    range?: Interval;
    /** A key's available time (a doctor's hours), as `findFreeSlots` takes it. */
    windows?: (key: string, range: Interval) => readonly Interval[];
    markings?: readonly SchedulerMarking[];
}

/** The fixes found: times for the same keys, and other keys for the same time, best first. */
export interface RuleSuggestions {
    times: FreeSlot[];
    keys: string[];
}

const DEFAULT_COUNT = 3;

/** The occurrence placed at another time, or with another key of the dimension. */
const at = <T>(occurrence: Occurrence<T>, start: number): Occurrence<T> => ({ ...occurrence, start, end: start + occurrence.end - occurrence.start });
const withKey = <T>(occurrence: Occurrence<T>, dimension: string, key: string): Occurrence<T> => ({ ...occurrence, dimensions: { ...occurrence.dimensions, [dimension]: [key] } });

/**
 * Up to `n` fixes of each kind for a change a level refused or questioned:
 * the free slots nearest the time the user chose for the same keys and
 * length (from `findFreeSlots`), and the other keys of the violation's
 * dimension free for that time, by the same windows, blocks and bookings.
 * Equal distances, and keys, rank by `scoreChange`, so a preference decides
 * between them. A violation with no dimension has nothing to search: no fixes.
 *
 * @example
 * const { times, keys } = suggestFixes({ state, occurrence: dropped, violation: result.refusedBy[0] });
 */
export function suggestFixes<T>(options: SuggestFixesOptions<T>): RuleSuggestions {
    const { state, occurrence, violation, n = DEFAULT_COUNT } = options;
    const dimension = violation.dimension;
    if (dimension === undefined) return { times: [], keys: [] };
    const others = state.occurrences.filter(each => each.key !== occurrence.key);
    const cost = (moved: Occurrence<T>): number => scoreChange(state, { remove: [occurrence.key], add: [moved] });
    return { times: nearestTimes(options, dimension, others, cost, n), keys: freeKeys(options, dimension, others, cost).slice(0, n) };
}

/** The `n` free slots nearest the occurrence; only those as near as the `n`th are scored, since cost only breaks ties. */
function nearestTimes<T>(options: SuggestFixesOptions<T>, dimension: string, others: readonly Occurrence<T>[], cost: (moved: Occurrence<T>) => number, n: number): FreeSlot[] {
    const { state, occurrence } = options;
    const keys = keysIn(occurrence, dimension);
    if (keys.length === 0) return [];
    const slots = findFreeSlots({
        occurrences: others, dimension, keys, duration: (occurrence.end - occurrence.start) / MINUTE, range: options.range ?? state.options.range,
        zone: state.options.zone, windows: options.windows, markings: options.markings, step: options.step, mode: 'all',
    });
    const near = slots.map(slot => ({ slot, distance: Math.abs(slot.start - occurrence.start) }));
    near.sort((a, b) => a.distance - b.distance);
    const reach = near.at(n - 1)?.distance ?? Number.POSITIVE_INFINITY;
    const ranked = near.filter(each => each.distance <= reach).map(each => ({ ...each, cost: cost(at(occurrence, each.slot.start)) }));
    ranked.sort((a, b) => a.distance - b.distance || a.cost - b.cost || a.slot.start - b.slot.start);
    return ranked.slice(0, n).map(({ slot }) => slot);
}

function freeKeys<T>(options: SuggestFixesOptions<T>, dimension: string, others: readonly Occurrence<T>[], cost: (moved: Occurrence<T>) => number): string[] {
    const { state, occurrence } = options;
    const current = new Set(keysIn(occurrence, dimension));
    const candidates = options.keys ?? state.options.keys?.(dimension, state.options.range) ?? [];
    const keys = candidates.filter(key => !current.has(key));
    const free = keysFreeAt({ occurrences: others, dimension, keys, zone: state.options.zone, windows: options.windows, markings: options.markings }, occurrence);
    const ranked = free.map(key => ({ key, cost: cost(withKey(occurrence, dimension, key)) }));
    ranked.sort((a, b) => a.cost - b.cost || compareKeys(a.key, b.key));
    return ranked.map(({ key }) => key);
}

/** Code-unit order: the same on every machine, unlike a locale's collation. */
const compareKeys = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

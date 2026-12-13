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
import { penaltyDiff, previewChange } from './rules';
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
    /** How many of each kind of fix, rounded down; below 1 asks for none. Default 3. */
    n?: number;
    /** Minutes between candidate starts, a whole number above 0 as `findFreeSlots` takes it (it throws on any other). Default 30. */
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

/** The occurrence placed at another time. */
const at = <T>(occurrence: Occurrence<T>, start: number): Occurrence<T> => ({ ...occurrence, start, end: start + occurrence.end - occurrence.start });

/** The occurrence with `key` in place of the refused one; its other keys of the dimension stay, so the fix is judged as it would be applied. */
function withKey<T>(occurrence: Occurrence<T>, dimension: string, refused: string | undefined, key: string): Occurrence<T> {
    const current = keysIn(occurrence, dimension);
    const swapped = refused !== undefined && current.includes(refused) ? current.map(each => (each === refused ? key : each)) : [key];
    return { ...occurrence, dimensions: { ...occurrence.dimensions, [dimension]: swapped } };
}

/**
 * Up to `n` fixes of each kind for a change a level refused or questioned:
 * the free slots nearest the time the user chose for the same keys and
 * length (from `findFreeSlots`), and the other keys of the violation's
 * dimension free for that time, by the same windows, blocks and bookings.
 * A fix the refusing rule's level would refuse again (the same day, under a
 * daily cap) is never offered; the level is matched by rule id and level, so
 * two presets on one dimension need their own `id`s. Equal distances, and keys, rank by what the
 * fix would cost (as `scoreChange`), so a preference decides between them. A
 * violation with no dimension has nothing to search: no fixes.
 *
 * @example
 * const { times, keys } = suggestFixes({ state, occurrence: dropped, violation: result.refusedBy[0] });
 */
export function suggestFixes<T>(options: SuggestFixesOptions<T>): RuleSuggestions {
    const { state, occurrence, violation } = options;
    const dimension = violation.dimension;
    // A count that is not a whole number above 0 (0, -1, NaN) asks for nothing; a fraction is rounded down.
    const n = Math.floor(options.n ?? DEFAULT_COUNT);
    if (dimension === undefined || Number.isNaN(n) || n < 1) return { times: [], keys: [] };
    const others = state.occurrences.filter(each => each.key !== occurrence.key);
    const judge = (moved: Occurrence<T>): Judged => {
        const diff = previewChange(state, { remove: [occurrence.key], add: [moved] });
        const refused = diff.added.some(each => each.ruleId === violation.ruleId && each.level?.index === violation.level?.index);
        return { refused, cost: penaltyDiff(diff) };
    };
    return { times: nearestTimes(options, dimension, others, judge, n), keys: freeKeys(options, dimension, others, judge).slice(0, n) };
}

/** What a fix would do: whether the refusing level refuses it again, and its cost (penalties added minus removed). */
interface Judged {
    refused: boolean;
    cost: number;
}


/** The `n` free slots nearest the occurrence that the level does not refuse again; judging stops past the `n`th's distance, since cost only breaks ties. */
function nearestTimes<T>(options: SuggestFixesOptions<T>, dimension: string, others: readonly Occurrence<T>[], judge: (moved: Occurrence<T>) => Judged, n: number): FreeSlot[] {
    const { state, occurrence } = options;
    const keys = keysIn(occurrence, dimension);
    if (keys.length === 0) return [];
    const length = (occurrence.end - occurrence.start) / MINUTE;
    // findFreeSlots needs a length; a zero-length item (a deadline) is probed by its first minute, and its slots are its instants.
    const probed = findFreeSlots({
        occurrences: others, dimension, keys, duration: length > 0 ? length : 1, range: options.range ?? state.options.range,
        zone: state.options.zone, windows: options.windows, markings: options.markings, step: options.step, mode: 'all',
    });
    const slots = length > 0 ? probed : probed.map(slot => ({ ...slot, end: slot.start }));
    const near = slots.map(slot => ({ slot, distance: Math.abs(slot.start - occurrence.start) }));
    near.sort((a, b) => a.distance - b.distance);
    const ranked: { slot: FreeSlot; distance: number; cost: number }[] = [];
    for (const each of near) {
        if (ranked.length >= n && each.distance > ranked[n - 1].distance) break;
        const { refused, cost } = judge(at(occurrence, each.slot.start));
        if (!refused) ranked.push({ ...each, cost });
    }
    ranked.sort((a, b) => a.distance - b.distance || a.cost - b.cost || a.slot.start - b.slot.start);
    return ranked.slice(0, n).map(({ slot }) => slot);
}

function freeKeys<T>(options: SuggestFixesOptions<T>, dimension: string, others: readonly Occurrence<T>[], judge: (moved: Occurrence<T>) => Judged): string[] {
    const { state, occurrence } = options;
    const current = new Set(keysIn(occurrence, dimension));
    const candidates = options.keys ?? state.options.keys?.(dimension, state.options.range) ?? [];
    const keys = candidates.filter(key => !current.has(key));
    const free = keysFreeAt({ occurrences: others, dimension, keys, zone: state.options.zone, windows: options.windows, markings: options.markings }, occurrence);
    const ranked = free.map(key => ({ key, ...judge(withKey(occurrence, dimension, options.violation.key, key)) })).filter(each => !each.refused);
    ranked.sort((a, b) => a.cost - b.cost || compareKeys(a.key, b.key));
    return ranked.map(({ key }) => key);
}

/** Code-unit order: the same on every machine, unlike a locale's collation. */
const compareKeys = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

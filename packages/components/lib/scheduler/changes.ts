/**
 * Changes to the developer's own items, as plain data. A change names what it
 * removes (`before`) and what it puts in its place (`after`), so the same
 * object is applied in the browser, sent to a server, applied there with the
 * same code, and inverted for undo. The builders turn a user's edit of one
 * occurrence (this one, this and following, or all) into such a change, using
 * the time library for overrides, EXDATEs and series splits.
 */
import { newItemId } from './adapter';
import type { ItemRecurrence, SchedulerAdapter, SchedulerWrite } from './adapter';
import type { Occurrence } from './occurrences';
import { splitSeries } from './recurrence';
import type { RecurrenceSource } from './types';

/** Which occurrences of a recurring item an edit applies to. */
export type SchedulerScope = 'this' | 'following' | 'all';

/** What the user asked for. */
export type SchedulerChangeKind = 'create' | 'update' | 'delete';

/**
 * A change as data. Applying it replaces the items of `before` with the items
 * of `after` that share their id, removes the others and adds the new ones;
 * the inverse swaps the two lists.
 */
export interface SchedulerChange<T> {
    readonly kind: SchedulerChangeKind;
    /** For an edit of a recurring item: which occurrences it applies to. */
    readonly scope?: SchedulerScope;
    /** The occurrence the user acted on (`Occurrence.key`). */
    readonly occurrenceKey?: string;
    /** The stored items as they were. */
    readonly before: readonly T[];
    /** The stored items as they become. */
    readonly after: readonly T[];
}

/** An edit of one occurrence: `changes.start`/`end` are where that occurrence goes. */
export interface OccurrenceEdit<T> {
    occurrence: Occurrence<T>;
    /** Default: `this` for a recurring occurrence; ignored for a single item. */
    scope?: SchedulerScope;
    changes: SchedulerWrite<T>;
}

/** A delete of one occurrence. */
export interface OccurrenceDelete<T> {
    occurrence: Occurrence<T>;
    /** Default: `this` for a recurring occurrence; ignored for a single item. */
    scope?: SchedulerScope;
}

/**
 * Applies `change` to `items` without mutating them: an item whose id is in
 * `after` is replaced in place, one only in `before` is removed, and the
 * rest of `after` is added at the end.
 *
 * @example
 * this.items.update(items => applySchedulerChange(items, change, shiftAdapter));
 */
export function applySchedulerChange<T>(items: readonly T[], change: SchedulerChange<T>, adapter: SchedulerAdapter<T>): T[] {
    const removed = new Set(change.before.map(item => adapter.id(item)));
    const replacements = new Map(change.after.map(item => [adapter.id(item), item]));
    const result: T[] = [];
    for (const item of items) {
        const id = adapter.id(item);
        const replacement = replacements.get(id);
        if (replacement !== undefined) {
            result.push(replacement);
            replacements.delete(id);
        } else if (!removed.has(id)) {
            result.push(item);
        }
    }
    result.push(...replacements.values());
    return result;
}

const INVERSE_KIND: Readonly<Record<SchedulerChangeKind, SchedulerChangeKind>> = { create: 'delete', update: 'update', delete: 'create' };

/**
 * The change that undoes `change`. Applying a change and then its inverse
 * gives back the same items; an item the change removed comes back at the
 * end of the array, since a change carries no positions.
 */
export function invertSchedulerChange<T>(change: SchedulerChange<T>): SchedulerChange<T> {
    return { ...change, kind: INVERSE_KIND[change.kind], before: change.after, after: change.before };
}

/** A change that adds a new item (from `adapter.create`, `createItem`, a copy…). */
export function createChange<T>(item: T): SchedulerChange<T> {
    return { kind: 'create', before: [], after: [item] };
}

// ── Series lookup ──

/** A series source whose EXDATE and RDATE lists are always there. */
type SeriesSource = RecurrenceSource & SeriesDates;

interface Series<T> {
    item: T;
    source: SeriesSource;
    /** Its override items, each with the start it replaces. */
    overrides: { item: T; recurrenceId: number }[];
    /** The start the rule generated for the occurrence acted on. */
    at: number;
}

/** Splits a series; `splitSeries` filters each list it is given, so both halves keep their lists. */
function splitAt(source: SeriesSource, at: number, seriesId: string): { original: SeriesSource; following: SeriesSource } {
    const { original, following } = splitSeries(source, at, seriesId);
    return { original: original as SeriesSource, following: following as SeriesSource };
}

/**
 * The series an occurrence belongs to, with its overrides, read from
 * `items`; undefined for a single item.
 */
function findSeries<T>(items: readonly T[], adapter: SchedulerAdapter<T>, occurrence: Occurrence<T>, zone: string): Series<T> | undefined {
    const { seriesId, originalStart } = occurrence;
    if (seriesId === undefined || originalStart === undefined) return undefined;
    let found: { item: T; recurrence: ItemRecurrence } | undefined;
    const overrides: Series<T>['overrides'] = [];
    for (const item of items) {
        const recurrence = adapter.recurrence(item, zone);
        if (recurrence?.recurrenceId !== undefined && recurrence.seriesId === seriesId) overrides.push({ item, recurrenceId: recurrence.recurrenceId });
        else if (recurrence?.rrule && (recurrence.seriesId ?? adapter.id(item)) === seriesId) found ??= { item, recurrence };
    }
    if (found === undefined) throw new RangeError(`The series "${seriesId}" of occurrence "${occurrence.key}" is not among the items`);
    const { item, recurrence } = found;
    const source: SeriesSource = {
        seriesId, start: adapter.start(item, zone), end: adapter.end(item, zone), allDay: false,
        timeZone: adapter.timeZone(item) ?? zone, rrule: recurrence.rrule, exdates: recurrence.exdates, rdates: recurrence.rdates,
    };
    return { item, source, overrides, at: originalStart };
}

/** The scope an edit really has: a single item has none; "following" from the first occurrence is "all". */
function effectiveScope<T>(scope: SchedulerScope | undefined, series: Series<T> | undefined): SchedulerScope | undefined {
    if (series === undefined) return undefined;
    const asked = scope ?? 'this';
    return asked === 'following' && series.at <= series.source.start ? 'all' : asked;
}

const SERIES_FIELDS = new Set(['rrule', 'exdates', 'rdates', 'seriesId', 'recurrenceId']);

/** An edit without the series fields: an override never recurs, and the following half of a split keeps the split's rule. */
function withoutSeriesFields<T>(changes: SchedulerWrite<T>): SchedulerWrite<T> {
    return Object.fromEntries(Object.entries(changes).filter(([field]) => !SERIES_FIELDS.has(field))) as SchedulerWrite<T>;
}

interface SeriesDates {
    exdates: number[];
    rdates: number[];
}

/** A series' EXDATEs and RDATEs as a write, each list only when the adapter stores it. */
function datesWrite<T>(adapter: SchedulerAdapter<T>, dates: SeriesDates): SchedulerWrite<T> {
    const mapped = adapter.config.recurrence;
    return {
        ...(mapped?.exdates ? { exdates: dates.exdates } : {}),
        ...(mapped?.rdates ? { rdates: dates.rdates } : {}),
    };
}

/** A series' rule and dates as a write. */
function seriesWrite<T>(adapter: SchedulerAdapter<T>, series: Pick<RecurrenceSource, 'rrule'> & SeriesDates): SchedulerWrite<T> {
    return { rrule: series.rrule ?? null, ...datesWrite(adapter, series) };
}

/**
 * The same edit moved onto a series (or its following half): a new start
 * shifts the series, and its EXDATEs and RDATEs, by as much as the occurrence
 * moved, so a cancelled class stays cancelled; a new end keeps the
 * occurrence's new length. Dates the edit writes itself win.
 */
function shiftedForSeries<T>(adapter: SchedulerAdapter<T>, changes: SchedulerWrite<T>, occurrence: Occurrence<T>, series: Pick<RecurrenceSource, 'start'> & SeriesDates): SchedulerWrite<T> {
    const newStart = changes.start ?? occurrence.start;
    const newEnd = changes.end ?? occurrence.end + (newStart - occurrence.start);
    const delta = newStart - occurrence.start;
    const shift = (dates: number[]): number[] => dates.map(date => date + delta);
    const dates = delta === 0 ? {} : datesWrite(adapter, { exdates: shift(series.exdates), rdates: shift(series.rdates) });
    return { ...dates, ...changes, start: series.start + delta, end: series.start + delta + (newEnd - newStart) };
}

const movesTime = <T>(changes: SchedulerWrite<T>, occurrence: Occurrence<T>): boolean =>
    (changes.start !== undefined && changes.start !== occurrence.start) || (changes.end !== undefined && changes.end !== occurrence.end);

// ── Update ──

/**
 * The change for an edit of one occurrence.
 * - A single item, or an override with scope `this`: the item is rewritten.
 * - `this` on a generated occurrence: a new override item replaces it (the
 *   adapter must map `recurrence.seriesId` and `recurrence.recurrenceId`).
 * - `following`: the series is split there (UNTIL or COUNT) and the
 *   following half gets the edit; its overrides move to it, or are dropped
 *   when the time changes, since they no longer match its occurrences.
 * - `all`: the series gets the edit, shifted by as much as this occurrence
 *   moved; a time change drops the overrides, as calendar apps do.
 *
 * @example
 * const change = updateChange(lectures, lectureAdapter, { occurrence, scope: 'following', changes: { start, end } }, 'Europe/Berlin');
 */
export function updateChange<T>(items: readonly T[], adapter: SchedulerAdapter<T>, edit: OccurrenceEdit<T>, zone: string): SchedulerChange<T> {
    const { occurrence } = edit;
    const series = findSeries(items, adapter, occurrence, zone);
    const scope = effectiveScope(edit.scope, series);
    const base = { kind: 'update' as const, scope, occurrenceKey: occurrence.key };
    if (series === undefined || (scope === 'this' && occurrence.isOverride)) {
        const changes = series === undefined ? edit.changes : withoutSeriesFields(edit.changes);
        return { ...base, before: [occurrence.item], after: [adapter.write(occurrence.item, changes, zone)] };
    }
    if (scope === 'this') return { ...base, before: [], after: [newOverride(series, occurrence, edit.changes, adapter, zone)] };
    if (scope === 'all') return { ...base, ...updateAll(series, edit, adapter, zone) };
    return { ...base, ...updateFollowing(series, edit, adapter, zone) };
}

function newOverride<T>(series: Series<T>, occurrence: Occurrence<T>, changes: SchedulerWrite<T>, adapter: SchedulerAdapter<T>, zone: string): T {
    const recurrence = adapter.config.recurrence;
    if (!recurrence?.seriesId || !recurrence.recurrenceId) {
        throw new RangeError('Editing one occurrence of a series needs `recurrence.seriesId` and `recurrence.recurrenceId` in the adapter, to store the moved occurrence');
    }
    return adapter.write(series.item, {
        start: occurrence.start, end: occurrence.end,
        ...withoutSeriesFields(changes),
        ...seriesWrite(adapter, { exdates: [], rdates: [] }),
        id: newItemId(), seriesId: series.source.seriesId, recurrenceId: occurrence.originalStart,
    }, zone);
}

type Sides<T> = Pick<SchedulerChange<T>, 'before' | 'after'>;

function updateAll<T>(series: Series<T>, edit: OccurrenceEdit<T>, adapter: SchedulerAdapter<T>, zone: string): Sides<T> {
    const rewritten = adapter.write(series.item, shiftedForSeries(adapter, edit.changes, edit.occurrence, series.source), zone);
    const dropped = movesTime(edit.changes, edit.occurrence) ? series.overrides.map(override => override.item) : [];
    return { before: [series.item, ...dropped], after: [rewritten] };
}

function updateFollowing<T>(series: Series<T>, edit: OccurrenceEdit<T>, adapter: SchedulerAdapter<T>, zone: string): Sides<T> {
    const { at } = series;
    const followingId = newItemId();
    const { original, following } = splitAt(series.source, at, followingId);
    const kept = adapter.write(series.item, seriesWrite(adapter, original), zone);
    const split = adapter.write(series.item, { ...seriesWrite(adapter, following), id: followingId, start: following.start, end: following.end }, zone);
    const moved = adapter.write(split, shiftedForSeries(adapter, withoutSeriesFields(edit.changes), edit.occurrence, following), zone);
    const later = series.overrides.filter(override => override.recurrenceId >= at);
    const repointed = movesTime(edit.changes, edit.occurrence) ? [] : later.map(override => adapter.write(override.item, { seriesId: followingId }, zone));
    return { before: [series.item, ...later.map(override => override.item)], after: [kept, moved, ...repointed] };
}

// ── Delete ──

/**
 * The change for deleting one occurrence.
 * - A single item: it is removed.
 * - `this`: the occurrence's start becomes an EXDATE of the series (and an
 *   override of it is removed).
 * - `following`: the series ends just before it; later overrides are removed.
 * - `all`: the series and its overrides are removed.
 *
 * @example
 * const change = deleteChange(lectures, lectureAdapter, { occurrence, scope: 'this' }, 'Europe/Berlin');
 */
export function deleteChange<T>(items: readonly T[], adapter: SchedulerAdapter<T>, request: OccurrenceDelete<T>, zone: string): SchedulerChange<T> {
    const { occurrence } = request;
    const series = findSeries(items, adapter, occurrence, zone);
    const scope = effectiveScope(request.scope, series);
    const base = { kind: 'delete' as const, scope, occurrenceKey: occurrence.key };
    if (series === undefined) return { ...base, before: [occurrence.item], after: [] };
    const { at } = series;
    const overridesFrom = (from: number): T[] => series.overrides.filter(override => override.recurrenceId >= from).map(override => override.item);
    if (scope === 'all') return { ...base, before: [series.item, ...overridesFrom(-Infinity)], after: [] };
    if (scope === 'following') {
        const { original } = splitAt(series.source, at, newItemId());
        const ended = adapter.write(series.item, seriesWrite(adapter, original), zone);
        return { ...base, before: [series.item, ...overridesFrom(at)], after: [ended] };
    }
    const excluded = adapter.write(series.item, { exdates: [...series.source.exdates, at] }, zone);
    const override = series.overrides.filter(candidate => candidate.recurrenceId === at).map(candidate => candidate.item);
    return { ...base, before: [series.item, ...override], after: [excluded] };
}

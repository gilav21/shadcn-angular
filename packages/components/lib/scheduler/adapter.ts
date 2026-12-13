/**
 * The adapter: where the scheduler finds start, end, zone, recurrence, type
 * and dimensions in the developer's own type `T`, and how it writes them back.
 * Nothing is mapped into a scheduler-owned shape; every view, rule and change
 * works on `T` itself.
 */
import { utcOf } from './civil';
import { schedulerDevMode } from './dev';
import type { SchedulerEvent } from './types';
import { fromZoned, startOfDayAfter, zoneOffset, zonedParts } from './zoned';

/** A time as the developer stores it: an ISO 8601 string, a `Date`, or epoch milliseconds. */
export type TimeValue = string | number | Date;

/** A dimension value as stored: one key, several keys, or nothing (unassigned). */
export type DimensionValue = string | number | readonly (string | number)[] | null | undefined;

/** The property names of `T` whose type is assignable to `V`. */
export type KeysMatching<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T] & string;

/**
 * How the scheduler reads one field of `T`: the name of a property whose
 * type fits, or a function. A property is also written back without code; a
 * function needs the adapter's `patch()` for every field the scheduler writes.
 */
export type Accessor<T, V> = KeysMatching<T, V> | ((item: T) => V);

/** Where a recurring item keeps its series data (RFC 5545 RRULE, EXDATE, RDATE, RECURRENCE-ID). */
export interface SchedulerRecurrenceAccessors<T> {
    rrule: Accessor<T, string | null | undefined>;
    exdates?: Accessor<T, readonly TimeValue[] | null | undefined>;
    rdates?: Accessor<T, readonly TimeValue[] | null | undefined>;
    /** On an override: the series it belongs to. Defaults to the item's id on a series. */
    seriesId?: Accessor<T, string | null | undefined>;
    /** On an override: the original start of the occurrence it replaces. */
    recurrenceId?: Accessor<T, TimeValue | null | undefined>;
}

/** The shape the default `create` writes times in: ISO with the zone's offset, UTC ISO, a `Date`, or epoch ms. */
export type SchedulerTimeShape = 'iso' | 'iso-utc' | 'date' | 'epoch';

/** What `defineSchedulerAdapter` takes. */
export interface SchedulerAdapterConfig<T> {
    id: Accessor<T, string | number>;
    start: Accessor<T, TimeValue>;
    /** Exclusive end. Give `end` or `duration`. */
    end?: Accessor<T, TimeValue>;
    /** Length in minutes, for data that stores a duration instead of an end. */
    duration?: Accessor<T, number>;
    title?: Accessor<T, string>;
    allDay?: Accessor<T, boolean | null | undefined>;
    /** IANA zone the item was authored in; recurrence keeps wall-clock time there. */
    timeZone?: Accessor<T, string | null | undefined>;
    /** The item type's id (see `SchedulerItemType`). */
    type?: Accessor<T, string | null | undefined>;
    editable?: Accessor<T, boolean | null | undefined>;
    /** Named groupings: `{ worker: 'workerId', room: r => r.roomIds }`. */
    dimensions?: Readonly<Record<string, Accessor<T, DimensionValue>>>;
    /** Present only when items can recur; without it no recurring-scope UI is shown. */
    recurrence?: SchedulerRecurrenceAccessors<T>;
    /** Writes a change back. Required when a written field is read with a function. */
    patch?: (item: T, changes: SchedulerPatch<T>) => T;
    /** Builds a new item. Required when `id`, `start` or `end`/`duration` is read with a function. */
    create?: (draft: SchedulerDraft<T>) => T;
    /** The shape the default `create` writes times in. Default `'iso'`. */
    timeShape?: SchedulerTimeShape;
    /**
     * Dimensions stored as arrays, so the default `create` and `write` store
     * even one key as an array (`rooms: ['R1']`), also over a stored `null`.
     * Without it, one key is written as a value and several as an array.
     */
    listDimensions?: readonly string[];
}

/**
 * A change in the item's own shapes, handed to `patch()`: times in the form
 * the item stores them (a string stays a string in the same ISO form, a
 * `Date` a `Date`, epoch ms a number). Only the fields that change are set.
 */
export interface SchedulerPatch<T> {
    id?: string;
    start?: TimeValue;
    end?: TimeValue;
    /** Set whenever start or end changes: the new length in minutes. */
    durationMinutes?: number;
    allDay?: boolean;
    timeZone?: string | null;
    /** `null` ends the recurrence. */
    rrule?: string | null;
    exdates?: TimeValue[];
    rdates?: TimeValue[];
    seriesId?: string | null;
    recurrenceId?: TimeValue | null;
    /** The new keys of each changed dimension. */
    dimensions?: Readonly<Record<string, readonly string[]>>;
    /** Plain property values, e.g. from the item type's form. */
    values?: Partial<T>;
}

/** A change as the scheduler computes it: times in epoch ms. `write` turns it into a `SchedulerPatch`. */
export interface SchedulerWrite<T> {
    id?: string;
    start?: number;
    end?: number;
    /** A timed item writes a time stored as a date as a floating date-time instead; any other form is kept, and this flag carries the kind. */
    allDay?: boolean;
    /**
     * The item's new zone (`null`: none). Times in the same write are stored
     * in it; a stored floating or date-only time the write leaves out keeps
     * its wall clock and is read in the new zone from then on (UC-10). The
     * recurrence id names another item's occurrence, so it keeps its instant.
     */
    timeZone?: string | null;
    rrule?: string | null;
    exdates?: readonly number[];
    rdates?: readonly number[];
    seriesId?: string | null;
    recurrenceId?: number | null;
    dimensions?: Readonly<Record<string, readonly string[]>>;
    values?: Partial<T>;
}

/** A new item as the scheduler asks for it. */
export interface SchedulerNewItem<T> {
    id?: string;
    start: number;
    /** Default: one hour after `start`, or one day for an all-day item. */
    end?: number;
    allDay?: boolean;
    timeZone?: string;
    type?: string;
    rrule?: string;
    dimensions?: Readonly<Record<string, readonly string[]>>;
    values?: Partial<T>;
}

/** What `create()` and an item type's `defaults()` receive. */
export interface SchedulerDraft<T> {
    id: string;
    /** In the adapter's `timeShape`. */
    start: TimeValue;
    end: TimeValue;
    startMs: number;
    endMs: number;
    durationMinutes: number;
    allDay: boolean;
    timeZone?: string;
    type?: string;
    rrule?: string;
    dimensions: Readonly<Record<string, readonly string[]>>;
    values: Partial<T>;
}

/** An item's series data, in epoch ms. */
export interface ItemRecurrence {
    rrule?: string;
    exdates: number[];
    rdates: number[];
    seriesId?: string;
    recurrenceId?: number;
}

/** A resolved adapter: reads and writes one item at a time. Built by `defineSchedulerAdapter`. */
export interface SchedulerAdapter<T> {
    readonly config: SchedulerAdapterConfig<T>;
    /** Dimension names, in declaration order. */
    readonly dimensions: readonly string[];
    /** Whether items can recur (the adapter maps `recurrence`). */
    readonly hasRecurrence: boolean;
    id(item: T): string;
    title(item: T): string;
    type(item: T): string | undefined;
    editable(item: T): boolean;
    allDay(item: T): boolean;
    timeZone(item: T): string | undefined;
    /** Start in epoch ms. A date-only or floating value is read in `zone` (default UTC). */
    start(item: T, zone?: string): number;
    /** Exclusive end in epoch ms, never before the start (end before start reads as zero length). */
    end(item: T, zone?: string): number;
    /** The item's keys of a dimension: always an array, empty when unassigned. */
    dimensionKeys(item: T, dimension: string): string[];
    /** Series data, or undefined when the adapter has no `recurrence`. */
    recurrence(item: T, zone?: string): ItemRecurrence | undefined;
    /** A mapped field (`start`, `title`, a dimension name…) or else the property of that name. Times are read in `zone`, like `start()`. */
    get(item: T, field: string, zone?: string): unknown;
    /** Returns a new item with `changes` written in the item's own shapes; the original is untouched. */
    write(item: T, changes: SchedulerWrite<T>, zone?: string): T;
    /** Builds a new item from a draft. */
    create(item: SchedulerNewItem<T>, zone?: string): T;
    /** The draft `create()` and an item type's `defaults()` receive for a new item. */
    draft(item: SchedulerNewItem<T>, zone?: string): SchedulerDraft<T>;
}

const MINUTE = 60_000;
/** Minutes a timed item lasts when nothing gives it a length: a new item of no type, or one dragged out of the all-day row. */
export const DEFAULT_DURATION = 60;
const DEFAULT_LENGTH = DEFAULT_DURATION * MINUTE;

// ── Time values: read any form, write back in the form that was read ──

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(.+))?$/;
const ISO_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(.*)$/;
const ISO_OFFSET = /^(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i;

type IsoZone = { kind: 'date' } | { kind: 'floating' } | { kind: 'utc' } | { kind: 'offset'; minutes: number; colon: boolean };

/** How an ISO string was written: what it says about the zone, and which time digits it has. */
interface IsoForm {
    zone: IsoZone;
    /** Whether the time has seconds (`HH:mm:ss`) or stops at minutes. */
    seconds: boolean;
    /** Digits after the decimal point of the seconds. */
    fraction: number;
}

interface ParsedIso {
    form: IsoForm;
    epoch: number;
}

interface Wall {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    millisecond: number;
}

const notIso = (text: string): RangeError => new RangeError(`Not an ISO 8601 date or date-time: "${text}"`);

function offsetMinutes(text: string): number {
    const sign = text.startsWith('-') ? -1 : 1;
    const digits = text.slice(1).replace(':', '');
    return sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2)));
}

function isoZone(suffix: string): IsoZone {
    if (suffix === '') return { kind: 'floating' };
    if (suffix.toUpperCase() === 'Z') return { kind: 'utc' };
    return { kind: 'offset', minutes: offsetMinutes(suffix), colon: suffix.includes(':') };
}

/** Whether the fields name a real calendar date and clock time (no 13th month, no 31 February, no 25:00). */
function isRealWall(wall: Wall): boolean {
    const probe = new Date(utcOf(wall.year, wall.month, wall.day));
    return probe.getUTCMonth() === wall.month - 1 && probe.getUTCDate() === wall.day && wall.hour < 24 && wall.minute < 60 && wall.second < 60;
}

function epochOf(wall: Wall, isoZoneOf: IsoZone, zone: string): number {
    const utc = utcOf(wall.year, wall.month, wall.day, wall.hour, wall.minute, wall.second, wall.millisecond);
    switch (isoZoneOf.kind) {
        case 'utc': return utc;
        case 'offset': return utc - isoZoneOf.minutes * MINUTE;
        default: return fromZoned(wall, zone);
    }
}

/** Reads an ISO 8601 date or date-time; a date or a time without an offset is read in `zone`. */
function parseIso(text: string, zone: string): ParsedIso {
    const date = ISO_DATE.exec(text);
    if (!date) throw notIso(text);
    const [, year, month, day, timeText] = date;
    const ymd = { year: Number(year), month: Number(month), day: Number(day) };
    if (!isRealWall({ ...ymd, hour: 0, minute: 0, second: 0, millisecond: 0 })) throw notIso(text);
    if (!timeText) return { form: { zone: { kind: 'date' }, seconds: false, fraction: 0 }, epoch: fromZoned(ymd, zone) };
    const time = ISO_TIME.exec(timeText);
    if (!time || !ISO_OFFSET.test(time[5])) throw notIso(text);
    const [, hour, minute, second = '0', fraction = '', suffix] = time;
    const form: IsoForm = { zone: isoZone(suffix), seconds: Boolean(time[3]), fraction: fraction.length };
    const wall: Wall = { ...ymd, hour: Number(hour), minute: Number(minute), second: Number(second), millisecond: Number(fraction.padEnd(3, '0').slice(0, 3)) };
    if (!isRealWall(wall)) throw notIso(text);
    return { form, epoch: epochOf(wall, form.zone, zone) };
}

/** Epoch ms of a stored time; date-only and floating strings are read in `zone`. */
export function readTime(value: TimeValue, zone = 'UTC'): number {
    if (typeof value === 'number') return value;
    if (value instanceof Date) return value.getTime();
    return parseIso(value, zone).epoch;
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

function wallText(epochWall: number, form: IsoForm): string {
    const wall = new Date(epochWall);
    const date = `${pad(wall.getUTCFullYear(), 4)}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
    if (form.zone.kind === 'date') return date;
    let time = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
    if (form.seconds) time += `:${pad(wall.getUTCSeconds())}`;
    if (form.fraction > 0) time += `.${pad(wall.getUTCMilliseconds(), 3).padEnd(form.fraction, '0').slice(0, form.fraction)}`;
    return `${date}T${time}`;
}

function offsetText(minutes: number, colon: boolean): string {
    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    return `${sign}${pad(Math.floor(abs / 60))}${colon ? ':' : ''}${pad(abs % 60)}`;
}

/** The wall-clock epoch (UTC fields = wall fields) of `epoch` in `zone`. */
function wallIn(epoch: number, zone: string): number {
    const parts = zonedParts(epoch, zone);
    return utcOf(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second, parts.millisecond);
}

/**
 * Writes `epoch` in the form `original` was written. An offset follows the
 * item's zone, or the display zone when the original offset was the display
 * zone's offset at that instant (so 07:00+01:00 moved past a DST change reads
 * 07:00+02:00); any other offset is kept as written.
 */
function writeIso(epoch: number, original: string, zone: string, itemZone: string | undefined): string {
    const parsed = parseIso(original, zone);
    const { form } = parsed;
    switch (form.zone.kind) {
        case 'utc': return `${wallText(epoch, form)}Z`;
        case 'offset': {
            const follow = itemZone ?? (zoneOffset(parsed.epoch, zone) === form.zone.minutes ? zone : undefined);
            const minutes = follow === undefined ? form.zone.minutes : zoneOffset(epoch, follow);
            return `${wallText(epoch + minutes * MINUTE, form)}${offsetText(minutes, form.zone.colon)}`;
        }
        default: return wallText(wallIn(epoch, zone), form);
    }
}

type TimeWriter = (epoch: number, original: TimeValue, zone: string, itemZone: string | undefined) => TimeValue;

const WRITE_EPOCH: TimeWriter = epoch => epoch;
const WRITE_DATE: TimeWriter = epoch => new Date(epoch);
const WRITE_ISO: TimeWriter = (epoch, original, zone, itemZone) => writeIso(epoch, String(original), zone, itemZone);

/** Writes a time in the same kind of value as the one stored: epoch ms, a `Date`, or ISO in the same form. */
function writerFor(original: TimeValue): TimeWriter {
    if (typeof original === 'number') return WRITE_EPOCH;
    return original instanceof Date ? WRITE_DATE : WRITE_ISO;
}

function isDateOnly(value: unknown): boolean {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

type NewTime = (epoch: number, zone: string) => TimeValue;

const NEW_TIME: Readonly<Record<SchedulerTimeShape, NewTime>> = {
    epoch: epoch => epoch,
    date: epoch => new Date(epoch),
    'iso-utc': (epoch, zone) => writeIso(epoch, '2000-01-01T00:00:00Z', zone, undefined),
    iso: (epoch, zone) => writeIso(epoch, `2000-01-01T00:00:00${offsetText(zoneOffset(epoch, zone), true)}`, zone, zone),
};

/** The form of a floating date-time: read in the item's zone, else the calendar's, as a date is. */
const FLOATING_SAMPLE = '2000-01-01T00:00:00';

const dateOnly: NewTime = (epoch, zone) => writeIso(epoch, '2000-01-01', zone, undefined);

/** All-day items get a date in either ISO shape. */
const NEW_ALL_DAY_TIME: Readonly<Record<SchedulerTimeShape, NewTime>> = { ...NEW_TIME, iso: dateOnly, 'iso-utc': dateOnly };

/** A time for a new item, in the adapter's `timeShape`. */
function newTime(epoch: number, shape: SchedulerTimeShape, zone: string, allDay: boolean): TimeValue {
    const writers = allDay ? NEW_ALL_DAY_TIME : NEW_TIME;
    return writers[shape](epoch, zone);
}

/**
 * A random version-4 UUID for a new item. Built on `crypto.getRandomValues`
 * because `randomUUID` only exists in secure contexts (not on a plain-http
 * intranet page).
 */
export function newItemId(): string {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ── Accessors ──

function read<T, V>(accessor: Accessor<T, V> | undefined, item: T): V | undefined {
    if (accessor === undefined) return undefined;
    if (typeof accessor === 'function') return accessor(item);
    return (item as Record<string, V>)[accessor];
}

/** Normalizes a dimension value to its keys: strings, unique, without empties. */
function keysOf(value: unknown): string[] {
    const values = Array.isArray(value) ? value : [value];
    const keys = values.filter(key => key !== null && key !== undefined && key !== '').map(String);
    return [...new Set(keys)];
}

/**
 * A dimension's keys in the shape the item stores them: an array stays an
 * array, a number a number. Only keys that read as numbers are written as
 * numbers; another key (`w13` copied onto a numbered worker) stays text, never `NaN`.
 */
function dimensionValue(keys: readonly string[], original: unknown): unknown {
    if (Array.isArray(original)) return typeof original[0] === 'number' && keys.every(isNumeric) ? keys.map(Number) : [...keys];
    if (keys.length === 0) return original === undefined ? undefined : null;
    return typeof original === 'number' && isNumeric(keys[0]) ? Number(keys[0]) : keys[0];
}

/** A key a number writes back unchanged: `'7'`, not `'007'`, `'0x10'` or `' 12 '`, which would read back as another key. */
const isNumeric = (key: string): boolean => Number.isFinite(Number(key)) && String(Number(key)) === key;

/** What the scheduler cannot do when a field is read with a function and there is no `patch()`. */
const CANNOT: Readonly<Record<string, string>> = {
    id: 'copy items',
    start: 'move items',
    end: 'resize items',
    duration: 'resize items',
    allDay: 'change all-day items',
    timeZone: 'change zones',
};

function cannotWrite(field: string, hook: 'patch' | 'create', accessor: unknown): Error {
    const [head] = field.split('.');
    let action = CANNOT[head] ?? 'edit series';
    if (head === 'dimensions') action = 'reassign items';
    if (hook === 'create') action = 'create items';
    if (accessor === undefined) return new Error(`\`${field}\` is not mapped by the adapter, so the scheduler cannot ${action}; map it or provide \`${hook}()\``);
    return new Error(`\`${field}\` is read with a function, so the scheduler cannot ${action}; provide \`${hook}()\``);
}

/** Every field the scheduler writes, with its accessor. */
function writtenFields<T>(config: SchedulerAdapterConfig<T>): [string, unknown][] {
    const fields: [string, unknown][] = [
        ['id', config.id], ['start', config.start], ['end', config.end], ['duration', config.duration],
        ['allDay', config.allDay], ['timeZone', config.timeZone],
    ];
    for (const [name, accessor] of Object.entries(config.dimensions ?? {})) fields.push([`dimensions.${name}`, accessor]);
    for (const [name, accessor] of Object.entries(config.recurrence ?? {})) fields.push([`recurrence.${name}`, accessor]);
    return fields;
}

/** Marks a property the change removes (a `null` in the patch). */
const CLEARED = Symbol('cleared');
const cleared = (value: unknown): unknown => (value === null ? CLEARED : value);

class ResolvedAdapter<T> implements SchedulerAdapter<T> {
    readonly dimensions: readonly string[];
    readonly hasRecurrence: boolean;
    private readonly listDimensions: ReadonlySet<string>;

    constructor(readonly config: SchedulerAdapterConfig<T>) {
        this.dimensions = Object.keys(config.dimensions ?? {});
        this.hasRecurrence = config.recurrence !== undefined;
        this.listDimensions = new Set(config.listDimensions);
    }

    id(item: T): string {
        return String(read(this.config.id, item));
    }

    title(item: T): string {
        return read(this.config.title, item) ?? this.id(item);
    }

    type(item: T): string | undefined {
        return read(this.config.type, item) ?? undefined;
    }

    editable(item: T): boolean {
        return read(this.config.editable, item) ?? true;
    }

    allDay(item: T): boolean {
        return read(this.config.allDay, item) ?? isDateOnly(read(this.config.start, item));
    }

    timeZone(item: T): string | undefined {
        return read(this.config.timeZone, item) ?? undefined;
    }

    start(item: T, zone?: string): number {
        return this.startIn(item, this.zoneFor(item, zone));
    }

    end(item: T, zone?: string): number {
        return this.endIn(item, this.zoneFor(item, zone));
    }

    dimensionKeys(item: T, dimension: string): string[] {
        return keysOf(read(this.config.dimensions?.[dimension], item));
    }

    recurrence(item: T, zone?: string): ItemRecurrence | undefined {
        const accessors = this.config.recurrence;
        if (!accessors) return undefined;
        const at = this.zoneFor(item, zone);
        const times = (values: readonly TimeValue[] | null | undefined): number[] => (values ?? []).map(value => readTime(value, at));
        const recurrenceId = read(accessors.recurrenceId, item);
        return {
            rrule: read(accessors.rrule, item) || undefined,
            exdates: times(read(accessors.exdates, item)),
            rdates: times(read(accessors.rdates, item)),
            seriesId: read(accessors.seriesId, item) || undefined,
            recurrenceId: recurrenceId === null || recurrenceId === undefined ? undefined : readTime(recurrenceId, at),
        };
    }

    get(item: T, field: string, zone?: string): unknown {
        switch (field) {
            case 'id': return this.id(item);
            case 'start': return this.start(item, zone);
            case 'end': return this.end(item, zone);
            case 'title': return this.title(item);
            case 'type': return this.type(item);
            default:
                if (this.config.dimensions?.[field] !== undefined) return this.dimensionKeys(item, field);
                return (item as Record<string, unknown>)[field];
        }
    }

    write(item: T, changes: SchedulerWrite<T>, zone = 'UTC'): T {
        const patch = this.toPatch(item, changes, zone);
        if (this.config.patch) return this.config.patch(item, patch);
        return this.assign(item, patch);
    }

    create(newItem: SchedulerNewItem<T>, zone = 'UTC'): T {
        const draft = this.draft(newItem, zone);
        if (this.config.create) return this.config.create(draft);
        return this.assignNew(draft);
    }

    private startIn(item: T, at: string): number {
        return readTime(read(this.config.start, item) as TimeValue, at);
    }

    private endIn(item: T, at: string): number {
        const start = this.startIn(item, at);
        const minutes = read(this.config.duration, item);
        const end = minutes === undefined ? readTime(read(this.config.end, item) ?? start, at) : start + minutes * MINUTE;
        return Math.max(start, end);
    }

    /** Floating and date-only values belong to the item's own zone when it has one. */
    private zoneFor(item: T, zone: string | undefined): string {
        return this.timeZone(item) ?? zone ?? 'UTC';
    }

    private toPatch(item: T, changes: SchedulerWrite<T>, zone: string): SchedulerPatch<T> {
        const patch: SchedulerPatch<T> = {};
        // Written in the zone the written item is read in: the zone this write gives it (null: none), else its own, so read(write(x)) is x.
        const itemZone = changes.timeZone === undefined ? this.timeZone(item) : (changes.timeZone ?? undefined);
        const readZone = itemZone ?? zone ?? 'UTC';
        const plain = (epoch: number, original: TimeValue): TimeValue => writerFor(original)(epoch, original, readZone, itemZone);
        // A date cannot hold a time of day: a timed item writes a floating date-time (a date's timed form) where it stored a date. Any other form is kept, and allDay carries the kind.
        const timed = !(changes.allDay ?? this.allDay(item));
        const shaped = (epoch: number, original: TimeValue): TimeValue => plain(epoch, timed && isDateOnly(original) ? FLOATING_SAMPLE : original);
        if (changes.id !== undefined) patch.id = changes.id;
        this.timesPatch(item, changes, patch, shaped, readZone);
        if (changes.allDay !== undefined) patch.allDay = changes.allDay;
        if (changes.timeZone !== undefined) patch.timeZone = changes.timeZone;
        this.recurrencePatch(item, changes, patch, { time: shaped, id: plain }, zone);
        if (changes.dimensions) patch.dimensions = changes.dimensions;
        if (changes.values) patch.values = changes.values;
        return patch;
    }

    /** `at` is the zone the written item is read in: a time the write leaves alone is read there too, so the duration matches what is stored. */
    private timesPatch(item: T, changes: SchedulerWrite<T>, patch: SchedulerPatch<T>, shaped: (epoch: number, original: TimeValue) => TimeValue, at: string): void {
        if (changes.start === undefined && changes.end === undefined) return;
        const startValue = read(this.config.start, item) as TimeValue;
        if (changes.start !== undefined) patch.start = shaped(changes.start, startValue);
        if (changes.end !== undefined) patch.end = shaped(changes.end, read(this.config.end, item) ?? startValue);
        // Never negative: a start moved past the end leaves a zero-length item, as reading one would.
        patch.durationMinutes = Math.max(0, (changes.end ?? this.endIn(item, at)) - (changes.start ?? this.startIn(item, at))) / MINUTE;
    }

    /** `write.time` shapes the item's own dates; `write.id` the recurrence id, which keeps the form of the series' occurrence it names. */
    private recurrencePatch(item: T, changes: SchedulerWrite<T>, patch: SchedulerPatch<T>, write: Record<'time' | 'id', (epoch: number, original: TimeValue) => TimeValue>, zone: string): void {
        const accessors = this.config.recurrence;
        const startValue = read(this.config.start, item) as TimeValue;
        const sample = (list: Accessor<T, readonly TimeValue[] | null | undefined> | undefined): TimeValue => read(list, item)?.[0] ?? startValue;
        if (changes.rrule !== undefined) patch.rrule = changes.rrule;
        if (changes.exdates) patch.exdates = changes.exdates.map(epoch => write.time(epoch, sample(accessors?.exdates)));
        if (changes.rdates) patch.rdates = changes.rdates.map(epoch => write.time(epoch, sample(accessors?.rdates)));
        if (changes.seriesId !== undefined) patch.seriesId = changes.seriesId;
        const recurrenceId = changes.recurrenceId === undefined ? this.keptRecurrenceId(item, changes, zone) : changes.recurrenceId;
        if (recurrenceId !== undefined) {
            patch.recurrenceId = recurrenceId === null ? null : write.id(recurrenceId, read(accessors?.recurrenceId, item) ?? startValue);
        }
    }

    /**
     * The recurrence id a zone change writes again. It names an occurrence of
     * another item, not this item's wall clock, so it keeps its instant; a
     * date cannot, so a zone change of an override that stores one is refused.
     */
    private keptRecurrenceId(item: T, changes: SchedulerWrite<T>, zone: string): number | undefined {
        if (changes.timeZone === undefined || (changes.timeZone ?? undefined) === this.timeZone(item)) return undefined;
        if (isDateOnly(read(this.config.recurrence?.recurrenceId, item))) {
            throw new RangeError('A date-only recurrence id names its occurrence only in the series\' zone: an override of an all-day series keeps that zone');
        }
        return this.recurrence(item, zone)?.recurrenceId;
    }

    /**
     * Dimension `name`'s keys in the shape the item stores them, over the
     * stored `original`. A listed dimension, or several keys, is written as an
     * array whatever the stored value held (`null`, one key), so no key is
     * lost; otherwise the stored shape is kept.
     */
    private storedDimension(name: string, keys: readonly string[], original: unknown): unknown {
        const asList = this.listDimensions.has(name) || keys.length > 1;
        if (!asList || Array.isArray(original)) return dimensionValue(keys, original);
        return dimensionValue(keys, typeof original === 'number' ? [original] : []);
    }

    /** Writes a patch into a copy of `item` through property accessors. */
    private assign(item: T, patch: SchedulerPatch<T>): T {
        const copy: Record<string, unknown> = { ...item, ...patch.values };
        const { config } = this;
        const recurrence = config.recurrence;
        // A milestone maps neither end nor duration: it has no length to store, as in assignNew.
        const end = config.end === undefined ? undefined : patch.end;
        const length: [string, unknown, unknown] = config.duration === undefined
            ? ['end', config.end, end]
            : ['duration', config.duration, patch.durationMinutes];
        // `undefined` = not part of the change; CLEARED = remove the value.
        const writes: [string, unknown, unknown][] = [
            ['id', config.id, patch.id],
            ['start', config.start, patch.start],
            length,
            ['allDay', config.allDay, patch.allDay],
            ['timeZone', config.timeZone, cleared(patch.timeZone)],
            ['recurrence.rrule', recurrence?.rrule, cleared(patch.rrule)],
            ['recurrence.exdates', recurrence?.exdates, patch.exdates],
            ['recurrence.rdates', recurrence?.rdates, patch.rdates],
            ['recurrence.seriesId', recurrence?.seriesId, cleared(patch.seriesId)],
            ['recurrence.recurrenceId', recurrence?.recurrenceId, cleared(patch.recurrenceId)],
        ];
        for (const [name, keys] of Object.entries(patch.dimensions ?? {})) {
            const accessor = config.dimensions?.[name];
            writes.push([`dimensions.${name}`, accessor, this.storedDimension(name, keys, read(accessor, item))]);
        }
        for (const [field, accessor, value] of writes) {
            if (value === undefined) continue;
            if (typeof accessor !== 'string') throw cannotWrite(field, 'patch', accessor);
            copy[accessor] = value === CLEARED ? undefined : value;
        }
        return copy as T;
    }

    draft(newItem: SchedulerNewItem<T>, zone = 'UTC'): SchedulerDraft<T> {
        const allDay = newItem.allDay ?? false;
        // An all-day item lasts to the next midnight in the zone, 23 or 25 hours away on a DST day.
        const defaultEnd = allDay ? startOfDayAfter(newItem.start, 1, zone) : newItem.start + DEFAULT_LENGTH;
        const endMs = Math.max(newItem.start, newItem.end ?? defaultEnd);
        const shape = this.config.timeShape ?? 'iso';
        return {
            id: newItem.id ?? newItemId(),
            start: newTime(newItem.start, shape, zone, allDay),
            end: newTime(endMs, shape, zone, allDay),
            startMs: newItem.start,
            endMs,
            durationMinutes: (endMs - newItem.start) / MINUTE,
            allDay,
            timeZone: newItem.timeZone,
            type: newItem.type,
            rrule: newItem.rrule,
            dimensions: newItem.dimensions ?? {},
            values: newItem.values ?? {},
        };
    }

    /** The default `create`: every written field must be a property. */
    private assignNew(draft: SchedulerDraft<T>): T {
        const item: Record<string, unknown> = {};
        // A value the new item has must land somewhere: an unmapped field fails, as it does in write().
        const set = (field: string, accessor: unknown, value: unknown): void => {
            if (value === undefined) return;
            if (typeof accessor !== 'string') throw cannotWrite(field, 'create', accessor);
            item[accessor] = value;
        };
        // The length is written through whichever of end and duration the adapter maps (a milestone maps neither).
        const setLength = (field: string, accessor: unknown, value: unknown): void => {
            if (accessor !== undefined) set(field, accessor, value);
        };
        for (const [name, keys] of Object.entries(draft.dimensions)) set(`dimensions.${name}`, this.config.dimensions?.[name], this.storedDimension(name, keys, ''));
        Object.assign(item, draft.values);
        set('id', this.config.id, draft.id);
        set('start', this.config.start, draft.start);
        if (this.config.duration === undefined) setLength('end', this.config.end, draft.end);
        setLength('duration', this.config.duration, draft.durationMinutes);
        if (draft.allDay) set('allDay', this.config.allDay, true);
        set('timeZone', this.config.timeZone, draft.timeZone);
        if (typeof this.config.type === 'string') set('type', this.config.type, draft.type);
        set('recurrence.rrule', this.config.recurrence?.rrule, draft.rrule);
        return item as T;
    }
}

/**
 * Describes where the scheduler finds each field in your own type `T` and
 * how it writes changes back. Property names are type-checked against `T`
 * (`start` must name a time-valued property). In dev mode a field the
 * scheduler writes but reads with a function, without `patch()`, fails here
 * with a sentence naming the field.
 *
 * @example
 * const adapter = defineSchedulerAdapter<Shift>({
 *   id: 'id', start: 'startsAt', end: 'endsAt',
 *   title: s => `${s.role} — ${s.wardId}`,
 *   dimensions: { worker: 'workerId', ward: 'wardId' },
 * });
 * adapter.write(shift, { start, end }); // a new Shift with startsAt/endsAt changed, in the same ISO form
 */
export function defineSchedulerAdapter<T>(config: SchedulerAdapterConfig<T>): SchedulerAdapter<T> {
    if (schedulerDevMode() && !config.patch) {
        const computed = writtenFields(config).find(([, accessor]) => typeof accessor === 'function');
        if (computed) throw cannotWrite(computed[0], 'patch', computed[1]);
    }
    return new ResolvedAdapter(config);
}

/**
 * The keys of `item` in `dimension`: always an array, empty when unassigned
 * (`undefined`, `null`, `''`) or when the adapter has no such dimension.
 *
 * @example dimensionKeys(lecture, 'teacher', lectureAdapter) // ['t-cohen', 't-levi']
 */
export function dimensionKeys<T>(item: T, dimension: string, adapter: SchedulerAdapter<T>): string[] {
    return adapter.dimensionKeys(item, dimension);
}

/**
 * The adapter for the default `SchedulerEvent` shape (simple mode), so a
 * plain `SchedulerEvent[]` needs no adapter. `calendarId` is the `calendar` dimension.
 *
 * @example const { occurrences } = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, week, 'Europe/Berlin');
 */
export const SCHEDULER_EVENT_ADAPTER: SchedulerAdapter<SchedulerEvent> = defineSchedulerAdapter<SchedulerEvent>({
    id: 'id',
    start: 'start',
    end: 'end',
    title: 'title',
    allDay: 'allDay',
    timeZone: 'timeZone',
    editable: 'editable',
    dimensions: { calendar: 'calendarId' },
    recurrence: { rrule: 'rrule', exdates: 'exdates', rdates: 'rdates', seriesId: 'seriesId', recurrenceId: 'recurrenceId' },
});

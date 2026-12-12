import { utcOf } from './civil';
import { formatRRule, parseRRule, WEEKDAY_CODES } from './rrule';
import type { AttendeeStatus, EventPerson, ICSImport, RRuleError, RRuleUntil, SchedulerEvent, SkippedComponent } from './types';
import { WINDOWS_TIME_ZONES } from './windows-zones';
import { addDays, assertTimeZone, daysInMonth, fromZoned, weekdayOf, zoneOffset, zonedParts } from './zoned';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The wall time `fields` names as if it were UTC, or a RangeError when it is no calendar date and time of day. */
function wallEpoch(fields: number[], value: string): number {
    const [year, month, day, hour = 0, minute = 0, second = 0] = fields;
    const valid = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month) && hour <= 23 && minute <= 59 && second <= 59;
    if (!valid) throw new RangeError(`"${value}" is not a calendar date and time of day`);
    // Not Date.UTC, which reads years 0-99 as 1900-1999.
    return fromZoned({ year, month, day, hour, minute, second }, 'UTC');
}

// ─── Date values ────────────────────────────────────────────────────────────

/**
 * An iCalendar date value. `epoch` is the instant for `utc` and `zoned`; for
 * `date` and `floating` it is the wall time read as if it were UTC.
 */
type Stamp =
    | { kind: 'date' | 'utc' | 'floating'; epoch: number }
    | { kind: 'zoned'; epoch: number; zone: string };

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/** The UTC calendar fields of an epoch, for the wall-as-UTC stamps. */
function utcFields(epoch: number): [number, number, number, number, number, number] {
    const date = new Date(epoch);
    return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()];
}

/** The wall fields a stamp shows: in its zone, or as stored. */
function wallFields(stamp: Stamp): [number, number, number, number, number, number] {
    if (stamp.kind !== 'zoned') return utcFields(stamp.epoch);
    const { year, month, day, hour, minute, second } = zonedParts(stamp.epoch, stamp.zone);
    return [year, month, day, hour, minute, second];
}

/** `+02:00` / `-0500` from minutes east of UTC. */
function offsetText(minutes: number, separator: string): string {
    const sign = minutes < 0 ? '-' : '+';
    return `${sign}${pad(Math.floor(Math.abs(minutes) / 60))}${separator}${pad(Math.abs(minutes) % 60)}`;
}

/**
 * The zone's offset at a stamp is whole minutes, so `±HH:MM` names its instant. A local mean time
 * (Amsterdam before 1937: +00:19:32) carries seconds, which an ISO offset cannot write.
 */
function hasMinuteOffset(stamp: Stamp & { kind: 'zoned' }): boolean {
    const exact = fromZoned(zonedParts(stamp.epoch, stamp.zone), 'UTC') - stamp.epoch;
    return exact === zoneOffset(stamp.epoch, stamp.zone) * 60_000;
}

/** The ISO form `SchedulerEvent` holds (see its doc for the four forms); an offset with seconds is written as UTC. */
function isoOf(stamp: Stamp): string {
    if (stamp.kind === 'zoned' && !hasMinuteOffset(stamp)) return isoOf({ kind: 'utc', epoch: stamp.epoch });
    const [year, month, day, hour, minute, second] = wallFields(stamp);
    const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
    if (stamp.kind === 'date') return date;
    const time = `${date}T${pad(hour)}:${pad(minute)}:${pad(second)}`;
    if (stamp.kind === 'utc') return `${time}Z`;
    return stamp.kind === 'zoned' ? `${time}${offsetText(zoneOffset(stamp.epoch, stamp.zone), ':')}` : time;
}

/** `YYYYMMDD` or `YYYYMMDDTHHMMSS` of a stamp's wall time. */
function basicOf(stamp: Stamp): string {
    const [year, month, day, hour, minute, second] = wallFields(stamp);
    const date = `${pad(year, 4)}${pad(month)}${pad(day)}`;
    return stamp.kind === 'date' ? date : `${date}T${pad(hour)}${pad(minute)}${pad(second)}`;
}

/**
 * Whether a zoned instant can be written as TZID wall time: a reader resolves
 * a repeated wall time to its first pass (RFC 5545 §3.3.5), so an instant in
 * the second pass of a fall-back hour cannot be.
 */
function isWallTimeExact(stamp: Stamp & { kind: 'zoned' }): boolean {
    const [year, month, day, hour, minute, second] = wallFields(stamp);
    return fromZoned({ year, month, day, hour, minute, second }, stamp.zone) === Math.floor(stamp.epoch / SECOND) * SECOND;
}

/**
 * A stamp as a property's parameters and value: `;VALUE=DATE:20261225`,
 * `;TZID=Asia/Jerusalem:20261102T090000`, `:20260310T150000Z`. A zoned instant
 * no wall time names is written in UTC, which keeps the instant.
 */
function icsDate(stamp: Stamp): string {
    if (stamp.kind === 'date') return `;VALUE=DATE:${basicOf(stamp)}`;
    if (stamp.kind === 'zoned' && isWallTimeExact(stamp)) return `;TZID=${stamp.zone}:${basicOf(stamp)}`;
    return stamp.kind === 'floating' ? `:${basicOf(stamp)}` : `:${basicOf({ kind: 'utc', epoch: stamp.epoch })}Z`;
}

/** An exact DURATION (`PT5400S`), for an end no wall time names. */
function exactDuration(milliseconds: number): string {
    return `${milliseconds < 0 ? '-' : ''}PT${Math.abs(Math.round(milliseconds / SECOND))}S`;
}

// The spellings toEpoch reads too: `t` / `z` in either case, an offset with or without its colon.
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(.+))?$/i;
const ISO_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(\D.*)?$/;
const ISO_ZONE = /^(?:Z|[+-]\d{2}:?\d{2})$/i;

/** The date and, when given, time halves of an ISO date or date-time; a RangeError for anything else. */
function isoParts(iso: string): [RegExpExecArray, RegExpExecArray | undefined] {
    const date = ISO_DATE.exec(iso);
    const time = date?.[4] === undefined ? undefined : (ISO_TIME.exec(date[4]) ?? null);
    const zoneRead = time?.[4] === undefined || ISO_ZONE.test(time[4]);
    if (!date || time === null || !zoneRead) throw new RangeError(`"${iso}" is not an ISO 8601 date or date-time`);
    return [date, time];
}

/** Whether an event is written as dates: as it says, else when its start has no time part (in any spelling isoParts reads). */
function isAllDay(event: SchedulerEvent): boolean {
    return event.allDay ?? ISO_DATE.exec(event.start)?.[4] === undefined;
}

/** Reads one of `SchedulerEvent`'s date forms; an instant is shown in `zone` when the event names one. */
function stampOfIso(iso: string, zone: string | undefined, allDay: boolean): Stamp {
    const [date, time] = isoParts(iso);
    const fields = [date[1], date[2], date[3], time?.[1], time?.[2], time?.[3]].filter(field => field !== undefined).map(Number);
    const wall = wallEpoch(fields, iso);
    if (allDay || !time) return { kind: 'date', epoch: Math.floor(wall / DAY) * DAY };
    const offset = time[4] ?? '';
    return offset ? instantStamp(wall, offset, zone) : { kind: 'floating', epoch: wall };
}

/**
 * An instant of an event that names a zone is that zone's wall time, whatever
 * form it was stored in (`Z`, the zone's offset, another zone's): a recurring
 * event keeps its wall time across DST changes in every reader only when its
 * DTSTART carries the TZID. Without a zone the instant is written in UTC.
 */
function instantStamp(wall: number, offset: string, zone: string | undefined): Stamp {
    const minutesEast = offset.length === 1 ? 0 : Number(`${offset[0]}1`) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)));
    const instant = wall - minutesEast * MINUTE;
    return zone === undefined ? { kind: 'utc', epoch: instant } : { kind: 'zoned', epoch: instant, zone };
}

// ─── Content lines ──────────────────────────────────────────────────────────

interface ContentLine {
    name: string;
    params: ReadonlyMap<string, string>;
    value: string;
}

/** Splits `text` at `separator` where it is outside double quotes. */
function splitOutsideQuotes(text: string, separator: string, limit = Infinity): string[] {
    const parts: string[] = [];
    let quoted = false;
    let from = 0;
    for (let index = 0; index < text.length && parts.length < limit - 1; index++) {
        if (text[index] === '"') quoted = !quoted;
        else if (text[index] === separator && !quoted) {
            parts.push(text.slice(from, index));
            from = index + 1;
        }
    }
    parts.push(text.slice(from));
    return parts;
}

/** `NAME;PARAM=value;PARAM="quoted:value":VALUE` → name, params, value (a quoted parameter may hold `:` `;` `,`). */
function parseContentLine(line: string): ContentLine {
    const [head, value = ''] = splitOutsideQuotes(line, ':', 2);
    const [name, ...rawParams] = splitOutsideQuotes(head, ';');
    const params = new Map<string, string>();
    for (const raw of rawParams) {
        const [key, paramValue = ''] = raw.split(/=(.*)/s);
        params.set(key.toUpperCase(), paramValue.replace(/^"(.*)"$/s, '$1'));
    }
    return { name: name.toUpperCase(), params, value };
}

/** Physical lines to logical ones: CRLF, LF or CR breaks; a line starting with a space or TAB continues the one before. */
function unfold(text: string): string[] {
    const lines: string[] = [];
    for (const line of text.split(/\r\n|\n|\r/)) {
        if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) lines[lines.length - 1] += line.slice(1);
        else if (line !== '') lines.push(line);
    }
    return lines;
}

const unescapeText = (value: string): string => value.replace(/\\([\\;,nN])/g, (...[, char]: [string, string]) => (char.toLowerCase() === 'n' ? '\n' : char));

/** A TEXT list (CATEGORIES): split at unescaped commas, then unescaped. */
function textList(value: string): string[] {
    const items = [''];
    for (let index = 0; index < value.length; index++) {
        const char = value[index];
        if (char === '\\') {
            items[items.length - 1] += value.slice(index, index + 2);
            index++;
        } else if (char === ',') items.push('');
        else items[items.length - 1] += char;
    }
    return items.map(unescapeText);
}

// ─── Import ─────────────────────────────────────────────────────────────────

/** The VALUE parameter, upper-cased: enumerated parameter values are case-insensitive (RFC 5545 §3.2). */
const valueType = (line: ContentLine): string | undefined => line.params.get('VALUE')?.toUpperCase();

/**
 * Resolves a TZID: an IANA name, or a Windows name Outlook writes; undefined
 * when neither, or when this engine lacks the zone a Windows name maps to (a
 * newer name such as Europe/Kyiv under older ICU data).
 */
function resolveZone(tzid: string): string | undefined {
    return knownZone(tzid) ?? knownZone(Object.hasOwn(WINDOWS_TIME_ZONES, tzid) ? WINDOWS_TIME_ZONES[tzid] : undefined);
}

function knownZone(zone: string | undefined): string | undefined {
    if (zone === undefined) return undefined;
    try {
        assertTimeZone(zone);
        return zone;
    } catch {
        // Unknown here: the caller reads the time as floating, with a warning.
        return undefined;
    }
}

/** Reads the properties of one VEVENT into a `SchedulerEvent`. */
class EventReader {
    private readonly props = new Map<string, ContentLine[]>();

    constructor(
        lines: readonly ContentLine[],
        private readonly warnings: string[],
    ) {
        for (const line of lines) this.props.set(line.name, [...(this.props.get(line.name) ?? []), line]);
    }

    get uid(): string | undefined {
        const value = this.first('UID')?.value;
        return value === undefined ? undefined : unescapeText(value);
    }

    private first(name: string): ContentLine | undefined {
        return this.props.get(name)?.[0];
    }

    private text(name: string): string | undefined {
        const value = this.first(name)?.value;
        return value ? unescapeText(value) : undefined;
    }

    /** One date value of a property, in the zone its TZID names (floating, with a warning, when it names none we know). */
    private stamp(line: ContentLine, value: string): Stamp {
        const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{6}Z?))?$/.exec(value);
        if (!match) throw new RangeError(`${line.name} "${value}" is not an iCalendar DATE or DATE-TIME`);
        const time = match[4] ?? '';
        const wall = wallEpoch([match[1], match[2], match[3], time.slice(0, 2), time.slice(2, 4), time.slice(4, 6)].map(Number), value);
        if (time === '' || valueType(line) === 'DATE') return { kind: 'date', epoch: Math.floor(wall / DAY) * DAY };
        if (time.endsWith('Z')) return { kind: 'utc', epoch: wall };
        const tzid = line.params.get('TZID');
        const zone = tzid === undefined ? undefined : resolveZone(tzid);
        if (tzid !== undefined && zone === undefined) this.warnOnce(`TZID "${tzid}" is not an IANA or Windows time zone; event ${this.uid} was read as floating time`);
        if (zone === undefined) return { kind: 'floating', epoch: wall };
        const [y, mo, d, h, mi, s] = utcFields(wall);
        return { kind: 'zoned', zone, epoch: fromZoned({ year: y, month: mo, day: d, hour: h, minute: mi, second: s }, zone) };
    }

    private warnOnce(message: string): void {
        if (!this.warnings.includes(message)) this.warnings.push(message);
    }

    /** Every value of every occurrence of a date-list property (EXDATE, RDATE), as ISO strings. */
    private dates(name: string): string[] | undefined {
        const dates: string[] = [];
        for (const line of this.props.get(name) ?? []) {
            if (valueType(line) === 'PERIOD') {
                this.warnOnce(`${name};VALUE=PERIOD of event ${this.uid} is not supported and was skipped`);
                continue;
            }
            dates.push(...line.value.split(',').map(value => isoOf(this.stamp(line, value))));
        }
        return dates.length > 0 ? dates : undefined;
    }

    private end(start: Stamp): Stamp {
        const dtend = this.first('DTEND');
        if (dtend) return this.stamp(dtend, dtend.value);
        const duration = this.first('DURATION')?.value;
        if (duration !== undefined) return addDuration(start, duration);
        // RFC 5545 §3.6.1: a DATE start without an end lasts one day; a DATE-TIME start, no time at all.
        return start.kind === 'date' ? { ...start, epoch: start.epoch + DAY } : start;
    }

    private rrule(): string | undefined {
        const value = this.first('RRULE')?.value;
        if (value === undefined) return undefined;
        try {
            return formatRRule(parseRRule(value));
        } catch (error) {
            // parseRRule throws only RRuleError.
            this.warnOnce(`RRULE "${value}" of event ${this.uid} was dropped: ${(error as RRuleError).message}`);
            return undefined;
        }
    }

    private person(line: ContentLine): EventPerson {
        const email = line.value.replace(/^mailto:/i, '');
        return compact({ name: line.params.get('CN'), email: email || undefined });
    }

    private attendees(): SchedulerEvent['attendees'] {
        const lines = this.props.get('ATTENDEE');
        return lines?.map(line => compact({ ...this.person(line), status: statusOf(line.params.get('PARTSTAT')) }));
    }

    private categories(): string[] | undefined {
        const lines = this.props.get('CATEGORIES');
        return lines?.flatMap(line => textList(line.value));
    }

    /** The event, or undefined (with a warning) when it lacks UID or DTSTART. */
    read(): SchedulerEvent | undefined {
        const uid = this.uid;
        const dtstart = this.first('DTSTART');
        if (uid === undefined || dtstart === undefined) {
            this.warnings.push(`A VEVENT without ${uid === undefined ? 'UID' : 'DTSTART'} was skipped`);
            return undefined;
        }
        const start = this.stamp(dtstart, dtstart.value);
        const recurrence = this.first('RECURRENCE-ID');
        const recurrenceId = recurrence && isoOf(this.stamp(recurrence, recurrence.value));
        const organizer = this.first('ORGANIZER');
        return compact<SchedulerEvent>({
            id: recurrenceId === undefined ? uid : `${uid}::${recurrenceId}`,
            title: this.text('SUMMARY') ?? '',
            start: isoOf(start),
            end: isoOf(this.end(start)),
            allDay: start.kind === 'date' || undefined,
            timeZone: start.kind === 'zoned' ? start.zone : undefined,
            rrule: this.rrule(),
            exdates: this.dates('EXDATE'),
            rdates: this.dates('RDATE'),
            seriesId: recurrenceId === undefined ? undefined : uid,
            recurrenceId,
            color: this.text('COLOR'),
            location: this.text('LOCATION'),
            description: this.text('DESCRIPTION'),
            categories: this.categories(),
            organizer: organizer && this.person(organizer),
            attendees: this.attendees(),
        });
    }
}

/** Drops the keys whose value is undefined, so an imported event holds only what the file said. */
function compact<T extends object>(value: T): T {
    for (const key of Object.keys(value) as (keyof T)[]) {
        if (value[key] === undefined) delete value[key];
    }
    return value;
}

const STATUSES: readonly AttendeeStatus[] = ['accepted', 'declined', 'tentative', 'needs-action'];

function statusOf(partstat: string | undefined): AttendeeStatus | undefined {
    const status = partstat?.toLowerCase();
    return STATUSES.find(known => known === status);
}

const DURATION = /^([+-])?P([^T]*)(?:T(.+))?$/;
const DURATION_DAYS = /^(\d+W)?(\d+D)?$/;
const DURATION_TIME = /^(\d+H)?(\d+M)?(\d+S)?$/;

/** DTSTART + DURATION: weeks and days are nominal (same wall time in the event's zone), hours to seconds exact (RFC 5545 §3.3.6). */
function addDuration(start: Stamp, duration: string): Stamp {
    const match = DURATION.exec(duration);
    const dayPart = DURATION_DAYS.exec(match?.[2] ?? '-');
    const timePart = DURATION_TIME.exec(match?.[3] ?? '');
    if (!match || !dayPart || !timePart || duration.endsWith('P')) throw new RangeError(`DURATION "${duration}" is not an iCalendar duration`);
    const units = (part: RegExpExecArray, ...indexes: number[]): number[] => indexes.map(index => Number.parseInt(part[index] ?? '0', 10));
    const [weeks, days] = units(dayPart, 1, 2);
    const [hours, minutes, seconds] = units(timePart, 1, 2, 3);
    const sign = match[1] === '-' ? -1 : 1;
    const wholeDays = sign * (weeks * 7 + days);
    const exact = sign * (hours * HOUR + minutes * MINUTE + seconds * SECOND);
    if (start.kind === 'zoned') return { ...start, epoch: addDays(start.epoch, wholeDays, start.zone) + exact };
    // An all-day event lasts whole days, so a time part rounds up to the next one.
    if (start.kind === 'date') return { ...start, epoch: start.epoch + (wholeDays + Math.sign(exact) * Math.ceil(Math.abs(exact) / DAY)) * DAY };
    return { ...start, epoch: start.epoch + wholeDays * DAY + exact };
}

/**
 * A component `parseICS` is reading: its lines, the skipped component it
 * belongs to, and (for a VEVENT) the skipped components nested in it, which
 * take the event's UID when it ends.
 */
interface Frame {
    component: string;
    lines: ContentLine[];
    skipped?: SkippedComponent;
    pending?: SkippedComponent[];
}

/** Components that are part of the calendar's structure, not skipped content. */
const STRUCTURAL = new Set(['VCALENDAR', 'VEVENT', 'VTIMEZONE', 'STANDARD', 'DAYLIGHT']);

/**
 * Imports the VEVENTs of an iCalendar file (RFC 5545): SUMMARY, DESCRIPTION,
 * LOCATION, DTSTART/DTEND/DURATION (TZID, UTC, floating or all-day), RRULE,
 * EXDATE, RDATE, RECURRENCE-ID, UID, CATEGORIES, COLOR, ORGANIZER and ATTENDEE.
 * Lines are unfolded and text unescaped; CRLF and bare LF are both accepted.
 *
 * Zones: an IANA TZID is kept, a Windows name (what Outlook writes) is mapped
 * through `WINDOWS_TIME_ZONES`, and anything else is read as floating time with
 * a warning. VTIMEZONE definitions are not read: the zone's own rules apply.
 * An override (RECURRENCE-ID) gets the id `${UID}::${recurrenceId}` and points
 * at its series through `seriesId`. Components other than VEVENT (VTODO,
 * VJOURNAL, VALARM…) are listed in `skipped`; nothing throws for them.
 *
 * @example
 * const { events } = parseICS('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Lunch\r\nDTSTART:20260601T120000Z\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR');
 * // events[0] → { id: 'a', title: 'Lunch', start: '2026-06-01T12:00:00Z', end: '2026-06-01T13:00:00Z' }
 * A malformed date or duration value skips its event with a warning; the
 * other events are still read.
 */
export function parseICS(text: string): ICSImport {
    const result: ICSImport = { events: [], skipped: [], warnings: [] };
    const stack: Frame[] = [];
    // A byte-order mark some Windows tools write is not part of the first line.
    for (const line of unfold(text.replace(/^\uFEFF/, '')).map(parseContentLine)) {
        const top = stack.at(-1);
        if (line.name === 'BEGIN') stack.push(begin(line.value.toUpperCase(), top, result));
        else if (line.name !== 'END') top?.lines.push(line);
        // An END that closes nothing open is ignored, so it cannot close an outer component early.
        else if (top?.component === line.value.toUpperCase()) {
            stack.pop();
            end(top, stack.at(-1), result);
        } else result.warnings.push(`END:${line.value} without a matching BEGIN was ignored`);
    }
    if (stack.some(frame => frame.component === 'VEVENT' && !frame.skipped)) result.warnings.push('A VEVENT without END:VEVENT was not imported');
    return result;
}

function begin(component: string, parent: Frame | undefined, result: ICSImport): Frame {
    // Inside a skipped component everything is skipped with it.
    if (STRUCTURAL.has(component) && !parent?.skipped) return { component, lines: [] };
    if (parent?.skipped) return { component, lines: [], skipped: parent.skipped };
    const skipped: SkippedComponent = { component };
    result.skipped.push(skipped);
    return { component, lines: [], skipped };
}

function end(frame: Frame, parent: Frame | undefined, result: ICSImport): void {
    if (frame.skipped) {
        const uid = frame.lines.find(line => line.name === 'UID')?.value;
        if (uid !== undefined && frame.skipped.component === frame.component) frame.skipped.uid = unescapeText(uid);
        // A VALARM has no UID of its own: it takes its event's, read when the event ends.
        else if (parent?.component === 'VEVENT') {
            parent.pending ??= [];
            parent.pending.push(frame.skipped);
        }
        return;
    }
    if (frame.component !== 'VEVENT') return;
    const reader = new EventReader(frame.lines, result.warnings);
    const uid = reader.uid;
    if (uid !== undefined) for (const skipped of frame.pending ?? []) skipped.uid = uid;
    const event = readEvent(reader, result.warnings);
    if (event) result.events.push(event);
}

/** One malformed date or duration skips its own event, with a warning, not the whole file. */
function readEvent(reader: EventReader, warnings: string[]): SchedulerEvent | undefined {
    try {
        return reader.read();
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        warnings.push(`Event ${reader.uid ?? 'without UID'} was skipped: ${error.message}`);
        return undefined;
    }
}

// ─── Export ─────────────────────────────────────────────────────────────────

const escapeText = (value: string): string =>
    value.replace(/\r\n?/g, '\n').replace(/[\\;,\n]/g, char => (char === '\n' ? String.raw`\n` : `\\${char}`));

/** A parameter value, quoted when it holds `:` `;` or `,` (a double quote cannot appear in one, so it becomes `'`). */
function paramValue(value: string): string {
    const safe = value.replaceAll('"', "'");
    return /[:;,]/.test(safe) ? `"${safe}"` : safe;
}

/**
 * Folds a content line at 75 octets (RFC 5545 §3.1): continuation lines start
 * with a space and a fold never splits a UTF-8 sequence or a surrogate pair.
 */
function fold(line: string): string {
    const encoder = new TextEncoder();
    const chunks: string[] = [];
    let chunk = '';
    let size = 0;
    for (const char of line) {
        const octets = encoder.encode(char).length;
        // The first line holds 75 octets; each continuation, 74 after its leading space.
        if (size + octets > (chunks.length === 0 ? 75 : 74)) {
            chunks.push(chunk);
            chunk = '';
            size = 0;
        }
        chunk += char;
        size += octets;
    }
    chunks.push(chunk);
    return chunks.join('\r\n ');
}

function personLine(name: string, person: EventPerson, status?: AttendeeStatus): string | undefined {
    if (!person.email) return undefined;
    const cn = person.name === undefined ? '' : `;CN=${paramValue(person.name)}`;
    const partstat = status === undefined ? '' : `;PARTSTAT=${status.toUpperCase()}`;
    return `${name}${cn}${partstat}:mailto:${person.email}`;
}

/**
 * DTEND, or an exact DURATION when the end is a zoned instant no wall time
 * names, or a UTC end of a TZID start: a UTC DTEND would not be in DTSTART's
 * zone, which RFC 5545 requires of a TZID DTSTART. The instant is kept; it
 * re-imports in DTSTART's zone.
 */
function endLine(start: Stamp, end: Stamp): string {
    const exact = end.kind === 'zoned' ? isWallTimeExact(end) : !(start.kind === 'zoned' && end.kind === 'utc');
    if (!exact) return `DURATION:${exactDuration(end.epoch - start.epoch)}`;
    return `DTEND${icsDate(end)}`;
}

/**
 * The RRULE with UNTIL in UTC when DTSTART is a UTC or TZID instant, as RFC
 * 5545 §3.3.10 requires: a DATE UNTIL becomes the last second of that day and
 * a local one its instant, in DTSTART's zone, as expansion reads them.
 */
function conformingRule(rrule: string, start: Stamp): string {
    const rule = parseRRule(rrule);
    const { until } = rule;
    if (until === undefined) return formatRRule(rule);
    if (start.kind === 'date' || start.kind === 'floating') return formatRRule({ ...rule, until: wallUntil(until, start.kind) });
    if (until.kind === 'utc') return formatRRule(rule);
    const zone = start.kind === 'zoned' ? start.zone : 'UTC';
    const last = until.kind === 'date' ? fromZoned({ year: until.year, month: until.month, day: until.day + 1 }, zone) - SECOND : fromZoned(until, zone);
    return formatRRule({ ...rule, until: { kind: 'utc', epoch: last } });
}

/**
 * The UNTIL of a DATE or floating DTSTART in that same form (RFC 5545
 * §3.3.10). Such a series expands with its wall time read as UTC, so a UTC
 * UNTIL becomes its UTC wall time, and a DATE UNTIL of a floating start its
 * last second.
 */
function wallUntil(until: RRuleUntil, start: 'date' | 'floating'): RRuleUntil {
    const [year, month, day, hour, minute, second] = until.kind === 'utc' ? utcFields(until.epoch) : wallOfUntil(until);
    if (start === 'date') return { kind: 'date', year, month, day };
    return until.kind === 'date' ? { kind: 'local', year, month, day, hour: 23, minute: 59, second: 59 } : { kind: 'local', year, month, day, hour, minute, second };
}

function wallOfUntil(until: Exclude<RRuleUntil, { kind: 'utc' }>): [number, number, number, number, number, number] {
    return until.kind === 'date' ? [until.year, until.month, until.day, 0, 0, 0] : [until.year, until.month, until.day, until.hour, until.minute, until.second];
}

/** The VEVENT lines of one event. */
function eventLines(event: SchedulerEvent, stamp: string): string[] {
    const allDay = isAllDay(event);
    const zone = allDay ? undefined : event.timeZone;
    const date = (iso: string): Stamp => stampOfIso(iso, zone, allDay);
    const text = (name: string, value: string | undefined): string | undefined => (value ? `${name}:${escapeText(value)}` : undefined);
    const lines: (string | undefined)[] = [
        'BEGIN:VEVENT',
        `UID:${escapeText(event.seriesId ?? event.id)}`,
        `DTSTAMP:${stamp}`,
        `DTSTART${icsDate(date(event.start))}`,
        endLine(date(event.start), date(event.end)),
        event.recurrenceId === undefined ? undefined : `RECURRENCE-ID${icsDate(date(event.recurrenceId))}`,
        `SUMMARY:${escapeText(event.title)}`,
        text('DESCRIPTION', event.description),
        text('LOCATION', event.location),
        event.rrule && `RRULE:${conformingRule(event.rrule, date(event.start))}`,
        ...(event.exdates ?? []).map(iso => `EXDATE${icsDate(date(iso))}`),
        ...(event.rdates ?? []).map(iso => `RDATE${icsDate(date(iso))}`),
        event.categories?.length ? `CATEGORIES:${event.categories.map(escapeText).join(',')}` : undefined,
        event.color && `COLOR:${escapeText(event.color)}`,
        event.organizer && personLine('ORGANIZER', event.organizer),
        ...(event.attendees ?? []).map(({ status, ...person }) => personLine('ATTENDEE', person, status)),
        'END:VEVENT',
    ];
    return lines.filter(line => line !== undefined);
}

// ─── VTIMEZONE from the zone's own transitions ─────────────────────────────

interface Transition {
    /** The first instant of the new offset. */
    epoch: number;
    from: number;
    to: number;
}

const WEEK = 7 * DAY;

/** The offset changes of `zone` in `[from, to)`: weekly samples, each change narrowed to the millisecond. */
function transitions(zone: string, from: number, to: number): Transition[] {
    const found: Transition[] = [];
    for (let at = from; at < to; at += WEEK) {
        const [before, after] = [zoneOffset(at, zone), zoneOffset(at + WEEK, zone)];
        if (before === after) continue;
        let [low, high] = [at, at + WEEK];
        while (high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            if (zoneOffset(middle, zone) === before) low = middle;
            else high = middle;
        }
        found.push({ epoch: high, from: before, to: after });
    }
    return found;
}

/** A transition's local start (wall time in the offset it ends) and the calendar fields of that wall time. */
interface LocalTransition extends Transition {
    local: number;
    year: number;
    month: number;
    day: number;
    weekday: number;
    /** Milliseconds after local midnight. */
    time: number;
}

function localTransition(transition: Transition): LocalTransition {
    const local = transition.epoch + transition.from * MINUTE;
    const [year, month, day] = utcFields(local);
    return { ...transition, local, year, month, day, weekday: weekdayOf(year, month, day), time: local - utcOf(year, month, day) };
}

function observance({ from, to }: Transition, local: number, rrule?: string): string[] {
    const kind = to > from ? 'DAYLIGHT' : 'STANDARD';
    const lines = [`BEGIN:${kind}`, `DTSTART:${basicOf({ kind: 'floating', epoch: local })}`];
    if (rrule) lines.push(rrule);
    lines.push(`TZOFFSETFROM:${offsetText(from, '')}`, `TZOFFSETTO:${offsetText(to, '')}`, `END:${kind}`);
    return lines;
}

/**
 * The BYDAY rule naming every transition's day, all on one weekday in one
 * month: the nth weekday, the last one, or the weekday in a 7-day window of
 * month days (`BYDAY=FR;BYMONTHDAY=23,…,29`, "the Friday before the last
 * Sunday"), the window ending on the latest day seen. A rule is inferred from
 * the sampled years, so a run of a few years can name a narrower rule than the
 * zone's; every sampled year is still right.
 */
function yearlyRule(run: readonly LocalTransition[]): string | undefined {
    const [{ month, weekday }] = run;
    const days = run.map(({ day }) => day);
    const code = WEEKDAY_CODES[weekday];
    const nth = Math.ceil(days[0] / 7);
    if (days.every(day => Math.ceil(day / 7) === nth)) return `BYDAY=${nth}${code}`;
    if (run.every(({ year, day }) => day + 7 > daysInMonth(year, month))) return `BYDAY=-1${code}`;
    // Past the nth-weekday test some day is after the 7th, so the window starts on day 2 or later.
    const first = Math.max(...days) - 6;
    if (Math.min(...days) < first) return undefined;
    return `BYDAY=${code};BYMONTHDAY=${Array.from({ length: 7 }, (...[, index]) => first + index).join(',')}`;
}

/** The shortest run a yearly rule is inferred from. */
const MIN_RULE_YEARS = 3;

/**
 * Observances for a group of transitions with one month and one offset change:
 * the longest run of consecutive years reaching `lastYear` that share a weekday,
 * a time and a yearly rule becomes one open-ended RRULE observance (the zone's
 * current rule, valid past the range); every transition before it is written
 * as it is.
 */
function groupObservances(group: readonly Transition[], lastYear: number): { first: number; lines: string[] }[] {
    const local = group.map(localTransition);
    let start = local.length;
    let rule: string | undefined;
    const continues = (index: number): boolean => {
        const [current, next] = [local[index], local[index + 1]];
        if (index === local.length - 1) return current.year === lastYear;
        return next.year === current.year + 1 && next.weekday === current.weekday && next.time === current.time;
    };
    // A window rule needs all 7 days, so a longer run can have a rule a shorter one lacks.
    for (let index = local.length - 1; index >= 0 && continues(index); index--) {
        const candidate = yearlyRule(local.slice(index));
        if (candidate) [start, rule] = [index, candidate];
    }
    const explicit = (index: number): { first: number; lines: string[] } => ({ first: local[index].epoch, lines: observance(local[index], local[index].local) });
    if (rule === undefined || local.length - start < MIN_RULE_YEARS) return local.map((...[, index]) => explicit(index));
    const head = local[start];
    const ruled = { first: head.epoch, lines: observance(head, head.local, `RRULE:FREQ=YEARLY;BYMONTH=${head.month};${rule}`) };
    return [...local.slice(0, start).map((...[, index]) => explicit(index)), ruled];
}

/** How many years after the latest event the VTIMEZONE samples the zone over. */
const ZONE_YEARS_AHEAD = 10;

/**
 * A VTIMEZONE for `zone` built from its Intl transitions, from the year before
 * `fromYear` (so every event falls after an observance starts) to
 * `ZONE_YEARS_AHEAD` years after `toYear`. A change that follows a yearly rule
 * through that last year is written as an open-ended RRULE, so recurring events
 * stay right after it. A change no one-month yearly rule names (Africa/Casablanca
 * moves with Ramadan; Africa/Cairo's autumn change, the day after October's
 * last Thursday, can fall in November) is written out to that year, and the
 * last offset holds after it.
 */
function vtimezone(zone: string, fromYear: number, toYear: number): string[] {
    const [first, last] = [fromYear - 1, toYear + ZONE_YEARS_AHEAD];
    const found = transitions(zone, utcOf(first, 1, 1), utcOf(last + 1, 1, 1));
    const groups = new Map<string, Transition[]>();
    for (const transition of found) {
        const key = `${localTransition(transition).month}/${transition.from}/${transition.to}`;
        groups.set(key, [...(groups.get(key) ?? []), transition]);
    }
    const observances = [...groups.values()].flatMap(group => groupObservances(group, last)).sort((a, b) => a.first - b.first);
    if (observances.length === 0) {
        const offset = zoneOffset(utcOf(fromYear, 1, 1), zone);
        observances.push({ first: 0, lines: observance({ epoch: 0, from: offset, to: offset }, 0) });
    }
    return ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...observances.flatMap(({ lines }) => lines), 'END:VTIMEZONE'];
}

/** The zones the events are written in, in first-use order, with the range of years their dates span. */
function zonesOf(events: readonly SchedulerEvent[]): Map<string, { from: number; to: number }> {
    const zones = new Map<string, { from: number; to: number }>();
    for (const event of events) {
        if (!event.timeZone || isAllDay(event)) continue;
        const dates = [event.start, event.end, event.recurrenceId, ...(event.exdates ?? []), ...(event.rdates ?? [])];
        const years = dates.filter(iso => iso !== undefined).map(iso => Number(iso.slice(0, 4)));
        const known = zones.get(event.timeZone);
        zones.set(event.timeZone, { from: Math.min(known?.from ?? Infinity, ...years), to: Math.max(known?.to ?? -Infinity, ...years) });
    }
    return zones;
}

/**
 * Writes events as an iCalendar file (RFC 5545) that Outlook and Google
 * accept: CRLF line ends, lines folded at 75 octets without splitting a
 * character, escaped text, and a VTIMEZONE for every zone used, built from the
 * zone's own transitions (a yearly RRULE where one BYDAY ordinal names every
 * year's change, otherwise each change written out).
 *
 * `parseICS(toICS(events)).events` deep-equals `events` for events whose
 * instants are all in the event's zone (or, with no zone, in UTC). The instant
 * is always kept: in an event that names a zone, every instant (`Z`, another
 * zone's offset) is written as TZID wall time and re-read in that zone, so a
 * recurring event keeps its wall time across DST changes in Google and
 * Outlook. A DATE or local UNTIL of a zoned or UTC start is written in UTC,
 * and UNTIL of an all-day or floating start in that start's form
 * (RFC 5545 §3.3.10). Not written: `calendarId`, `editable`, `meta`,
 * and people without an email; an override's id is rebuilt as
 * `${seriesId}::${recurrenceId}`; an instant with no `timeZone` is written in
 * UTC; fractions of a second are dropped (iCalendar times are whole seconds).
 * A zoned start in the repeated hour of a fall-back night has no TZID wall
 * time (a reader takes the first pass), so it is written in UTC: the instant is
 * kept but the `timeZone` is lost, and a recurring series re-imported from it
 * repeats in UTC, an hour off its wall time after the next DST change.
 *
 * @example
 * toICS([{ id: 'a', title: 'Lunch', start: '2026-06-01T12:00:00Z', end: '2026-06-01T13:00:00Z' }], { now: Date.UTC(2026, 5, 1) })
 * // 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n…BEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20260601T000000Z\r\n…'
 * @throws RangeError for a date string in none of `SchedulerEvent`'s forms, or a line break in a value that is
 * not text (an email, a person's name, `prodId`); TimeZoneError for an unknown zone.
 */
export function toICS(events: readonly SchedulerEvent[], options: { now?: number | Date; prodId?: string } = {}): string {
    const dtstamp = basicOf({ kind: 'utc', epoch: Number(options.now ?? Date.now()) });
    const zones = [...zonesOf(events)].flatMap(([zone, { from, to }]) => {
        assertTimeZone(zone);
        return vtimezone(zone, from, to);
    });
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        `PRODID:${options.prodId ?? '-//shadcn-angular//Scheduler//EN'}`,
        'CALSCALE:GREGORIAN',
        ...zones,
        ...events.flatMap(event => eventLines(event, `${dtstamp}Z`)),
        'END:VCALENDAR',
    ];
    // TEXT values are escaped; a line break left in any other value (an email, a name parameter, PRODID) would end
    // the content line and could start a property of the writer's choosing.
    const broken = lines.find(line => /[\r\n]/.test(line));
    if (broken !== undefined) throw new RangeError(`${broken.split(/[;:]/)[0]} holds a line break, which iCalendar cannot carry in that value`);
    return `${lines.map(fold).join('\r\n')}\r\n`;
}

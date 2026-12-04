import { formatRRule, parseRRule, WEEKDAY_CODES } from './rrule';
import { RRuleError, type AttendeeStatus, type EventPerson, type ICSImport, type SchedulerEvent, type SkippedComponent } from './types';
import { addDays, assertTimeZone, daysInMonth, fromZoned, weekdayOf, zoneOffset, zonedParts } from './zoned';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Windows time zone names, as Outlook and Exchange write them in TZID, to IANA
 * zones. From CLDR `windowsZones.xml` (territory 001, the "golden" zone of each
 * Windows name); where CLDR keeps a deprecated alias the current IANA name is
 * used (Asia/Calcutta → Asia/Kolkata).
 *
 * @example WINDOWS_TIME_ZONES['Israel Standard Time'] // 'Asia/Jerusalem'
 */
export const WINDOWS_TIME_ZONES: Readonly<Record<string, string>> = {
    'Dateline Standard Time': 'Etc/GMT+12',
    'UTC-11': 'Etc/GMT+11',
    'Hawaiian Standard Time': 'Pacific/Honolulu',
    'Alaskan Standard Time': 'America/Anchorage',
    'Pacific Standard Time': 'America/Los_Angeles',
    'US Mountain Standard Time': 'America/Phoenix',
    'Mountain Standard Time': 'America/Denver',
    'Central America Standard Time': 'America/Guatemala',
    'Central Standard Time': 'America/Chicago',
    'Central Standard Time (Mexico)': 'America/Mexico_City',
    'Canada Central Standard Time': 'America/Regina',
    'SA Pacific Standard Time': 'America/Bogota',
    'Eastern Standard Time': 'America/New_York',
    'US Eastern Standard Time': 'America/Indiana/Indianapolis',
    'Atlantic Standard Time': 'America/Halifax',
    'Newfoundland Standard Time': 'America/St_Johns',
    'E. South America Standard Time': 'America/Sao_Paulo',
    'SA Eastern Standard Time': 'America/Cayenne',
    'Argentina Standard Time': 'America/Argentina/Buenos_Aires',
    'UTC-02': 'Etc/GMT+2',
    'Azores Standard Time': 'Atlantic/Azores',
    UTC: 'Etc/UTC',
    'GMT Standard Time': 'Europe/London',
    'Greenwich Standard Time': 'Atlantic/Reykjavik',
    'W. Europe Standard Time': 'Europe/Berlin',
    'Central Europe Standard Time': 'Europe/Budapest',
    'Romance Standard Time': 'Europe/Paris',
    'Central European Standard Time': 'Europe/Warsaw',
    'W. Central Africa Standard Time': 'Africa/Lagos',
    'GTB Standard Time': 'Europe/Bucharest',
    'E. Europe Standard Time': 'Europe/Chisinau',
    'Egypt Standard Time': 'Africa/Cairo',
    'FLE Standard Time': 'Europe/Kiev',
    'Israel Standard Time': 'Asia/Jerusalem',
    'South Africa Standard Time': 'Africa/Johannesburg',
    'Turkey Standard Time': 'Europe/Istanbul',
    'Jordan Standard Time': 'Asia/Amman',
    'Arabic Standard Time': 'Asia/Baghdad',
    'Arab Standard Time': 'Asia/Riyadh',
    'Russian Standard Time': 'Europe/Moscow',
    'E. Africa Standard Time': 'Africa/Nairobi',
    'Iran Standard Time': 'Asia/Tehran',
    'Arabian Standard Time': 'Asia/Dubai',
    'Pakistan Standard Time': 'Asia/Karachi',
    'India Standard Time': 'Asia/Kolkata',
    'Nepal Standard Time': 'Asia/Kathmandu',
    'Bangladesh Standard Time': 'Asia/Dhaka',
    'SE Asia Standard Time': 'Asia/Bangkok',
    'China Standard Time': 'Asia/Shanghai',
    'Singapore Standard Time': 'Asia/Singapore',
    'Taipei Standard Time': 'Asia/Taipei',
    'Tokyo Standard Time': 'Asia/Tokyo',
    'Korea Standard Time': 'Asia/Seoul',
    'Cen. Australia Standard Time': 'Australia/Adelaide',
    'E. Australia Standard Time': 'Australia/Brisbane',
    'AUS Eastern Standard Time': 'Australia/Sydney',
    'W. Australia Standard Time': 'Australia/Perth',
    'Lord Howe Standard Time': 'Australia/Lord_Howe',
    'New Zealand Standard Time': 'Pacific/Auckland',
    'UTC+12': 'Etc/GMT-12',
};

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

/** The ISO form `SchedulerEvent` holds (see its doc for the four forms). */
function isoOf(stamp: Stamp): string {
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

/** A stamp as a property's parameters and value: `;VALUE=DATE:20261225`, `;TZID=Asia/Jerusalem:20261102T090000`, `:20260310T150000Z`. */
function icsDate(stamp: Stamp): string {
    if (stamp.kind === 'date') return `;VALUE=DATE:${basicOf(stamp)}`;
    if (stamp.kind === 'zoned') return `;TZID=${stamp.zone}:${basicOf(stamp)}`;
    return `:${basicOf(stamp)}${stamp.kind === 'utc' ? 'Z' : ''}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(.+))?$/;
const ISO_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** Reads one of `SchedulerEvent`'s date forms; an instant is shown in `zone` when the event names one. */
function stampOfIso(iso: string, zone: string | undefined, allDay: boolean): Stamp {
    const date = ISO_DATE.exec(iso);
    const time = date?.[4] === undefined ? undefined : ISO_TIME.exec(date[4]);
    if (!date || (date[4] !== undefined && !time)) throw new RangeError(`"${iso}" is not an ISO 8601 date or date-time`);
    const [year, month, day] = [1, 2, 3].map(index => Number(date[index]));
    const midnight = Date.UTC(year, month - 1, day);
    if (allDay || !time) return { kind: 'date', epoch: midnight };
    const wall = midnight + Number(time[1]) * HOUR + Number(time[2]) * MINUTE + Number(time[3] ?? 0) * SECOND;
    if (time[4] === undefined) return { kind: 'floating', epoch: wall };
    const instant = time[4] === 'Z' ? wall : Date.parse(`${iso.slice(0, 10)}T${pad(Number(time[1]))}:${time[2]}:${pad(Number(time[3] ?? 0))}${time[4]}`);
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

/** Resolves a TZID: an IANA name, or a Windows name Outlook writes; undefined when neither. */
function resolveZone(tzid: string): string | undefined {
    try {
        assertTimeZone(tzid);
        return tzid;
    } catch {
        // Not an IANA name: Outlook writes Windows names, which map; anything else is the caller's to report.
        return WINDOWS_TIME_ZONES[tzid];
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
        return this.first('UID')?.value;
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
        const [year, month, day] = [1, 2, 3].map(index => Number(match[index]));
        const time = match[4] ?? '';
        const midnight = Date.UTC(year, month - 1, day);
        if (time === '' || line.params.get('VALUE') === 'DATE') return { kind: 'date', epoch: midnight };
        const wall = midnight + Number(time.slice(0, 2)) * HOUR + Number(time.slice(2, 4)) * MINUTE + Number(time.slice(4, 6)) * SECOND;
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
            if (line.params.get('VALUE') === 'PERIOD') {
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
            color: this.first('COLOR')?.value,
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
    return { ...start, epoch: start.epoch + wholeDays * DAY + exact };
}

/** A component `parseICS` is reading: the VEVENT's lines, or a skipped component's UID. */
interface Frame {
    component: string;
    lines: ContentLine[];
    skipped?: SkippedComponent;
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
 * @throws RangeError for a malformed date or duration value.
 */
export function parseICS(text: string): ICSImport {
    const result: ICSImport = { events: [], skipped: [], warnings: [] };
    const stack: Frame[] = [];
    for (const line of unfold(text).map(parseContentLine)) {
        const top = stack.at(-1);
        if (line.name === 'BEGIN') stack.push(begin(line.value.toUpperCase(), top, result));
        else if (line.name === 'END') end(stack.pop(), stack.at(-1), result);
        else top?.lines.push(line);
    }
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

function end(frame: Frame | undefined, parent: Frame | undefined, result: ICSImport): void {
    if (!frame) return;
    if (frame.skipped) {
        const uid = frame.lines.find(line => line.name === 'UID')?.value;
        if (uid !== undefined && frame.skipped.component === frame.component) frame.skipped.uid = uid;
        // A VALARM has no UID of its own: it takes its event's, read when the event ends.
        else if (parent?.component === 'VEVENT') parent.lines.push({ name: 'X-SKIPPED', params: new Map(), value: String(result.skipped.indexOf(frame.skipped)) });
        return;
    }
    if (frame.component !== 'VEVENT') return;
    const reader = new EventReader(frame.lines, result.warnings);
    for (const line of frame.lines.filter(({ name }) => name === 'X-SKIPPED')) result.skipped[Number(line.value)].uid = reader.uid;
    const event = reader.read();
    if (event) result.events.push(event);
}

// ─── Export ─────────────────────────────────────────────────────────────────

const escapeText = (value: string): string =>
    value.replaceAll('\r\n', '\n').replace(/[\\;,\n]/g, char => (char === '\n' ? '\\n' : `\\${char}`));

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

/** The VEVENT lines of one event. */
function eventLines(event: SchedulerEvent, stamp: string): string[] {
    const allDay = event.allDay ?? !event.start.includes('T');
    const zone = allDay ? undefined : event.timeZone;
    const date = (iso: string): Stamp => stampOfIso(iso, zone, allDay);
    const text = (name: string, value: string | undefined): string | undefined => (value ? `${name}:${escapeText(value)}` : undefined);
    const lines: (string | undefined)[] = [
        'BEGIN:VEVENT',
        `UID:${event.seriesId ?? event.id}`,
        `DTSTAMP:${stamp}`,
        `DTSTART${icsDate(date(event.start))}`,
        `DTEND${icsDate(date(event.end))}`,
        event.recurrenceId === undefined ? undefined : `RECURRENCE-ID${icsDate(date(event.recurrenceId))}`,
        `SUMMARY:${escapeText(event.title)}`,
        text('DESCRIPTION', event.description),
        text('LOCATION', event.location),
        event.rrule && `RRULE:${formatRRule(parseRRule(event.rrule))}`,
        ...(event.exdates ?? []).map(iso => `EXDATE${icsDate(date(iso))}`),
        ...(event.rdates ?? []).map(iso => `RDATE${icsDate(date(iso))}`),
        event.categories && `CATEGORIES:${event.categories.map(escapeText).join(',')}`,
        event.color && `COLOR:${event.color}`,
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

/** A transition's local start (wall time in the offset it ends) and the BYDAY ordinals that name its day. */
function describeTransition({ epoch, from }: Transition): { local: number; month: number; weekday: number; ordinals: number[]; time: number } {
    const local = epoch + from * MINUTE;
    const [year, month, day] = utcFields(local);
    const ordinals = [Math.ceil(day / 7)];
    if (day + 7 > daysInMonth(year, month)) ordinals.push(-1);
    return { local, month, weekday: weekdayOf(year, month, day), ordinals, time: local - Date.UTC(year, month - 1, day) };
}

function observance({ from, to }: Transition, local: number, rrule?: string): string[] {
    const kind = to > from ? 'DAYLIGHT' : 'STANDARD';
    const lines = [`BEGIN:${kind}`, `DTSTART:${basicOf({ kind: 'floating', epoch: local })}`];
    if (rrule) lines.push(rrule);
    lines.push(`TZOFFSETFROM:${offsetText(from, '')}`, `TZOFFSETTO:${offsetText(to, '')}`, `END:${kind}`);
    return lines;
}

/**
 * Observances for a group of same-kind transitions, one per year: a single
 * yearly RRULE when one BYDAY ordinal names every year's day, else each
 * transition written as it is.
 */
function groupObservances(group: Transition[], years: number): { first: number; lines: string[] }[] {
    const described = group.map(describeTransition);
    const [head] = described;
    const regular = group.length === years && described.every(({ weekday, time }) => weekday === head.weekday && time === head.time);
    const ordinal = head.ordinals.find(candidate => described.every(({ ordinals }) => ordinals.includes(candidate)));
    if (regular && ordinal !== undefined) {
        const rrule = `RRULE:FREQ=YEARLY;BYMONTH=${head.month};BYDAY=${ordinal}${WEEKDAY_CODES[head.weekday]}`;
        return [{ first: group[0].epoch, lines: observance(group[0], head.local, rrule) }];
    }
    return group.map((transition, index) => ({ first: transition.epoch, lines: observance(transition, described[index].local) }));
}

/** How many years after the latest event the VTIMEZONE checks a yearly rule over, or writes irregular transitions for. */
const ZONE_YEARS_AHEAD = 10;

/**
 * A VTIMEZONE for `zone` built from its Intl transitions, from the year before
 * `fromYear` (so every event falls after an observance starts) to
 * `ZONE_YEARS_AHEAD` years after `toYear`.
 */
function vtimezone(zone: string, fromYear: number, toYear: number): string[] {
    const [first, last] = [fromYear - 1, toYear + ZONE_YEARS_AHEAD];
    const found = transitions(zone, Date.UTC(first, 0, 1), Date.UTC(last + 1, 0, 1));
    const groups = new Map<string, Transition[]>();
    for (const transition of found) {
        const key = `${describeTransition(transition).month}/${transition.from}/${transition.to}`;
        groups.set(key, [...(groups.get(key) ?? []), transition]);
    }
    const observances = [...groups.values()].flatMap(group => groupObservances(group, last - first + 1)).sort((a, b) => a.first - b.first);
    if (observances.length === 0) {
        const offset = zoneOffset(Date.UTC(fromYear, 0, 1), zone);
        observances.push({ first: 0, lines: observance({ epoch: 0, from: offset, to: offset }, 0) });
    }
    return ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...observances.flatMap(({ lines }) => lines), 'END:VTIMEZONE'];
}

/** The zones the events are written in, in first-use order, with the range of years their dates span. */
function zonesOf(events: readonly SchedulerEvent[]): Map<string, { from: number; to: number }> {
    const zones = new Map<string, { from: number; to: number }>();
    for (const event of events) {
        if (!event.timeZone || (event.allDay ?? !event.start.includes('T'))) continue;
        const years = [event.start, event.end, ...(event.exdates ?? []), ...(event.rdates ?? [])].map(iso => Number(iso.slice(0, 4)));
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
 * `parseICS(toICS(events)).events` deep-equals `events` for events in the
 * forms `parseICS` produces. Not written: `calendarId`, `editable`, `meta`,
 * and people without an email; an override's id is rebuilt as
 * `${seriesId}::${recurrenceId}`; an instant with no `timeZone` is written in
 * UTC.
 *
 * @example
 * toICS([{ id: 'a', title: 'Lunch', start: '2026-06-01T12:00:00Z', end: '2026-06-01T13:00:00Z' }], { now: Date.UTC(2026, 5, 1) })
 * // 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n…BEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20260601T000000Z\r\n…'
 * @throws RangeError for a date string in none of `SchedulerEvent`'s forms; TimeZoneError for an unknown zone.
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
    return `${lines.map(fold).join('\r\n')}\r\n`;
}

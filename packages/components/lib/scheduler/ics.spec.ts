import { describe, expect, it, vi } from 'vitest';
import { GOOGLE_ICS as google } from './__fixtures__/google-ics';
import { OUTLOOK_ICS as outlook } from './__fixtures__/outlook-ics';
import { parseICS, toICS } from './ics';
import { expandRecurrence } from './recurrence';
import type { SchedulerEvent } from './types';
import { WINDOWS_TIME_ZONES } from './windows-zones';
import { assertTimeZone, zoneOffset } from './zoned';

/** The fixtures are stored with LF; real exports use CRLF. */
const crlf = (text: string): string => text.replaceAll(/\r?\n/g, '\r\n');

const OUTLOOK_UID = '040000008200E00074C5B7101A82E00800000000F0A1B2C3D4E5F601000000000000000010000000A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6';
const GOOGLE_UID = '7kukuqrfedlm2f9t0vhe5k9a3o@google.com';

const OUTLOOK_EVENTS: SchedulerEvent[] = [
    {
        id: OUTLOOK_UID,
        title: 'Weekly sync',
        start: '2026-11-02T09:00:00+02:00',
        end: '2026-11-02T09:30:00+02:00',
        timeZone: 'Asia/Jerusalem',
        rrule: 'FREQ=WEEKLY;INTERVAL=1;UNTIL=20261228T070000Z;BYDAY=MO;WKST=SU',
        exdates: ['2026-11-16T09:00:00+02:00'],
        description: 'Agenda:\n1. Status\n2. Risks; blockers, if any\n',
        location: 'Room 4, Floor 2',
        organizer: { name: 'Levi, Dana', email: 'dana.levi@example.com' },
        attendees: [
            { name: 'Yossi Cohen', email: 'yossi.cohen@example.com', status: 'accepted' },
            { name: 'Maya Ben-Ami', email: 'maya@example.com', status: 'tentative' },
        ],
    },
    {
        id: `${OUTLOOK_UID}::2026-11-23T09:00:00+02:00`,
        seriesId: OUTLOOK_UID,
        recurrenceId: '2026-11-23T09:00:00+02:00',
        title: 'Weekly sync (moved)',
        start: '2026-11-23T11:00:00+02:00',
        end: '2026-11-23T11:30:00+02:00',
        timeZone: 'Asia/Jerusalem',
    },
    {
        id: '040000008200E00074C5B7101A82E0080000000011223344556677889900AABBCCDDEEFF',
        title: 'Office closed',
        start: '2026-12-25',
        end: '2026-12-26',
        allDay: true,
        categories: ['Holiday', 'Office'],
    },
    {
        id: '040000008200E00074C5B7101A82E0080000000099887766554433221100FFEEDDCCBBAA',
        title: 'Vendor call',
        start: '2026-11-05T14:00:00+01:00',
        end: '2026-11-05T15:00:00+01:00',
        timeZone: 'Europe/Berlin',
        description: 'Quarterly review with the vendor. Bring the signed order form, the delivery schedule and the open defect list. '
            + 'Dial-in details follow in a separate message.',
    },
    {
        id: '040000008200E00074C5B7101A82E00800000000AABBCCDDEEFF00112233445566778899',
        title: 'Board prep',
        start: '2026-11-10T10:00:00',
        end: '2026-11-10T11:00:00',
    },
];

const GOOGLE_EVENTS: SchedulerEvent[] = [
    {
        id: GOOGLE_UID,
        title: 'Standup',
        start: '2026-03-02T09:00:00-05:00',
        end: '2026-03-02T09:15:00-05:00',
        timeZone: 'America/New_York',
        rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        // After the 8 March switch to daylight time: -04:00.
        exdates: ['2026-03-16T09:00:00-04:00', '2026-03-17T09:00:00-04:00'],
        description: 'Join: https://meet.google.com/abc-defg-hij',
    },
    {
        id: `${GOOGLE_UID}::2026-03-04T09:00:00-05:00`,
        seriesId: GOOGLE_UID,
        recurrenceId: '2026-03-04T09:00:00-05:00',
        title: 'Standup (late start)',
        start: '2026-03-04T10:00:00-05:00',
        end: '2026-03-04T10:15:00-05:00',
        timeZone: 'America/New_York',
    },
    {
        id: '3q1hhv0kjdv1oqk6e3h2bqv5qs@google.com',
        title: 'Independence Day',
        start: '2026-07-04',
        end: '2026-07-05',
        allDay: true,
        rrule: 'FREQ=YEARLY',
    },
    {
        id: '0b6t1n4j3q2k8s7r5m9p1v0c2e@google.com',
        title: 'Interview – Ana',
        start: '2026-03-10T15:00:00Z',
        end: '2026-03-10T16:00:00Z',
        organizer: { name: 'Hiring', email: 'hiring@example.com' },
        attendees: [
            { name: 'ana@example.com', email: 'ana@example.com', status: 'needs-action' },
            { name: 'Jörg Müller', email: 'joerg@example.com', status: 'declined' },
        ],
    },
    {
        id: '5h2c8d1e0f9g7h6i5j4k3l2m1n@google.com',
        title: 'Focus time',
        start: '2026-03-11T09:00:00',
        end: '2026-03-11T09:45:00',
        rdates: ['2026-03-18T09:00:00'],
    },
];

const MINUTE = 60_000;

/** `+0530` → 330. */
const offsetMinutes = (value: string): number => Number(`${value[0]}1`) * (Number(value.slice(1, 3)) * 60 + Number(value.slice(3, 5)));

/**
 * Every onset a VTIMEZONE's observances name before `end`, with the offset it
 * starts, in order: each DTSTART (local time in TZOFFSETFROM) expanded by its
 * RRULE as a wall-clock rule.
 */
function onsets(text: string, zone: string, end: number): { epoch: number; to: number }[] {
    const vtimezone = new RegExp(`BEGIN:VTIMEZONE\\r\\nTZID:${zone}\\r\\n([\\s\\S]*?)END:VTIMEZONE`).exec(text)?.[1] ?? '';
    return [...vtimezone.matchAll(/BEGIN:(STANDARD|DAYLIGHT)\r\n([\s\S]*?)END:\1/g)].flatMap(([, , body]) => {
        const property = (name: string): string | undefined => new RegExp(`^${name}:([^\\r]+)`, 'm').exec(body)?.[1];
        const [from, to] = [offsetMinutes(property('TZOFFSETFROM') ?? ''), offsetMinutes(property('TZOFFSETTO') ?? '')];
        const [year, month, day, hour, minute] = (/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(property('DTSTART') ?? '') ?? []).slice(1).map(Number);
        const wall = Date.UTC(year, month - 1, day, hour, minute);
        const rrule = property('RRULE');
        const walls = rrule === undefined
            ? [wall]
            : expandRecurrence([{ seriesId: 'o', start: wall, end: wall, allDay: false, timeZone: 'UTC', rrule }], [], { start: wall, end }).occurrences.map(({ start }) => start);
        return walls.map(local => ({ epoch: local - from * MINUTE, to }));
    }).sort((a, b) => a.epoch - b.epoch);
}

/**
 * The instants, from the first onset to `end`, where the VTIMEZONE's offset is
 * not the zone's own: a sample at noon UTC every day, and 30 minutes either
 * side of every onset, so a change on the wrong day or at the wrong hour shows.
 */
function disagreements(text: string, zone: string, end: number): string[] {
    const list = onsets(text, zone, end);
    const offsetAt = (instant: number): number | undefined => list.filter(({ epoch }) => epoch <= instant).at(-1)?.to;
    const samples = list.flatMap(({ epoch }) => [epoch - 30 * MINUTE, epoch + 30 * MINUTE]).filter(instant => instant >= list[0].epoch);
    for (let day = Math.ceil(list[0].epoch / 86_400_000) * 86_400_000 + 720 * MINUTE; day < end; day += 86_400_000) samples.push(day);
    return samples.filter(instant => offsetAt(instant) !== zoneOffset(instant, zone)).map(instant => new Date(instant).toISOString());
}

/** A UTF-8 octet count, as RFC 5545 §3.1 measures line length. */
const octets = (line: string): number => new TextEncoder().encode(line).length;

describe('parseICS', () => {
    it('parseICS imports the committed Outlook and Google fixtures', () => {
        const fromOutlook = parseICS(crlf(outlook));
        expect(fromOutlook.events).toEqual(OUTLOOK_EVENTS);
        // Outlook's own zone names map to IANA; one it made up for the user cannot, and says so.
        expect(fromOutlook.warnings).toEqual([
            'TZID "Customized Time Zone" is not an IANA or Windows time zone; '
            + 'event 040000008200E00074C5B7101A82E00800000000AABBCCDDEEFF00112233445566778899 was read as floating time',
        ]);

        const fromGoogle = parseICS(crlf(google));
        expect(fromGoogle.events).toEqual(GOOGLE_EVENTS);
        expect(fromGoogle.warnings).toEqual([]);
    });

    it('parseICS unfolds lines, unescapes \\\\, \\; \\n, and reports VTODO/VALARM as skipped', () => {
        // LF-only input reads the same as CRLF.
        expect(parseICS(outlook)).toEqual(parseICS(crlf(outlook)));
        expect(parseICS(outlook).skipped).toEqual([
            { component: 'VALARM', uid: OUTLOOK_UID },
            { component: 'VTODO', uid: '040000008200E00074C5B7101A82E0080000000000000000000000000000000000000001' },
        ]);
        expect(parseICS(google).skipped).toEqual([{ component: 'VALARM', uid: GOOGLE_UID }]);

        const text = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:e1', 'DTSTART:20260601T080000Z',
            String.raw`SUMMARY:Copy C:\\temp\; then \Nreport\, done`,
            // A fold may split a word and a TAB may start the continuation.
            'DESCRIPTION:one fo', '\tlded line',
            'CATEGORIES:A\\,B,C', 'CATEGORIES:D',
            'END:VEVENT', 'BEGIN:VJOURNAL', 'UID:j1', 'END:VJOURNAL', 'END:VCALENDAR',
        ].join('\r\n');
        const { events, skipped } = parseICS(text);
        expect(events).toEqual([{
            id: 'e1', title: 'Copy C:\\temp; then \nreport, done', description: 'one folded line', categories: ['A,B', 'C', 'D'],
            // No DTEND or DURATION: a timed event ends when it starts (RFC 5545 §3.6.1).
            start: '2026-06-01T08:00:00Z', end: '2026-06-01T08:00:00Z',
        }]);
        expect(skipped).toEqual([{ component: 'VJOURNAL', uid: 'j1' }]);
    });

    it('parseICS ends an event at DTEND, at DTSTART plus DURATION in wall time, or one day after an all-day start', () => {
        const event = (lines: string[]): SchedulerEvent => parseICS(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:d', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\n')).events[0];
        // Day and week durations are nominal: one day across the spring-forward night is 23 hours, still 09:00 to 09:00.
        expect(event(['DTSTART;TZID=America/New_York:20260307T090000', 'DURATION:P1DT2H']).end).toBe('2026-03-08T11:00:00-04:00');
        // New York's local mean time before 1883, −4:56:02: no `±HH:MM` names the instant, so it is written in UTC.
        expect(event(['DTSTART;TZID=America/New_York:18800601T090000', 'DURATION:PT1H'])).toMatchObject({ start: '1880-06-01T13:56:02Z', end: '1880-06-01T14:56:02Z' });
        expect(event(['DTSTART;VALUE=DATE:20260227', 'DURATION:P1W']).end).toBe('2026-03-06');
        expect(event(['DTSTART;VALUE=DATE:20260228']).end).toBe('2026-03-01');
        // An all-day event lasts whole days: a time part rounds up.
        expect(event(['DTSTART;VALUE=DATE:20260228', 'DURATION:P1DT1H']).end).toBe('2026-03-02');
        expect(event(['DTSTART:20260310T150000Z', 'DURATION:PT1H30M15S']).end).toBe('2026-03-10T16:30:15Z');
    });

    it('imports what it can and reports the rest: unsupported rules and periods, events without UID or DTSTART, stray components', () => {
        const text = [
            'END:VEVENT',
            'BEGIN:VCALENDAR',
            // A stray END inside an event does not close it; an X- property is only an unknown property.
            'BEGIN:VEVENT', 'UID:hourly', 'SUMMARY:Ping', 'END:VALARM', 'X-SKIPPED:7', 'DTSTART:20260601T080000Z', 'DURATION:-PT15M', 'RRULE:FREQ=HOURLY',
            'RDATE;value=Period:20260602T080000Z/PT1H', 'ORGANIZER;CN=Front desk:', 'ATTENDEE:mailto:guest@example.com', 'END:VEVENT',
            'BEGIN:VEVENT', 'SUMMARY:No id', 'DTSTART:20260601T080000Z', 'END:VEVENT',
            'BEGIN:VEVENT', 'UID:no-start', 'END:VEVENT',
            'BEGIN:VTODO', 'BEGIN:VALARM', 'TRIGGER:-PT5M', 'END:VALARM', 'END:VTODO',
            'END:VCALENDAR',
            'BEGIN:VEVENT', 'UID:cut-off', 'DTSTART:20260601T080000Z',
        ].join('\r\n');
        expect(parseICS(text)).toEqual({
            events: [{
                id: 'hourly', title: 'Ping', start: '2026-06-01T08:00:00Z', end: '2026-06-01T07:45:00Z',
                organizer: { name: 'Front desk' }, attendees: [{ email: 'guest@example.com' }],
            }],
            // A component inside a skipped one goes with it; a skipped component without a UID has none.
            skipped: [{ component: 'VTODO' }],
            warnings: [
                'END:VEVENT without a matching BEGIN was ignored',
                'END:VALARM without a matching BEGIN was ignored',
                'RRULE "FREQ=HOURLY" of event hourly was dropped: FREQ is not supported; supported parts: FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST',
                'RDATE;VALUE=PERIOD of event hourly is not supported and was skipped',
                'A VEVENT without UID was skipped',
                'A VEVENT without DTSTART was skipped',
                'A VEVENT without END:VEVENT was not imported',
            ],
        });
        const event = (line: string): string => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', line, 'END:VEVENT', 'END:VCALENDAR'].join('\n');
        // A TZID naming an Object.prototype key is no zone either; years 0-99 stay in the first century.
        // A leading byte-order mark is no part of BEGIN:VCALENDAR.
        const odd = parseICS(`\uFEFF${event('DTSTART;TZID=constructor:00500601T080000')}`);
        expect([odd.events[0].start, odd.warnings]).toEqual(['0050-06-01T08:00:00', ['TZID "constructor" is not an IANA or Windows time zone; event x was read as floating time']]);
        // A malformed date or duration skips its own event, with a warning; the next event is still read.
        const imported = (line: string) => {
            const { events, warnings } = parseICS(`${event(line)}\n${event('DTSTART:20260601T080000Z').replace('UID:x', 'UID:ok')}`);
            return [events.map(found => found.id), warnings.map(warning => warning.startsWith('Event x was skipped: '))];
        };
        const malformed = [
            ...['2026-06-01', ';VALUE=DATE:20260230', '20260601T240000Z', '20261301T080000', '20260601T086000Z'].map(value => `DTSTART${value.startsWith(';') ? '' : ':'}${value}`),
            ...['P', 'PT', 'P1H', 'PT1D', '1D'].map(duration => `DTSTART:20260601T080000Z\nDURATION:${duration}`),
            'DTSTART:20260601T080000Z\nEXDATE:20260230T080000Z',
        ];
        for (const line of malformed) expect(imported(line), line).toEqual([['ok'], [true]]);
    });

    it('reads a Windows zone this engine lacks as floating time, with a warning', async () => {
        // Older ICU data has no Europe/Kyiv; a fresh module, so no formatter is cached yet.
        const RealFormat = Intl.DateTimeFormat;
        vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locale, options) {
            if (options?.timeZone === 'Europe/Kyiv') throw new RangeError('Invalid time zone specified: Europe/Kyiv');
            return new RealFormat(locale, options);
        } as typeof Intl.DateTimeFormat);
        vi.resetModules();
        const fresh = await import('./ics');
        const text = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:k', 'DTSTART;TZID=FLE Standard Time:20270301T090000', 'END:VEVENT', 'END:VCALENDAR'].join('\n');
        let imported: ReturnType<typeof parseICS>;
        try {
            imported = fresh.parseICS(text);
        } finally {
            vi.restoreAllMocks();
        }
        const { events, warnings } = imported;
        expect([events.map(event => [event.start, event.timeZone]), warnings]).toEqual([
            [['2027-03-01T09:00:00', undefined]],
            ['TZID "FLE Standard Time" is not an IANA or Windows time zone; event k was read as floating time'],
        ]);
    });

    it('maps the Windows time zones Outlook emits to valid IANA zones', () => {
        for (const zone of Object.values(WINDOWS_TIME_ZONES)) expect(() => assertTimeZone(zone)).not.toThrow();
        expect(Object.keys(WINDOWS_TIME_ZONES).length).toBeGreaterThan(135);
        // Current IANA names, not CLDR's deprecated aliases; retired Windows names still map.
        expect([
            'Pacific Standard Time', 'Israel Standard Time', 'India Standard Time', 'FLE Standard Time',
            'Greenland Standard Time', 'Myanmar Standard Time', 'AUS Eastern Standard Time', 'Mexico Standard Time', 'UTC',
        ].map(name => WINDOWS_TIME_ZONES[name])).toEqual([
            'America/Los_Angeles', 'Asia/Jerusalem', 'Asia/Kolkata', 'Europe/Kyiv',
            'America/Nuuk', 'Asia/Yangon', 'Australia/Sydney', 'America/Mexico_City', 'Etc/UTC',
        ]);
    });
});

describe('toICS', () => {
    const now = Date.UTC(2026, 11, 4, 12);
    const multibyte: SchedulerEvent = {
        id: String.raw`mb\;1,2@example.com`,
        title: 'סקירה רבעונית עם הספק — 🗓️ לוח זמנים, רשימת תקלות; ומסמכי הזמנה חתומים\\גרסה 2',
        start: '2026-06-01T09:00:00+03:00',
        end: '2026-06-01T10:00:00+03:00',
        timeZone: 'Asia/Jerusalem',
        rrule: 'FREQ=MONTHLY;BYDAY=1SU',
        description: 'Line one\nLine two, with a comma; and a semicolon',
        categories: ['Review, quarterly', 'Vendor'],
        // UID and COLOR are TEXT: their special characters and a line break are escaped and round-trip.
        color: 'tomato\nX-INJECTED:1',
        organizer: { name: 'Levi; Dana', email: 'dana@example.com' },
    };

    it('toICS output folds at 75 octets (multi-byte safe), uses CRLF, and parseICS(toICS(x)) deep-equals x', () => {
        // Ends in the repeated hour of the fall-back night, at 01:15 EST: no TZID wall time names that instant.
        const [fallBack] = parseICS(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:fb', 'SUMMARY:Late shift',
            'DTSTART;TZID=America/New_York:20261101T004500', 'DURATION:PT90M', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')).events;
        expect(fallBack.end).toBe('2026-11-01T01:15:00-05:00');
        // A negative duration (the parser accepts one) round-trips too.
        const reversed = { ...fallBack, id: 'fb-reversed', start: '2026-11-01T03:00:00-05:00' };
        const events = [...parseICS(outlook).events, ...parseICS(google).events, multibyte, fallBack, reversed];
        const text = toICS(events, { now });

        expect(text.endsWith('\r\n')).toBe(true);
        const lines = text.slice(0, -2).split('\r\n');
        expect(lines.every(line => !line.includes('\n') && !line.includes('\r'))).toBe(true);
        expect(lines.every(line => octets(line) <= 75)).toBe(true);
        // A fold never splits a character: no line starts or ends inside a surrogate pair.
        expect(lines.filter(line => /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(line))).toEqual([]);
        // The Hebrew title really was folded.
        expect(lines.filter(line => line.startsWith(' ')).length).toBeGreaterThan(2);
        expect(lines).toContain('DTSTAMP:20261204T120000Z');
        // TEXT escapes backslash, semicolon and comma (RFC 5545 §3.3.11); the reader would also accept them bare.
        expect(lines).toContain(String.raw`UID:mb\\\;1\,2@example.com`);

        expect(parseICS(text)).toEqual({ events, skipped: [], warnings: [] });
    });

    it('toICS writes an instant without a zone in UTC, drops people without an email, and rejects dates in no known form and line breaks outside text', () => {
        const loose: SchedulerEvent = {
            // ISO's other spellings, as toEpoch reads them: lower-case `t`, an offset without its colon.
            id: 'loose', title: 'Loose', start: '2026-06-01t09:00+02:00', end: '2026-06-01t09:30:15.250+0200',
            description: 'Mac\rline ends', categories: [],
            organizer: { name: 'Nobody' }, attendees: [{ name: 'No mail' }, { email: 'a@example.com' }],
        };
        expect(toICS([loose], { now })).not.toContain('CATEGORIES');
        expect(parseICS(toICS([loose], { now })).events).toEqual([{
            id: 'loose', title: 'Loose', start: '2026-06-01T07:00:00Z', end: '2026-06-01T07:30:15Z', description: 'Mac\nline ends',
            attendees: [{ email: 'a@example.com' }],
        }]);
        // An instant in the repeated hour is kept: written in UTC, it loses only its zone.
        const repeated: SchedulerEvent = {
            id: 'r', title: 'R', start: '2026-11-01T01:30:00-05:00', end: '2026-11-01T02:30:00-05:00', timeZone: 'America/New_York',
        };
        const [back] = parseICS(toICS([repeated], { now })).events;
        expect([back.start, Date.parse(back.end)]).toEqual(['2026-11-01T06:30:00Z', Date.parse(repeated.end)]);
        // In an event that names a zone every instant is that zone's wall time, whatever form it was stored in (Z,
        // another zone's offset), so other readers repeat it at 09:00 Berlin across DST; a DATE UNTIL becomes that
        // day's last second in UTC.
        const berlin: SchedulerEvent = {
            id: 'b', title: 'B', start: '2026-06-01T07:00:00Z', end: '2026-06-01T08:30:00Z', timeZone: 'Europe/Berlin',
            rrule: 'FREQ=DAILY;UNTIL=20260610', exdates: ['2026-06-03T07:00:00Z'], rdates: ['2026-06-12T09:00:00-04:00'],
        };
        const until = 'FREQ=DAILY;UNTIL=20260610T215959Z';
        expect(toICS([berlin], { now })).toContain('\r\nDTSTART;TZID=Europe/Berlin:20260601T090000\r\n');
        expect(parseICS(toICS([berlin], { now })).events).toEqual([{
            ...berlin, start: '2026-06-01T09:00:00+02:00', end: '2026-06-01T10:30:00+02:00', rrule: until,
            exdates: ['2026-06-03T09:00:00+02:00'], rdates: ['2026-06-12T15:00:00+02:00'],
        }]);
        // The UNTIL moved form, not meaning: the same occurrences, through 10 June in Berlin.
        const series = (rrule: string): number[] => expandRecurrence([{
            seriesId: 'b', start: Date.parse(berlin.start), end: Date.parse(berlin.end), allDay: false, timeZone: 'Europe/Berlin', rrule,
        }], [], { start: Date.parse('2026-06-01T00:00:00Z'), end: Date.parse('2026-07-01T00:00:00Z') }).occurrences.map(({ start }) => start);
        expect(series(until)).toEqual(series(berlin.rrule ?? ''));
        expect(series(until)).toHaveLength(10);
        // A local UNTIL of a UTC start is that wall time in UTC.
        const utcStart: SchedulerEvent = { id: 'u', title: 'U', start: '2026-06-01T09:00:00Z', end: '2026-06-01T10:00:00Z', rrule: 'FREQ=DAILY;UNTIL=20260605T090000' };
        expect(toICS([utcStart], { now })).toContain('\r\nRRULE:FREQ=DAILY;UNTIL=20260605T090000Z\r\n');
        // UNTIL takes DTSTART's form: a DATE for an all-day start, local time for a floating one.
        const rule = (event: Omit<SchedulerEvent, 'id' | 'title'>): string | undefined => /\r\nRRULE:(.*)\r\n/.exec(toICS([{ id: 'w', title: 'W', ...event }], { now }))?.[1];
        expect([
            rule({ start: '2027-01-01', end: '2027-01-02', allDay: true, rrule: 'FREQ=DAILY;UNTIL=20270105T000000Z' }),
            rule({ start: '2027-01-01', end: '2027-01-02', allDay: true, rrule: 'FREQ=DAILY;UNTIL=20270105T090000' }),
            rule({ start: '2027-01-01T09:00:00', end: '2027-01-01T10:00:00', rrule: 'FREQ=DAILY;UNTIL=20270105T090000Z' }),
            rule({ start: '2027-01-01T09:00:00', end: '2027-01-01T10:00:00', rrule: 'FREQ=DAILY;UNTIL=20270105' }),
            rule({ start: '2027-01-01', end: '2027-01-02', allDay: true, rrule: 'FREQ=DAILY;UNTIL=20270105' }),
        ]).toEqual(['FREQ=DAILY;UNTIL=20270105', 'FREQ=DAILY;UNTIL=20270105', 'FREQ=DAILY;UNTIL=20270105T090000', 'FREQ=DAILY;UNTIL=20270105T235959', 'FREQ=DAILY;UNTIL=20270105']);
        expect(() => toICS([{ ...loose, start: '2026-02-30' }])).toThrow(RangeError);
        // DTSTAMP defaults to now.
        expect(toICS([loose])).toMatch(/^DTSTAMP:\d{8}T\d{6}Z\r$/m);
        expect(() => toICS([{ ...loose, start: 'June 1' }])).toThrow(RangeError);
        expect(() => toICS([{ ...loose, start: '2026-06-01T9am' }])).toThrow(RangeError);
        // A value that is not TEXT cannot escape a line break, so it is refused rather than ending the line.
        expect(() => toICS([{ ...loose, attendees: [{ email: 'a@example.com\r\nX-INJECTED:1' }] }])).toThrow('ATTENDEE holds a line break');
        expect(() => toICS([loose], { prodId: '-//x//EN\nX-INJECTED:1' })).toThrow('PRODID holds a line break');
    });

    it('toICS writes one VTIMEZONE per zone, whose observances give the zone\'s own offset at every instant', () => {
        const at = (timeZone: string, start: string): SchedulerEvent => ({ id: `${timeZone}@${start}`, title: timeZone, start, end: start, timeZone });
        // Events in the 2000s put the zones' past inside the sampled years: rules that ended (New York 2002-2006),
        // a new rule in the same month (Jerusalem 2013), a new change time (St John's 2011), and years without
        // daylight time (Santiago 2015, Cairo 2011-2022).
        const text = toICS([
            at('America/New_York', '2003-06-01T09:00:00-04:00'), at('America/New_York', '2026-06-01T09:00:00-04:00'),
            at('Asia/Jerusalem', '2006-06-01T09:00:00+03:00'), at('Asia/Jerusalem', '2026-06-01T09:00:00+03:00'),
            at('America/Santiago', '2010-06-01T09:00:00-04:00'), at('America/Santiago', '2026-06-01T09:00:00-04:00'),
            at('America/St_Johns', '2005-06-01T09:00:00-02:30'), at('America/St_Johns', '2026-06-01T09:00:00-02:30'),
            at('Australia/Sydney', '2026-06-01T09:00:00+10:00'), at('Europe/London', '2026-06-01T09:00:00+01:00'),
            at('Africa/Cairo', '2005-06-01T09:00:00+03:00'), at('Africa/Cairo', '2026-06-01T09:00:00+03:00'),
            at('Africa/Casablanca', '2026-06-01T09:00:00+01:00'),
        ], { now });
        const zones = [...text.matchAll(/^BEGIN:VTIMEZONE\r\nTZID:([^\r]+)$/gm)].map(match => match[1]);
        expect(zones).toEqual([
            'America/New_York', 'Asia/Jerusalem', 'America/Santiago', 'America/St_Johns', 'Australia/Sydney', 'Europe/London', 'Africa/Cairo', 'Africa/Casablanca',
        ]);

        // A rule that holds through the last sampled year is written once and keeps going, so these zones
        // are right to 2060; changes before it are written out as they happened.
        const end = Date.UTC(2061, 0, 1);
        for (const zone of zones.slice(0, -2)) expect(disagreements(text, zone, end), zone).toEqual([]);
        expect(text).toContain('DTSTART:20061029T020000\r\nTZOFFSETFROM:-0400');
        // The three kinds of yearly rule: the nth weekday, the last one, and a weekday in a window of month days.
        expect(text).toContain('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU');
        expect(text).toContain('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU');
        expect(text).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=FR;BYMONTHDAY=23,24,25,26,27,28,29');
        // Casablanca follows Ramadan and Cairo's autumn change (the day after October's last Thursday) can fall
        // in November: no one-month yearly rule names them, so their changes are written out to ten years after
        // the last event.
        const casablanca = text.slice(text.indexOf('TZID:Africa/Casablanca'));
        expect(casablanca.slice(0, casablanca.indexOf('END:VTIMEZONE'))).not.toContain('RRULE');
        for (const zone of zones.slice(-2)) expect(disagreements(text, zone, Date.UTC(2037, 0, 1)), zone).toEqual([]);

        // A zone without transitions still gets one STANDARD observance; UTC and floating events need none.
        const tokyo = toICS([{ id: 't', title: 'T', start: '2026-06-01T09:00:00+09:00', end: '2026-06-01T10:00:00+09:00', timeZone: 'Asia/Tokyo' }], { now });
        expect(tokyo).toContain(['BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'END:STANDARD'].join('\r\n'));
        expect(toICS([GOOGLE_EVENTS[3], GOOGLE_EVENTS[4]], { now })).not.toContain('VTIMEZONE');
    });
});

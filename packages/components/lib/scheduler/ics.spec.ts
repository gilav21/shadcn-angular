import { describe, expect, it } from 'vitest';
import google from './__fixtures__/google.ics?raw';
import outlook from './__fixtures__/outlook.ics?raw';
import { parseICS, toICS, WINDOWS_TIME_ZONES } from './ics';
import type { SchedulerEvent } from './types';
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
        expect(event(['DTSTART;VALUE=DATE:20260227', 'DURATION:P1W']).end).toBe('2026-03-06');
        expect(event(['DTSTART;VALUE=DATE:20260228']).end).toBe('2026-03-01');
        expect(event(['DTSTART:20260310T150000Z', 'DURATION:PT1H30M15S']).end).toBe('2026-03-10T16:30:15Z');
    });

    it('imports what it can and reports the rest: unsupported rules and periods, events without UID or DTSTART, stray components', () => {
        const text = [
            'END:VEVENT',
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT', 'UID:hourly', 'SUMMARY:Ping', 'DTSTART:20260601T080000Z', 'DURATION:-PT15M', 'RRULE:FREQ=HOURLY',
            'RDATE;VALUE=PERIOD:20260602T080000Z/PT1H', 'ORGANIZER;CN=Front desk:', 'ATTENDEE:mailto:guest@example.com', 'END:VEVENT',
            'BEGIN:VEVENT', 'SUMMARY:No id', 'DTSTART:20260601T080000Z', 'END:VEVENT',
            'BEGIN:VEVENT', 'UID:no-start', 'END:VEVENT',
            'BEGIN:VTODO', 'BEGIN:VALARM', 'TRIGGER:-PT5M', 'END:VALARM', 'END:VTODO',
            'END:VCALENDAR',
        ].join('\r\n');
        expect(parseICS(text)).toEqual({
            events: [{
                id: 'hourly', title: 'Ping', start: '2026-06-01T08:00:00Z', end: '2026-06-01T07:45:00Z',
                organizer: { name: 'Front desk' }, attendees: [{ email: 'guest@example.com' }],
            }],
            // A component inside a skipped one goes with it; a skipped component without a UID has none.
            skipped: [{ component: 'VTODO' }],
            warnings: [
                'RRULE "FREQ=HOURLY" of event hourly was dropped: FREQ is not supported; supported parts: FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST',
                'RDATE;VALUE=PERIOD of event hourly is not supported and was skipped',
                'A VEVENT without UID was skipped',
                'A VEVENT without DTSTART was skipped',
            ],
        });
        const event = (line: string): string => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', line, 'END:VEVENT', 'END:VCALENDAR'].join('\n');
        expect(() => parseICS(event('DTSTART:2026-06-01'))).toThrow(RangeError);
        for (const duration of ['P', 'PT', 'P1H', 'PT1D', '1D']) {
            expect(() => parseICS(event(`DTSTART:20260601T080000Z\nDURATION:${duration}`)), duration).toThrow(RangeError);
        }
    });

    it('maps the Windows time zones Outlook emits to valid IANA zones', () => {
        for (const zone of Object.values(WINDOWS_TIME_ZONES)) expect(() => assertTimeZone(zone)).not.toThrow();
        expect(WINDOWS_TIME_ZONES['Pacific Standard Time']).toBe('America/Los_Angeles');
    });
});

describe('toICS', () => {
    const now = Date.UTC(2026, 11, 4, 12);
    const multibyte: SchedulerEvent = {
        id: 'mb@example.com',
        title: 'סקירה רבעונית עם הספק — 🗓️ לוח זמנים, רשימת תקלות; ומסמכי הזמנה חתומים\\גרסה 2',
        start: '2026-06-01T09:00:00+03:00',
        end: '2026-06-01T10:00:00+03:00',
        timeZone: 'Asia/Jerusalem',
        rrule: 'FREQ=MONTHLY;BYDAY=1SU',
        description: 'Line one\nLine two, with a comma; and a semicolon',
        categories: ['Review, quarterly', 'Vendor'],
        color: 'tomato',
        organizer: { name: 'Levi; Dana', email: 'dana@example.com' },
    };

    it('toICS output folds at 75 octets (multi-byte safe), uses CRLF, and parseICS(toICS(x)) deep-equals x', () => {
        const events = [...parseICS(outlook).events, ...parseICS(google).events, multibyte];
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

        expect(parseICS(text)).toEqual({ events, skipped: [], warnings: [] });
    });

    it('toICS writes an instant without a zone in UTC, drops people without an email, and rejects dates in no known form', () => {
        const loose: SchedulerEvent = {
            id: 'loose', title: 'Loose', start: '2026-06-01T09:00+02:00', end: '2026-06-01T09:30:15.250+02:00',
            organizer: { name: 'Nobody' }, attendees: [{ name: 'No mail' }, { email: 'a@example.com' }],
        };
        expect(parseICS(toICS([loose], { now })).events).toEqual([{
            id: 'loose', title: 'Loose', start: '2026-06-01T07:00:00Z', end: '2026-06-01T07:30:15Z', attendees: [{ email: 'a@example.com' }],
        }]);
        // DTSTAMP defaults to now.
        expect(toICS([loose])).toMatch(/^DTSTAMP:\d{8}T\d{6}Z\r$/m);
        expect(() => toICS([{ ...loose, start: 'June 1' }])).toThrow(RangeError);
        expect(() => toICS([{ ...loose, start: '2026-06-01T9am' }])).toThrow(RangeError);
    });

    it('toICS writes one VTIMEZONE per zone, whose observances agree with the zone', () => {
        const text = toICS([...parseICS(google).events, multibyte], { now });
        const zones = [...text.matchAll(/^BEGIN:VTIMEZONE\r\nTZID:([^\r]+)$/gm)].map(match => match[1]);
        expect(zones).toEqual(['America/New_York', 'Asia/Jerusalem']);
        // New York: daylight from the second Sunday in March, standard from the first Sunday in November,
        // from the year before the earliest event so that every event falls after an observance starts.
        expect(text).toContain([
            'BEGIN:DAYLIGHT', 'DTSTART:20250309T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'END:DAYLIGHT',
        ].join('\r\n'));
        expect(text).toContain([
            'BEGIN:STANDARD', 'DTSTART:20251102T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD',
        ].join('\r\n'));
        // Jerusalem starts daylight time on the Friday before the last Sunday of March: no yearly
        // BYDAY rule says that, so its 2026 transitions are written as they are.
        expect(text).toContain([
            'BEGIN:DAYLIGHT', 'DTSTART:20260327T020000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0300', 'END:DAYLIGHT',
        ].join('\r\n'));
        expect(zoneOffset(Date.parse('2026-03-27T00:30:00Z'), 'Asia/Jerusalem')).toBe(180);

        // A zone without transitions still gets one STANDARD observance; UTC and floating events need none.
        const tokyo = toICS([{ id: 't', title: 'T', start: '2026-06-01T09:00:00+09:00', end: '2026-06-01T10:00:00+09:00', timeZone: 'Asia/Tokyo' }], { now });
        expect(tokyo).toContain(['BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'END:STANDARD'].join('\r\n'));
        expect(toICS([GOOGLE_EVENTS[3], GOOGLE_EVENTS[4]], { now })).not.toContain('VTIMEZONE');
    });
});

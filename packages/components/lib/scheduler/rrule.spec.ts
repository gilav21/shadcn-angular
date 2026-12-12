import { describe, expect, it } from 'vitest';
import { formatRRule, parseRRule } from './rrule';
import { RRuleError, type RRule, type RRuleErrorReason } from './types';

describe('parseRRule / formatRRule', () => {
    it('round-trip; parsing reads every supported part', () => {
        // Canonical form: parts in RFC order, as `formatRRule` writes them.
        const canonical = [
            'FREQ=DAILY',
            'FREQ=DAILY;INTERVAL=2;COUNT=10',
            'FREQ=WEEKLY;UNTIL=20270630T235959Z;BYDAY=MO,WE;WKST=SU',
            // A year below 100 stays that year: Date.UTC would read 0050 as 1950.
            'FREQ=DAILY;UNTIL=00500105T000000Z',
            'FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630;BYDAY=TU,SU',
            'FREQ=MONTHLY;UNTIL=20270630T090000;BYDAY=2TU',
            'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
            'FREQ=MONTHLY;BYMONTHDAY=-1,1,15',
            'FREQ=YEARLY;BYDAY=20MO',
            'FREQ=YEARLY;INTERVAL=4;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8;BYMONTH=11',
        ];
        for (const text of canonical) {
            const rule = parseRRule(text);
            expect(formatRRule(rule)).toBe(text);
            expect(parseRRule(formatRRule(rule))).toEqual(rule);
        }

        const full: RRule = {
            freq: 'MONTHLY',
            interval: 2,
            until: { kind: 'utc', epoch: Date.parse('2027-06-30T23:59:59Z') },
            byDay: [{ weekday: 2, ordinal: 2 }, { weekday: 5, ordinal: -1 }, { weekday: 1 }],
            byMonthDay: [-1, 15],
            byMonth: [1, 6],
            bySetPos: [-1, 2],
            wkst: 0,
        };
        expect(parseRRule('FREQ=MONTHLY;INTERVAL=2;UNTIL=20270630T235959Z;BYDAY=+2TU,-1FR,MO;BYMONTHDAY=-1,15;BYMONTH=1,6;BYSETPOS=-1,2;WKST=SU'))
            .toEqual(full);
        expect(parseRRule('FREQ=DAILY;UNTIL=20270630').until).toEqual({ kind: 'date', year: 2027, month: 6, day: 30 });
        expect(parseRRule('FREQ=DAILY;UNTIL=20270630T083000').until)
            .toEqual({ kind: 'local', year: 2027, month: 6, day: 30, hour: 8, minute: 30, second: 0 });

        // Lenient on input (prefix, case, part order, spaces around parts), canonical on output.
        expect(formatRRule(parseRRule('RRULE:byday=mo,we;freq=weekly'))).toBe('FREQ=WEEKLY;BYDAY=MO,WE');
        expect(formatRRule(parseRRule(' FREQ=DAILY; COUNT=3 ;'))).toBe('FREQ=DAILY;COUNT=3');
    });

    it('malformed and unsupported parts raise RRuleError with the part name', () => {
        const cases: [string, string, RRuleErrorReason][] = [
            ['', 'FREQ', 'missing'],
            ['INTERVAL=2', 'FREQ', 'missing'],
            ['FREQ=HOURLY', 'FREQ', 'unsupported'],
            ['FREQ=FORTNIGHTLY', 'FREQ', 'invalid'],
            ['FREQ=DAILY;FREQ=WEEKLY', 'FREQ', 'invalid'],
            ['FREQ=DAILY;BYHOUR=9', 'BYHOUR', 'unsupported'],
            ['FREQ=YEARLY;BYWEEKNO=20', 'BYWEEKNO', 'unsupported'],
            ['FREQ=YEARLY;BYYEARDAY=100', 'BYYEARDAY', 'unsupported'],
            ['FREQ=DAILY;X-NAME=1', 'X-NAME', 'unsupported'],
            ['FREQ=DAILY;INTERVAL=0', 'INTERVAL', 'invalid'],
            ['FREQ=DAILY;INTERVAL=1.5', 'INTERVAL', 'invalid'],
            ['FREQ=DAILY;COUNT', 'COUNT', 'invalid'],
            ['FREQ=DAILY;COUNT=5=6', 'COUNT', 'invalid'],
            ['FREQ=DAILY;COUNT=-1', 'COUNT', 'invalid'],
            ['FREQ=DAILY;COUNT=5;UNTIL=20270101', 'UNTIL', 'invalid'],
            ['FREQ=DAILY;UNTIL=2027-01-01', 'UNTIL', 'invalid'],
            ['FREQ=DAILY;UNTIL=20270231', 'UNTIL', 'invalid'],
            ['FREQ=DAILY;UNTIL=20270101T250000Z', 'UNTIL', 'invalid'],
            ['FREQ=WEEKLY;BYDAY=2TU', 'BYDAY', 'invalid'],
            ['FREQ=MONTHLY;BYDAY=0TU', 'BYDAY', 'invalid'],
            ['FREQ=MONTHLY;BYDAY=TUE', 'BYDAY', 'invalid'],
            ['FREQ=YEARLY;BYDAY=54MO', 'BYDAY', 'invalid'],
            ['FREQ=MONTHLY;BYMONTHDAY=32', 'BYMONTHDAY', 'invalid'],
            ['FREQ=MONTHLY;BYMONTHDAY=0', 'BYMONTHDAY', 'invalid'],
            ['FREQ=MONTHLY;BYMONTHDAY=last', 'BYMONTHDAY', 'invalid'],
            ['FREQ=WEEKLY;BYMONTHDAY=1', 'BYMONTHDAY', 'invalid'],
            ['FREQ=YEARLY;BYMONTH=13', 'BYMONTH', 'invalid'],
            ['FREQ=YEARLY;BYMONTH=-1', 'BYMONTH', 'invalid'],
            ['FREQ=MONTHLY;BYSETPOS=1', 'BYSETPOS', 'invalid'],
            ['FREQ=MONTHLY;BYDAY=MO;BYSETPOS=0', 'BYSETPOS', 'invalid'],
            ['FREQ=MONTHLY;BYDAY=MO;BYSETPOS=367', 'BYSETPOS', 'invalid'],
            ['FREQ=DAILY;WKST=XX', 'WKST', 'invalid'],
        ];
        for (const [text, part, reason] of cases) {
            let error: unknown;
            try {
                parseRRule(text);
            } catch (thrown) {
                error = thrown;
            }
            expect(error, text).toBeInstanceOf(RRuleError);
            expect(error, text).toMatchObject({ part, reason });
        }
        // The messages say what to do.
        expect(() => parseRRule('FREQ=DAILY;BYHOUR=9'))
            .toThrow('BYHOUR is not supported; supported parts: FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST');
        expect(() => parseRRule('FREQ=DAILY;INTERVAL=0')).toThrow('INTERVAL: "0" is not a positive integer');
    });
});

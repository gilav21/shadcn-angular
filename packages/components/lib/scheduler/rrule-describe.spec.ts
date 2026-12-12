import { describe, expect, it } from 'vitest';
import { describeRRule, RECURRENCE_TEXT_LOCALES, type RecurrenceTextLocale } from './rrule-describe';
import { expandRecurrence, splitSeries } from './recurrence';
import { parseRRule } from './rrule';
import type { RecurrenceSource } from './types';
import { zonedParts } from './zoned';

/** A daily one-hour New York series starting at `start`. */
const daily = (start: string): RecurrenceSource => ({
    seriesId: 'a', start: Date.parse(start), end: Date.parse(start) + 3_600_000, allDay: false, timeZone: 'America/New_York', rrule: 'FREQ=DAILY',
});

const WEEKDAYS_EN = 'Monday, Tuesday, Wednesday, Thursday and Friday';
const WEEKDAYS_HE = 'שני, שלישי, רביעי, חמישי ושישי';

/** One rule per shape the describer treats differently, with its English and Hebrew sentence. */
const RULES: [rule: string, en: string, he: string][] = [
    ['FREQ=DAILY', 'Every day', 'כל יום'],
    ['FREQ=DAILY;INTERVAL=2', 'Every 2 days', 'כל יומיים'],
    ['FREQ=DAILY;INTERVAL=3;COUNT=1', 'Every 3 days, once', 'כל 3 ימים, פעם אחת'],
    ['FREQ=WEEKLY', 'Every week', 'כל שבוע'],
    ['FREQ=YEARLY', 'Every year', 'כל שנה'],

    // Monday to Friday, every week, and nothing narrowing it, is "every weekday" (lists are sets).
    ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday', 'כל יום משני עד שישי'],
    ['FREQ=WEEKLY;BYDAY=WE,MO,MO,TU,TH,FR', 'Every weekday', 'כל יום משני עד שישי'],
    // Any other five days, such as the Israeli Sunday-Thursday week, are named.
    ['FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', 'Every week on Sunday, Monday, Tuesday, Wednesday and Thursday', 'כל שבוע בימים ראשון, שני, שלישי, רביעי וחמישי'],
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR', `Every 2 weeks on ${WEEKDAYS_EN}`, `כל שבועיים בימים ${WEEKDAYS_HE}`],
    ['FREQ=WEEKLY;BYMONTH=1;BYDAY=MO,TU,WE,TH,FR', `Every week on ${WEEKDAYS_EN} in January`, `כל שבוע בימים ${WEEKDAYS_HE} בינואר`],
    [
        'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;BYMONTHDAY=1',
        `Every day on ${WEEKDAYS_EN}, when they fall on day 1 of every month`,
        `כל יום בימים ${WEEKDAYS_HE}, כשהם חלים ביום 1 בכל חודש`,
    ],

    // In a day or a week a weekday happens once; in a month or a year a plain weekday is every such weekday.
    ['FREQ=WEEKLY;BYDAY=TH', 'Every week on Thursday', 'כל שבוע ביום חמישי'],
    ['FREQ=WEEKLY;INTERVAL=3;BYDAY=FR,SU,TU', 'Every 3 weeks on Sunday, Tuesday and Friday, weeks starting on Monday', 'כל 3 שבועות בימים ראשון, שלישי ושישי, כשהשבוע מתחיל ביום שני'],
    ['FREQ=MONTHLY;BYDAY=MO', 'Every month on every Monday', 'כל חודש בכל יום שני'],
    // Without a series a DATE-TIME UNTIL is said with its time: its UTC date and local date can differ.
    ['FREQ=YEARLY;UNTIL=20291231T230000Z;BYDAY=TH;BYMONTH=11', 'Every year on every Thursday in November, until December 31, 2029 at 23:00 UTC',
        'כל שנה בכל יום חמישי בנובמבר, עד 31 בדצמבר 2029 בשעה 23:00 UTC'],
    ['FREQ=DAILY;UNTIL=20270110T083015', 'Every day, until January 10, 2027 at 08:30:15', 'כל יום, עד 10 בינואר 2027 בשעה 08:30:15'],
    ['FREQ=MONTHLY;BYDAY=1FR,MO', 'Every month on every Monday and the first Friday', 'כל חודש בכל יום שני וביום שישי הראשון'],
    ['FREQ=MONTHLY;BYDAY=MO,1MO', 'Every month on the first Monday and every Monday', 'כל חודש ביום שני הראשון ובכל יום שני'],
    ['FREQ=MONTHLY;BYDAY=2TU','Every month on the second Tuesday', 'כל חודש ביום שלישי השני'],
    ['FREQ=MONTHLY;INTERVAL=2;BYDAY=-1SU,1SU;COUNT=2', 'Every 2 months on the first Sunday and the last Sunday, twice',
        'כל חודשיים ביום ראשון הראשון וביום ראשון האחרון, פעמיים'],
    ['FREQ=MONTHLY;BYDAY=-2MO', 'Every month on the second-to-last Monday', 'כל חודש ביום שני שלפני האחרון'],
    ['FREQ=YEARLY;BYDAY=20MO', 'Every year on the 20th Monday', 'כל שנה ביום שני ה-20'],
    ['FREQ=YEARLY;BYDAY=-23TU,21MO', 'Every year on the 21st Monday and the 23rd-to-last Tuesday', 'כל שנה ביום שני ה-21 וביום שלישי ה-23 מהסוף'],
    ['FREQ=YEARLY;BYDAY=11MO,-6FR,24SU,22TU', 'Every year on the 24th Sunday, the 11th Monday, the 22nd Tuesday and the 6th-to-last Friday',
        'כל שנה ביום ראשון ה-24, ביום שני ה-11, ביום שלישי ה-22 וביום שישי ה-6 מהסוף'],

    // Month days; a weekday with month days is a filter on them.
    ['FREQ=MONTHLY;BYMONTHDAY=-1', 'Every month on the last day', 'כל חודש ביום האחרון'],
    ['FREQ=MONTHLY;BYMONTHDAY=15,1,15;COUNT=6', 'Every month on days 1 and 15, 6 times', 'כל חודש בימים 1 ו-15, 6 פעמים'],
    ['FREQ=MONTHLY;BYMONTHDAY=-1,1', 'Every month on day 1 and the last day', 'כל חודש ביום 1 וביום האחרון'],
    ['FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', 'Every month on Friday, when it falls on day 13', 'כל חודש ביום שישי, כשהוא חל ביום 13'],
    // With weekdays the month days only filter them; a yearly ordinal stays yearly.
    ['FREQ=YEARLY;BYDAY=1MO;BYMONTHDAY=7,1,2,3,4,5,6', 'Every year on the first Monday, when it falls on days 1, 2, 3, 4, 5, 6 or 7',
        'כל שנה ביום שני הראשון, כשהוא חל בימים 1, 2, 3, 4, 5, 6 או 7'],
    // The month days a weekday may fall on are alternatives.
    ['FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13,-1', 'Every month on Friday, when it falls on day 13 or the last day', 'כל חודש ביום שישי, כשהוא חל ביום 13 או ביום האחרון'],
    ['FREQ=YEARLY;BYDAY=FR;BYMONTHDAY=13', 'Every year on every Friday, when it falls on day 13 of every month', 'כל שנה בכל יום שישי, כשהוא חל ביום 13 בכל חודש'],
    ['FREQ=YEARLY;BYDAY=FR;BYMONTH=3;BYMONTHDAY=13', 'Every year on Friday, when it falls on day 13 in March', 'כל שנה ביום שישי, כשהוא חל ביום 13 במרץ'],
    // One plain weekday among ordinals matches in every month, so the month days still say which month.
    ['FREQ=YEARLY;BYDAY=FR,1MO;BYMONTHDAY=13', 'Every year on the first Monday and every Friday, when they fall on day 13 of every month',
        'כל שנה ביום שני הראשון ובכל יום שישי, כשהם חלים ביום 13 בכל חודש'],
    ['FREQ=YEARLY;BYMONTHDAY=1', 'Every year on day 1 of every month', 'כל שנה ביום 1 בכל חודש'],
    ['FREQ=DAILY;BYMONTHDAY=1,15', 'Every day on days 1 and 15 of every month', 'כל יום בימים 1 ו-15 בכל חודש'],

    // "on March 14" is a yearly date of one month and one day counted from the start.
    ['FREQ=YEARLY;INTERVAL=4;BYMONTHDAY=14;BYMONTH=3', 'Every 4 years on March 14', 'כל 4 שנים ב-14 במרץ'],
    ['FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1', 'Every year on the last day in February', 'כל שנה ביום האחרון בפברואר'],
    ['FREQ=MONTHLY;BYMONTH=3;BYMONTHDAY=15', 'Every month on day 15 in March', 'כל חודש ביום 15 במרץ'],
    ['FREQ=YEARLY;BYMONTH=7,6', 'Every year in June and July', 'כל שנה ביוני וביולי'],

    // BYSETPOS over plain weekdays of one month or one year is said inside the day phrase.
    ['FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'Every month on the last weekday', 'כל חודש ביום האחרון מבין הימים שני עד שישי'],
    ['FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3', 'Every month on the third Tuesday, Wednesday or Thursday, 3 times',
        'כל חודש ביום השלישי מבין הימים שלישי, רביעי וחמישי, 3 פעמים'],
    ['FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-3', 'Every month on the third-to-last Monday', 'כל חודש ביום שני ה-3 מהסוף'],
    ['FREQ=YEARLY;BYDAY=MO;BYMONTH=6;BYSETPOS=-1', 'Every year on the last Monday in June', 'כל שנה ביום שני האחרון ביוני'],
    // Any other set (several months of a year, a day, a week, ordinals, month days) keeps its phrase and says which is taken.
    [
        'FREQ=YEARLY;BYDAY=MO,TU,WE,TH,FR;BYMONTH=3,6,9,12;BYSETPOS=-1',
        `Every year on every ${WEEKDAYS_EN} in March, June, September and December, the last of these each year`,
        `כל שנה בכל יום ${WEEKDAYS_HE} במרץ, ביוני, בספטמבר ובדצמבר, האחרון מביניהם בכל שנה`,
    ],
    ['FREQ=DAILY;BYDAY=MO;BYSETPOS=1', 'Every day on Monday, the first of these each day', 'כל יום ביום שני, הראשון מביניהם בכל יום'],
    ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', `Every week on ${WEEKDAYS_EN}, the last of these each week`, `כל שבוע בימים ${WEEKDAYS_HE}, האחרון מביניהם בכל שבוע`],
    ['FREQ=MONTHLY;BYMONTHDAY=3,1,2;BYSETPOS=-1', 'Every month on days 1, 2 and 3, the last of these each month', 'כל חודש בימים 1, 2 ו-3, האחרון מביניהם בכל חודש'],
    ['FREQ=MONTHLY;BYMONTHDAY=1,2,3;BYSETPOS=-2', 'Every month on days 1, 2 and 3, the second-to-last of these each month',
        'כל חודש בימים 1, 2 ו-3, זה שלפני האחרון מביניהם בכל חודש'],
    ['FREQ=MONTHLY;BYMONTH=6,1;BYSETPOS=1', 'Every month in January and June, the first of these each month', 'כל חודש בינואר וביוני, הראשון מביניהם בכל חודש'],
    ['FREQ=MONTHLY;BYDAY=2MO;BYSETPOS=1', 'Every month on the second Monday, the first of these each month', 'כל חודש ביום שני השני, הראשון מביניהם בכל חודש'],
    [
        'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYMONTHDAY=13;BYSETPOS=1',
        `Every month on ${WEEKDAYS_EN}, when they fall on day 13, the first of these each month`,
        `כל חודש בימים ${WEEKDAYS_HE}, כשהם חלים ביום 13, הראשון מביניהם בכל חודש`,
    ],
    ['FREQ=YEARLY;BYMONTH=1,6;BYSETPOS=-1,1', 'Every year in January and June, the first and last of these each year', 'כל שנה בינואר וביוני, הראשון והאחרון מביניהם בכל שנה'],

    // The week start (WKST, else Monday) is said where weeks starting on Sunday or Monday would group the days differently.
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU', 'Every 2 weeks on Sunday and Tuesday, weeks starting on Monday', 'כל שבועיים בימים ראשון ושלישי, כשהשבוע מתחיל ביום שני'],
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SA;WKST=SA', 'Every 2 weeks on Friday and Saturday, weeks starting on Saturday',
        'כל שבועיים בימים שישי ושבת, כשהשבוע מתחיל ביום שבת'],
    ['FREQ=WEEKLY;INTERVAL=2;WKST=SU', 'Every 2 weeks', 'כל שבועיים'],
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU','Every 2 weeks on Monday and Wednesday', 'כל שבועיים בימים שני ורביעי'],
    ['FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO', 'Every 2 weeks on Sunday and Tuesday, weeks starting on Monday, 4 times',
        'כל שבועיים בימים ראשון ושלישי, כשהשבוע מתחיל ביום שני, 4 פעמים'],
    ['FREQ=WEEKLY;BYDAY=MO,SU;BYSETPOS=1;WKST=MO', 'Every week on Sunday and Monday, the first of these each week, weeks starting on Monday',
        'כל שבוע בימים ראשון ושני, הראשון מביניהם בכל שבוע, כשהשבוע מתחיל ביום שני'],
    ['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=SU', 'Every 2 weeks on Monday', 'כל שבועיים ביום שני'],
    ['FREQ=WEEKLY;BYDAY=TU;WKST=SU', 'Every week on Tuesday', 'כל שבוע ביום שלישי'],

    ['FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630;BYDAY=MO,WE', 'Every 2 weeks on Monday and Wednesday, until June 30, 2027',
        'כל שבועיים בימים שני ורביעי, עד 30 ביוני 2027'],
];

describe('describeRRule', () => {
    it('describeRRule en/he for a representative rule set', () => {
        for (const [rule, en, he] of RULES) {
            expect(describeRRule(rule, 'en'), rule).toBe(en);
            expect(describeRRule(parseRRule(rule), 'he'), rule).toBe(he);
        }
        // Region tags reach their language; an unknown language falls back to English.
        expect(describeRRule('FREQ=DAILY', 'he-IL')).toBe('כל יום');
        expect(describeRRule('FREQ=DAILY', 'iw')).toBe('כל יום');
        expect(describeRRule('FREQ=DAILY', 'he_IL')).toBe('כל יום');
        expect(describeRRule('FREQ=DAILY', 'sw')).toBe('Every day');
        expect(describeRRule('FREQ=DAILY')).toBe('Every day');
    });

    it('with the series, UNTIL reads as the last date the series can occur on', () => {
        const NY = 'America/New_York';
        const split = (start: string, at: string): string => splitSeries(daily(start), Date.parse(at), 'b').original.rrule ?? '';
        const cases: [start: string, rrule: string, sentence: string][] = [
            // Split by splitSeries (UNTIL one second before the split): UTC date on and after the local date.
            ['2027-06-01T09:00:00-04:00', split('2027-06-01T09:00:00-04:00', '2027-06-30T09:00:00-04:00'), 'Every day, until June 29, 2027'],
            ['2027-06-01T21:00:00-04:00', split('2027-06-01T21:00:00-04:00', '2027-06-30T21:00:00-04:00'), 'Every day, until June 29, 2027'],
            // UNTIL exactly an occurrence, and a local UNTIL before the occurrence time.
            ['2027-01-04T09:00:00-05:00', 'FREQ=DAILY;UNTIL=20270110T140000Z', 'Every day, until January 10, 2027'],
            ['2027-01-04T09:00:00-05:00', 'FREQ=DAILY;UNTIL=20270110T080000', 'Every day, until January 9, 2027'],
            // DST: on 14 March 02:30 falls in the gap and occurs at 03:30, after a 03:00 UNTIL; on 7 November
            // 01:30 occurs in its first (daylight) pass, before the second 01:00 (06:00Z).
            ['2027-03-01T02:30:00-05:00', 'FREQ=DAILY;UNTIL=20270314T030000', 'Every day, until March 13, 2027'],
            ['2027-11-01T01:30:00-04:00', 'FREQ=DAILY;UNTIL=20271107T060000Z', 'Every day, until November 7, 2027'],
            // A rule that skips days: the bound, not the last occurrence (Monday 11 January, Friday 26 March).
            ['2027-01-04T09:00:00-05:00', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270113T230000Z', 'Every week on Monday, until January 13, 2027'],
            ['2027-01-29T09:00:00-05:00', 'FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20270415T120000Z', 'Every month on the last Friday, until April 14, 2027'],
            ['2027-01-04T09:00:00-05:00', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270113', 'Every week on Monday, until January 13, 2027'],
            // An UNTIL before DTSTART leaves DTSTART, which always occurs, whether a DATE-TIME or a DATE.
            ['2027-03-01T09:00:00-05:00', 'FREQ=DAILY;UNTIL=20270101T000000Z', 'Every day, until March 1, 2027'],
            ['2027-01-04T09:00:00-05:00', 'FREQ=MONTHLY;UNTIL=20261201', 'Every month on day 4, until January 4, 2027'],
        ];
        const dateOf = (epoch: number): number => {
            const { year, month, day } = zonedParts(epoch, NY);
            return Date.UTC(year, month - 1, day);
        };
        for (const [start, rrule, sentence] of cases) {
            expect(describeRRule(rrule, 'en', { start, timeZone: NY }), rrule).toBe(sentence);
            // Every occurrence is on or before the date named, and a daily rule occurs on it.
            const named = Date.parse(`${/until (.+)$/.exec(sentence)?.[1]} UTC`);
            const { occurrences } = expandRecurrence([{ ...daily(start), rrule }], [], { start: Date.parse(start), end: Date.parse('2028-01-01T00:00:00Z') });
            const last = dateOf(occurrences.at(-1)?.start ?? 0);
            expect(rrule.startsWith('FREQ=DAILY') ? last === named : last <= named, rrule).toBe(true);
        }
        expect(describeRRule(cases[1][1], 'he', { start: cases[1][0], timeZone: NY })).toBe('כל יום, עד 29 ביוני 2027');
    });

    it('with the series, names the day or weekday a rule takes from DTSTART', () => {
        // Tuesday 15 June 2027, 09:00 in New York.
        const series = { start: '2027-06-15T09:00:00-04:00', timeZone: 'America/New_York' };
        const cases: [rule: string, en: string][] = [
            ['FREQ=WEEKLY;INTERVAL=2', 'Every 2 weeks on Tuesday'],
            ['FREQ=MONTHLY;BYMONTH=6,1', 'Every month on day 15 in January and June'],
            ['FREQ=YEARLY', 'Every year on June 15'],
            ['FREQ=YEARLY;BYMONTH=7,6', 'Every year on day 15 in June and July'],
            // A rule that names its days keeps them.
            ['FREQ=MONTHLY;BYDAY=-1FR', 'Every month on the last Friday'],
        ];
        for (const [rule, en] of cases) expect(describeRRule(rule, 'en', series), rule).toBe(en);
        // DTSTART on Sunday 3 January 2027 off a Monday/Wednesday pattern: weeks starting on Monday put it in the
        // week of 28 December, so 4 and 6 January are skipped; weeks starting on Sunday make them its own week.
        const sunday = { start: '2027-01-03T09:00:00-05:00', timeZone: 'America/New_York' };
        const firstWeek = (wkst: string): number => expandRecurrence([{ ...daily(sunday.start), rrule: `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE${wkst}` }], [],
            { start: Date.parse('2027-01-04T00:00:00Z'), end: Date.parse('2027-01-08T00:00:00Z') }).occurrences.length;
        expect([firstWeek(''), firstWeek(';WKST=SU')]).toEqual([0, 2]);
        expect(describeRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', 'en', sunday)).toBe('Every 2 weeks on Monday and Wednesday, weeks starting on Monday');
        expect(describeRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU', 'en', sunday)).toBe('Every 2 weeks on Monday and Wednesday, weeks starting on Sunday');
        expect(describeRRule('FREQ=YEARLY', 'he', series)).toBe('כל שנה ב-15 ביוני');
        // An all-day series keeps its UTC day, which is 14 June in New York.
        const allDay = { start: '2027-06-15T00:00:00Z', timeZone: 'America/New_York', allDay: true };
        expect(describeRRule('FREQ=MONTHLY', 'en', allDay)).toBe('Every month on day 15');
        expect(describeRRule('FREQ=MONTHLY;UNTIL=20270915', 'en', allDay)).toBe('Every month on day 15, until September 15, 2027');
    });

    it('takes a custom locale dictionary, overriding only what it needs', () => {
        const shouting: RecurrenceTextLocale = { ...RECURRENCE_TEXT_LOCALES['en'], every: (...args) => RECURRENCE_TEXT_LOCALES['en'].every(...args).toUpperCase() };
        expect(describeRRule('FREQ=WEEKLY;BYDAY=MO', shouting)).toBe('EVERY WEEK on Monday');
    });
});

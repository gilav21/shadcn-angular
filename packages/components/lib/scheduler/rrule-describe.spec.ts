import { describe, expect, it } from 'vitest';
import { describeRRule, RECURRENCE_TEXT_LOCALES, type RecurrenceTextLocale } from './rrule-describe';
import { parseRRule } from './rrule';

/** One rule per shape the describer treats differently, with its English and Hebrew sentence. */
const RULES: [rule: string, en: string, he: string][] = [
    ['FREQ=DAILY', 'Every day', 'כל יום'],
    ['FREQ=DAILY;INTERVAL=2', 'Every 2 days', 'כל יומיים'],
    ['FREQ=DAILY;INTERVAL=3;COUNT=1', 'Every 3 days, once', 'כל 3 ימים, פעם אחת'],
    ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday', 'כל יום משני עד שישי'],
    ['FREQ=WEEKLY', 'Every week', 'כל שבוע'],
    ['FREQ=WEEKLY;BYDAY=TH', 'Every week on Thursday', 'כל שבוע ביום חמישי'],
    [
        'FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630;BYDAY=MO,WE',
        'Every 2 weeks on Monday and Wednesday, until June 30, 2027',
        'כל שבועיים בימים שני ורביעי, עד 30 ביוני 2027',
    ],
    ['FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,TU,FR', 'Every 3 weeks on Sunday, Tuesday and Friday', 'כל 3 שבועות בימים ראשון, שלישי ושישי'],
    ['FREQ=MONTHLY;BYDAY=2TU', 'Every month on the second Tuesday', 'כל חודש ביום שלישי השני'],
    ['FREQ=MONTHLY;INTERVAL=2;BYDAY=1SU,-1SU;COUNT=2', 'Every 2 months on the first Sunday and the last Sunday, twice',
        'כל חודשיים ביום ראשון הראשון וביום ראשון האחרון, פעמיים'],
    ['FREQ=MONTHLY;BYDAY=-2MO', 'Every month on the second-to-last Monday', 'כל חודש ביום שני הלפני אחרון'],
    ['FREQ=MONTHLY;BYMONTHDAY=-1', 'Every month on the last day', 'כל חודש ביום האחרון'],
    ['FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=6', 'Every month on days 1 and 15, 6 times', 'כל חודש בימים 1 ו-15, 6 פעמים'],
    ['FREQ=MONTHLY;BYMONTHDAY=1,-1', 'Every month on day 1 and the last day', 'כל חודש ביום 1 וביום האחרון'],
    ['FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'Every month on the last weekday', 'כל חודש ביום החול האחרון'],
    ['FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3', 'Every month on the third Tuesday, Wednesday or Thursday, 3 times',
        'כל חודש ביום השלישי מבין שלישי, רביעי או חמישי, 3 פעמים'],
    ['FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', 'Every month on Friday, when it falls on day 13', 'כל חודש ביום שישי, כשהוא חל ביום 13'],
    // BYSETPOS over one weekday reads as an ordinal of that weekday.
    ['FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-3', 'Every month on the third-to-last Monday', 'כל חודש ביום שני ה-3 מהסוף'],
    // BYSETPOS over any other set keeps the whole set and says which of it is taken.
    ['FREQ=MONTHLY;BYMONTHDAY=1,2,3;BYSETPOS=-1', 'Every month on days 1, 2 and 3, the last of these', 'כל חודש בימים 1, 2 ו-3, האחרון מביניהם'],
    ['FREQ=MONTHLY;BYDAY=2MO;BYSETPOS=1', 'Every month on the second Monday, the first of these', 'כל חודש ביום שני השני, הראשון מביניהם'],
    [
        'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYMONTHDAY=13;BYSETPOS=1',
        'Every month on Monday, Tuesday, Wednesday, Thursday and Friday, when it falls on day 13, the first of these',
        'כל חודש בימים שני, שלישי, רביעי, חמישי ושישי, כשהוא חל ביום 13, הראשון מביניהם',
    ],
    ['FREQ=YEARLY;BYMONTH=1,6;BYSETPOS=1', 'Every year in January and June, the first of these', 'כל שנה בינואר וביוני, הראשון מביניהם'],
    // Monday-to-Friday narrowed by a month day is not "every weekday".
    [
        'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;BYMONTHDAY=1',
        'Every day on Monday, Tuesday, Wednesday, Thursday and Friday, when it falls on day 1 of every month',
        'כל יום בימים שני, שלישי, רביעי, חמישי ושישי, כשהוא חל ביום 1 בכל חודש',
    ],
    // A month day without BYMONTH in a yearly or daily rule is that day of every month.
    ['FREQ=YEARLY;BYMONTHDAY=1', 'Every year on day 1 of every month', 'כל שנה ביום 1 בכל חודש'],
    ['FREQ=DAILY;BYMONTHDAY=1,15', 'Every day on days 1 and 15 of every month', 'כל יום בימים 1 ו-15 בכל חודש'],
    // "on March 15" is a yearly date; a monthly rule limited to March says so plainly.
    ['FREQ=MONTHLY;BYMONTH=3;BYMONTHDAY=15', 'Every month on day 15 in March', 'כל חודש ביום 15 במרץ'],
    ['FREQ=YEARLY', 'Every year', 'כל שנה'],
    ['FREQ=YEARLY;INTERVAL=4;BYMONTHDAY=14;BYMONTH=3', 'Every 4 years on March 14', 'כל 4 שנים ב-14 במרץ'],
    ['FREQ=YEARLY;BYMONTH=6,7', 'Every year in June and July', 'כל שנה ביוני וביולי'],
    ['FREQ=YEARLY;BYDAY=20MO', 'Every year on the 20th Monday', 'כל שנה ביום שני ה-20'],
    ['FREQ=YEARLY;BYDAY=11MO,-6FR,24SU,22TU', 'Every year on the 11th Monday, the 6th-to-last Friday, the 24th Sunday and the 22nd Tuesday',
        'כל שנה ביום שני ה-11, ביום שישי ה-6 מהסוף, ביום ראשון ה-24 וביום שלישי ה-22'],
    ['FREQ=MONTHLY;BYDAY=1FR,MO', 'Every month on the first Friday and Monday', 'כל חודש ביום שישי הראשון וביום שני'],
    ['FREQ=YEARLY;UNTIL=20300101T000000Z;BYDAY=TH;BYMONTH=11', 'Every year on Thursday in November, until January 1, 2030',
        'כל שנה ביום חמישי בנובמבר, עד 1 בינואר 2030'],
];

describe('describeRRule', () => {
    it('describeRRule en/he for a representative rule set', () => {
        for (const [rule, en, he] of RULES) {
            expect(describeRRule(rule, 'en'), rule).toBe(en);
            expect(describeRRule(parseRRule(rule), 'he'), rule).toBe(he);
        }
        // Region tags reach their language; an unknown language falls back to English.
        expect(describeRRule('FREQ=DAILY', 'he-IL')).toBe('כל יום');
        expect(describeRRule('FREQ=DAILY', 'en-GB')).toBe('Every day');
        expect(describeRRule('FREQ=DAILY', 'sw')).toBe('Every day');
        expect(describeRRule('FREQ=DAILY')).toBe('Every day');
    });

    it('takes a custom locale dictionary, overriding only what it needs', () => {
        const shouting: RecurrenceTextLocale = { ...RECURRENCE_TEXT_LOCALES['en'], every: (...args) => RECURRENCE_TEXT_LOCALES['en'].every(...args).toUpperCase() };
        expect(describeRRule('FREQ=WEEKLY;BYDAY=MO', shouting)).toBe('EVERY WEEK on Monday');
    });
});

import { utcOf } from './civil';
import { withStartDefaults } from './recurrence';
import { parseRRule } from './rrule';
import type { ByDay, Frequency, InstantInput, RRule, RRuleUntil, Weekday } from './types';
import { fromZoned, toEpoch, weekdayOf, zonedParts } from './zoned';

/** A calendar date, for the UNTIL phrase. */
export interface TextDate {
    year: number;
    /** 1-12. */
    month: number;
    day: number;
}

/** A time of day, for an UNTIL that no series resolved to a date. */
export interface TextTime {
    hour: number;
    minute: number;
    second: number;
    /** UNTIL in UTC (`…Z`) rather than the series' local time. */
    utc: boolean;
}

/** Where a rule's series starts: what resolves a DATE-TIME UNTIL to the last date it can occur on. */
export interface DescribedSeries {
    /** DTSTART. */
    start: InstantInput;
    /** The zone the rule's wall time is kept in (ignored when `allDay`). */
    timeZone: string;
    /** An all-day series: its days are UTC days, as `expandRecurrence` keeps them (`start` is that day's UTC midnight). */
    allDay?: boolean;
}

const seriesZone = (series: DescribedSeries): string => (series.allDay ? 'UTC' : series.timeZone);

/** "08:00", "12:59:59" (seconds only when there are some). */
function clock({ hour, minute, second }: TextTime): string {
    const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    return second === 0 ? hhmm : `${hhmm}:${String(second).padStart(2, '0')}`;
}

/**
 * The phrases `describeRRule` assembles a sentence from. Each is a function,
 * not a template, so a language can inflect (Hebrew duals, ordinal agreement,
 * attached conjunctions). Spread an existing locale to override a few phrases.
 */
export interface RecurrenceTextLocale {
    /** "Every 2 weeks". */
    every(freq: Frequency, interval: number): string;
    /** The whole base phrase for a Monday-to-Friday daily/weekly rule: "Every weekday". */
    everyWeekday: string;
    /** Weekdays as a filter, one of each per period or per matching date: "on Monday and Wednesday". */
    onWeekdays(days: Weekday[]): string;
    /**
     * BYDAY in a month or year: an entry with an ordinal is that one weekday,
     * one without is every such weekday ("on every Monday and the first Friday").
     */
    onNthWeekdays(days: ByDay[]): string;
    /** "on days 1 and 15", "on the last day" (negative = from the month's end). */
    onMonthDays(days: number[]): string;
    /** BYSETPOS over plain weekdays in one month or year: "on the last weekday", "on the third Tuesday, Wednesday or Thursday". */
    onSetPositions(positions: number[], days: Weekday[]): string;
    /** BYSETPOS over any other set, after the set's own phrase; the set is one period: "the last of these each month". */
    ofThese(positions: number[], freq: Frequency): string;
    /** Month days in a daily or yearly rule without BYMONTH: "of every month". */
    everyMonth: string;
    /** BYDAY and BYMONTHDAY together; `dayCount` is how many weekdays `dayPhrase` names: "on Friday, when it falls on day 13". */
    fallsOn(dayPhrase: string, dayCount: number, monthDays: number[]): string;
    /** One month and one day of a yearly rule: "on March 14". */
    yearlyOn(month: number, day: number): string;
    /** "in June and July". */
    inMonths(months: number[]): string;
    /** The week start, said where it decides the dates (see `describeRRule`): "weeks starting on Monday". */
    weekStartsOn(day: Weekday): string;
    /** "6 times". */
    times(count: number): string;
    /**
     * "until June 30, 2027": the last date the series can occur on. With `time`,
     * the UNTIL instant itself, for a DATE-TIME UNTIL no series resolved to a
     * date: "until June 30, 2027 at 12:59:59 UTC".
     */
    until(date: TextDate, time?: TextTime): string;
}

const MONDAY_TO_FRIDAY: readonly Weekday[] = [1, 2, 3, 4, 5];

/** Exactly Monday to Friday (the list is already a set). */
const isMondayToFriday = (days: readonly Weekday[]): boolean =>
    days.length === MONDAY_TO_FRIDAY.length && MONDAY_TO_FRIDAY.every(day => days.includes(day));

/** "a, b and c" with the language's last-item conjunction. */
function joinList(items: string[], last: (item: string) => string): string {
    if (items.length < 2) return items.join('');
    return `${items.slice(0, -1).join(', ')}${last(String(items.at(-1)))}`;
}

const isPlain = (days: ByDay[]): boolean => days.every(({ ordinal }) => ordinal === undefined);
const weekdaysOf = (days: ByDay[]): Weekday[] => days.map(({ weekday }) => weekday);

const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_UNITS: Record<Frequency, string> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
const EN_ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];

const enAnd = (items: string[]): string => joinList(items, item => ` and ${item}`);
const enOr = (items: string[]): string => joinList(items, item => ` or ${item}`);

/** 1 → first … 5 → fifth, 20 → 20th; -1 → last, -2 → second-to-last. */
function enOrdinal(n: number): string {
    if (n === -1) return 'last';
    if (n < 0) return `${enOrdinal(-n)}-to-last`;
    if (n <= EN_ORDINALS.length) return EN_ORDINALS[n - 1];
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen || n % 10 > 3 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10];
    return `${n}${suffix}`;
}

const enNthDay = ({ weekday, ordinal }: ByDay): string =>
    (ordinal === undefined ? `every ${EN_DAYS[weekday]}` : `the ${enOrdinal(ordinal)} ${EN_DAYS[weekday]}`);

/** Month days joined by "and" (the days a rule takes) or "or" (the days a weekday may fall on). */
const enMonthDays = (days: number[], join = enAnd): string => (days.length > 1 && days.every(day => day > 0)
    ? `days ${join(days.map(String))}`
    : join(days.map(day => (day > 0 ? `day ${day}` : `the ${enOrdinal(day)} day`))));

const EN: RecurrenceTextLocale = {
    every: (freq, interval) => (interval === 1 ? `Every ${EN_UNITS[freq]}` : `Every ${interval} ${EN_UNITS[freq]}s`),
    everyWeekday: 'Every weekday',
    onWeekdays: days => `on ${enAnd(days.map(day => EN_DAYS[day]))}`,
    onNthWeekdays: days => (isPlain(days)
        ? `on every ${enAnd(weekdaysOf(days).map(day => EN_DAYS[day]))}`
        : `on ${enAnd(days.map(enNthDay))}`),
    onMonthDays: days => `on ${enMonthDays(days)}`,
    onSetPositions: (positions, days) => {
        const which = enAnd(positions.map(enOrdinal));
        return isMondayToFriday(days) ? `on the ${which} weekday` : `on the ${which} ${enOr(days.map(day => EN_DAYS[day]))}`;
    },
    ofThese: (positions, freq) => `the ${enAnd(positions.map(enOrdinal))} of these each ${EN_UNITS[freq]}`,
    everyMonth: 'of every month',
    fallsOn: (dayPhrase, dayCount, monthDays) => `${dayPhrase}, ${dayCount > 1 ? 'when they fall' : 'when it falls'} on ${enMonthDays(monthDays, enOr)}`,
    yearlyOn: (month, day) => `on ${EN_MONTHS[month - 1]} ${day}`,
    inMonths: months => `in ${enAnd(months.map(month => EN_MONTHS[month - 1]))}`,
    weekStartsOn: day => `weeks starting on ${EN_DAYS[day]}`,
    times: count => ({ 1: 'once', 2: 'twice' })[count] ?? `${count} times`,
    until: ({ year, month, day }, time) => {
        const date = `until ${EN_MONTHS[month - 1]} ${day}, ${year}`;
        if (!time) return date;
        return time.utc ? `${date} at ${clock(time)} UTC` : `${date} at ${clock(time)}`;
    },
};

const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
/** Singular, dual and plural: Hebrew has a dual for these units (יומיים, שבועיים, חודשיים, שנתיים). */
const HE_UNITS: Record<Frequency, [string, string, string]> = {
    DAILY: ['יום', 'יומיים', 'ימים'],
    WEEKLY: ['שבוע', 'שבועיים', 'שבועות'],
    MONTHLY: ['חודש', 'חודשיים', 'חודשים'],
    YEARLY: ['שנה', 'שנתיים', 'שנים'],
};
/** Masculine ordinals, agreeing with יום. */
const HE_ORDINALS = ['הראשון', 'השני', 'השלישי', 'הרביעי', 'החמישי'];

/** "ו" attaches to the word; before a numeral it takes a hyphen ("1 ו-15"). */
const heAnd = (items: string[]): string => joinList(items, item => (/^\d/.test(item) ? ` ו-${item}` : ` ו${item}`));

function heOrdinal(n: number): string {
    if (n === -1) return 'האחרון';
    if (n === -2) return 'שלפני האחרון';
    if (n < 0) return `ה-${-n} מהסוף`;
    return HE_ORDINALS[n - 1] ?? `ה-${n}`;
}

const heOr = (items: string[]): string => joinList(items, item => ` או ${item}`);

/** Month days joined by "ו" (the days a rule takes) or "או" (the days a weekday may fall on). */
const heMonthDays = (days: number[], join = heAnd): string => (days.length > 1 && days.every(day => day > 0)
    ? `בימים ${join(days.map(String))}`
    : join(days.map(day => (day > 0 ? `ביום ${day}` : `ביום ${heOrdinal(day)}`))));

const heNthDay = ({ weekday, ordinal }: ByDay): string =>
    (ordinal === undefined ? `בכל יום ${HE_DAYS[weekday]}` : `ביום ${HE_DAYS[weekday]} ${heOrdinal(ordinal)}`);

const HE: RecurrenceTextLocale = {
    every: (freq, interval) => {
        const [one, two, many] = HE_UNITS[freq];
        if (interval === 1) return `כל ${one}`;
        return interval === 2 ? `כל ${two}` : `כל ${interval} ${many}`;
    },
    everyWeekday: 'כל יום משני עד שישי',
    onWeekdays: days => (days.length === 1 ? `ביום ${HE_DAYS[days[0]]}` : `בימים ${heAnd(days.map(day => HE_DAYS[day]))}`),
    onNthWeekdays: days => (isPlain(days)
        ? `בכל יום ${heAnd(weekdaysOf(days).map(day => HE_DAYS[day]))}`
        : heAnd(days.map(heNthDay))),
    onMonthDays: heMonthDays,
    onSetPositions: (positions, days) => {
        // "יום חול" includes Sunday in Israeli usage, so Monday-Friday is named, as in everyWeekday.
        // "מבין" takes the whole set ("מבין הימים שני ושלישי"); "הימים" also keeps "ביום השני" from reading as Monday.
        const among = isMondayToFriday(days) ? 'שני עד שישי' : heAnd(days.map(day => HE_DAYS[day]));
        return `ביום ${heAnd(positions.map(heOrdinal))} מבין הימים ${among}`;
    },
    // A pronoun heads the relative clause "שלפני האחרון", which has no noun of its own here.
    ofThese: (positions, freq) => `${heAnd(positions.map(n => (n === -2 ? 'זה שלפני האחרון' : heOrdinal(n))))} מביניהם בכל ${HE_UNITS[freq][0]}`,
    everyMonth: 'בכל חודש',
    fallsOn: (dayPhrase, dayCount, monthDays) => `${dayPhrase}, ${dayCount > 1 ? 'כשהם חלים' : 'כשהוא חל'} ${heMonthDays(monthDays, heOr)}`,
    yearlyOn: (month, day) => `ב-${day} ב${HE_MONTHS[month - 1]}`,
    inMonths: months => heAnd(months.map(month => `ב${HE_MONTHS[month - 1]}`)),
    weekStartsOn: day => `כשהשבוע מתחיל ביום ${HE_DAYS[day]}`,
    times: count => ({ 1: 'פעם אחת', 2: 'פעמיים' })[count] ?? `${count} פעמים`,
    until: ({ year, month, day }, time) => {
        const date = `עד ${day} ב${HE_MONTHS[month - 1]} ${year}`;
        if (!time) return date;
        return time.utc ? `${date} בשעה ${clock(time)} UTC` : `${date} בשעה ${clock(time)}`;
    },
};

/** Built-in dictionaries, keyed by language (`iw` is Hebrew's legacy code, still sent by some systems). */
export const RECURRENCE_TEXT_LOCALES: Readonly<Record<string, RecurrenceTextLocale>> = { en: EN, he: HE, iw: HE };

function localeFor(locale: string | RecurrenceTextLocale): RecurrenceTextLocale {
    if (typeof locale !== 'string') return locale;
    return RECURRENCE_TEXT_LOCALES[locale.split(/[-_]/)[0].toLowerCase()] ?? EN;
}

const dateOf = ({ year, month, day }: TextDate): TextDate => ({ year, month, day });

/**
 * The UNTIL phrase: the last date the series can occur on, an inclusive bound
 * (the last occurrence's own date only when the rule occurs daily). A DATE is
 * that date. A DATE-TIME is resolved, given the series, to the UNTIL date in
 * the series' zone when that day's occurrence (resolved through DST gaps and
 * folds as expansion does) starts at or before it, else the day before. Either
 * is never before DTSTART, which always occurs. Without the series a DATE-TIME
 * is said with its time.
 */
function untilPhrase(until: RRuleUntil, text: RecurrenceTextLocale, series: DescribedSeries | undefined): string {
    if (!series) {
        if (until.kind === 'date') return text.until(dateOf(until));
        const local = until.kind === 'local' ? until : zonedParts(until.epoch, 'UTC');
        return text.until(dateOf(local), { hour: local.hour, minute: local.minute, second: local.second, utc: until.kind === 'utc' });
    }
    const zone = seriesZone(series);
    const start = toEpoch(series.start);
    const first = zonedParts(start, zone);
    if (until.kind === 'date') {
        const dayNumber = ({ year, month, day }: TextDate): number => utcOf(year, month, day);
        return text.until(dayNumber(until) < dayNumber(first) ? dateOf(first) : dateOf(until));
    }
    const limit = until.kind === 'utc' ? until.epoch : fromZoned(until, zone);
    if (limit < start) return text.until(dateOf(first));
    const day = zonedParts(limit, zone);
    const occurrence = fromZoned({ ...first, year: day.year, month: day.month, day: day.day }, zone);
    if (occurrence <= limit) return text.until(dateOf(day));
    const previous = new Date(utcOf(day.year, day.month, day.day - 1));
    return text.until({ year: previous.getUTCFullYear(), month: previous.getUTCMonth() + 1, day: previous.getUTCDate() });
}

/** Sorts a position list: 1, 2, …, then …, second-to-last, last. */
const positionOrder = (n: number): number => (n > 0 ? n : 1000 + n);

/** Sorted, deduplicated numbers: BY* lists are sets, so their order and repeats never change the sentence. */
const asSet = (values: number[] | undefined): number[] | undefined =>
    values && [...new Set(values)].sort((a, b) => positionOrder(a) - positionOrder(b));

/** Within one weekday: its ordinals in position order, then the plain (every) entry. */
const byDayOrder = ({ ordinal }: ByDay): number => (ordinal === undefined ? 2000 : positionOrder(ordinal));

/** The rule with every BY* list as a sorted set (BYDAY by weekday, Sunday first, then ordinal). */
function normalized(rule: RRule): RRule {
    const byDay = rule.byDay && [...new Map(rule.byDay.map(day => [`${day.ordinal ?? ''}${day.weekday}`, day])).values()]
        .sort((a, b) => a.weekday - b.weekday || byDayOrder(a) - byDayOrder(b));
    return { ...rule, byDay, byMonthDay: asSet(rule.byMonthDay), byMonth: asSet(rule.byMonth), bySetPos: asSet(rule.bySetPos) };
}

/** A month or a year: a period with more than one of each weekday. */
const isLongPeriod = (freq: Frequency): boolean => freq === 'MONTHLY' || freq === 'YEARLY';

/**
 * BYSETPOS phrased into the day itself, when the set it picks from is one
 * month or one year of plain weekdays: over one weekday it is that weekday's
 * ordinal ("the third-to-last Monday"), over several a pick among them. A set
 * spanning several months of a year, a day or a week, or holding ordinals or
 * month days returns undefined, and the sentence says "…, the first of these".
 */
function setPositionPhrase(rule: RRule, text: RecurrenceTextLocale): string | undefined {
    const { byDay, bySetPos } = rule;
    const oneSetPerMonthOrYear = rule.freq === 'MONTHLY' || (rule.freq === 'YEARLY' && (rule.byMonth?.length ?? 0) <= 1);
    if (!bySetPos || !byDay || !isPlain(byDay) || rule.byMonthDay || !oneSetPerMonthOrYear) return undefined;
    const days = weekdaysOf(byDay);
    if (days.length > 1) return text.onSetPositions(bySetPos, days);
    return text.onNthWeekdays(bySetPos.map(ordinal => ({ weekday: days[0], ordinal })));
}

/** The BYDAY / BYMONTHDAY phrase, or '' when the rule has neither. */
function dayPhrase(rule: RRule, text: RecurrenceTextLocale): string {
    const { byDay, byMonthDay } = rule;
    if (!byDay) return byMonthDay ? text.onMonthDays(byMonthDay) : '';
    const days = isLongPeriod(rule.freq) && (!byMonthDay || !isPlain(byDay) || spansMonths(rule))
        ? text.onNthWeekdays(byDay)
        : text.onWeekdays(weekdaysOf(byDay));
    return byMonthDay ? text.fallsOn(days, byDay.length, byMonthDay) : days;
}

/**
 * A yearly rule over more than one month (no BYMONTH, or several): a plain
 * weekday filtered by month days then matches in each month, so it is "every
 * Friday, when it falls on day 13", not one Friday a year. In a month, or a
 * year of one month, day 13 happens once and the weekday filters that day.
 */
const spansMonths = (rule: RRule): boolean => rule.freq === 'YEARLY' && rule.byMonth?.length !== 1;

/** A daily or weekly rule on exactly Monday to Friday and nothing else. */
function isEveryWeekday(rule: RRule): boolean {
    const { byDay } = rule;
    const shape = (rule.freq === 'DAILY' || rule.freq === 'WEEKLY') && (rule.interval ?? 1) === 1;
    return shape && !rule.byMonth && !rule.byMonthDay && !rule.bySetPos && !!byDay && isPlain(byDay) && isMondayToFriday(weekdaysOf(byDay));
}

/** The month phrase: BYMONTH, or "of every month" for month days a daily or yearly rule would otherwise leave unanchored. */
function monthPhrase(rule: RRule, text: RecurrenceTextLocale): string {
    if (rule.byMonth) return text.inMonths(rule.byMonth);
    // Beside weekday ordinals only ("the first Monday" of the year) "of every month" would make them read as monthly;
    // one plain weekday among them still matches in every month.
    const ordinals = rule.byDay?.every(({ ordinal }) => ordinal !== undefined) ?? false;
    return rule.byMonthDay && !ordinals && rule.freq !== 'MONTHLY' ? text.everyMonth : '';
}

/** Whether weeks starting on `a` and weeks starting on `b` put the weekdays `days` into the same groups. */
function sameWeeks(days: readonly Weekday[], a: Weekday, b: Weekday): boolean {
    const between = (day: Weekday, from: Weekday, to: Weekday): boolean => (day - from + 7) % 7 < (to - from + 7) % 7;
    return !days.some(day => between(day, a, b)) || !days.some(day => between(day, b, a));
}

/**
 * The week start (WKST, else the RFC's Monday) is said where it decides the
 * dates and a reader could assume another: a weekly rule that skips weeks or
 * picks from a week (BYSETPOS) on weekdays that weeks starting on Sunday or on
 * Monday would group differently. "Every 2 weeks on Monday and Wednesday" is
 * the same under any of those, "every 2 weeks on Tuesday and Sunday" is not.
 * DTSTART's weekday counts too: it always occurs, and its week is the first.
 */
function weekStartMatters(rule: RRule, startDay: Weekday | undefined): boolean {
    if (rule.freq !== 'WEEKLY' || ((rule.interval ?? 1) === 1 && !rule.bySetPos)) return false;
    const days = [...weekdaysOf(rule.byDay ?? []), ...(startDay === undefined ? [] : [startDay])];
    const start = rule.wkst ?? 1;
    return ([0, 1] as const).some(assumed => !sameWeeks(days, start, assumed));
}

/** The sentence before WKST and COUNT/UNTIL. */
function pattern(rule: RRule, text: RecurrenceTextLocale): string {
    if (isEveryWeekday(rule)) return text.everyWeekday;
    const base = text.every(rule.freq, rule.interval ?? 1);
    const { byMonth, byMonthDay } = rule;
    if (rule.freq === 'YEARLY' && byMonth?.length === 1 && byMonthDay?.length === 1 && !rule.byDay && !rule.bySetPos && byMonthDay[0] > 0) {
        return `${base} ${text.yearlyOn(byMonth[0], byMonthDay[0])}`;
    }
    const picked = setPositionPhrase(rule, text);
    const sentence = [base, picked ?? dayPhrase(rule, text), monthPhrase(rule, text)].filter(Boolean).join(' ');
    return rule.bySetPos && picked === undefined ? `${sentence}, ${text.ofThese(rule.bySetPos, rule.freq)}` : sentence;
}

/**
 * A readable sentence for an RRULE, in English or Hebrew built in, or any
 * language through a `RecurrenceTextLocale`. A locale string resolves by its
 * language (`he-IL` → `he`), then English. BY* lists are read as sets. WKST is
 * said where it decides which days form a week, the RFC's Monday included.
 * Pass the `series` (DTSTART, zone, all-day) to name what DTSTART implies (the
 * day of a monthly rule, the weekday of a weekly one) and to read UNTIL as the
 * last date the series can occur on, an inclusive bound; without it, those
 * days go unsaid and a DATE-TIME UNTIL is said with its time.
 *
 * @example describeRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270630') // 'Every 2 weeks on Monday and Wednesday, until June 30, 2027'
 * @example describeRRule('FREQ=DAILY;UNTIL=20270630T125959Z', 'en', { start: '2027-06-01T09:00:00-04:00', timeZone: 'America/New_York' }) // 'Every day, until June 29, 2027'
 * @throws RRuleError when given a malformed rule string.
 */
export function describeRRule(rule: RRule | string, locale: string | RecurrenceTextLocale = 'en', series?: DescribedSeries): string {
    const given = typeof rule === 'string' ? parseRRule(rule) : rule;
    const first = series && zonedParts(series.start, seriesZone(series));
    const parsed = normalized(first ? withStartDefaults(given, first) : given);
    const text = localeFor(locale);
    const phrases = [pattern(parsed, text)];
    if (weekStartMatters(parsed, first && weekdayOf(first.year, first.month, first.day))) phrases.push(text.weekStartsOn(parsed.wkst ?? 1));
    if (parsed.count !== undefined) phrases.push(text.times(parsed.count));
    if (parsed.until) phrases.push(untilPhrase(parsed.until, text, series));
    return phrases.join(', ');
}

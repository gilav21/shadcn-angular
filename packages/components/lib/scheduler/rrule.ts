import { RRuleError, SUPPORTED_RRULE_PARTS, type ByDay, type Frequency, type RRule, type RRuleUntil, type Weekday } from './types';
import { utcOf } from './civil';
import { daysInMonth } from './zoned';

type Part = (typeof SUPPORTED_RRULE_PARTS)[number];

/** RFC 5545 weekday codes, indexed by JavaScript weekday (0 = Sunday). */
export const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

const FREQUENCIES: readonly string[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] satisfies Frequency[];
const SUB_DAILY_FREQUENCIES: ReadonlySet<string> = new Set(['SECONDLY', 'MINUTELY', 'HOURLY']);
const BY_DAY = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/;
const UNTIL_DATE = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/;
const UNTIL_TIME = /^T(\d{2})(\d{2})(\d{2})(Z?)$/;

const invalid = (part: string, detail: string): RRuleError => new RRuleError(part, 'invalid', detail);

const isPart = (name: string): name is Part => (SUPPORTED_RRULE_PARTS as readonly string[]).includes(name);

/** Splits `NAME=VALUE;…` into a map, rejecting unknown, repeated and value-less parts. */
function readParts(text: string): Map<Part, string> {
    const parts = new Map<Part, string>();
    const body = text.trim().replace(/^RRULE:/i, '').toUpperCase();
    for (const pair of body.split(';').map(item => item.trim()).filter(Boolean)) {
        // Split at the first '=' only: the rest is the value, so `COUNT=5=6` fails as a value.
        const equals = pair.indexOf('=');
        const name = equals < 0 ? pair : pair.slice(0, equals);
        const value = equals < 0 ? '' : pair.slice(equals + 1);
        if (!isPart(name)) throw new RRuleError(name, 'unsupported', '');
        if (value === '') throw invalid(name, 'has no value');
        if (parts.has(name)) throw invalid(name, 'appears more than once');
        parts.set(name, value);
    }
    return parts;
}

function positiveInteger(part: Part, value: string): number {
    if (!/^\d+$/.test(value) || Number(value) < 1) throw invalid(part, `"${value}" is not a positive integer`);
    return Number(value);
}

/** A comma list of non-zero integers between `min` and `max` (`min` is 1 or -max). */
function integerList(part: Part, value: string, min: number, max: number): number[] {
    return value.split(',').map(item => {
        const number = /^[+-]?\d+$/.test(item) ? Number(item) : Number.NaN;
        const inRange = number !== 0 && number >= min && number <= max;
        if (!inRange) throw invalid(part, `"${item}" is not ${min < 0 ? '±' : ''}1-${max}`);
        return number;
    });
}

function frequency(value: string | undefined): Frequency {
    if (value === undefined) throw new RRuleError('FREQ', 'missing', 'FREQ is required');
    if (SUB_DAILY_FREQUENCIES.has(value)) throw new RRuleError('FREQ', 'unsupported', '');
    if (!FREQUENCIES.includes(value)) throw invalid('FREQ', `"${value}" is not DAILY, WEEKLY, MONTHLY or YEARLY`);
    return value as Frequency;
}

function weekday(part: Part, code: string): Weekday {
    const index = WEEKDAY_CODES.indexOf(code as (typeof WEEKDAY_CODES)[number]);
    if (index < 0) throw invalid(part, `"${code}" is not a weekday (SU, MO, TU, WE, TH, FR, SA)`);
    return index as Weekday;
}

function byDayList(value: string, freq: Frequency): ByDay[] {
    return value.split(',').map(item => {
        const match = BY_DAY.exec(item);
        if (!match) throw invalid('BYDAY', `"${item}" is not a weekday with an optional ordinal (2TU, -1FR)`);
        const day: ByDay = { weekday: weekday('BYDAY', match[2]) };
        if (match[1] === undefined) return day;
        const ordinal = Number(match[1]);
        if (ordinal === 0 || Math.abs(ordinal) > 53) throw invalid('BYDAY', `ordinal in "${item}" is not ±1-53`);
        // RFC 5545 §3.3.10: a numeric BYDAY needs a month or year to count in.
        if (freq !== 'MONTHLY' && freq !== 'YEARLY') throw invalid('BYDAY', `ordinal "${item}" needs FREQ=MONTHLY or YEARLY`);
        return { ...day, ordinal };
    });
}

function until(value: string): RRuleUntil {
    const date = UNTIL_DATE.exec(value);
    const time = date?.[4] === undefined ? null : UNTIL_TIME.exec(date[4]);
    if (!date) throw invalid('UNTIL', `"${value}" is not YYYYMMDD or YYYYMMDDTHHMMSS[Z]`);
    const [year, month, day] = [1, 2, 3].map(index => Number(date[index]));
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) throw invalid('UNTIL', `"${value}" is not a calendar date`);
    if (!time) return { kind: 'date', year, month, day };
    const [hour, minute, second] = [1, 2, 3].map(index => Number(time[index]));
    if (hour > 23 || minute > 59 || second > 59) throw invalid('UNTIL', `"${value}" is not a time of day`);
    return time[4] === 'Z'
        ? { kind: 'utc', epoch: utcOf(year, month, day, hour, minute, second) }
        : { kind: 'local', year, month, day, hour, minute, second };
}

/**
 * Parses an RFC 5545 RRULE value (an `RRULE:` prefix, lower case and any part
 * order are accepted). Supported parts: FREQ (DAILY, WEEKLY, MONTHLY, YEARLY),
 * INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST.
 *
 * @example parseRRule('FREQ=MONTHLY;BYDAY=2TU') // { freq: 'MONTHLY', byDay: [{ weekday: 2, ordinal: 2 }] }
 * @throws RRuleError naming the part, with `reason` 'missing', 'invalid' or 'unsupported'.
 */
export function parseRRule(text: string): RRule {
    const parts = readParts(text);
    const freq = frequency(parts.get('FREQ'));
    const rule: RRule = { freq };
    const value = (part: Part): string | undefined => parts.get(part);
    const interval = value('INTERVAL');
    const count = value('COUNT');
    const untilValue = value('UNTIL');
    const byDay = value('BYDAY');
    const byMonthDay = value('BYMONTHDAY');
    const byMonth = value('BYMONTH');
    const bySetPos = value('BYSETPOS');
    const wkst = value('WKST');
    if (interval) rule.interval = positiveInteger('INTERVAL', interval);
    if (count) rule.count = positiveInteger('COUNT', count);
    if (untilValue) {
        if (count) throw invalid('UNTIL', 'COUNT and UNTIL cannot both bound a rule (RFC 5545 §3.3.10)');
        rule.until = until(untilValue);
    }
    if (byDay) rule.byDay = byDayList(byDay, freq);
    if (byMonthDay) {
        if (freq === 'WEEKLY') throw invalid('BYMONTHDAY', 'cannot be used with FREQ=WEEKLY (RFC 5545 §3.3.10)');
        rule.byMonthDay = integerList('BYMONTHDAY', byMonthDay, -31, 31);
    }
    if (byMonth) rule.byMonth = integerList('BYMONTH', byMonth, 1, 12);
    if (bySetPos) {
        if (!byDay && !byMonthDay && !byMonth) throw invalid('BYSETPOS', 'needs another BYxxx part to select from');
        rule.bySetPos = integerList('BYSETPOS', bySetPos, -366, 366);
    }
    if (wkst) rule.wkst = weekday('WKST', wkst);
    return rule;
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

function formatUntil(value: RRuleUntil): string {
    if (value.kind === 'utc') {
        const date = new Date(value.epoch);
        return `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
            + `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
    }
    const day = `${pad(value.year, 4)}${pad(value.month)}${pad(value.day)}`;
    return value.kind === 'date' ? day : `${day}T${pad(value.hour)}${pad(value.minute)}${pad(value.second)}`;
}

/**
 * Writes an `RRule` in canonical form: parts in RFC order, only the parts the
 * rule holds, no `RRULE:` prefix.
 *
 * @example formatRRule({ freq: 'WEEKLY', interval: 2, byDay: [{ weekday: 1 }, { weekday: 3 }] }) // 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'
 */
export function formatRRule(rule: RRule): string {
    const values: [Part, string | undefined][] = [
        ['FREQ', rule.freq],
        ['INTERVAL', rule.interval?.toString()],
        ['COUNT', rule.count?.toString()],
        ['UNTIL', rule.until && formatUntil(rule.until)],
        ['BYDAY', rule.byDay?.map(({ weekday: day, ordinal }) => `${ordinal ?? ''}${WEEKDAY_CODES[day]}`).join(',')],
        ['BYMONTHDAY', rule.byMonthDay?.join(',')],
        ['BYMONTH', rule.byMonth?.join(',')],
        ['BYSETPOS', rule.bySetPos?.join(',')],
        ['WKST', rule.wkst === undefined ? undefined : WEEKDAY_CODES[rule.wkst]],
    ];
    return values.filter(([, value]) => value !== undefined).map(([part, value]) => `${part}=${value}`).join(';');
}

import { afterEach, describe, expect, it } from 'vitest';
import { weekStartFor, workingDaysFor } from './week-start';

type WeekInfoMember = 'getWeekInfo' | 'weekInfo';
const MEMBERS: readonly WeekInfoMember[] = ['getWeekInfo', 'weekInfo'];
const proto = Intl.Locale.prototype as object;
const saved = MEMBERS.map(key => ({ key, descriptor: Object.getOwnPropertyDescriptor(proto, key) }));

/** Replaces (or, with `undefined`, removes) a member of `Intl.Locale.prototype` for one test. */
function stubLocaleMember(key: WeekInfoMember, descriptor: PropertyDescriptor | undefined): void {
    Reflect.deleteProperty(proto, key);
    if (descriptor) Object.defineProperty(proto, key, { ...descriptor, configurable: true });
}

/**
 * Week data keyed by the receiver's language, so an implementation that asks
 * the wrong locale (a default, the machine's) gets the wrong answer.
 */
function weekInfoFor(firstDays: Record<string, number>): (this: Intl.Locale) => { firstDay: number } {
    return function (this: Intl.Locale) {
        return { firstDay: firstDays[this.language] ?? 3 };
    };
}

describe('weekStartFor', () => {
    afterEach(() => {
        for (const { key, descriptor } of saved) stubLocaleMember(key, descriptor);
    });

    it('returns Intl weekInfo when present and the fallback table when absent', () => {
        // Intl's ISO numbering (1 = Monday … 7 = Sunday) maps to 0-6, Sunday = 0.
        // Each locale is asked once, and its table value differs from the stub's.
        stubLocaleMember('weekInfo', undefined);
        stubLocaleMember('getWeekInfo', { value: weekInfoFor({ pt: 1, fr: 7 }) });
        expect(weekStartFor('pt-BR')).toBe(1);
        expect(weekStartFor('fr')).toBe(0);

        // Engines that shipped the older accessor property instead of the method.
        stubLocaleMember('getWeekInfo', undefined);
        stubLocaleMember('weekInfo', { get: weekInfoFor({ it: 6 }) });
        expect(weekStartFor('it')).toBe(6);

        // No week data at all: the CLDR-derived table, by the likely region.
        stubLocaleMember('weekInfo', undefined);
        expect(weekStartFor('en-US')).toBe(0);
        expect(weekStartFor('de')).toBe(1);
        expect(weekStartFor('he')).toBe(0);
        expect(weekStartFor('ar-EG')).toBe(6);
        expect(weekStartFor('dv-MV')).toBe(5);
        // CLDR 48 moved these to Monday; an older table would say Saturday and Sunday.
        expect(weekStartFor('ar-AE')).toBe(1);
        expect(weekStartFor('zh-CN')).toBe(1);
        // A region the table does not list takes CLDR's world default, Monday.
        expect(weekStartFor('en-001')).toBe(1);
        // A locale with no likely region at all ("no linguistic content") too.
        expect(weekStartFor('zxx')).toBe(1);
        // An explicit `fw` keyword beats the region, in either direction.
        expect(weekStartFor('en-US-u-fw-mon')).toBe(1);
        expect(weekStartFor('de-u-ca-gregory-fw-sun')).toBe(0);
    });

    it('leaves the locale\'s weekend out of the working days, with or without engine week data', () => {
        stubLocaleMember('weekInfo', undefined);
        stubLocaleMember('getWeekInfo', { value: () => ({ firstDay: 1, weekend: [2, 7] }) });
        expect(workingDaysFor('en-US')).toEqual([1, 3, 4, 5, 6]);

        stubLocaleMember('getWeekInfo', undefined);
        expect(workingDaysFor('he')).toEqual([0, 1, 2, 3, 4]);
        expect(workingDaysFor('en-US')).toEqual([1, 2, 3, 4, 5]);
        expect(workingDaysFor('fa-IR')).toEqual([0, 1, 2, 3, 4, 6]);
        expect(workingDaysFor('en-IN')).toEqual([1, 2, 3, 4, 5, 6]);
        expect(workingDaysFor('fa-AF')).toEqual([0, 1, 2, 3, 6]);
    });

    // The table exists for engines without week data; where the engine has its
    // own, the two must agree, so a CLDR update the table missed turns this red
    // (the cue to refresh it). Engines without week data skip it.
    const hasWeekData = typeof (Intl.Locale.prototype as { getWeekInfo?: unknown }).getWeekInfo === 'function';

    it.skipIf(!hasWeekData)('the fallback table agrees with the engine\'s own CLDR week data for every region', () => {
        const names = new Intl.DisplayNames('en', { type: 'region' });
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        const regions = [...letters].flatMap(first => [...letters].map(second => first + second))
            .filter(region => names.of(region) !== region && new Intl.Locale(`und-${region}`).maximize().region === region);
        const weekData = (): unknown[] => regions.map(region => [region, weekStartFor(`und-${region}`), workingDaysFor(`und-${region}`)]);
        const fromEngine = weekData();

        for (const { key } of saved) stubLocaleMember(key, undefined);
        expect(weekData()).toEqual(fromEngine);
    });
});

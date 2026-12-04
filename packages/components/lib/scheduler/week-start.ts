import type { Weekday } from './types';

/** `Intl.Locale` week data; `firstDay` uses ISO numbering, 1 = Monday … 7 = Sunday. */
interface WeekInfo {
    firstDay: number;
}

/** The two spellings engines have shipped: the method (current) and the older accessor. */
type LocaleWithWeekInfo = Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };

/**
 * Regions whose week does not start on Monday, from CLDR 48
 * `supplemental/supplementalData.xml` `<weekData><firstDay>`, checked region by
 * region against ICU 78.2's `Intl.Locale#getWeekInfo()` (Node 25). Deprecated
 * region codes (BU, RH, YD) are left out: `maximize()` never yields them. Every
 * region not listed takes CLDR's world (`001`) default, Monday.
 */
const FIRST_DAY_BY_REGION: Readonly<Record<string, Weekday>> = Object.fromEntries([
    ...['MV'].map(region => [region, 5]),
    ...'AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY'.split(' ').map(region => [region, 6]),
    ...('AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN IS JM JP KE KH KR LA MH MM MO MT MX MZ '
        + 'NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW').split(' ').map(region => [region, 0]),
]);

const MONDAY: Weekday = 1;

/**
 * First day of the week for a BCP 47 locale, 0 = Sunday … 6 = Saturday.
 *
 * Uses the engine's `Intl.Locale` week data when it has any (`getWeekInfo()`,
 * or the older `weekInfo` accessor), otherwise a CLDR-derived table keyed by
 * the locale's likely region (`de` → DE → Monday, `he` → IL → Sunday).
 *
 * @example weekStartFor('ar-EG') // 6 (Saturday)
 */
export function weekStartFor(locale: string): Weekday {
    const intlLocale: LocaleWithWeekInfo = new Intl.Locale(locale);
    const info = typeof intlLocale.getWeekInfo === 'function' ? intlLocale.getWeekInfo() : intlLocale.weekInfo;
    if (info) return (info.firstDay % 7) as Weekday;
    return FIRST_DAY_BY_REGION[intlLocale.maximize().region ?? ''] ?? MONDAY;
}

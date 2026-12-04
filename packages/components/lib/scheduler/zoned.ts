import type { InstantInput, IsoWeek, WallTimeInput, Weekday, ZonedParts, ZoneOffsetProvider } from './types';

const notImplemented = (): never => {
    throw new Error('not implemented');
};

export const INTL_ZONE_OFFSETS: ZoneOffsetProvider = { offsetAt: notImplemented };
export const toEpoch: (instant: InstantInput) => number = notImplemented;
export const assertTimeZone: (zone: string) => void = notImplemented;
/** UTC offset of `zone` at `instant`, in whole minutes (New York in winter: -300). */
export const zoneOffset: (instant: InstantInput, zone: string) => number = notImplemented;
export const zonedParts: (instant: InstantInput, zone: string) => ZonedParts = notImplemented;
export const fromZoned: (parts: WallTimeInput, zone: string) => number = notImplemented;
export const addDays: (instant: InstantInput, days: number, zone: string) => number = notImplemented;
export const addMonths: (instant: InstantInput, months: number, zone: string) => number = notImplemented;
export const startOfDay: (instant: InstantInput, zone: string) => number = notImplemented;
export const startOfWeek: (instant: InstantInput, weekStart: Weekday, zone: string) => number = notImplemented;
export const isoWeek: (instant: InstantInput, zone: string) => IsoWeek = notImplemented;

import type { ExpansionResult, RecurrenceOverride, RecurrenceSource, TimeWindow } from './types';

const notImplemented = (): never => {
    throw new Error('not implemented');
};

export const expandRecurrence: (sources: RecurrenceSource[], overrides: RecurrenceOverride[], window: TimeWindow, options?: { maxOccurrences?: number }) => ExpansionResult = notImplemented;
export const splitSeries: (source: RecurrenceSource, at: number, seriesId: string) => { original: RecurrenceSource; following: RecurrenceSource } = notImplemented;

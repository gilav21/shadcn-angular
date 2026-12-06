import { describe, it, expect } from 'vitest';
import { atTime, orderRange, timeOfDay } from './calendar.utils';

describe('calendar time helpers', () => {
  const day = new Date(2024, 2, 9, 17, 45, 30);

  it('puts a day at a time, and an empty or unreadable time at the start of the day', () => {
    const at = (time: string): string => atTime(day, time).toLocaleString('en-GB');

    expect(at('14:30')).toBe('09/03/2024, 14:30:00');
    expect(at('06:05:59')).toBe('09/03/2024, 06:05:00');
    expect(at('9:30')).toBe('09/03/2024, 09:30:00');
    expect(at('24:00')).toBe('09/03/2024, 00:00:00');
    expect(at('12:60')).toBe('09/03/2024, 00:00:00');
    expect(at('')).toBe('09/03/2024, 00:00:00');
    expect(at('later')).toBe('09/03/2024, 00:00:00');
    expect(day.getHours()).toBe(17);
  });

  it('reads the time of a date back as zero-padded HH:mm, whatever its seconds', () => {
    expect(timeOfDay(new Date(2024, 2, 9, 6, 5, 59))).toBe('06:05');
    expect(timeOfDay(atTime(day, '23:59'))).toBe('23:59');
    expect(timeOfDay(new Date(Number.NaN))).toBe('');
  });
});

describe('orderRange', () => {
  const early = new Date(2024, 2, 1, 18, 0);
  const late = new Date(2024, 2, 5, 9, 0);

  it('puts the ends in day order as a new object, and leaves a range already in order, or open, as it is', () => {
    const backwards = { start: late, end: early };
    expect(orderRange(backwards)).toEqual({ start: early, end: late });
    expect(backwards).toEqual({ start: late, end: early });

    const inOrder = { start: early, end: late };
    expect(orderRange(inOrder)).toEqual(inOrder);
    expect(orderRange(inOrder)).not.toBe(inOrder);
    expect(orderRange({ start: late, end: null })).toEqual({ start: late, end: null });
    expect(orderRange({ start: null, end: early })).toEqual({ start: null, end: early });
  });

  it('compares days, not times: a one-day range keeps its ends even when the end is earlier in the day', () => {
    const range = { start: new Date(2024, 2, 9, 17, 0), end: new Date(2024, 2, 9, 8, 0) };
    expect(orderRange(range)).toEqual(range);
  });
});

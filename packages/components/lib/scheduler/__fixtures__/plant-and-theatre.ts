/**
 * Bookings of shared resources, for the pair rules: machines on a factory
 * floor and operating theatres. One `Booking` type with epoch milliseconds,
 * a `kind` as the item type, and the resource as the only dimension.
 * Monday 16 and Tuesday 17 March 2026, Europe/Berlin (+01:00).
 *
 * - Machine M1 runs two production jobs at once (08–12 and 10–14), which is
 *   fine, and has maintenance from 11:00 to 13:00 across both of them.
 * - Machine M2 runs one long job on Monday, broken into by two separate
 *   maintenance slots (09–10 and 10:30–11), and on Tuesday is maintained from
 *   08:00 to 10:00 with a job starting the moment it ends.
 * - In theatre T1 the first surgery is covered by an anaesthetist throughout;
 *   the second only for its first hour. Theatre T2 has a surgery with no
 *   anaesthetist at all.
 */
export interface Booking {
    id: string;
    resource: string;
    kind: 'production' | 'maintenance' | 'surgery' | 'anaesthesia';
    /** Epoch milliseconds. */
    start: number;
    end: number;
}

export const PLANT_ZONE = 'Europe/Berlin';

/** A Berlin wall time in March 2026 (+01:00), as epoch ms. */
export function plantTime(day: number, hour: number, minute = 0): number {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return Date.parse(`2026-03-${pad(day)}T${pad(hour)}:${pad(minute)}:00+01:00`);
}

function booking(id: string, resource: string, kind: Booking['kind'], day: number, from: [number, number], to: [number, number]): Booking {
    return { id, resource, kind, start: plantTime(day, ...from), end: plantTime(day, ...to) };
}

export const PLANT_BOOKINGS: readonly Booking[] = [
    booking('job-1', 'M1', 'production', 16, [8, 0], [12, 0]),
    booking('job-2', 'M1', 'production', 16, [10, 0], [14, 0]),
    booking('service-1', 'M1', 'maintenance', 16, [11, 0], [13, 0]),
    booking('job-3', 'M2', 'production', 16, [8, 0], [16, 0]),
    booking('service-3', 'M2', 'maintenance', 16, [9, 0], [10, 0]),
    booking('service-4', 'M2', 'maintenance', 16, [10, 30], [11, 0]),
    booking('service-2', 'M2', 'maintenance', 17, [8, 0], [10, 0]),
    booking('job-4', 'M2', 'production', 17, [10, 0], [12, 0]),
];

export const THEATRE_BOOKINGS: readonly Booking[] = [
    booking('surgery-1', 'T1', 'surgery', 16, [8, 0], [10, 0]),
    booking('anaesthesia-1', 'T1', 'anaesthesia', 16, [8, 0], [10, 0]),
    booking('surgery-2', 'T1', 'surgery', 16, [10, 30], [12, 0]),
    booking('anaesthesia-2', 'T1', 'anaesthesia', 16, [10, 30], [11, 30]),
    booking('surgery-3', 'T2', 'surgery', 16, [13, 0], [15, 0]),
];

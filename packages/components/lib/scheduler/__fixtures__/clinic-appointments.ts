/**
 * A clinic appointment book: the developer's own `Appt` type with epoch
 * milliseconds and two item types (`first` visit, `follow-up`). The week of
 * Mon 7 December 2026 in Asia/Jerusalem (UTC+2, no DST change that week).
 *
 * - `dr-a` works 08:00–16:00 and `dr-b` 12:00–20:00, Sunday to Thursday
 *   (availability windows); each has a daily lunch break as a recurring
 *   `block` marking scoped to that doctor.
 * - Mon 7 Dec, `dr-a` has an appointment at 16:30, outside her hours, and one
 *   at 12:15, inside her lunch break.
 * - Mon 7 Dec, `dr-a` has two overlapping first visits at 09:00 and 09:10
 *   (an overbooking of 2; the concurrency tests add the 3rd and 4th).
 * - A follow-up (`appt-11`) points at its first visit (`appt-10`).
 */
export interface Appt {
    apptId: string;
    doctor: string;
    /** Epoch milliseconds. */
    start: number;
    end: number;
    patientName: string;
    kind: 'first' | 'follow-up';
    /** On a follow-up: the first visit it follows. */
    parentId?: string;
}

export const CLINIC_ZONE = 'Asia/Jerusalem';
export const DOCTORS = ['dr-a', 'dr-b'] as const;

const MINUTE = 60_000;

/** A Jerusalem wall time in December 2026 (+02:00), as epoch ms. */
export function jerusalem(day: number, hour: number, minute = 0): number {
    return Date.parse(`2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+02:00`);
}

function appt(apptId: string, doctor: string, start: number, minutes: number, patientName: string, kind: Appt['kind'] = 'first'): Appt {
    return { apptId, doctor, start, end: start + minutes * MINUTE, patientName, kind };
}

export const CLINIC_APPOINTMENTS: readonly Appt[] = [
    appt('appt-01', 'dr-a', jerusalem(7, 9), 30, 'Dana Levi'),
    appt('appt-02', 'dr-a', jerusalem(7, 9, 10), 30, 'Omar Haddad'),
    appt('appt-03', 'dr-a', jerusalem(7, 10), 20, 'Yael Cohen', 'follow-up'),
    appt('appt-04', 'dr-a', jerusalem(7, 12, 15), 30, 'Noam Peretz'),
    appt('appt-05', 'dr-a', jerusalem(7, 16, 30), 30, 'Maya Azulay'),
    appt('appt-06', 'dr-b', jerusalem(7, 13), 45, 'Lior Ben-David'),
    appt('appt-07', 'dr-b', jerusalem(8, 14), 30, 'Rana Khoury'),
    appt('appt-08', 'dr-a', jerusalem(8, 8, 30), 60, 'Avi Mor'),
    appt('appt-09', 'dr-b', jerusalem(9, 18), 30, 'Tamar Shani', 'follow-up'),
    appt('appt-10', 'dr-a', jerusalem(6, 10), 30, 'Eitan Gold'),
    { ...appt('appt-11', 'dr-a', jerusalem(9, 11), 20, 'Eitan Gold', 'follow-up'), parentId: 'appt-10' },
];

/** Working hours per doctor (local), Sunday (0) to Thursday (4). */
export const CLINIC_HOURS: Readonly<Record<string, { from: number; to: number }>> = {
    'dr-a': { from: 8, to: 16 },
    'dr-b': { from: 12, to: 20 },
};

/** Lunch breaks: one daily recurring `block` marking per doctor. */
export const CLINIC_LUNCH = [
    { id: 'lunch-dr-a', start: jerusalem(6, 12), end: jerusalem(6, 13), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE, effect: 'block' as const, label: 'Lunch', dimension: 'doctor', keys: ['dr-a'] },
    { id: 'lunch-dr-b', start: jerusalem(6, 16), end: jerusalem(6, 16, 30), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE, effect: 'block' as const, label: 'Lunch', dimension: 'doctor', keys: ['dr-b'] },
];

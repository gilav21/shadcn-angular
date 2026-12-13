/**
 * A hospital shift roster: the developer's own `Shift` type, read through a
 * property-name adapter. Two weeks (Mon 16 – Sun 29 March 2026, Europe/Berlin,
 * all before the 29 March DST change), 12 workers, 3 wards.
 *
 * The base rota is legal: every worker works Mon–Fri, 8 h a day, 16 h of rest
 * between shifts, 40 h a week. On top of it sit the cases the rules must find:
 *
 * - `w12` (doctor) is double-booked on Wed 18 March: Ward C 08:00–12:00 and
 *   Ward B 10:00–14:00.
 * - `w06` works a night Thu 19 22:00 → Fri 20 06:00 (crossing midnight), then
 *   the Fri late shift at 14:00: 8 h of rest.
 * - `w11` (doctor) adds a 6 h Saturday shift in week 1: 46 h that week.
 * - One Saturday shift in Ward C has no worker.
 * - `w09` is on vacation in week 2 (a `block` marking scoped to `w09`) but has
 *   one shift on Wed 25 March.
 * - Ward A has two night nurses; on Monday night `w03` covers 18:00 → Tue
 *   02:00, so Ward A has 3 nurses from 00:00 to 02:00 on Tuesday and only 2
 *   from 02:00 to 06:00.
 */
export interface Shift {
    id: string;
    workerId: string | null;
    wardId: string;
    /** ISO 8601 with the Berlin offset. */
    startsAt: string;
    endsAt: string;
    role: 'nurse' | 'doctor';
    breakMin: number;
    grade?: 'senior' | 'junior';
    /** Building of the ward, for the `distinct` measure. */
    building?: string;
}

export const ROSTER_ZONE = 'Europe/Berlin';

export const WORKERS = ['w01', 'w02', 'w03', 'w04', 'w05', 'w06', 'w07', 'w08', 'w09', 'w10', 'w11', 'w12'] as const;
export const WARDS = ['ward-a', 'ward-b', 'ward-c'] as const;

type Kind = 'early' | 'late' | 'night' | 'day';
const HOURS: Record<Kind, [number, number]> = { early: [6, 14], late: [14, 22], night: [22, 30], day: [8, 16] };

interface Post {
    worker: string;
    ward: string;
    kind: Kind;
    role: Shift['role'];
}

const POSTS: readonly Post[] = [
    { worker: 'w01', ward: 'ward-a', kind: 'night', role: 'nurse' },
    { worker: 'w10', ward: 'ward-a', kind: 'night', role: 'nurse' },
    { worker: 'w02', ward: 'ward-a', kind: 'early', role: 'nurse' },
    { worker: 'w03', ward: 'ward-a', kind: 'late', role: 'nurse' },
    { worker: 'w04', ward: 'ward-b', kind: 'night', role: 'nurse' },
    { worker: 'w05', ward: 'ward-b', kind: 'early', role: 'nurse' },
    { worker: 'w06', ward: 'ward-b', kind: 'late', role: 'nurse' },
    { worker: 'w07', ward: 'ward-c', kind: 'night', role: 'nurse' },
    { worker: 'w08', ward: 'ward-c', kind: 'early', role: 'nurse' },
    { worker: 'w09', ward: 'ward-c', kind: 'late', role: 'nurse' },
    { worker: 'w11', ward: 'ward-b', kind: 'day', role: 'doctor' },
    { worker: 'w12', ward: 'ward-c', kind: 'day', role: 'doctor' },
];

const BUILDING: Record<string, string> = { 'ward-a': 'north', 'ward-b': 'north', 'ward-c': 'south' };
const SENIORS = new Set(['w01', 'w02', 'w04', 'w07', 'w11', 'w12']);

const pad = (value: number): string => String(value).padStart(2, '0');

/** A Berlin wall time in March 2026 (CET, +01:00); hour 24+ rolls into the next day. */
export function berlin(day: number, hour: number, minute = 0): string {
    const rolled = day + Math.floor(hour / 24);
    return `2026-03-${pad(rolled)}T${pad(hour % 24)}:${pad(minute)}:00+01:00`;
}

function shift(id: string, worker: string | null, ward: string, from: string, to: string, role: Shift['role'] = 'nurse'): Shift {
    const grade = worker !== null && SENIORS.has(worker) ? 'senior' : 'junior';
    return { id, workerId: worker, wardId: ward, startsAt: from, endsAt: to, role, breakMin: 30, grade, building: BUILDING[ward] };
}

/** Weekdays of the two weeks: Mon 16 – Fri 20 and Mon 23 – Fri 27 March. */
const WEEKDAYS = [16, 17, 18, 19, 20, 23, 24, 25, 26, 27];

/** Base posts a special case replaces: `worker@day`. */
const REPLACED = new Set(['w12@18', 'w06@19', 'w03@16', ...[23, 24, 25, 26, 27].map(day => `w09@${day}`)]);

function baseRota(): Shift[] {
    const shifts: Shift[] = [];
    for (const day of WEEKDAYS) {
        for (const post of POSTS) {
            if (REPLACED.has(`${post.worker}@${day}`)) continue;
            const [from, to] = HOURS[post.kind];
            shifts.push(shift(`${post.worker}-${day}-${post.kind}`, post.worker, post.ward, berlin(day, from), berlin(day, to), post.role));
        }
    }
    return shifts;
}

/** The cases the rules must find, plus the coverage dip. */
const SPECIALS: readonly Shift[] = [
    shift('w12-18-split-c', 'w12', 'ward-c', berlin(18, 8), berlin(18, 12), 'doctor'),
    shift('w12-18-split-b', 'w12', 'ward-b', berlin(18, 10), berlin(18, 14), 'doctor'),
    shift('w06-19-night', 'w06', 'ward-b', berlin(19, 22), berlin(19, 30)),
    shift('w11-21-extra', 'w11', 'ward-b', berlin(21, 8), berlin(21, 14), 'doctor'),
    shift('open-21', null, 'ward-c', berlin(21, 8), berlin(21, 16)),
    shift('w03-16-evening', 'w03', 'ward-a', berlin(16, 18), berlin(16, 26)),
    shift('w09-25-late', 'w09', 'ward-c', berlin(25, 14), berlin(25, 22)),
];

export const ROSTER_SHIFTS: readonly Shift[] = [...baseRota(), ...SPECIALS];

/** `w09`'s vacation in week 2, as a marking the scheduler reads. */
export const ROSTER_VACATION = {
    id: 'vacation-w09',
    start: berlin(23, 0),
    end: berlin(28, 0),
    effect: 'block' as const,
    label: 'Vacation',
    dimension: 'worker',
    keys: ['w09'],
};

/** Contract minutes per worker (for `fromKey` bounds). */
export const CONTRACTS: Readonly<Record<string, { contractMinutes: number; icu: boolean }>> = Object.fromEntries(
    WORKERS.map(worker => [worker, { contractMinutes: worker === 'w11' ? 20 * 60 : 40 * 60, icu: worker !== 'w05' }]),
);

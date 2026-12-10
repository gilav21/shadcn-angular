/**
 * A university timetable: the developer's own `Lecture` type, read through
 * function accessors (`slot.begin` is a `Date`, `slot.minutes` a duration),
 * array dimensions (rooms, teachers) and a weekly RRULE per course. Summer
 * semester 2026 in Europe/Berlin: Mon 2 March – Fri 26 June, crossing the
 * 29 March DST change.
 *
 * Cases the rules must find:
 * - CS102 is co-taught by `t-cohen` and `t-levi`; SE300 (Tue 11:00) is taught
 *   by `t-levi` too, so `t-levi` is double-booked every Tuesday 11:00–11:30.
 *   Only counting the *second* teacher of CS102 finds it.
 * - PH110 puts group g3 (40 students) in room R3 (30 seats).
 * - Public holidays are `skip` markings: Good Friday 3 April, Easter Monday
 *   6 April (cancels CS101 and MA201), Labour Day 1 May.
 * - The exam weeks (29 June – 10 July) are a `shade` marking.
 * - CS101's 16 March class moved to 13:00 (an override item that replaces the
 *   09:00 occurrence) and CS102 skips 17 March (an EXDATE).
 * - Group g1 has two exams on Mon 6 July. Group g2 has one exam at 09:00 on
 *   Mon 6 July and one online at 00:30 on Tue 7 July: the same UTC day
 *   (6 July), different Berlin days.
 */
export interface Lecture {
    code: string;
    title: string;
    kind: 'lecture' | 'exam';
    roomIds: string[];
    teacherIds: string[];
    groupId: string;
    slot: { begin: Date; minutes: number };
    /** RFC 5545 RRULE, or '' for a single class. */
    rule: string;
    /** Cancelled occurrences of the series. */
    exdates?: Date[];
    /** On a moved class: the course whose occurrence it replaces, and that occurrence's original start. */
    series?: string;
    replaces?: Date;
}

export const TIMETABLE_ZONE = 'Europe/Berlin';

export const ROOM_SEATS: Readonly<Record<string, number>> = { R1: 120, R2: 60, R3: 30 };
export const GROUP_SIZE: Readonly<Record<string, number>> = { g1: 100, g2: 50, g3: 40 };
export const ROOM_FEATURES: Readonly<Record<string, readonly string[]>> = { R1: ['projector'], R2: ['projector'], R3: [] };

const UNTIL = 'UNTIL=20260626T235959Z';

/** A Berlin wall time as a `Date`; the offset is CET before 29 March and CEST from then on. */
export function berlinDate(date: string, time: string): Date {
    const [, month, day] = date.split('-').map(Number);
    const summer = month > 3 || (month === 3 && day >= 29);
    return new Date(`${date}T${time}:00${summer ? '+02:00' : '+01:00'}`);
}

function lecture(code: string, title: string, room: string, teachers: string[], group: string, slot: Lecture['slot'], rule: string): Lecture {
    return { code, title, kind: 'lecture', roomIds: [room], teacherIds: teachers, groupId: group, slot, rule };
}

function exam(code: string, group: string, room: string, begin: Date): Lecture {
    return { code, title: `Exam ${code}`, kind: 'exam', roomIds: [room], teacherIds: [], groupId: group, slot: { begin, minutes: 120 }, rule: '' };
}

export const TIMETABLE_LECTURES: readonly Lecture[] = [
    lecture('CS101', 'Introduction to Programming', 'R1', ['t-cohen'], 'g1', { begin: berlinDate('2026-03-02', '09:00'), minutes: 90 }, `FREQ=WEEKLY;BYDAY=MO;${UNTIL}`),
    lecture('MA201', 'Linear Algebra', 'R1', ['t-mizrahi'], 'g1', { begin: berlinDate('2026-03-02', '11:00'), minutes: 120 }, `FREQ=WEEKLY;BYDAY=MO;${UNTIL}`),
    {
        ...lecture('CS102', 'Data Structures', 'R2', ['t-cohen', 't-levi'], 'g2', { begin: berlinDate('2026-03-03', '10:00'), minutes: 90 }, `FREQ=WEEKLY;BYDAY=TU;${UNTIL}`),
        exdates: [berlinDate('2026-03-17', '10:00')],
    },
    lecture('SE300', 'Software Engineering', 'R1', ['t-levi'], 'g3', { begin: berlinDate('2026-03-03', '11:00'), minutes: 90 }, `FREQ=WEEKLY;BYDAY=TU;${UNTIL}`),
    lecture('PH110', 'Physics I', 'R3', ['t-mizrahi'], 'g3', { begin: berlinDate('2026-03-04', '09:00'), minutes: 90 }, `FREQ=WEEKLY;BYDAY=WE;${UNTIL}`),
    {
        ...lecture('CS101-0316', 'Introduction to Programming (moved)', 'R1', ['t-cohen'], 'g1', { begin: berlinDate('2026-03-16', '13:00'), minutes: 90 }, ''),
        series: 'CS101',
        replaces: berlinDate('2026-03-16', '09:00'),
    },
    exam('EX-CS101', 'g1', 'R1', berlinDate('2026-07-06', '09:00')),
    exam('EX-MA201', 'g1', 'R1', berlinDate('2026-07-06', '14:00')),
    exam('EX-CS102', 'g2', 'R2', berlinDate('2026-07-06', '09:00')),
    exam('EX-SE300', 'g2', 'R2', berlinDate('2026-07-07', '00:30')),
];

/** Public holidays (skip) and exam weeks (shade). */
export const TIMETABLE_MARKINGS = [
    { id: 'good-friday', start: '2026-04-03', end: '2026-04-04', allDay: true, effect: 'skip' as const, label: 'Good Friday' },
    { id: 'easter-monday', start: '2026-04-06', end: '2026-04-07', allDay: true, effect: 'skip' as const, label: 'Easter Monday' },
    { id: 'labour-day', start: '2026-05-01', end: '2026-05-02', allDay: true, effect: 'skip' as const, label: 'Labour Day' },
    { id: 'exam-weeks', start: '2026-06-29', end: '2026-07-11', allDay: true, effect: 'shade' as const, label: 'Exam weeks' },
];

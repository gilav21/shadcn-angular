/**
 * The adapters the fixtures' owners would write: a property-name adapter for
 * the roster, function accessors plus `patch` for the timetable, epoch
 * properties for the clinic.
 */
import { defineSchedulerAdapter } from '../adapter';
import type { Appt } from './clinic-appointments';
import type { Shift } from './hospital-roster';
import type { Lecture } from './university-timetable';

export const shiftAdapter = defineSchedulerAdapter<Shift>({
    id: 'id',
    start: 'startsAt',
    end: 'endsAt',
    title: shift => `${shift.role} · ${shift.wardId}`,
    type: () => 'shift',
    dimensions: { worker: 'workerId', ward: 'wardId' },
});

/** The timetable keeps every time as a `Date`, so the scheduler hands its writes back as `Date`s. */
const asDate = (value: unknown): Date | undefined => (value instanceof Date ? value : undefined);

export const lectureAdapter = defineSchedulerAdapter<Lecture>({
    id: 'code',
    start: lecture => lecture.slot.begin,
    duration: lecture => lecture.slot.minutes,
    title: 'title',
    type: 'kind',
    dimensions: { room: 'roomIds', teacher: 'teacherIds', group: 'groupId' },
    recurrence: { rrule: 'rule', exdates: 'exdates', seriesId: 'series', recurrenceId: 'replaces' },
    patch: (lecture, change) => ({
        ...lecture,
        ...change.values,
        code: change.id ?? lecture.code,
        roomIds: change.dimensions?.['room'] ?? lecture.roomIds,
        teacherIds: change.dimensions?.['teacher'] ?? lecture.teacherIds,
        groupId: change.dimensions?.['group']?.[0] ?? lecture.groupId,
        slot: { begin: asDate(change.start) ?? lecture.slot.begin, minutes: change.durationMinutes ?? lecture.slot.minutes },
        rule: change.rrule === undefined ? lecture.rule : change.rrule ?? '',
        exdates: change.exdates === undefined ? lecture.exdates : change.exdates.map(date => asDate(date) ?? new Date(Number.NaN)),
        series: change.seriesId === undefined ? lecture.series : change.seriesId ?? undefined,
        replaces: change.recurrenceId === undefined ? lecture.replaces : asDate(change.recurrenceId),
    }),
});

export const apptAdapter = defineSchedulerAdapter<Appt>({
    id: 'apptId',
    start: 'start',
    end: 'end',
    title: 'patientName',
    type: 'kind',
    dimensions: { doctor: 'doctor' },
});

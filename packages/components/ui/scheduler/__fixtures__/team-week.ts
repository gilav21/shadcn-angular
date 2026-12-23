/**
 * A team's real-looking week, 8–14 March 2027, in Europe/Berlin: a weekday
 * standup with one day cancelled and one moved, a biweekly 1:1, an offsite
 * from Thursday to Monday, a meeting authored in Jerusalem and three meetings
 * that overlap on Wednesday at 10:00.
 */
import type { SchedulerEvent } from '../../../lib/scheduler';

const berlin = (date: string, time: string): string => `${date}T${time}:00+01:00`;

function meeting(id: string, title: string, date: string, from: string, to: string, extra: Partial<SchedulerEvent> = {}): SchedulerEvent {
    return { id, title, start: berlin(date, from), end: berlin(date, to), timeZone: 'Europe/Berlin', ...extra };
}

export const TEAM_WEEK: SchedulerEvent[] = [
    meeting('standup', 'Standup', '2027-03-01', '09:00', '09:15', {
        rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        exdates: [berlin('2027-03-09', '09:00')],
        location: 'Room Spree',
    }),
    meeting('standup-moved', 'Standup', '2027-03-11', '11:30', '11:45', {
        seriesId: 'standup',
        recurrenceId: berlin('2027-03-11', '09:00'),
    }),
    meeting('one-on-one', '1:1 Dana / Noa', '2027-02-23', '14:00', '14:45', { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', color: 'var(--chart-2)' }),
    { id: 'offsite', title: 'Team offsite', start: '2027-03-11', end: '2027-03-16', color: 'var(--chart-4)', location: 'Potsdam' },
    { id: 'partner-call', title: 'Partner call', start: '2027-03-08T16:00:00+02:00', end: '2027-03-08T17:00:00+02:00', timeZone: 'Asia/Jerusalem', color: 'var(--chart-3)' },
    meeting('design-review', 'Design review', '2027-03-10', '10:00', '11:30', { location: 'Room Havel', color: 'var(--chart-5)' }),
    meeting('hiring', 'Hiring sync', '2027-03-10', '10:00', '10:45'),
    meeting('incident', 'Incident follow-up', '2027-03-10', '10:15', '11:00', { color: 'var(--chart-2)' }),
    meeting('release', 'Release window', '2027-03-12', '22:00', '23:30', { end: berlin('2027-03-13', '01:00') }),
];

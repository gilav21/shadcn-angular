import { Meta, StoryObj, moduleMetadata } from '@storybook/angular';
import { shiftAdapter, lectureAdapter } from '../../lib/scheduler/__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE, berlin } from '../../lib/scheduler/__fixtures__/hospital-roster';
import { rosterRules, timetableRules } from '../../lib/scheduler/__fixtures__/preset-report';
import { TIMETABLE_LECTURES, TIMETABLE_MARKINGS, TIMETABLE_ZONE } from '../../lib/scheduler/__fixtures__/university-timetable';
import type { SchedulerEvent } from '../../lib/scheduler';
import { TEAM_WEEK } from './__fixtures__/team-week';
import { SchedulerComponent } from './scheduler.component';
import type { SchedulerCalendar } from './scheduler.types';
import { SchedulerDayHeaderDirective } from './sub/scheduler-day-header.directive';
import { SchedulerEventDirective } from './sub/scheduler-event.directive';
import { SchedulerNavComponent } from './sub/scheduler-nav.component';
import { SchedulerToolbarComponent } from './sub/scheduler-toolbar.component';
import { SchedulerViewSwitcherComponent } from './sub/scheduler-view-switcher.component';

const CALENDARS: SchedulerCalendar[] = [
    { id: 'team', name: 'Team', color: 'var(--chart-1)' },
    { id: 'leads', name: 'Leads', color: 'var(--chart-2)' },
];

const EVENTS: SchedulerEvent[] = TEAM_WEEK.map((event, index) => ({ ...event, calendarId: index % 3 === 0 ? 'leads' : 'team' }));

const OVERLAPPING: SchedulerEvent[] = Array.from({ length: 12 }, (...[, index]) => ({
    id: `clash-${index}`,
    title: `Meeting ${index + 1}`,
    start: `2027-03-10T10:${String(index * 2).padStart(2, '0')}:00+01:00`,
    end: '2027-03-10T12:00:00+01:00',
}));

const meta: Meta<SchedulerComponent> = {
    title: 'UI/Scheduler',
    component: SchedulerComponent,
    tags: ['autodocs'],
    decorators: [moduleMetadata({ imports: [SchedulerDayHeaderDirective, SchedulerEventDirective, SchedulerNavComponent, SchedulerToolbarComponent, SchedulerViewSwitcherComponent] })],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: 'Calendar over your own objects: day, week, work week, N-day, month, year and agenda views, with time zones, recurrence and opt-in conflict rules. It displays and navigates; it does not edit.',
            },
        },
    },
    argTypes: {
        view: { control: 'select', options: ['day', 'week', 'workWeek', 'days', 'month', 'year', 'agenda'], description: 'The view shown.' },
        date: { control: 'text', description: 'The day the view is built around: `YYYY-MM-DD` or an instant.' },
        sidePanel: { control: 'boolean', description: 'Mini month and calendar list beside the views.' },
        showWeekNumbers: { control: 'boolean', description: 'ISO week numbers in the month view.' },
        showSkipped: { control: 'boolean', description: 'Draws occurrences a `skip` marking cancels as ghosts.' },
        dayCount: { control: { type: 'number', min: 1, max: 7 }, description: 'Days of the `days` view.' },
        mobileDayCount: { control: { type: 'number', min: 1, max: 7 }, description: 'Most columns of the `days` view while narrow.' },
        mobileView: { control: 'select', options: ['day', 'days', 'month', 'agenda'], description: 'The view a narrow scheduler opens in.' },
        agendaDays: { control: 'number', description: 'Days the agenda lists.' },
        slotDuration: { control: 'number', description: 'Minutes per slot.' },
        hourHeight: { control: 'number', description: 'Pixels per hour row. Default: from the density.' },
        minTime: { control: 'text', description: 'First time of the grid, `HH:mm`.' },
        maxTime: { control: 'text', description: 'Last time of the grid, `HH:mm`.' },
        scrollTime: { control: 'text', description: '`HH:mm` at the top of the grid when it opens.' },
        workingHours: { control: 'object', description: '`{ start, end }` as `HH:mm`; the rest is shaded.' },
        workingDays: { control: 'object', description: '0 = Sunday. Default: the days outside the locale’s weekend.' },
        weekStartsOn: { control: 'select', options: [0, 1, 2, 3, 4, 5, 6], description: '0 = Sunday. Default: the locale’s.' },
        timeZone: { control: 'text', description: 'IANA zone the calendar is drawn in.' },
        secondaryTimeZone: { control: 'text', description: 'A second hour gutter in this zone.' },
        locale: { control: 'select', options: ['en', 'he', 'ar', 'de', 'fr', 'es', 'ja', 'zh', 'ru', 'pt'], description: 'Locale key or a custom locale object; `he` and `ar` turn right-to-left.' },
        views: { control: 'object', description: 'The views the switcher offers.' },
        items: { control: 'object', description: 'Your own objects.' },
        calendars: { control: 'object', description: 'Calendars the items belong to.' },
        class: { control: 'text', description: 'Extra classes merged onto the host.' },
    },
    args: {
        items: EVENTS,
        calendars: CALENDARS,
        view: 'week',
        date: '2027-03-10',
        sidePanel: true,
        showWeekNumbers: false,
        showSkipped: false,
        dayCount: 3,
        mobileDayCount: 3,
        mobileView: 'days',
        agendaDays: 30,
        slotDuration: 30,
        minTime: '00:00',
        maxTime: '24:00',
        scrollTime: '08:00',
        workingHours: { start: '09:00', end: '17:00' },
        timeZone: 'Europe/Berlin',
        locale: 'en',
        class: '',
    },
};

export default meta;
type Story = StoryObj<SchedulerComponent>;

const render: NonNullable<Story['render']> = args => ({
    props: args,
    template: `
    <ui-scheduler
        [items]="items" [calendars]="calendars" [view]="view" [date]="date" [views]="views || ['day','week','workWeek','days','month','year','agenda']"
        [sidePanel]="sidePanel" [showWeekNumbers]="showWeekNumbers" [showSkipped]="showSkipped" [dayCount]="dayCount"
        [mobileDayCount]="mobileDayCount" [mobileView]="mobileView" [agendaDays]="agendaDays" [slotDuration]="slotDuration"
        [hourHeight]="hourHeight" [minTime]="minTime" [maxTime]="maxTime" [scrollTime]="scrollTime" [workingHours]="workingHours"
        [workingDays]="workingDays" [weekStartsOn]="weekStartsOn" [timeZone]="timeZone" [secondaryTimeZone]="secondaryTimeZone"
        [locale]="locale" [class]="class" />`,
});

/** Interactive playground — the common inputs are wired to the Controls panel. */
export const Playground: Story = { render };
export const Day: Story = { args: { view: 'day' }, render };
export const WorkWeek: Story = { args: { view: 'workWeek' }, render };
export const ThreeDays: Story = { args: { view: 'days' }, render };
export const Month: Story = { args: { view: 'month', showWeekNumbers: true }, render };
export const Year: Story = { args: { view: 'year' }, render };
export const Agenda: Story = { args: { view: 'agenda' }, render };
export const Empty: Story = { args: { items: [], calendars: [], sidePanel: false }, render };
export const ManyOverlaps: Story = { args: { items: OVERLAPPING, view: 'day' }, render };
export const Dense: Story = { args: { hourHeight: 32, slotDuration: 60 }, render };
export const Hebrew: Story = { args: { locale: 'he', secondaryTimeZone: 'America/New_York' }, render };
export const Dark: Story = {
    render,
    decorators: [story => {
        const content = story();
        return { ...content, template: `<div class="dark bg-background text-foreground">${content.template}</div>` };
    }],
};

export const CustomTemplates: Story = {
    render: () => ({
        props: { items: EVENTS },
        template: `
        <ui-scheduler [items]="items" date="2027-03-10" timeZone="Europe/Berlin" scrollTime="08:00">
            <ng-template uiSchedulerEvent let-occurrence>
                <span class="block truncate font-semibold">★ {{ occurrence.item.title }}</span>
            </ng-template>
            <ng-template uiSchedulerDayHeader let-day>
                <span class="text-xs uppercase">{{ day.weekday }}</span> <strong>{{ day.dayOfMonth }}</strong>
            </ng-template>
        </ui-scheduler>`,
    }),
};

/** A hospital rota in its own data shape, with rules: conflicts are marked and listed. */
export const RosterWithViolations: Story = {
    render: () => ({
        props: {
            items: ROSTER_SHIFTS,
            adapter: shiftAdapter,
            rules: rosterRules(),
            markings: [ROSTER_VACATION],
            zone: ROSTER_ZONE,
        },
        template: `<ui-scheduler sidePanel [items]="items" [adapter]="adapter" [rules]="rules" [markings]="markings"
            date="2026-03-18" [timeZone]="zone" sideList="ward" colorBy="ward" />`,
    }),
};

/** A university timetable: room capacity and teacher rules, holidays and exam weeks. */
export const TimetableWithViolations: Story = {
    render: () => ({
        props: {
            items: TIMETABLE_LECTURES,
            adapter: lectureAdapter,
            rules: timetableRules(),
            markings: TIMETABLE_MARKINGS,
            zone: TIMETABLE_ZONE,
        },
        template: `<ui-scheduler sidePanel showSkipped [items]="items" [adapter]="adapter" [rules]="rules" [markings]="markings"
            view="month" date="2026-04-06" [timeZone]="zone" sideList="room" />`,
    }),
};

/** A toolbar of your own: it chooses what it holds; `views` on the scheduler limits what can be opened. */
export const CustomToolbar: Story = {
    render: () => ({
        props: { items: EVENTS },
        template: `
        <ui-scheduler [items]="items" date="2027-03-10" timeZone="Europe/Berlin" view="workWeek" [views]="['workWeek', 'month', 'agenda']">
            <ui-scheduler-toolbar>
                <ui-scheduler-nav />
                <ui-scheduler-view-switcher />
            </ui-scheduler-toolbar>
        </ui-scheduler>`,
    }),
};

/** Days picked one by one, side by side. */
export const SeparateDays: Story = {
    render: () => ({
        props: { items: EVENTS, picked: ['2027-03-08', '2027-03-10', '2027-03-12'] },
        template: `<ui-scheduler sidePanel [items]="items" view="day" date="2027-03-10" [selectedDays]="picked" timeZone="Europe/Berlin" scrollTime="08:00" />`,
    }),
};

/** `overlap` marks a worker booked twice; `blocks` closes a period to booking. */
export const OverlapAndBlocks: Story = {
    render: () => ({
        props: {
            items: ROSTER_SHIFTS,
            adapter: shiftAdapter,
            overlap: { worker: 'block' },
            blocks: [{ start: berlin(18, 12), end: berlin(18, 15), label: 'Fire drill' }],
            zone: ROSTER_ZONE,
        },
        template: `<ui-scheduler [items]="items" [adapter]="adapter" [overlap]="overlap" [blocks]="blocks"
            view="day" date="2026-03-18" [timeZone]="zone" scrollTime="08:00" />`,
    }),
};

/** One ward only, coloured by worker, with the loaded dates said so partial figures are labelled. */
export const FilteredAndColored: Story = {
    render: () => ({
        props: {
            items: ROSTER_SHIFTS,
            adapter: shiftAdapter,
            rules: rosterRules(),
            filter: { ward: ['ward-a'] },
            loaded: { start: new Date(berlin(16, 0)), end: new Date(berlin(28, 0)) },
            zone: ROSTER_ZONE,
        },
        template: `<ui-scheduler [items]="items" [adapter]="adapter" [rules]="rules" [filter]="filter" colorBy="worker"
            [loadedRange]="loaded" date="2026-03-18" [timeZone]="zone" />`,
    }),
};

/** Lesson periods in place of equal slots, with classes of your own on items and slots. */
export const TimeSlotsAndClasses: Story = {
    render: () => ({
        props: {
            items: TIMETABLE_LECTURES,
            adapter: lectureAdapter,
            periods: [
                { label: '1st', start: '09:00', end: '10:30' },
                { label: '2nd', start: '10:45', end: '12:15' },
                { label: '3rd', start: '13:00', end: '14:30' },
                { label: '4th', start: '14:45', end: '16:15' },
            ],
            itemClass: (occurrence: { item: { teacherIds: string[] } }) => (occurrence.item.teacherIds.length > 1 ? 'italic' : ''),
            slotClass: (slot: { start: Date }) => (slot.start.getUTCDay() === 5 ? 'bg-muted' : ''),
            zone: TIMETABLE_ZONE,
        },
        template: `<ui-scheduler [items]="items" [adapter]="adapter" [timeSlots]="periods" [itemClass]="itemClass" [slotClass]="slotClass"
            view="workWeek" date="2026-03-03" [timeZone]="zone" />`,
    }),
};

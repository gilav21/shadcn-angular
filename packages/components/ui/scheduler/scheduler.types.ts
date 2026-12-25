import type { Occurrence, TimeValue } from '../../lib/scheduler';

/** What the scheduler shows. */
export type SchedulerView = 'day' | 'week' | 'workWeek' | 'days' | 'month' | 'year' | 'agenda';

/** A calendar items belong to (the adapter's `calendar` dimension). */
export interface SchedulerCalendar {
    id: string;
    name: string;
    color?: string;
    /** Default: `true`. */
    visible?: boolean;
}

/** A visible period: `end` is exclusive. */
export interface SchedulerRange {
    start: Date;
    end: Date;
}

/** An item was activated with a click, a tap or the keyboard. */
export interface SchedulerEventClick<T> {
    occurrence: Occurrence<T>;
    nativeEvent: Event;
}

/** An empty slot, or a day of the all-day row, was activated. `end` is exclusive. */
export interface SchedulerSlotClick {
    start: Date;
    end: Date;
    allDay: boolean;
}

/** A period nothing can be booked in; with `dimension` and `keys`, only for those (one worker's vacation). */
export interface SchedulerBlock {
    start: TimeValue;
    end: TimeValue;
    label?: string;
    dimension?: string;
    keys?: readonly string[];
}

/** A named period of the time grid (a lesson, a sitting), as wall-clock `HH:mm`. */
export interface SchedulerTimeSlot {
    label: string;
    start: string;
    end: string;
}

/** Per dimension, the only keys to show: `{ worker: ['w-3'] }`. */
export type SchedulerFilter = Readonly<Record<string, readonly string[]>>;

/** A slot of the grid, as handed to `slotClass`. */
export interface SchedulerSlot {
    start: Date;
    end: Date;
    allDay: boolean;
}

/** Working hours as wall-clock `HH:mm`. */
export interface SchedulerHours {
    start: string;
    end: string;
}

/** A column header, as handed to the `uiSchedulerDayHeader` template. */
export interface SchedulerDay {
    /** The calendar date, `YYYY-MM-DD`. */
    iso: string;
    /** Localized short weekday and day of month, e.g. `Mon 8`. */
    label: string;
    weekday: string;
    dayOfMonth: string;
    isToday: boolean;
}

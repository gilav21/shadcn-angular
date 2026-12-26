import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { UI_LOCALE_ID } from '../../../../../packages/components/lib/i18n';
import { SCHEDULER_EVENT_ADAPTER, defineSchedulerAdapter, maxMinutesPerPeriod } from '../../../../../packages/components/lib/scheduler';
import type { SchedulerEvent, SchedulerItemType } from '../../../../../packages/components/lib/scheduler';
import {
  CodeBlockComponent,
  SchedulerComponent,
  SchedulerDayHeaderDirective,
  SchedulerEventDirective,
  SchedulerNavComponent,
  SchedulerToolbarComponent,
  SchedulerViewSwitcherComponent,
  SchedulerItemDirective,
  SwitchComponent,
  type SchedulerCalendar,
  type SchedulerSlotClick,
  type SchedulerView,
} from '../../../../../packages/components/ui';
import { SCHEDULER_DEMO_LOCALES } from './scheduler-demo.locales';

interface Shift {
  id: string;
  nurse: string;
  ward: string;
  from: string;
  to: string;
  kind: 'day' | 'night' | 'oncall';
}

/** A wall-clock time `offset` days after this week's Monday, so the demo always opens on data. */
function thisWeek(offset: number, time: string): string {
  const date = new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + offset);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return time ? `${day}T${time}:00` : day;
}

function meeting(id: string, title: string, day: number, from: string, to: string, extra: Partial<SchedulerEvent> = {}): SchedulerEvent {
  return { id, title, start: thisWeek(day, from), end: thisWeek(day, to), ...extra };
}

type Moment = readonly [day: number, time: string];

const shift = (id: string, nurse: string, ward: string, kind: Shift['kind'], from: Moment, to: Moment): Shift =>
  ({ id, nurse, ward, kind, from: thisWeek(...from), to: thisWeek(...to) });

@Component({
  selector: 'app-scheduler-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SchedulerComponent, SchedulerDayHeaderDirective, SchedulerEventDirective, SchedulerNavComponent, SchedulerToolbarComponent, SchedulerViewSwitcherComponent, SchedulerItemDirective, SwitchComponent, CodeBlockComponent],
  template: `
    <section class="space-y-4">
      <h2 id="scheduler" class="scroll-m-20 text-2xl font-semibold">{{ t().title }}</h2>
      <p class="text-muted-foreground">{{ t().description }}</p>

      <h3 class="mt-4 font-semibold">{{ t().basicHeading }}</h3>
      <p class="text-muted-foreground text-sm">{{ t().basicDescription }}</p>
      <ui-switch [(checked)]="secondZone" [ariaLabel]="t().secondZone" />
      <span class="ms-2 text-sm">{{ t().secondZone }}</span>
      <ui-scheduler
        sidePanel
        showWeekNumbers
        [items]="events"
        [calendars]="calendars"
        [(view)]="view"
        [(date)]="date"
        [secondaryTimeZone]="secondZone() ? 'America/New_York' : undefined"
        (eventClick)="last.set($event.occurrence.item.title)"
        (slotClick)="slot($event)"
      />
      <p class="text-sm" aria-live="polite"><strong>{{ t().lastAction }}:</strong> {{ last() || t().nothingYet }}</p>
      <ui-code-block [code]="snippets.basic" language="html" />

      <h3 class="mt-4 font-semibold">{{ t().ownDataHeading }}</h3>
      <p class="text-muted-foreground text-sm">{{ t().ownDataDescription }}</p>
      <ui-scheduler
        [items]="shifts"
        [adapter]="shiftAdapter"
        [itemTypes]="shiftTypes"
        view="days"
        [dayCount]="3"
        [slotDuration]="60"
        scrollTime="06:00"
        (eventClick)="last.set($event.occurrence.item.nurse)"
      >
        <ng-template uiSchedulerItem="oncall" [uiSchedulerItemOf]="shiftAdapter" let-occurrence>
          <span class="block truncate font-medium">☎ {{ occurrence.item.nurse }}</span>
          <span class="text-muted-foreground block truncate">{{ occurrence.item.ward }}</span>
        </ng-template>
      </ui-scheduler>
      <ui-code-block [code]="snippets.ownData" language="typescript" />

      <h3 class="mt-4 font-semibold">{{ t().rulesHeading }}</h3>
      <p class="text-muted-foreground text-sm">{{ t().rulesDescription }}</p>
      <ui-scheduler
        sidePanel
        [items]="rota"
        [adapter]="shiftAdapter"
        [itemTypes]="shiftTypes"
        [rules]="rotaRules"
        [overlap]="{ worker: 'block' }"
        [blocks]="closed"
        scrollTime="06:00"
        (eventClick)="last.set($event.occurrence.item.nurse)"
        (slotClick)="slot($event)"
      />
      <ui-code-block [code]="snippets.rules" language="typescript" />

      <h3 class="mt-4 font-semibold">{{ t().customHeading }}</h3>
      <p class="text-muted-foreground text-sm">{{ t().customDescription }}</p>
      <ui-scheduler [items]="events" view="workWeek" [views]="['workWeek', 'month', 'agenda']" scrollTime="08:00">
        <ui-scheduler-toolbar>
          <ui-scheduler-nav />
          <ui-scheduler-view-switcher />
        </ui-scheduler-toolbar>
        <ng-template uiSchedulerDayHeader let-day>
          <span class="text-muted-foreground text-xs uppercase">{{ day.weekday }}</span>
          <strong class="ms-1">{{ day.dayOfMonth }}</strong>
        </ng-template>
        <ng-template [uiSchedulerEvent]="eventAdapter" let-occurrence>
          <span class="block truncate font-semibold">★ {{ occurrence.item.title }}</span>
        </ng-template>
      </ui-scheduler>
      <ui-code-block [code]="snippets.custom" language="html" />
    </section>
  `,
})
export class SchedulerDemoComponent {
  private readonly localeId = inject(UI_LOCALE_ID);
  protected readonly t = computed(() => SCHEDULER_DEMO_LOCALES[this.localeId()] ?? SCHEDULER_DEMO_LOCALES['en']);

  protected readonly view = signal<SchedulerView>('week');
  protected readonly date = signal<Date | string>(new Date());
  protected readonly secondZone = signal(false);
  protected readonly last = signal('');

  protected slot(click: SchedulerSlotClick): void {
    this.last.set(click.allDay ? click.start.toLocaleDateString() : click.start.toLocaleString());
  }

  protected readonly calendars: SchedulerCalendar[] = [
    { id: 'team', name: 'Team', color: 'var(--chart-1)' },
    { id: 'leads', name: 'Leads', color: 'var(--chart-2)' },
    { id: 'partners', name: 'Partners', color: 'var(--chart-3)' },
  ];

  protected readonly events: SchedulerEvent[] = [
    meeting('standup', 'Standup', -7, '09:00', '09:15', { calendarId: 'team', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', location: 'Room Spree' }),
    meeting('design-review', 'Design review', 2, '10:00', '11:30', { calendarId: 'team', location: 'Room Havel', color: 'var(--chart-5)' }),
    meeting('hiring', 'Hiring sync', 2, '10:00', '10:45', { calendarId: 'leads' }),
    meeting('incident', 'Incident follow-up', 2, '10:15', '11:00', { calendarId: 'team', color: 'var(--chart-2)' }),
    meeting('partner', 'Partner call', 0, '16:00', '17:00', { calendarId: 'partners', timeZone: 'Asia/Jerusalem', color: 'var(--chart-3)' }),
    meeting('one-on-one', '1:1 Dana / Noa', 1, '14:00', '14:45', { calendarId: 'leads', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', color: 'var(--chart-2)' }),
    meeting('release', 'Release window', 4, '22:00', '23:30', { calendarId: 'team', end: thisWeek(5, '01:00'), color: 'var(--chart-4)' }),
    { id: 'offsite', calendarId: 'team', title: 'Team offsite', start: thisWeek(3, ''), end: thisWeek(8, ''), color: 'var(--chart-4)' },
    meeting('lunch', 'Team lunch', 3, '12:30', '13:30', { calendarId: 'team', location: 'Canteen' }),
  ];

  protected readonly shiftAdapter = defineSchedulerAdapter<Shift>({
    id: 'id',
    start: 'from',
    end: 'to',
    type: 'kind',
    dimensions: { worker: 'nurse' },
    title: item => `${item.nurse} · ${item.ward}`,
    patch: (item, changes) => ({ ...item, ...changes.values }),
  });

  protected readonly shiftTypes: SchedulerItemType<Shift>[] = [
    { id: 'day', label: 'Day', color: 'var(--chart-2)' },
    { id: 'night', label: 'Night', color: 'var(--chart-5)' },
    { id: 'oncall', label: 'On call', color: 'var(--chart-1)' },
  ];

  protected readonly shifts: Shift[] = [0, 1, 2, 3, 4, 5, 6].flatMap(day => [
    shift(`early-${day}`, 'Dana Levi', 'Ward A', 'day', [day, '07:00'], [day, '15:00']),
    shift(`late-${day}`, 'Noa Cohen', 'Ward B', 'day', [day, '13:00'], [day, '21:00']),
    shift(`night-${day}`, 'Amir Katz', 'ICU', 'night', [day, '21:00'], [day + 1, '07:00']),
    shift(`call-${day}`, 'Yael Peretz', 'ICU', 'oncall', [day, '09:00'], [day, '12:00']),
  ]);

  /** A week's rota with two mistakes: Dana is booked twice on Wednesday, and works more than 45 hours. */
  protected readonly rota: Shift[] = [
    ...[0, 1, 2, 3, 4, 5].map(day => shift(`dana-${day}`, 'Dana Levi', 'Ward A', 'day', [day, '07:00'], [day, '15:00'])),
    ...[0, 1, 2, 3, 4].map(day => shift(`amir-${day}`, 'Amir Katz', 'ICU', 'night', [day, '21:00'], [day + 1, '05:00'])),
    shift('dana-extra', 'Dana Levi', 'ICU', 'oncall', [2, '13:00'], [2, '18:00']),
  ];

  protected readonly rotaRules = [maxMinutesPerPeriod<Shift>({ id: 'weekly-hours', label: 'Weekly hours', dimension: 'worker', period: 'week', max: 45 * 60 })];

  protected readonly closed = [{ start: thisWeek(3, '16:00'), end: thisWeek(3, '18:00'), label: 'Fire drill' }];

  protected readonly eventAdapter = SCHEDULER_EVENT_ADAPTER;

  protected readonly snippets = {
    custom: `<!-- import { SCHEDULER_EVENT_ADAPTER } from '@/lib/scheduler';
     eventAdapter = SCHEDULER_EVENT_ADAPTER; -->
<ui-scheduler [items]="events" view="workWeek" [views]="['workWeek', 'month', 'agenda']">
  <ui-scheduler-toolbar>
    <ui-scheduler-nav />
    <ui-scheduler-view-switcher />
  </ui-scheduler-toolbar>
  <ng-template uiSchedulerDayHeader let-day>{{ day.weekday }} {{ day.dayOfMonth }}</ng-template>
  <ng-template [uiSchedulerEvent]="eventAdapter" let-occurrence>★ {{ occurrence.item.title }}</ng-template>
</ui-scheduler>`,
    rules: `const rules = [maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 45 * 60 })];

// <ui-scheduler [items]="shifts" [adapter]="shiftAdapter" [rules]="rules"
//   [overlap]="{ worker: 'block' }" [blocks]="closed" (violationsChange)="report($event)" />`,
    basic: `<ui-scheduler
  [items]="events"
  [(view)]="view"
  [(date)]="date"
  [calendars]="calendars"
  sidePanel
  secondaryTimeZone="America/New_York"
  (rangeChange)="load($event)"
  (eventClick)="open($event.occurrence.item)" />`,
    ownData: `shiftAdapter = defineSchedulerAdapter<Shift>({
  id: 'id', start: 'from', end: 'to', type: 'kind',
  title: shift => \`\${shift.nurse} · \${shift.ward}\`,
  patch: (shift, changes) => ({ ...shift, ...changes.values }),
});

// <ui-scheduler [items]="shifts" [adapter]="shiftAdapter" [itemTypes]="types" />`,
  };
}

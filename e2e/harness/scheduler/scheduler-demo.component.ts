import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SchedulerComponent, type SchedulerCalendar } from '@/components/ui/scheduler';

@Component({
    selector: 'app-scheduler-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SchedulerComponent],
    template: `
        <main class="p-8">
            <ui-scheduler data-testid="root" sidePanel [items]="items" [calendars]="calendars" date="2027-03-10" />
        </main>
    `,
})
export class SchedulerDemoComponent {
    protected readonly calendars: SchedulerCalendar[] = [
        { id: 'team', name: 'Team' },
        { id: 'leads', name: 'Leads' },
    ];

    protected readonly items = [
        ...['Standup', 'Design review', 'Hiring sync', 'Incident follow-up', 'Team lunch', 'Retro'].map((title, index) => ({
            id: `busy-${index}`,
            title,
            calendarId: 'team',
            start: `2027-03-10T${String(9 + index).padStart(2, '0')}:00:00`,
            end: `2027-03-10T${String(9 + index).padStart(2, '0')}:45:00`,
        })),
        { id: 'leads', title: 'Budget call', calendarId: 'leads', start: '2027-03-11T10:00:00', end: '2027-03-11T11:00:00' },
    ];
}

import { Meta, StoryObj, moduleMetadata } from '@storybook/angular';
import { DateRangePickerComponent } from './sub/date-range-picker.component';
import { CalendarComponent } from '../calendar';
import { FormsModule } from '@angular/forms';

const today = new Date();
const inDays = (days: number): Date => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
const isWeekend = (date: Date): boolean => date.getDay() === 0 || date.getDay() === 6;

const meta: Meta<DateRangePickerComponent> = {
    title: 'UI/DateRangePicker',
    component: DateRangePickerComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [DateRangePickerComponent, CalendarComponent, FormsModule],
        }),
    ],
    argTypes: {
        placeholder: { control: 'text', description: 'Placeholder text shown in the trigger button when no range is selected.' },
        disabled: { control: 'boolean', description: 'Disables the trigger button and popup interaction.' },
        showTime: { control: 'boolean', description: 'Adds hour/minute range selection to the calendar popup and keeps it open after picking a range.' },
        locale: {
            control: 'select',
            options: ['en', 'he', 'ar', 'de', 'fr', 'es', 'ja', 'zh', 'ru', 'pt'],
            description: 'Locale used to format the selected date/time range label.',
        },
        class: { control: 'text', description: 'Extra classes merged onto the trigger button.' },
        min: { control: 'object', description: 'Earliest selectable day (`Date` or `YYYY-MM-DD`).' },
        max: { control: 'object', description: 'Latest selectable day (`Date` or `YYYY-MM-DD`).' },
        disabledDate: { control: false, description: 'Predicate returning `true` for a day that cannot be selected.' },
        yearRange: { control: 'object', description: '`{ from, to }` years offered by the year select. Derived from `min` / `max` when unset.' },
    },
    args: {
        // Unset: the placeholder comes from the locale dictionary.
        placeholder: undefined,
        disabled: false,
        showTime: false,
        locale: 'en',
        class: '',
    },
};

export default meta;
type Story = StoryObj<DateRangePickerComponent>;

const TEMPLATE = `
    <ui-date-range-picker
        [placeholder]="placeholder"
        [disabled]="disabled"
        [showTime]="showTime"
        [locale]="locale"
        [class]="class"
        [min]="min"
        [max]="max"
        [disabledDate]="disabledDate"
        [yearRange]="yearRange">
    </ui-date-range-picker>`;

const render: NonNullable<Story['render']> = (args) => ({
    props: args,
    template: TEMPLATE,
});

export const Playground: Story = { render };

export const Default: Story = {
    render: (args) => ({
        props: args,
        template: `<ui-date-range-picker [placeholder]="placeholder" [disabled]="disabled"></ui-date-range-picker>`,
    }),
};

export const showTime: Story = {
    args: {
        showTime: true,
        placeholder: 'Pick date & time range',
    },
    render,
};

export const HebrewRTL: Story = {
    args: {
        showTime: true,
        placeholder: 'בחר טווח תאריכים ושעה',
        locale: 'he',
    },
    render: (args) => ({
        props: args,
        template: `
    <ui-date-range-picker
        [placeholder]="placeholder"
        [disabled]="disabled"
        [showTime]="showTime"
        [locale]="locale"
        [class]="class"
        dir="rtl">
    </ui-date-range-picker>`,
    }),
};

export const Disabled: Story = {
    args: { disabled: true },
    render,
};

/** Only weekdays within the next two months can be picked. */
export const ConstrainedDates: Story = {
    args: { min: inDays(0), max: inDays(60), disabledDate: isWeekend },
    render,
};

export const LocalizedPlaceholder: Story = {
    args: { locale: 'de' },
    render,
};

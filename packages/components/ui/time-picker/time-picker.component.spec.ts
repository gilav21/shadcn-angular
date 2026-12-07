// `time-picker` — `specs/form-controls-small-spec.md` T-3, UC-1, UC-2, R-2, R-3.
//
// Every assertion here goes through the DOM. The `currency-input` round taught
// that a test calling `onBlur()` directly proves the method works and says
// nothing about whether anything ever calls it.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Component, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TimePickerComponent } from './time-picker.component';
import type { TimeSegmentKind } from './time-picker.format';

/**
 * The group's accessible description as a screen reader resolves it: the text
 * of every element its `aria-describedby` points at, in order. Whitespace is
 * collapsed to plain spaces because `Intl` puts a narrow no-break space before
 * "PM" in newer ICU versions, and a reader treats it as a space.
 */
function describedText(group: HTMLElement): string {
    const ids = (group.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    return ids
        .map(id => group.ownerDocument.getElementById(id)?.textContent ?? '')
        .join(' ')
        .replaceAll(/\s+/g, ' ')
        .trim();
}

@Component({
    standalone: true,
    imports: [TimePickerComponent],
    template: `
    <ui-time-picker
      [(value)]="time"
      [locale]="locale()"
      [withSeconds]="withSeconds()"
      [disabled]="disabled()"
    />
  `,
})
class HostComponent {
    readonly time = signal<string | null>(null);
    readonly locale = signal('en-US');
    readonly withSeconds = signal(false);
    readonly disabled = signal(false);
}

@Component({
    standalone: true,
    imports: [TimePickerComponent, ReactiveFormsModule],
    template: `<ui-time-picker [formControl]="control" locale="en-GB" />`,
})
class ReactiveHostComponent {
    readonly control = new FormControl<string | null>(null);
}

describe('TimePickerComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    function segments(): HTMLInputElement[] {
        return [...fixture.nativeElement.querySelectorAll('[data-slot="time-picker-segment"]')];
    }

    function segment(kind: TimeSegmentKind): HTMLInputElement {
        return fixture.nativeElement.querySelector(
            `[data-slot="time-picker-segment"][data-segment="${kind}"]`,
        );
    }

    function period(): HTMLButtonElement | null {
        return fixture.nativeElement.querySelector('[data-slot="time-picker-period"]');
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    async function typeInto(kind: TimeSegmentKind, text: string): Promise<void> {
        const field = segment(kind);
        field.value = text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
    }

    /** One keystroke into a segment, the way a browser reports it: the segment is focused first, and only the digit is named. */
    async function key(kind: TimeSegmentKind, digit: string): Promise<void> {
        const field = segment(kind);
        if (document.activeElement !== field) field.focus();
        field.value += digit;
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: digit }));
        await settle();
    }

    /** Backspace at the end of a segment. */
    async function backspace(kind: TimeSegmentKind): Promise<void> {
        const field = segment(kind);
        field.focus();
        field.value = field.value.slice(0, -1);
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        await settle();
    }

    async function press(kind: TimeSegmentKind, key: string): Promise<void> {
        segment(kind).dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        await settle();
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        await settle();
    });

    afterEach(() => fixture.destroy());

    describe('the conformance contract', () => {
        it('emits through the two-way binding on a user edit', async () => {
            await typeInto('hour', '9');
            await typeInto('minute', '5');
            expect(host.time()).toBe('09:05');
        });

        /** Risk R-3 — a form writing in must not look like a user typing. */
        it('does NOT emit when a value is written in from outside', async () => {
            const control = fixture.debugElement.children[0]
                .componentInstance as TimePickerComponent;
            let emissions = 0;
            control.value.subscribe(() => emissions++);

            control.writeValue('14:30');
            await settle();

            expect(emissions).toBe(0);
        });
    });

    describe('the value is HH:mm, 24-hour', () => {
        /** UC-2: the same instant, entered in two locales, is one value. */
        it('is the same string whichever locale entered it', async () => {
            await typeInto('hour', '9');
            await typeInto('minute', '5');
            period()!.click();
            await settle();
            const american = host.time();
            // Stored 24-hour even though it renders 12-hour.
            expect(american).toBe('21:05');

            host.locale.set('de-DE');
            host.time.set(null);
            await settle();
            await typeInto('hour', '21');
            await typeInto('minute', '5');

            expect(host.time()).toBe(american);
        });

        it('widens to HH:mm:ss only when asked', async () => {
            host.withSeconds.set(true);
            await settle();
            await typeInto('hour', '9');
            await typeInto('minute', '5');
            await typeInto('second', '9');

            expect(host.time()).toBe('09:05:09');
        });

        it('renders a written value across its segments', async () => {
            host.time.set('14:30');
            await settle();

            expect(segment('hour').value).toBe('2');
            expect(segment('minute').value).toBe('30');
            expect(period()!.textContent!.trim()).toBe('PM');
        });

        it('ignores a value that is not a time', async () => {
            host.time.set('25:99');
            await settle();
            expect(segments().every(field => field.value === '')).toBe(true);
        });
    });

    /**
     * An hour with no minute is not a time. The value staying null is what
     * `<input type="time">` does; the *digit surviving* is the part that broke
     * first — the null commit echoed back through the model and wiped it.
     */
    describe('an incomplete entry', () => {
        it('holds no value until both hour and minute are set', async () => {
            await typeInto('hour', '9');
            expect(host.time()).toBeNull();
        });

        it('keeps the digit that was typed', async () => {
            await typeInto('hour', '9');
            expect(segment('hour').value).toBe('9');
        });

        it('goes back to no value when a segment is emptied', async () => {
            host.time.set('09:05');
            await settle();
            await typeInto('minute', '');

            expect(host.time()).toBeNull();
        });

        it('keeps the time when only the seconds are emptied, reading them as zero', async () => {
            host.withSeconds.set(true);
            host.time.set('09:05:09');
            await settle();
            await typeInto('second', '');

            expect(host.time()).toBe('09:05:00');
        });
    });

    describe('what the locale decides', () => {
        it('shows a meridiem in a 12-hour locale and not in a 24-hour one', async () => {
            expect(period()).not.toBeNull();

            host.locale.set('en-GB');
            await settle();
            expect(period()).toBeNull();
        });

        it('shows 24-hour digits in a 24-hour locale', async () => {
            host.locale.set('en-GB');
            host.time.set('14:30');
            await settle();

            expect(segment('hour').value).toBe('14');
        });

        /**
         * R-2, corrected by measurement: h:m:s never reorders, but zh-TW puts
         * the meridiem first (下午9:05). That is what a hard-coded layout gets
         * wrong, so it is asserted on DOM order rather than on a data array.
         */
        it('puts the meridiem where the locale puts it, in the DOM', async () => {
            const slots = (): string[] =>
                [
                    ...fixture.nativeElement.querySelectorAll(
                        '[data-slot="time-picker-segment"],[data-slot="time-picker-period"]',
                    ),
                ].map((el: HTMLElement) => el.dataset['segment'] ?? 'dayPeriod');

            expect(slots()).toEqual(['hour', 'minute', 'dayPeriod']);

            host.locale.set('zh-TW');
            await settle();
            expect(slots()).toEqual(['dayPeriod', 'hour', 'minute']);
        });

        it('names the halves of the day as the locale names them', async () => {
            host.time.set('21:05');
            host.locale.set('ar-EG');
            await settle();

            expect(period()!.textContent!.trim()).toBe('م');
        });

        /** R-1: an Arabic locale renders Arabic-Indic digits. */
        it('renders the locale’s own digits', async () => {
            host.locale.set('ar-EG');
            host.time.set('09:05');
            await settle();

            expect(segment('minute').value).toBe('٠٥');
        });

        it('reads back the digits it rendered', async () => {
            host.locale.set('ar-EG');
            await settle();
            await typeInto('hour', '٩');
            await typeInto('minute', '٣٠');

            expect(host.time()).toBe('09:30');
        });

        /**
         * No locale reads a clock right-to-left, so the group is explicitly
         * LTR — otherwise an RTL page renders 23:05 as 05:23.
         */
        it('lays the segments out left-to-right whatever the page does', () => {
            const group = fixture.nativeElement.querySelector('[data-slot="time-picker"]');
            expect(group.getAttribute('dir')).toBe('ltr');
        });
    });

    describe('typing', () => {
        it('clamps an hour above the maximum', async () => {
            host.locale.set('en-GB');
            await settle();
            await typeInto('hour', '99');
            await typeInto('minute', '0');

            expect(host.time()).toBe('23:00');
        });

        // The model clamped correctly while the box kept the stray keystrokes whenever the clamp landed on the value
        // already shown, so this asserts what is on screen, from the shown maximum and from a run of digits.
        it.each([
            { name: 'a third digit after the maximum', typed: '594' },
            { name: 'a run of seven digits', typed: '1234567' },
            { name: 'letters only', typed: 'lasd' },
        ])('shows only a valid two-digit minute after $name', async ({ typed }) => {
            host.locale.set('en-GB');
            host.time.set('14:59');
            await settle();

            await typeInto('minute', typed);

            expect(segment('minute').value).toBe('59');
            expect(host.time()).toBe('14:59');
        });
    });

    /**
     * Key by key, as a native time field reads it: each digit means something
     * given the ones typed since the segment was focused, not given the text the
     * field happens to show.
     */
    describe('typing key by key', () => {
        it('keeps a leading 0 waiting for the digit that follows it', async () => {
            await key('hour', '0');
            await key('hour', '9');
            await key('minute', '0');
            await key('minute', '5');

            expect(host.time()).toBe('09:05');
        });

        it('starts a segment over when the next digit would take it past its maximum', async () => {
            await key('hour', '2');
            await key('hour', '3');
            expect(segment('hour').value).toBe('3');

            await key('minute', '6');
            await key('minute', '5');
            expect(host.time()).toBe('03:05');

            // The 5 that started it over is the first digit of the next pair; a third digit starts over again.
            await key('minute', '4');
            expect(segment('minute').value).toBe('54');
            await key('minute', '5');
            expect(segment('minute').value).toBe('05');
        });

        it('reads a key a soft keyboard reports as part of a composition the same way', async () => {
            const field = segment('hour');
            field.focus();
            for (const composing of ['2', '23']) {
                field.value = composing;
                field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: composing }));
                await settle();
            }

            // 2 then 23 on screen is 2 then 3: a pair past 12 starts over, not 23 clamped to 12.
            expect(field.value).toBe('3');
        });

        it('drops a character that is not a digit and keeps the 0 that is waiting', async () => {
            await key('hour', '0');
            await key('hour', ':');
            expect(segment('hour').value).toBe('0');
            expect(host.time()).toBeNull();

            await key('hour', '9');
            expect(segment('hour').value).toBe('9');

            // Nor does it end the pair being typed: 1, :, 2 is twelve.
            await key('hour', '1');
            await key('hour', ':');
            await key('hour', '2');
            expect(segment('hour').value).toBe('12');
        });

        it('leaves an input method swapping its composing text alone: that is not a deletion', async () => {
            host.locale.set('en-GB');
            host.time.set('14:30');
            await settle();
            const field = segment('hour');
            field.focus();
            field.value = '1';
            // Chromium blanks the inputType of a synthetic event it does not know to be a composition one.
            const swap = new InputEvent('input', { bubbles: true });
            Object.defineProperty(swap, 'inputType', { value: 'deleteCompositionText' });
            field.dispatchEvent(swap);
            await settle();

            expect(host.time()).toBe('01:30');
        });

        it('reads the digits of the locale key by key', async () => {
            host.locale.set('ar-EG');
            await settle();

            await key('hour', '٠');
            await key('hour', '٩');

            expect(segment('hour').value).toBe('٩');
        });

        it('reads an emptied seconds segment as 00, which is what an empty one means', async () => {
            host.withSeconds.set(true);
            host.time.set('09:05:42');
            await settle();

            await backspace('second');

            expect(segment('second').value).toBe('00');
            expect(host.time()).toBe('09:05:00');
        });

        it('does not read 0, 5, 1 as the one number 051', async () => {
            await key('minute', '0');
            await key('minute', '5');
            await key('minute', '1');

            expect(segment('minute').value).toBe('01');
        });

        it('begins again after an arrow key moved the segment', async () => {
            await key('minute', '1');
            await press('minute', 'ArrowUp');
            await key('minute', '5');

            expect(segment('minute').value).toBe('05');
        });

        it('types over the time a segment holds when it is entered again, not onto it', async () => {
            host.locale.set('en-GB');
            host.time.set('14:30');
            await settle();

            await key('hour', '1');
            segment('minute').focus();
            await key('hour', '4');

            expect(segment('hour').value).toBe('04');
            expect(host.time()).toBe('04:30');
        });

        it('shows a 0 that waits for its partner, and forgets it on leaving the segment', async () => {
            await key('hour', '0');
            expect(segment('hour').value).toBe('0');

            segment('hour').blur();
            await settle();

            expect(segment('hour').value).toBe('');
            expect(host.time()).toBeNull();
        });

        it('empties a segment on backspace instead of padding what is left of it', async () => {
            host.locale.set('en-GB');
            host.time.set('14:30');
            await settle();

            await backspace('hour');

            expect(segment('hour').value).toBe('');
            expect(host.time()).toBeNull();
            // Nothing to announce for an empty field, not its minimum.
            expect(segment('hour').hasAttribute('aria-valuenow')).toBe(false);
            expect(segment('hour').hasAttribute('aria-valuetext')).toBe(false);
        });
    });

    describe('arrow keys', () => {
        it('starts an empty segment at the end the arrow points away from', async () => {
            host.locale.set('en-GB');
            await settle();

            await press('minute', 'ArrowUp');
            expect(segment('minute').value).toBe('00');

            await typeInto('minute', '');
            await press('minute', 'ArrowDown');
            expect(segment('minute').value).toBe('59');
        });

        it('steps a segment up and down', async () => {
            host.time.set('09:05');
            await settle();

            await press('minute', 'ArrowUp');
            expect(host.time()).toBe('09:06');

            await press('minute', 'ArrowDown');
            expect(host.time()).toBe('09:05');
        });

        /** A 12-hour hour runs 1–12, so it wraps to 1 rather than to 0. */
        it('wraps a 12-hour hour from 12 to 1', async () => {
            host.time.set('12:00');
            await settle();
            await press('hour', 'ArrowUp');

            expect(segment('hour').value).toBe('1');
            expect(host.time()).toBe('13:00');
        });

        it('wraps a 24-hour hour from 23 to 0', async () => {
            host.locale.set('en-GB');
            host.time.set('23:00');
            await settle();
            await press('hour', 'ArrowUp');

            expect(host.time()).toBe('00:00');
        });

        it('does not take a key it does not handle', async () => {
            host.time.set('09:05');
            await settle();
            await press('minute', 'a');

            expect(host.time()).toBe('09:05');
        });
    });

    describe('the meridiem', () => {
        it('flips the stored hour by twelve', async () => {
            host.time.set('09:05');
            await settle();

            period()!.click();
            await settle();
            expect(host.time()).toBe('21:05');

            period()!.click();
            await settle();
            expect(host.time()).toBe('09:05');
        });

        it('flips on an arrow key too, so the field is keyboard-drivable', async () => {
            host.time.set('09:05');
            await settle();

            period()!.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
            );
            await settle();

            expect(host.time()).toBe('21:05');
        });

        /** Midnight and noon are the readings a naive fold gets wrong. */
        it('handles midnight and noon', async () => {
            host.time.set('00:30');
            await settle();
            expect(segment('hour').value).toBe('12');
            expect(period()!.textContent!.trim()).toBe('AM');

            period()!.click();
            await settle();
            expect(host.time()).toBe('12:30');
        });
    });

    describe('a reactive form', () => {
        let reactive: ComponentFixture<ReactiveHostComponent>;

        beforeEach(async () => {
            await TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [ReactiveHostComponent],
            }).compileComponents();
            reactive = TestBed.createComponent(ReactiveHostComponent);
            reactive.detectChanges();
            await reactive.whenStable();
            reactive.detectChanges();
        });

        afterEach(() => reactive.destroy());

        it('renders what the control already holds when the field is created', async () => {
            const preset = TestBed.createComponent(ReactiveHostComponent);
            preset.componentInstance.control.setValue('14:30');
            preset.detectChanges();
            await preset.whenStable();
            preset.detectChanges();

            const segments: HTMLInputElement[] = [
                ...preset.nativeElement.querySelectorAll('[data-slot="time-picker-segment"]'),
            ];
            expect(segments.map(segment => segment.value)).toEqual(['14', '30']);
            expect(describedText(preset.nativeElement.querySelector('[aria-describedby]'))).toBe('14:30');
            preset.destroy();
        });

        it('keeps a correction written back while the typed time is being published', async () => {
            const { control } = reactive.componentInstance;
            control.valueChanges.subscribe(value => {
                if (value !== null) control.setValue('09:00', { emitEvent: false });
            });
            const segments: HTMLInputElement[] = [
                ...reactive.nativeElement.querySelectorAll('[data-slot="time-picker-segment"]'),
            ];

            for (const [index, text] of ['14', '30'].entries()) {
                segments[index].value = text;
                segments[index].dispatchEvent(new Event('input', { bubbles: true }));
                reactive.detectChanges();
                await reactive.whenStable();
            }
            reactive.detectChanges();

            expect(segments.map(segment => segment.value)).toEqual(['09', '00']);
        });

        it('renders what the control holds', async () => {
            reactive.componentInstance.control.setValue('14:30');
            reactive.detectChanges();
            await reactive.whenStable();
            reactive.detectChanges();

            const hour: HTMLInputElement = reactive.nativeElement.querySelector(
                '[data-segment="hour"]',
            );
            expect(hour.value).toBe('14');
        });

        /**
         * A write from the form is never an echo of our own commit, so it
         * renders even when it matches the `null` a half-typed time adds up to.
         */
        it('form reset clears a half-typed time', async () => {
            const settle = async (host: ComponentFixture<ReactiveHostComponent>): Promise<void> => {
                host.detectChanges();
                await host.whenStable();
                host.detectChanges();
            };
            /** Types into one segment of a fresh form, lets the form write, and reads every segment back. */
            const typeThenWrite = async (
                kind: TimeSegmentKind,
                text: string,
                write: (control: FormControl<string | null>) => void,
            ): Promise<string[]> => {
                const host = TestBed.createComponent(ReactiveHostComponent);
                await settle(host);
                const field: HTMLInputElement = host.nativeElement.querySelector(`[data-segment="${kind}"]`);
                field.value = text;
                field.dispatchEvent(new Event('input', { bubbles: true }));
                await settle(host);
                write(host.componentInstance.control);
                await settle(host);
                const segments: HTMLInputElement[] = [
                    ...host.nativeElement.querySelectorAll('[data-slot="time-picker-segment"]'),
                ];
                const shown = segments.map(segment => segment.value);
                host.destroy();
                return shown;
            };

            expect([
                await typeThenWrite('hour', '9', control => control.reset()),
                await typeThenWrite('minute', '7', control => control.setValue(null)),
                await typeThenWrite('hour', '9', control => control.setValue('09:15')),
            ]).toEqual([['', ''], ['', ''], ['09', '15']]);
        });

        it('disables every segment when the form disables the control', async () => {
            reactive.componentInstance.control.disable();
            reactive.detectChanges();
            await reactive.whenStable();
            reactive.detectChanges();

            const fields: HTMLInputElement[] = [
                ...reactive.nativeElement.querySelectorAll('[data-slot="time-picker-segment"]'),
            ];
            expect(fields.every(field => field.disabled)).toBe(true);
        });

        /**
         * Real focus moves, not a direct call — `blur` does not bubble, so a
         * handler bound on the wrong element never runs (three shipped
         * controls had exactly that bug), and `focusout` fires on every move
         * between segments, which is not leaving the control.
         */
        it('marks the control touched only when focus leaves the whole control', async () => {
            const hour: HTMLInputElement = reactive.nativeElement.querySelector('[data-segment="hour"]');
            const minute: HTMLInputElement = reactive.nativeElement.querySelector('[data-segment="minute"]');
            const outside = document.createElement('button');
            document.body.appendChild(outside);

            hour.focus();
            minute.focus();
            reactive.detectChanges();
            await reactive.whenStable();
            expect(reactive.componentInstance.control.touched).toBe(false);

            outside.focus();
            reactive.detectChanges();
            await reactive.whenStable();
            expect(reactive.componentInstance.control.touched).toBe(true);

            outside.remove();
        });
    });

    describe('accessibility', () => {
        it('is a named group', () => {
            const group = fixture.nativeElement.querySelector('[data-slot="time-picker"]');
            // A native fieldset, not a div wearing a group role.
            expect(group.tagName).toBe('FIELDSET');
            expect(group.getAttribute('aria-label')).toBe('Time');
        });

        it('describes the group with the whole current time, following edits', async () => {
            const group: HTMLElement = fixture.nativeElement.querySelector('[data-slot="time-picker"]');
            host.time.set('14:30');
            await settle();
            expect(describedText(group)).toBe('2:30 PM');

            await typeInto('minute', '5');
            expect(describedText(group)).toBe('2:05 PM');

            // Danish: a 24-hour clock, zero-padded, with dots between the fields.
            host.locale.set('da');
            host.withSeconds.set(true);
            host.time.set('00:05:09');
            await settle();
            expect(describedText(group)).toBe('00.05.09');

            await typeInto('hour', '');
            expect(describedText(group)).toBe('');
        });

        it('makes every numeric segment a spinbutton', () => {
            expect(segments().every(field => field.getAttribute('role') === 'spinbutton')).toBe(
                true,
            );
        });

        it('bounds an hour by what the locale allows', async () => {
            expect(segment('hour').getAttribute('aria-valuemin')).toBe('1');
            expect(segment('hour').getAttribute('aria-valuemax')).toBe('12');

            host.locale.set('en-GB');
            await settle();
            expect(segment('hour').getAttribute('aria-valuemin')).toBe('0');
            expect(segment('hour').getAttribute('aria-valuemax')).toBe('23');
        });

        it('names the meridiem button, and says which period is selected', async () => {
            host.time.set('14:30');
            await settle();
            expect(period()!.getAttribute('aria-label')).toBe('AM or PM: PM');

            period()!.click();
            await settle();
            expect(period()!.getAttribute('aria-label')).toBe('AM or PM: AM');
        });

        it('asks for a numeric keypad without being a number field', () => {
            expect(segments().every(field => field.getAttribute('type') === 'text')).toBe(true);
            expect(segments().every(field => field.getAttribute('inputmode') === 'numeric')).toBe(
                true,
            );
        });

        it('is disabled by the input', async () => {
            host.disabled.set(true);
            await settle();

            expect(segments().every(field => field.disabled)).toBe(true);
            expect(period()!.disabled).toBe(true);
        });
    });
});

describe('TimePickerComponent without a locale input', () => {
    it('follows the app-wide UI locale', async () => {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [TimePickerComponent],
            providers: [provideUiLocale('en-GB')],
        }).compileComponents();
        const fixture = TestBed.createComponent(TimePickerComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const group: HTMLElement = fixture.nativeElement.querySelector('[data-slot="time-picker"]');
        expect(group.dataset['locale']).toBe('en-GB');
        // en-GB is a 24-hour locale, so no meridiem toggle.
        expect(fixture.nativeElement.querySelector('[data-slot="time-picker-period"]')).toBeNull();
        fixture.destroy();
    });
});

describe('TimePickerComponent in another UI language', () => {
    it('names the segments in the language of the app, not the one the time is formatted in', async () => {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [provideUiLocale('de')],
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.withSeconds.set(true);
        fixture.componentInstance.time.set('14:30:05');
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const root: HTMLElement = fixture.nativeElement;
        const names = [...root.querySelectorAll('[data-slot="time-picker-segment"], [data-slot="time-picker-period"]')]
            .map(part => part.getAttribute('aria-label'));
        expect(names).toEqual(['Stunde', 'Minute', 'Sekunde', 'Vormittag oder Nachmittag: PM']);
        fixture.destroy();
    });
});

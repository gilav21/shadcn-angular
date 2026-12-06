import { Component, signal } from '@angular/core';
import { UI_LOCALE_ID } from '../../lib/i18n';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DatePickerComponent,
  DateRangePickerComponent,
  calculatePopupPosition,
  computePopupStyles,
} from './date-picker.component';
import { CalendarComponent, DateRange, type CalendarTime } from '../calendar';

/** Drain a captured requestAnimationFrame queue, running each callback once. */
function flushRaf(queue: FrameRequestCallback[]): void {
  while (queue.length) {
    const cb = queue.shift();
    cb?.(0);
  }
}

interface RectShape {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function makeRect(r: RectShape): DOMRect {
  return {
    x: r.left,
    y: r.top,
    left: r.left,
    right: r.right,
    top: r.top,
    bottom: r.bottom,
    width: r.right - r.left,
    height: r.bottom - r.top,
    toJSON: () => ({}),
  } as DOMRect;
}

/** Assigns an instance-level getBoundingClientRect (no prototype pollution). */
function setRect(el: HTMLElement, r: RectShape): void {
  el.getBoundingClientRect = () => makeRect(r);
}

/**
 * Gives one element a Popover API so the top-layer path runs where the engine
 * ships none (jsdom). Instance-level, so it dies with the element.
 */
function givePopoverApi(el: HTMLElement): void {
  Object.defineProperty(el, 'showPopover', { value: () => undefined, configurable: true });
  Object.defineProperty(el, 'hidePopover', { value: () => undefined, configurable: true });
}

describe('calculatePopupPosition', () => {
  const created: HTMLElement[] = [];

  afterEach(() => {
    for (const el of created) el.remove();
    created.length = 0;
  });

  function detachedEl(r: RectShape): HTMLElement {
    const el = document.createElement('div');
    setRect(el, r);
    return el;
  }

  function attachedEl(childRect: RectShape, parentRect: RectShape): HTMLElement {
    const parent = document.createElement('div');
    const child = document.createElement('div');
    setRect(parent, parentRect);
    setRect(child, childRect);
    parent.appendChild(child);
    document.body.appendChild(parent);
    created.push(parent);
    return child;
  }

  it('offsets horizontally only when the popup overflows an edge, shifting away from it', () => {
    const inside = calculatePopupPosition(detachedEl({ left: 10, right: 200, top: 10, bottom: 300 }));
    expect(inside.offsetX).toBe(0);
    expect(inside.actualSide).toBe('bottom');

    const overRight = calculatePopupPosition(detachedEl({ left: 10, right: 5000, top: 10, bottom: 100 }));
    expect(overRight.offsetX).toBeLessThan(0);

    const overLeft = calculatePopupPosition(detachedEl({ left: -50, right: 200, top: 10, bottom: 100 }));
    expect(overLeft.offsetX).toBe(58);
  });

  it('flips to the top side only when there is more space above than below', () => {
    const flipped = calculatePopupPosition(attachedEl(
      { left: 10, right: 200, top: 700, bottom: 5000 },
      { left: 10, right: 200, top: 700, bottom: 760 }
    ));
    expect(flipped.actualSide).toBe('top');

    const stays = calculatePopupPosition(attachedEl(
      { left: 10, right: 200, top: 10, bottom: 5000 },
      { left: 10, right: 200, top: 10, bottom: 20 }
    ));
    expect(stays.actualSide).toBe('bottom');

    // No parent rect to measure against: stays below.
    const orphan = calculatePopupPosition(detachedEl({ left: 10, right: 200, top: 10, bottom: 5000 }));
    expect(orphan.actualSide).toBe('bottom');
    expect(orphan.offsetX).toBe(0);
  });
});

describe('computePopupStyles', () => {
  it('emits a translateX transform only when there is a horizontal offset', () => {
    expect(computePopupStyles({ offsetX: 12, actualSide: 'bottom' })).toBe('transform: translateX(12px);');
    expect(computePopupStyles({ offsetX: 0, actualSide: 'bottom' })).toBe('');
  });
});

describe('DatePickerComponent', () => {
  let fixture: ComponentFixture<DatePickerComponent>;
  let component: DatePickerComponent;
  let rafSpy: ReturnType<typeof vi.spyOn>;
  const rafQueue: FrameRequestCallback[] = [];


  beforeEach(async () => {
    rafQueue.length = 0;
    rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      });

    await TestBed.configureTestingModule({
      imports: [DatePickerComponent, CalendarComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(DatePickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mirrors the date input into the internal value, and clears it when the input is set to null', () => {
    const d = new Date(2023, 5, 10);
    fixture.componentRef.setInput('date', d);
    fixture.detectChanges();
    expect(component.internalValue()).toBe(d);

    fixture.componentRef.setInput('date', null);
    fixture.detectChanges();
    expect(component.internalValue()).toBeNull();
  });

  it('leaves a form-written value alone when the date input keeps its null default', () => {
    const fresh = TestBed.createComponent(DatePickerComponent);
    const written = new Date(2024, 0, 15);
    fresh.componentInstance.writeValue(written);
    fresh.detectChanges();
    expect(fresh.componentInstance.internalValue()).toBe(written);
  });

  it('toggles open only when enabled', () => {
    component.toggleOpen();
    expect(component.isOpen()).toBe(true);
    component.toggleOpen();
    expect(component.isOpen()).toBe(false);

    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    component.toggleOpen();
    expect(component.isOpen()).toBe(false);
  });

  it('positions the popup through the rAF effect once opened, without the top layer', () => {
    component.toggleOpen();
    fixture.detectChanges();
    expect(rafSpy).toHaveBeenCalled();
    const popup = fixture.debugElement.query(By.css('[tabindex="-1"]'))
      .nativeElement as HTMLElement;
    // Hide the Popover API from this element so the panel takes the
    // absolute-positioning fallback the offsetX transform belongs to.
    Object.defineProperty(popup, 'showPopover', { value: undefined });
    setRect(popup, { left: -100, right: 200, top: 10, bottom: 100 });
    flushRaf(rafQueue);
    expect(component.popupStyles()).toContain('translateX');
  });

  it('hands the open popup to the top layer and takes it back on close', () => {
    component.toggleOpen();
    fixture.detectChanges();
    const popup = fixture.debugElement.query(By.css('[tabindex="-1"]'))
      .nativeElement as HTMLElement;
    givePopoverApi(popup);
    setRect(popup, { left: -100, right: 200, top: 10, bottom: 100 });
    flushRaf(rafQueue);

    expect(popup.getAttribute('popover')).toBe('manual');
    expect(popup.style.position).toBe('fixed');
    // The top layer places the panel itself; the fallback's shift must not stack on it.
    expect(component.popupStyles()).toBe('');

    component.toggleOpen();
    fixture.detectChanges();

    expect(popup.hasAttribute('popover')).toBe(false);
    expect(popup.style.position).toBe('');
  });

  it('does nothing in positionPopup when the popup closes before its frame runs', () => {
    component.toggleOpen();
    fixture.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();

    expect(() => flushRaf(rafQueue)).not.toThrow();
    expect(component.popupStyles()).toBe('');
  });

  it('selects a date, emits, and closes when time is hidden', () => {
    const onChange = vi.fn();
    const onTouched = vi.fn();
    let emitted: Date | null = null;
    component.registerOnChange(onChange);
    component.registerOnTouched(onTouched);
    component.dateChange.subscribe((v) => (emitted = v));
    component.toggleOpen();

    const d = new Date(2024, 2, 3);
    component.onDateSelect(d);

    expect(component.internalValue()).toEqual(d);
    expect(emitted).toEqual(d);
    expect(onChange).toHaveBeenCalledWith(d);
    expect(onTouched).toHaveBeenCalled();
    expect(component.isOpen()).toBe(false);
  });

  it('keeps the popup open after selecting when time is shown', () => {
    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    component.toggleOpen();
    component.onDateSelect(new Date(2024, 2, 3));
    expect(component.isOpen()).toBe(true);
  });

  it('combines the picked day with the time, and moves a picked day when the time changes', () => {
    const onChange = vi.fn();
    const times: string[] = [];
    component.registerOnChange(onChange);
    component.timeChange.subscribe((v) => times.push(v));
    const clock = (): string | undefined => component.internalValue()?.toLocaleString('en-GB');

    component.onDateSelect(new Date(2024, 2, 3));
    expect(clock()).toBe('03/03/2024, 00:00:00');

    component.onTimeChange({ start: '14:30', end: '' });
    expect(clock()).toBe('03/03/2024, 14:30:00');
    expect(onChange).toHaveBeenLastCalledWith(component.internalValue());
    expect(times).toEqual(['14:30']);

    component.onDateSelect(new Date(2024, 2, 9));
    expect(clock()).toBe('09/03/2024, 14:30:00');

    component.onTimeChange({ start: '', end: '' });
    expect(clock()).toBe('09/03/2024, 00:00:00');
  });

  it('combines a day picked and a time typed in the open popup into the value', () => {
    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const field = host.querySelector<HTMLInputElement>('input#time')!;
    field.value = '14:30';
    field.dispatchEvent(new Event('change'));
    [...host.querySelectorAll('button')].find((button) => button.textContent!.trim() === '12')!.click();

    const now = new Date();
    expect(component.internalValue()).toEqual(new Date(now.getFullYear(), now.getMonth(), 12, 14, 30));
  });

  it('takes the time of a written value, and a time written from outside moves the picked day', () => {
    component.writeValue(new Date(2024, 2, 3, 9, 5));
    expect(component['calendarTime']()).toEqual({ start: '09:05', end: '' });

    fixture.componentRef.setInput('time', '18:45');
    fixture.detectChanges();
    expect(component.internalValue()).toEqual(new Date(2024, 2, 3, 18, 45));

    component.writeValue(null);
    expect(component['calendarTime']()).toEqual({ start: '', end: '' });
  });

  it('keeps what the time field holds when the parent echoes back the day it just emitted', () => {
    const emitted: (Date | null)[] = [];
    component.dateChange.subscribe((value) => emitted.push(value));

    component.onDateSelect(new Date(2024, 2, 3));
    fixture.componentRef.setInput('date', emitted[0]);
    fixture.detectChanges();

    expect(component['calendarTime']()).toEqual({ start: '', end: '' });
  });

  it('treats a non-Date selection as null', () => {
    component.internalValue.set(new Date(2024, 2, 3));
    component.onDateSelect('not-a-date');
    expect(component.internalValue()).toBeNull();
  });

  it('stays open for clicks on its own trigger and closes for a click on another date picker', () => {
    const other = TestBed.createComponent(DatePickerComponent);
    other.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();

    const ownTrigger: HTMLElement = fixture.nativeElement.querySelector('button');
    component.onDocumentClick({ target: ownTrigger } as unknown as MouseEvent);
    expect(component.isOpen()).toBe(true);

    const otherTrigger: HTMLElement = other.nativeElement.querySelector('button');
    component.onDocumentClick({ target: otherTrigger } as unknown as MouseEvent);
    expect(component.isOpen()).toBe(false);
  });

  it('formats a date with time when showTime is enabled', () => {
    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    const formatted = component.formatDate(new Date(2023, 0, 15, 13, 45));
    expect(formatted).toContain('2023');
    expect(formatted).toMatch(/\d{2}:\d{2}/);
  });

  it('writes an external value into the internal signal', () => {
    const d = new Date(2025, 6, 4);
    component.writeValue(d);
    expect(component.internalValue()).toBe(d);
    component.writeValue(null);
    expect(component.internalValue()).toBeNull();
  });

  it('computes the button classes with the provided class input', () => {
    fixture.componentRef.setInput('class', 'my-custom');
    fixture.detectChanges();
    expect(component.buttonClasses()).toContain('inline-flex');
    expect(component.buttonClasses()).toContain('my-custom');
  });
});

@Component({
  template: `
    <ui-date-picker [formControl]="dateCtrl"></ui-date-picker>
    <ui-date-range-picker [formControl]="rangeCtrl"></ui-date-range-picker>
  `,
  imports: [DatePickerComponent, DateRangePickerComponent, ReactiveFormsModule],
})
class FormHost {
  readonly dateCtrl = new FormControl<Date | null>(null);
  readonly rangeCtrl = new FormControl<DateRange | null>(null);
}

describe('DatePickerComponent CVA registration through forms', () => {
  it('resolves the value accessors and reflects form control writes', async () => {
    await TestBed.configureTestingModule({
      imports: [FormHost, CalendarComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(FormHost);
    const host = fixture.componentInstance;
    fixture.detectChanges();

    const picker = fixture.debugElement.query(
      By.directive(DatePickerComponent)
    ).componentInstance as DatePickerComponent;
    const range = fixture.debugElement.query(
      By.directive(DateRangePickerComponent)
    ).componentInstance as DateRangePickerComponent;

    const d = new Date(2024, 3, 9);
    host.dateCtrl.setValue(d);
    host.rangeCtrl.setValue({ start: d, end: new Date(2024, 3, 12) });
    fixture.detectChanges();

    expect(picker.internalValue()).toBe(d);
    expect(range.rangeValue().start).toBe(d);
  });
});

describe('date pickers inside a form and a localized app', () => {
  const day = new Date(2024, 2, 9);

  async function render(appLocale = 'de') {
    await TestBed.configureTestingModule({
      imports: [FormHost],
      providers: [{ provide: UI_LOCALE_ID, useValue: signal(appLocale) }],
    }).compileComponents();
    const fixture = TestBed.createComponent(FormHost);
    fixture.detectChanges();
    const triggers = () =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    return { fixture, host: fixture.componentInstance, triggers };
  }

  it('disables both triggers with their form controls', async () => {
    const { fixture, host, triggers } = await render();

    host.dateCtrl.disable();
    host.rangeCtrl.disable();
    fixture.detectChanges();
    expect(triggers().map((button) => button.disabled)).toEqual([true, true]);

    host.dateCtrl.enable();
    host.rangeCtrl.enable();
    fixture.detectChanges();
    expect(triggers().map((button) => button.disabled)).toEqual([false, false]);
  });

  it.each([0, 1])('closes an open popup when the picker is disabled (picker %i)', async (index) => {
    const { fixture, host, triggers } = await render();
    const calendar = () => (fixture.nativeElement as HTMLElement).querySelector('ui-calendar');

    triggers()[index].click();
    fixture.detectChanges();
    expect(calendar()).not.toBeNull();

    [host.dateCtrl, host.rangeCtrl][index].disable();
    fixture.detectChanges();
    expect(calendar()).toBeNull();
  });

  it.each([
    ['date', DatePickerComponent],
    ['date range', DateRangePickerComponent],
  ] as const)(
    'closes an open %s popup when its disabled input turns on, keeping focus inside the picker',
    async (...[, picker]) => {
      const fixture = TestBed.createComponent<DatePickerComponent | DateRangePickerComponent>(picker);
      fixture.detectChanges();
      fixture.componentInstance.toggleOpen();
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      host.querySelector<HTMLElement>('ui-calendar button')!.focus();

      fixture.componentRef.setInput('disabled', true);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.componentInstance.isOpen()).toBe(false);
      expect(host.contains(document.activeElement)).toBe(true);

      const holder = document.activeElement as HTMLElement;
      holder.blur();
      expect(holder.hasAttribute('tabindex')).toBe(false);
    },
  );

  it.each([
    ['date', DatePickerComponent, 1],
    ['date range', DateRangePickerComponent, 2],
  ] as const)('returns focus to the %s trigger when a pick closes the popup', (...[, picker, picks]) => {
    const fixture = TestBed.createComponent<DatePickerComponent | DateRangePickerComponent>(picker);
    fixture.detectChanges();
    fixture.componentInstance.toggleOpen();
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;

    for (let pick = 0; pick < picks; pick++) {
      const day = host.querySelector<HTMLElement>('ui-calendar td button[tabindex="0"]')!;
      day.focus();
      day.click();
      fixture.detectChanges();
    }

    expect(fixture.componentInstance.isOpen()).toBe(false);
    expect(document.activeElement).toBe(host.querySelector('button[aria-haspopup="dialog"]'));
  });

  // The app locale is a dictionary key: not every spelling of it is a tag `Intl` accepts.
  it.each([
    ['de', 'Mär'],
    ['de_DE', 'Mär'],
    ['', 'Mar'],
    ['pirate', 'Mar'],
    // Thai dates default to the Buddhist calendar; the grid the day was picked from is Gregorian.
    ['th', '2024'],
  ])("labels the date by the app's UI locale %j when none is given", async (...[appLocale, expected]) => {
    const { fixture, host, triggers } = await render(appLocale);

    host.dateCtrl.setValue(day);
    host.rangeCtrl.setValue({ start: day, end: day });
    fixture.detectChanges();

    for (const button of triggers()) {
      expect(button.textContent).toContain(expected);
    }
  });
});

describe('DateRangePickerComponent', () => {
  let fixture: ComponentFixture<DateRangePickerComponent>;
  let component: DateRangePickerComponent;
  const rafQueue: FrameRequestCallback[] = [];


  beforeEach(async () => {
    rafQueue.length = 0;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(
      (cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }
    );

    await TestBed.configureTestingModule({
      imports: [DateRangePickerComponent, CalendarComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(DateRangePickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles open only when enabled', () => {
    component.toggleOpen();
    expect(component.isOpen()).toBe(true);
    component.toggleOpen();
    expect(component.isOpen()).toBe(false);

    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    component.toggleOpen();
    expect(component.isOpen()).toBe(false);
  });

  it('positions the popup through the rAF effect once opened, without the top layer', () => {
    component.toggleOpen();
    fixture.detectChanges();
    const popup = fixture.debugElement.query(By.css('[tabindex="-1"]'))
      .nativeElement as HTMLElement;
    // Hide the Popover API from this element so the panel takes the
    // absolute-positioning fallback the offsetX transform belongs to.
    Object.defineProperty(popup, 'showPopover', { value: undefined });
    setRect(popup, { left: -100, right: 200, top: 10, bottom: 100 });
    flushRaf(rafQueue);
    expect(component.popupStyles()).toContain('translateX');
  });

  it('hands the open popup to the top layer and takes it back on close', () => {
    component.toggleOpen();
    fixture.detectChanges();
    const popup = fixture.debugElement.query(By.css('[tabindex="-1"]'))
      .nativeElement as HTMLElement;
    givePopoverApi(popup);
    setRect(popup, { left: -100, right: 200, top: 10, bottom: 100 });
    flushRaf(rafQueue);

    expect(popup.getAttribute('popover')).toBe('manual');
    expect(popup.style.position).toBe('fixed');
    // The top layer places the panel itself; the fallback's shift must not stack on it.
    expect(component.popupStyles()).toBe('');

    component.toggleOpen();
    fixture.detectChanges();

    expect(popup.hasAttribute('popover')).toBe(false);
    expect(popup.style.position).toBe('');
  });

  it('does nothing in positionPopup when the popup closes before its frame runs', () => {
    component.toggleOpen();
    fixture.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();

    expect(() => flushRaf(rafQueue)).not.toThrow();
    expect(component.popupStyles()).toBe('');
  });

  it('selects a full range, emits, and closes when time is hidden', () => {
    const onChange = vi.fn();
    const onTouched = vi.fn();
    let emitted: DateRange | null = null;
    component.registerOnChange(onChange);
    component.registerOnTouched(onTouched);
    component.rangeChange.subscribe((v) => (emitted = v));
    component.toggleOpen();

    const range: DateRange = {
      start: new Date(2024, 0, 1),
      end: new Date(2024, 0, 5),
    };
    component.onRangeSelect(range);

    expect(component.rangeValue()).toEqual(range);
    expect(emitted).toEqual(range);
    expect(onChange).toHaveBeenCalledWith(range);
    expect(onTouched).toHaveBeenCalled();
    expect(component.isOpen()).toBe(false);
  });

  it('keeps the popup open for a partial range, and for a full range when time is shown', () => {
    component.toggleOpen();
    component.onRangeSelect({ start: new Date(2024, 0, 1), end: null });
    expect(component.isOpen()).toBe(true);

    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    component.onRangeSelect({
      start: new Date(2024, 0, 1),
      end: new Date(2024, 0, 5),
    });
    expect(component.isOpen()).toBe(true);
  });

  it('ignores selections that are not a range object', () => {
    let emitted: DateRange | null = null;
    component.rangeChange.subscribe((v) => (emitted = v));
    component.onRangeSelect(null);
    component.onRangeSelect(42);
    component.onRangeSelect({ nope: true });
    expect(emitted).toBeNull();
  });

  it('gives each end of the range the time of its field, and moves the ends when a time changes', () => {
    const times: CalendarTime[] = [];
    component.timeChange.subscribe((v) => times.push(v));
    const ends = (): string[] =>
      [component.rangeValue().start, component.rangeValue().end].map((end) => end?.toLocaleString('en-GB') ?? '');

    component.onTimeChange({ start: '09:00', end: '17:00' });
    component.onRangeSelect({ start: new Date(2024, 0, 1), end: new Date(2024, 0, 5) });
    expect(ends()).toEqual(['01/01/2024, 09:00:00', '05/01/2024, 17:00:00']);

    component.onTimeChange({ start: '10:30', end: '18:45' });
    expect(ends()).toEqual(['01/01/2024, 10:30:00', '05/01/2024, 18:45:00']);
    expect(times).toHaveLength(2);

    component.onRangeSelect({ start: new Date(2024, 0, 8), end: null });
    expect(ends()).toEqual(['08/01/2024, 10:30:00', '']);
  });

  it('never publishes a range that ends before it starts, nor one for a time typed before any day', () => {
    const onChange = vi.fn();
    component.registerOnChange(onChange);
    const ends = (): string[] =>
      [component.rangeValue().start, component.rangeValue().end].map((end) => end?.toLocaleString('en-GB') ?? '');

    component.onTimeChange({ start: '09:00', end: '' });
    expect(onChange).not.toHaveBeenCalled();

    const day = new Date(2024, 0, 1);
    component.onRangeSelect({ start: day, end: day });
    expect(ends()).toEqual(['01/01/2024, 09:00:00', '01/01/2024, 09:00:00']);
    expect(component.rangeValue().end).not.toBe(component.rangeValue().start);

    component.onTimeChange({ start: '14:00', end: '09:00' });
    expect(ends()).toEqual(['01/01/2024, 14:00:00', '01/01/2024, 14:00:00']);

    component.onRangeSelect({ start: day, end: new Date(2024, 0, 5) });
    expect(ends()).toEqual(['01/01/2024, 14:00:00', '05/01/2024, 09:00:00']);
  });

  it('combines the days picked and the times typed in the open popup into the ends of the range', () => {
    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    for (const [id, value] of [['start-time', '09:00'], ['end-time', '17:30']]) {
      const field = host.querySelector<HTMLInputElement>(`input#${id}`)!;
      field.value = value;
      field.dispatchEvent(new Event('change'));
    }
    for (const day of ['3', '9']) {
      [...host.querySelectorAll('button')].find((button) => button.textContent!.trim() === day)!.click();
    }

    const now = new Date();
    expect(component.rangeValue()).toEqual({
      start: new Date(now.getFullYear(), now.getMonth(), 3, 9, 0),
      end: new Date(now.getFullYear(), now.getMonth(), 9, 17, 30),
    });
  });

  it('stays open for clicks on its own trigger and closes for a click on another range picker', () => {
    const other = TestBed.createComponent(DateRangePickerComponent);
    other.detectChanges();
    component.toggleOpen();
    fixture.detectChanges();

    const ownTrigger: HTMLElement = fixture.nativeElement.querySelector('button');
    component.onDocumentClick({ target: ownTrigger } as unknown as MouseEvent);
    expect(component.isOpen()).toBe(true);

    const otherTrigger: HTMLElement = other.nativeElement.querySelector('button');
    component.onDocumentClick({ target: otherTrigger } as unknown as MouseEvent);
    expect(component.isOpen()).toBe(false);
  });

  it('formats a date without time by default, and with time when showTime is enabled', () => {
    expect(component.formatDate(new Date(2023, 0, 15))).toBe('Jan 15, 2023');

    fixture.componentRef.setInput('showTime', true);
    fixture.detectChanges();
    expect(component.formatDate(new Date(2023, 0, 15, 13, 45))).toMatch(/\d{2}:\d{2}/);
  });

  it('writes a range value and clears it when null', () => {
    const range: DateRange = {
      start: new Date(2024, 0, 1),
      end: new Date(2024, 0, 5),
    };
    component.writeValue(range);
    expect(component.rangeValue()).toEqual(range);

    component.writeValue(null);
    expect(component.rangeValue()).toEqual({ start: null, end: null });
  });

  it('reads a range written end-before-start as start-to-end, with the times of its ends', () => {
    component.writeValue({ start: new Date(2024, 0, 5, 17, 0), end: new Date(2024, 0, 1, 9, 0) });
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('button')).nativeElement.textContent).toContain('Jan 1, 2024 - Jan 5, 2024');
    expect(component['timeValue']()).toEqual({ start: '09:00', end: '17:00' });
  });

  it('renders the full range label in the button, and a partial one with an ellipsis', () => {
    component.writeValue({
      start: new Date(2024, 0, 1),
      end: new Date(2024, 0, 5),
    });
    fixture.detectChanges();
    const btn = fixture.debugElement.query(By.css('button')).nativeElement;
    expect(btn.textContent).toContain('Jan 1, 2024 - Jan 5, 2024');

    component.writeValue({ start: new Date(2024, 0, 1), end: null });
    fixture.detectChanges();
    expect(btn.textContent).toContain('...');
  });
});

describe('date pickers: placeholders, constraints and label calendar', () => {
  const PICKERS = [DatePickerComponent, DateRangePickerComponent] as const;

  function render(picker: (typeof PICKERS)[number], inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent<DatePickerComponent | DateRangePickerComponent>(picker);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = () => host.querySelector('button')!.textContent!.trim();
    return { fixture, host, trigger };
  }

  it('take their placeholder from the locale dictionary unless one is given', () => {
    expect(PICKERS.map(picker => render(picker, {}).trigger())).toEqual(['Pick a date', 'Pick a date range']);
    expect(PICKERS.map(picker => render(picker, { locale: 'de-DE' }).trigger())).toEqual(['Datum wählen', 'Zeitraum wählen']);
    expect(PICKERS.map(picker => render(picker, { locale: 'de', placeholder: 'Wann?' }).trigger())).toEqual(['Wann?', 'Wann?']);
  });

  it.each(PICKERS)('hand min, max, disabledDate and yearRange to the calendar (%s)', (picker) => {
    const { fixture, host } = render(picker, {
      min: new Date(2024, 2, 5),
      max: new Date(2024, 2, 25),
      disabledDate: (date: Date) => date.getDate() === 12,
      yearRange: { from: 2023, to: 2024 },
    });
    fixture.componentInstance.toggleOpen();
    fixture.detectChanges();

    const calendar = fixture.debugElement.query(By.directive(CalendarComponent)).componentInstance as CalendarComponent;
    const days = [...host.querySelectorAll('[data-slot="calendar-day"]')];
    const refused = days.filter(day => day.getAttribute('aria-disabled') === 'true').map(day => Number(day.textContent));
    expect(refused).toEqual([1, 2, 3, 4, 12, 26, 27, 28, 29, 30, 31]);
    expect(calendar.years()).toEqual([2024, 2023]);
  });

  it.each([
    ['th', '2024'],
    ['fa', 'مارس'],
    // A calendar asked for in the tag is the consumer's choice.
    ['th-u-ca-buddhist', '2567'],
  ])('label a date picked under an explicit locale %j on the calendar it names, else Gregorian', (...[locale, expected]) => {
    const { fixture, host } = render(DatePickerComponent, { locale, date: new Date(2024, 2, 9) });
    fixture.detectChanges();

    const label = host.querySelector('button')!.textContent!;
    expect(label.replaceAll(/[٠-٩۰-۹]/g, digit => String(digit.codePointAt(0)! % 16))).toContain(expected);
  });
});

import { Component, viewChildren } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatePickerComponent, DateRangePickerComponent } from './date-picker';
import { DropdownMenuComponent, DropdownMenuContentComponent, DropdownMenuItemComponent, DropdownMenuTriggerComponent } from './dropdown-menu';
import { EmojiPickerComponent, EmojiPickerContentComponent, EmojiPickerTriggerComponent } from './emoji-picker';
import { PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from './popover';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from './select';
import { SpeedDialComponent, SpeedDialItemComponent, SpeedDialMenuComponent, SpeedDialTriggerComponent } from './speed-dial';
import { SplitButtonComponent } from './split-button';

/** Two of every popup that opens from its own trigger, side by side. */
@Component({
    template: `
        @for (n of [1, 2]; track n) {
            <ui-dropdown-menu>
                <ui-dropdown-menu-trigger><button type="button">Menu {{ n }}</button></ui-dropdown-menu-trigger>
                <ui-dropdown-menu-content><ui-dropdown-menu-item>Edit</ui-dropdown-menu-item></ui-dropdown-menu-content>
            </ui-dropdown-menu>
            <ui-popover>
                <ui-popover-trigger><button type="button">Popover {{ n }}</button></ui-popover-trigger>
                <ui-popover-content>Details</ui-popover-content>
            </ui-popover>
            <ui-select>
                <ui-select-trigger><ui-select-value placeholder="Pick {{ n }}" /></ui-select-trigger>
                <ui-select-content><ui-select-item value="a">A</ui-select-item></ui-select-content>
            </ui-select>
            <ui-emoji-picker>
                <ui-emoji-picker-trigger><button type="button">Emoji {{ n }}</button></ui-emoji-picker-trigger>
                <ui-emoji-picker-content />
            </ui-emoji-picker>
            <ui-speed-dial>
                <ui-speed-dial-trigger ariaLabel="Dial {{ n }}">+</ui-speed-dial-trigger>
                <ui-speed-dial-menu ariaLabel="Actions"><ui-speed-dial-item>One</ui-speed-dial-item></ui-speed-dial-menu>
            </ui-speed-dial>
            <ui-split-button label="Save {{ n }}" [items]="splitItems" />
            <ui-date-picker />
            <ui-date-range-picker />
        }
        <button type="button" data-testid="stops-clicks" (click)="$event.stopPropagation()">Row action</button>
    `,
    imports: [
        DropdownMenuComponent, DropdownMenuTriggerComponent, DropdownMenuContentComponent, DropdownMenuItemComponent,
        PopoverComponent, PopoverTriggerComponent, PopoverContentComponent,
        SelectComponent, SelectTriggerComponent, SelectValueComponent, SelectContentComponent, SelectItemComponent,
        EmojiPickerComponent, EmojiPickerTriggerComponent, EmojiPickerContentComponent,
        SpeedDialComponent, SpeedDialTriggerComponent, SpeedDialMenuComponent, SpeedDialItemComponent,
        SplitButtonComponent, DatePickerComponent, DateRangePickerComponent,
    ],
})
class TwoOfEachHostComponent {
    readonly splitItems = [{ label: 'Save as', value: 'as' }];
    readonly dropdowns = viewChildren(DropdownMenuComponent);
    readonly popovers = viewChildren(PopoverComponent);
    readonly selects = viewChildren(SelectComponent);
    readonly pickers = viewChildren(EmojiPickerComponent);
    readonly dials = viewChildren(SpeedDialComponent);
    readonly splits = viewChildren(SplitButtonComponent);
    readonly datePickers = viewChildren(DatePickerComponent);
    readonly rangePickers = viewChildren(DateRangePickerComponent);
}

@Component({
    template: `
        <label for="trigger-button">Details</label>
        <ui-popover>
            <ui-popover-trigger><button id="trigger-button" type="button">Open</button></ui-popover-trigger>
            <ui-popover-content>Details</ui-popover-content>
        </ui-popover>
        <label for="outside-input">Name</label>
        <input id="outside-input" />
        <label for="disabled-button">Disabled</label>
        <ui-popover>
            <ui-popover-trigger><button id="disabled-button" type="button" disabled>Open</button></ui-popover-trigger>
            <ui-popover-content>Details</ui-popover-content>
        </ui-popover>
        <label for="menu-button">Menu</label>
        <ui-dropdown-menu>
            <ui-dropdown-menu-trigger><button id="menu-button" type="button">Open</button></ui-dropdown-menu-trigger>
            <ui-dropdown-menu-content><ui-dropdown-menu-item>Edit</ui-dropdown-menu-item></ui-dropdown-menu-content>
        </ui-dropdown-menu>
    `,
    imports: [PopoverComponent, PopoverTriggerComponent, PopoverContentComponent, DropdownMenuComponent, DropdownMenuTriggerComponent, DropdownMenuContentComponent, DropdownMenuItemComponent],
})
class LabelledTriggersHostComponent {
    readonly popover = viewChildren(PopoverComponent);
    readonly dropdown = viewChildren(DropdownMenuComponent);
}

describe('a popup closes when another one is opened', () => {
    let fixture: ComponentFixture<TwoOfEachHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [TwoOfEachHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(TwoOfEachHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    const click = (element: Element | null): void => {
        (element as HTMLElement).click();
        fixture.detectChanges();
    };
    const triggers = (selector: string): Element[] => Array.from(fixture.nativeElement.querySelectorAll(selector));

    it.each([
        { name: 'dropdown menu', selector: 'ui-dropdown-menu-trigger button', open: (h: TwoOfEachHostComponent) => h.dropdowns().map(d => d.open()) },
        { name: 'popover', selector: 'ui-popover-trigger button', open: (h: TwoOfEachHostComponent) => h.popovers().map(p => p.open()) },
        { name: 'select', selector: 'ui-select-trigger button', open: (h: TwoOfEachHostComponent) => h.selects().map(s => s.open()) },
        { name: 'emoji picker', selector: 'ui-emoji-picker-trigger button', open: (h: TwoOfEachHostComponent) => h.pickers().map(p => p.open()) },
        { name: 'speed dial', selector: 'ui-speed-dial-trigger [data-slot="speed-dial-trigger"]', open: (h: TwoOfEachHostComponent) => h.dials().map(d => d.open()) },
        { name: 'split button', selector: '[aria-haspopup="menu"]', open: (h: TwoOfEachHostComponent) => h.splits().map(s => s.isOpen()) },
        { name: 'date picker', selector: 'ui-date-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.datePickers().map(p => p.isOpen()) },
        { name: 'date range picker', selector: 'ui-date-range-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.rangePickers().map(p => p.isOpen()) },
    ])('$name: opening the second leaves only the second open', ({ selector, open }) => {
        const [first, second] = triggers(selector);

        click(first);
        expect(open(fixture.componentInstance)).toEqual([true, false]);

        click(second);
        expect(open(fixture.componentInstance)).toEqual([false, true]);
    });

    it.each([
        { name: 'dropdown menu', selector: 'ui-dropdown-menu-trigger button', open: (h: TwoOfEachHostComponent) => h.dropdowns().map(d => d.open()) },
        { name: 'popover', selector: 'ui-popover-trigger button', open: (h: TwoOfEachHostComponent) => h.popovers().map(p => p.open()) },
        { name: 'select', selector: 'ui-select-trigger button', open: (h: TwoOfEachHostComponent) => h.selects().map(s => s.open()) },
        { name: 'emoji picker', selector: 'ui-emoji-picker-trigger button', open: (h: TwoOfEachHostComponent) => h.pickers().map(p => p.open()) },
        { name: 'speed dial', selector: 'ui-speed-dial-trigger [data-slot="speed-dial-trigger"]', open: (h: TwoOfEachHostComponent) => h.dials().map(d => d.open()) },
        { name: 'split button', selector: '[aria-haspopup="menu"]', open: (h: TwoOfEachHostComponent) => h.splits().map(s => s.isOpen()) },
        { name: 'date picker', selector: 'ui-date-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.datePickers().map(p => p.isOpen()) },
        { name: 'date range picker', selector: 'ui-date-range-picker button[aria-haspopup="dialog"]', open: (h: TwoOfEachHostComponent) => h.rangePickers().map(p => p.isOpen()) },
    ])('$name: closes on a click whose target stops propagation', ({ selector, open }) => {
        click(triggers(selector)[0]);
        expect(open(fixture.componentInstance)).toEqual([true, false]);

        click(fixture.nativeElement.querySelector('[data-testid="stops-clicks"]'));
        expect(open(fixture.componentInstance)).toEqual([false, false]);
    });
});

describe('a click on a label for a trigger', () => {
    let fixture: ComponentFixture<LabelledTriggersHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [LabelledTriggersHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(LabelledTriggersHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    it.each([
        { name: 'popover', label: 'label[for="trigger-button"]', open: (h: LabelledTriggersHostComponent) => h.popover()[0].open() },
        { name: 'dropdown menu', label: 'label[for="menu-button"]', open: (h: LabelledTriggersHostComponent) => h.dropdown()[0].open() },
    ])('$name: toggles it, as a click on the trigger does', ({ label, open }) => {
        const labelElement: HTMLElement = fixture.nativeElement.querySelector(label);

        labelElement.click();
        fixture.detectChanges();
        expect(open(fixture.componentInstance)).toBe(true);

        labelElement.click();
        fixture.detectChanges();
        expect(open(fixture.componentInstance)).toBe(false);
    });

    it.each([
        { name: 'a control outside the popup', label: 'label[for="outside-input"]', popover: 0 },
        { name: 'a disabled trigger, which the browser forwards nothing to', label: 'label[for="disabled-button"]', popover: 1 },
    ])('closes an open popover when its control is $name', ({ label, popover }) => {
        fixture.componentInstance.popover()[popover].show();
        fixture.detectChanges();

        (fixture.nativeElement.querySelector(label) as HTMLElement).click();
        fixture.detectChanges();

        expect(fixture.componentInstance.popover()[popover].open()).toBe(false);
    });
});

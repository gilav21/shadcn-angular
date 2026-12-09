import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import {
    SelectComponent,
    SelectTriggerComponent,
    SelectContentComponent,
    SelectValueComponent,
    SelectItemComponent,
} from '../select';

/**
 * Browser-only select cases: where the open content lands relative to its
 * trigger. They need real layout — the placement math reads live rects and
 * `offsetTop`, and the outcome is asserted as rendered geometry.
 */
@Component({
    template: `
        <div [attr.dir]="dir()" [style]="wrapperStyle()">
            <ui-select [value]="value()" [position]="position()" style="width: 80px">
                <ui-select-trigger class="w-full">
                    <ui-select-value />
                </ui-select-trigger>
                <ui-select-content [side]="side()">
                    <ui-select-item value="a">Alpha</ui-select-item>
                    <ui-select-item value="b">Bravo</ui-select-item>
                    <ui-select-item value="c">Charlie</ui-select-item>
                </ui-select-content>
            </ui-select>
        </div>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class PlacementHost {
    readonly dir = signal<'ltr' | 'rtl'>('ltr');
    readonly wrapperStyle = signal('padding-top: 200px');
    readonly value = signal<string | undefined>(undefined);
    readonly position = signal<'popper' | 'item-aligned'>('item-aligned');
    readonly side = signal<'top' | 'bottom'>('bottom');
}

async function openPlaced(
    configure: (host: PlacementHost) => void,
): Promise<{ trigger: DOMRect; content: DOMRect; fixture: ComponentFixture<PlacementHost> }> {
    await TestBed.configureTestingModule({ imports: [PlacementHost] }).compileComponents();
    const fixture = TestBed.createComponent(PlacementHost);
    configure(fixture.componentInstance);
    fixture.detectChanges();
    await fixture.whenStable();

    const triggerEl: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-trigger"]');
    triggerEl.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
    await fixture.whenStable();

    const contentEl: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-content"]');
    return { trigger: triggerEl.getBoundingClientRect(), content: contentEl.getBoundingClientRect(), fixture };
}

describe('Select content placement (real layout)', () => {
    it.each(['ltr', 'rtl'] as const)('reads its direction from the ancestor dir and anchors content wider than the trigger to its inline-start edge (%s)', async dir => {
        const { trigger, content, fixture } = await openPlaced(h => {
            h.dir.set(dir);
            h.position.set('popper');
        });

        // The direction comes from the wrapper's dir, not the select's locale input.
        const select = fixture.debugElement.query(By.directive(SelectComponent)).componentInstance as SelectComponent<string>;
        expect(select.isRtl()).toBe(dir === 'rtl');
        expect(content.width).toBeGreaterThan(trigger.width + 10);
        if (dir === 'rtl') {
            expect(Math.abs(content.right - trigger.right)).toBeLessThan(1);
        } else {
            expect(Math.abs(content.left - trigger.left)).toBeLessThan(1);
        }
    });

    it('item-aligned overlays the content so the selected row sits on the trigger', async () => {
        const { trigger, content, fixture } = await openPlaced(h => h.value.set('c'));

        const selectedRow = (fixture.nativeElement as HTMLElement)
            .querySelector('[data-slot="select-item"][data-state="checked"]')!.getBoundingClientRect();
        expect(content.top).toBeLessThan(trigger.top - 40);
        expect(Math.abs(selectedRow.top - trigger.top)).toBeLessThan(6);
    });

    it('flips to popper below the trigger when item-aligned would overflow the clipping ancestor', async () => {
        const { trigger, content } = await openPlaced(h => {
            h.wrapperStyle.set('overflow: hidden; height: 160px; padding-top: 4px');
            h.value.set('c');
        });

        expect(content.top).toBeGreaterThanOrEqual(trigger.bottom);
    });

    it('honours an explicit popper position with a top side preference', async () => {
        const { trigger, content } = await openPlaced(h => {
            h.wrapperStyle.set('padding-top: 400px');
            h.position.set('popper');
            h.side.set('top');
        });

        expect(content.bottom).toBeLessThanOrEqual(trigger.top);
    });
});

@Component({
    template: `<ui-select [options]="options" [formControl]="control" (valueChange)="changes.push($event)" />`,
    imports: [SelectComponent, ReactiveFormsModule],
})
class KeyboardHost {
    readonly options = ['Apple', 'Banana', 'Cherry'];
    readonly control = new FormControl<string | null>(null);
    readonly changes: (string | undefined)[] = [];
    readonly formChanges: (string | null)[] = [];

    constructor() {
        this.control.valueChanges.subscribe(v => this.formChanges.push(v));
    }
}

describe('Select keyboard commit (real keyboard)', () => {
    it('commits the highlighted option exactly once on Enter, with focus following the highlight', async () => {
        await TestBed.configureTestingModule({ imports: [KeyboardHost] }).compileComponents();
        const fixture = TestBed.createComponent(KeyboardHost);
        fixture.autoDetectChanges();
        await fixture.whenStable();
        document.body.appendChild(fixture.nativeElement);

        await userEvent.click(fixture.nativeElement.querySelector('button[role="combobox"]'));
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
        expect(document.activeElement?.textContent?.trim()).toBe('Apple');

        await userEvent.keyboard('{ArrowDown}{ArrowDown}');
        await fixture.whenStable();
        expect(document.activeElement?.textContent?.trim()).toBe('Cherry');

        await userEvent.keyboard('{Enter}');
        await fixture.whenStable();
        expect(fixture.componentInstance.changes).toEqual(['Cherry']);
        expect(fixture.componentInstance.formChanges).toEqual(['Cherry']);

        fixture.nativeElement.remove();
    });
});

interface Country {
    label: string;
    value: string;
}

const COUNTRIES: Country[] = Array.from({ length: 30 }, (...[, i]) => ({ label: `Country ${i + 1}`, value: `c${i + 1}` }));

@Component({
    template: `
        <ui-select [options]="countries" [value]="picked" [displayWith]="label" />
        <ui-select value="c26" position="popper">
            <ui-select-trigger class="w-full">
                <ui-select-value />
            </ui-select-trigger>
            <ui-select-content>
                @for (country of countries; track country.value) {
                    <ui-select-item [value]="country.value">{{ country.label }}</ui-select-item>
                }
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class LongListHost {
    readonly countries = COUNTRIES;
    readonly picked = COUNTRIES[25];
    readonly label = (c: Country): string => c.label;
}

/** Real-layout case: whether the selected option is visible depends on the list's scroll position. */
describe('Select opening on a selection far down a long list (real layout)', () => {
    it('scrolls the list so the selected option starts in view, in data-driven and projected mode', async () => {
        await TestBed.configureTestingModule({ imports: [LongListHost] }).compileComponents();
        const fixture = TestBed.createComponent(LongListHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await fixture.whenStable();

        const root = fixture.nativeElement as HTMLElement;
        for (const select of Array.from(root.querySelectorAll<HTMLElement>('ui-select'))) {
            select.querySelector<HTMLElement>('button')!.click();
            fixture.detectChanges();
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
            await fixture.whenStable();

            const list = select.querySelector<HTMLElement>('[role="listbox"]')!;
            const option = list.querySelector<HTMLElement>('[role="option"][data-state="checked"]')!;
            expect(option.textContent?.trim()).toBe('Country 26');
            expect(document.activeElement).toBe(option);
            const view = list.getBoundingClientRect();
            const rect = option.getBoundingClientRect();
            expect(rect.top).toBeGreaterThanOrEqual(view.top - 0.5);
            expect(rect.bottom).toBeLessThanOrEqual(view.bottom + 0.5);

            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            fixture.detectChanges();
        }

        fixture.destroy();
        fixture.nativeElement.remove();
    });
});

@Component({
    template: `
        <div [style]="density()">
            <ui-select [options]="sizes" />
            <ui-select>
                <ui-select-trigger><ui-select-value /></ui-select-trigger>
                <ui-select-content>
                    <ui-select-item value="s">Small</ui-select-item>
                    <ui-select-item value="m">Medium</ui-select-item>
                </ui-select-content>
            </ui-select>
        </div>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class RowHeightHost {
    readonly sizes = ['Small', 'Medium', 'Large'];
    readonly density = signal('');
}

/** Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`. */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

describe('Select option row height (real layout)', () => {
    afterEach(() => emulateTouch(false));

    /** Heights of the open option rows of both selects: data-driven first, then projected. */
    async function rowHeights(density: string): Promise<number[]> {
        const fixture = TestBed.createComponent(RowHeightHost);
        fixture.componentInstance.density.set(density);
        fixture.detectChanges();
        await fixture.whenStable();
        const heights: number[] = [];
        for (const trigger of fixture.nativeElement.querySelectorAll('[data-slot="select-trigger"]')) {
            (trigger as HTMLElement).click();
            fixture.detectChanges();
            await fixture.whenStable();
            const rows = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[role="option"]'));
            heights.push(...rows.slice(0, 1).map(row => row.getBoundingClientRect().height));
            (trigger as HTMLElement).click();
            fixture.detectChanges();
            await fixture.whenStable();
        }
        fixture.destroy();
        return heights;
    }

    /** WCAG 2.5.8: 44px rows on a touch screen; a mouse keeps 32px rows, and both scale with density. */
    it('gives every option row 44px on a coarse pointer, keeps 32px for a mouse, and follows the select density', async () => {
        await emulateTouch(false);
        expect(await rowHeights('')).toEqual([32, 32]);
        expect(await rowHeights('--density-select: 1.5')).toEqual([48, 48]);

        await emulateTouch(true);
        const coarse = await rowHeights('');
        expect(coarse).toHaveLength(2);
        for (const height of coarse) expect(height).toBeGreaterThanOrEqual(44);
    });
});

@Component({
    template: `
        <ui-select (valueChange)="selectedValue = $event">
            <ui-select-trigger>
                <ui-select-value placeholder="Select option" />
            </ui-select-trigger>
            <ui-select-content>
                <ui-select-item value="option1">Option 1</ui-select-item>
                <ui-select-item value="option2">Option 2</ui-select-item>
                <ui-select-item value="option3">Option 3</ui-select-item>
            </ui-select-content>
        </ui-select>
    `,
    imports: [SelectComponent, SelectTriggerComponent, SelectContentComponent, SelectValueComponent, SelectItemComponent],
})
class TabbingHost {
    selectedValue = '';
}

describe('Select leaving by Tab (real keyboard)', () => {
    let fixture: ComponentFixture<TabbingHost>;

    afterEach(() => fixture.nativeElement.remove());

    const mount = async (): Promise<void> => {
        await TestBed.configureTestingModule({ imports: [TabbingHost] }).compileComponents();
        fixture = TestBed.createComponent(TabbingHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await fixture.whenStable();
    };

    it.each([
        ['Tab', '{Tab}', 'next'],
        ['Shift+Tab', '{Shift>}{Tab}{/Shift}', 'previous'],
    ] as const)('closes on one real %s and moves focus on past the trigger without committing the focused item', async (...[, keys, direction]) => {
        await mount();
        const neighbours = { previous: document.createElement('button'), next: document.createElement('button') };
        fixture.nativeElement.prepend(neighbours.previous);
        fixture.nativeElement.appendChild(neighbours.next);
        const trigger: HTMLButtonElement = fixture.debugElement.query(By.css('[data-slot="select-trigger"]')).nativeElement;
        trigger.click();
        fixture.detectChanges();

        const item: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-item"]');
        item.focus();

        await userEvent.keyboard(keys);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('[data-slot="select-content"]')).toBeNull();
        expect(document.activeElement).toBe(neighbours[direction]);
        expect(fixture.componentInstance.selectedValue).toBe('');
    });
});

@Component({
    template: `<ui-select [options]="fruits" (valueChange)="selected = $event" placeholder="Select a fruit..." />`,
    imports: [SelectComponent],
})
class FruitHost {
    readonly fruits = ['Apple', 'Banana', 'Cherry', 'Date'];
    selected: string | null | undefined = null;
}

describe('Select leaving a data-driven list by Tab (real keyboard)', () => {
    let fixture: ComponentFixture<FruitHost>;
    let component: FruitHost;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [FruitHost] }).compileComponents();
        fixture = TestBed.createComponent(FruitHost);
        component = fixture.componentInstance;
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    it('closes on one real Shift+Tab from a focused option and walks on before the trigger without committing it', async () => {
        const previous = document.createElement('button');
        fixture.nativeElement.prepend(previous);
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.debugElement.query(By.css('[role="option"]')).nativeElement.focus();

        await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
        fixture.detectChanges();

        expect(fixture.debugElement.query(By.css('[role="listbox"]'))).toBeNull();
        expect(document.activeElement).toBe(previous);
        expect(component.selected).toBeNull();
    });
});

describe('Select focus and keys around the open popup (real pointer and keyboard)', () => {
    let fixture: ComponentFixture<TabbingHost>;

    afterEach(() => fixture.nativeElement.remove());

    const press = async (keys: string): Promise<void> => {
        await userEvent.keyboard(keys);
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        await fixture.whenStable();
    };

    it('opens on ArrowUp onto a listbox the trigger names, goes to the last item, and leaves focus where an outside click puts it', async () => {
        await TestBed.configureTestingModule({ imports: [TabbingHost] }).compileComponents();
        fixture = TestBed.createComponent(TabbingHost);
        const other = document.createElement('input');
        document.body.appendChild(fixture.nativeElement);
        fixture.nativeElement.appendChild(other);
        fixture.detectChanges();
        const trigger: HTMLElement = fixture.nativeElement.querySelector('[data-slot="select-trigger"]');
        trigger.focus();

        await press('{ArrowUp}');
        const listbox: HTMLElement = fixture.nativeElement.querySelector('[role="listbox"]');
        expect(trigger.getAttribute('aria-controls')).toBe(listbox.id);

        await press('{ArrowUp}');
        expect(document.activeElement?.textContent?.trim()).toBe('Option 3');

        await userEvent.click(other);
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('[role="listbox"]')).toBeNull();
        expect(document.activeElement).toBe(other);
    });
});

describe('Select closed by a click on plain page content', () => {
    let fixture: ComponentFixture<TabbingHost>;
    let page: HTMLElement;

    afterEach(() => {
        fixture.nativeElement.remove();
        page.remove();
        globalThis.scrollTo(0, 0);
    });

    it('does not scroll the page back to the trigger', async () => {
        await TestBed.configureTestingModule({ imports: [TabbingHost] }).compileComponents();
        fixture = TestBed.createComponent(TabbingHost);
        page = document.createElement('div');
        page.style.cssText = 'position: relative; height: 4000px';
        page.innerHTML = '<p style="position: absolute; top: 2000px">Further down the page</p>';
        document.body.append(fixture.nativeElement, page);
        fixture.detectChanges();
        await userEvent.click(fixture.nativeElement.querySelector('[data-slot="select-trigger"]'));
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));

        const paragraph = page.querySelector('p')!;
        paragraph.scrollIntoView();
        const scrolled = globalThis.scrollY;
        await userEvent.click(paragraph);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('[role="listbox"]')).toBeNull();
        expect(scrolled).toBeGreaterThan(0);
        expect(globalThis.scrollY).toBe(scrolled);
    });
});

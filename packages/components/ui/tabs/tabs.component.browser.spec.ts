import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { TabsComponent, type TabConfig } from './tabs.component';
import { TabsListComponent } from './sub/tabs-list.component';
import { TabsTriggerComponent } from './sub/tabs-trigger.component';
import { TabsContentComponent } from './sub/tabs-content.component';

/**
 * Browser-only: the tabs wrapper spans its container. A flex row is the case
 * that needs it — there a block child would otherwise shrink to its content.
 */
@Component({
    template: `
        <div data-testid="row" style="display: flex; width: 360px">
            <ui-tabs defaultValue="account">
                <ui-tabs-list>
                    <ui-tabs-trigger value="account">Account</ui-tabs-trigger>
                    <ui-tabs-trigger value="password">Password</ui-tabs-trigger>
                </ui-tabs-list>
                <ui-tabs-content value="account">Account settings</ui-tabs-content>
            </ui-tabs>
        </div>
    `,
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent, TabsContentComponent],
})
class FlexRowHostComponent {}

describe('TabsComponent layout (browser)', () => {
    it('stretches the tabs wrapper to its container width', () => {
        const fixture = TestBed.createComponent(FlexRowHostComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        const row = root.querySelector('[data-testid="row"]')!.getBoundingClientRect();
        const tabs = root.querySelector('[data-slot="tabs"]')!.getBoundingClientRect();
        expect(tabs.width).toBeCloseTo(row.width, 0);
        expect(tabs.width).toBe(360);
    });
});

@Component({
    template: `
        <div [attr.dir]="dir" style="--density: 1.5">
            <ui-tabs [tabs]="tabs" />
            <ui-tabs defaultValue="a">
                <ui-tabs-list>
                    <ui-tabs-trigger value="a">A</ui-tabs-trigger>
                    <ui-tabs-trigger value="b">B</ui-tabs-trigger>
                    <ui-tabs-trigger value="c">C</ui-tabs-trigger>
                </ui-tabs-list>
            </ui-tabs>
        </div>
    `,
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent],
})
class DensityHostComponent {
    dir = 'ltr';
    readonly tabs = [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B', disabled: true },
        { value: 'c', label: 'C' },
    ];
}

describe('TabsComponent density and keyboard (browser)', () => {
    it('scales simple-mode trigger padding with --density like custom mode', () => {
        const fixture = TestBed.createComponent(DensityHostComponent);
        fixture.detectChanges();
        const [simple, custom] = Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-slot="tabs-trigger"]'),
        ).filter((el, i) => i === 0 || el.closest('ui-tabs-trigger'));
        expect(getComputedStyle(simple).paddingLeft).toBe('18px');
        expect(getComputedStyle(custom).paddingLeft).toBe('18px');
        expect(getComputedStyle(simple).paddingTop).toBe('6px');
    });

    it.each([
        ['ltr', 'ArrowRight', 'C'],
        ['rtl', 'ArrowLeft', 'C'],
        ['ltr', 'ArrowLeft', 'C'],
        ['ltr', 'End', 'C'],
        ['ltr', 'Home', 'A'],
    ])('simple mode (%s): %s from A lands on %s, skipping the disabled tab and wrapping', (dir, key, label) => {
        const fixture = TestBed.createComponent(DensityHostComponent);
        fixture.componentInstance.dir = dir;
        fixture.detectChanges();
        const tabs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-tabs:first-of-type [role="tab"]');
        tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
        const active = (fixture.nativeElement as HTMLElement).querySelector('[role="tab"][aria-selected="true"]')!;
        expect(active.textContent!.trim()).toBe(label);
    });

    it.each([
        ['ArrowLeft', { altKey: true }],
        ['ArrowRight', { ctrlKey: true }],
        ['ArrowRight', { metaKey: true }],
        ['Home', { shiftKey: true }],
    ])('leaves %s with a modifier (%o) to the browser: no activation, not default-prevented', (key, modifier) => {
        const fixture = TestBed.createComponent(DensityHostComponent);
        fixture.detectChanges();
        const tabs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-tabs:first-of-type [role="tab"]');
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifier });
        tabs[0].dispatchEvent(event);
        fixture.detectChanges();
        expect(event.defaultPrevented).toBe(false);
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()).toBe('A');
    });

    it('custom mode: ArrowRight moves focus and activation to the next trigger', () => {
        const fixture = TestBed.createComponent(DensityHostComponent);
        fixture.detectChanges();
        const triggers = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-tabs-trigger button');
        triggers[0].focus();
        triggers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        expect(document.activeElement).toBe(triggers[1]);
        expect(triggers[1].getAttribute('aria-selected')).toBe('true');
    });
});

@Component({
    template: `
        <ui-tabs>
            <ui-tabs-list>
                <ui-tabs-trigger value="account">Account</ui-tabs-trigger>
                <ui-tabs-trigger value="password">Password</ui-tabs-trigger>
            </ui-tabs-list>
            <ui-tabs-content value="account">
                <ui-tabs defaultValue="nested">
                    <ui-tabs-list><ui-tabs-trigger value="nested">Nested</ui-tabs-trigger></ui-tabs-list>
                </ui-tabs>
            </ui-tabs-content>
        </ui-tabs>
        <ui-tabs [tabs]="later()" />
    `,
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent, TabsContentComponent],
})
class UnselectedHostComponent {
    readonly later = signal<TabConfig[]>([]);
}

describe('TabsComponent with no selection at init (browser)', () => {
    it('keeps one enabled trigger per list in the tab order, and links a tab to its panel', async () => {
        const fixture = TestBed.createComponent(UnselectedHostComponent);
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const triggers = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));
        const tabindexes = (): (string | null)[] => triggers().map(t => t.getAttribute('tabindex'));

        expect(tabindexes()).toEqual(['0', '-1']);

        fixture.componentInstance.later.set([
            { value: 'off', label: 'Off', content: 'Content off', disabled: true },
            { value: 'a', label: 'Alpha', content: 'Content A' },
            { value: 'b', label: 'Beta', content: 'Content B' },
        ]);
        await fixture.whenStable();
        expect(tabindexes().slice(2)).toEqual(['-1', '0', '-1']);

        const alpha = triggers()[3];
        alpha.click();
        await fixture.whenStable();
        const panel = root.querySelector<HTMLElement>(`#${alpha.getAttribute('aria-controls')}`);
        expect(panel?.textContent?.trim()).toBe('Content A');
        expect(panel?.getAttribute('aria-labelledby')).toBe(alpha.id);
    });
});

@Component({
    selector: 'app-wrapped-tab',
    template: `<ui-tabs-trigger value="general settings">General</ui-tabs-trigger>`,
    imports: [TabsTriggerComponent],
})
class WrappedTabComponent {}

@Component({
    template: `
        <ui-tabs [defaultValue]="selected">
            <ui-tabs-list [skeleton]="loading()">
                @for (format of formats; track format) {
                    <ui-tabs-trigger [value]="format">{{ format }}</ui-tabs-trigger>
                }
                <ui-tabs-trigger value="all">All</ui-tabs-trigger>
                <app-wrapped-tab />
            </ui-tabs-list>
            <ui-tabs-content value="general settings">General panel</ui-tabs-content>
        </ui-tabs>
    `,
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent, TabsContentComponent, WrappedTabComponent],
})
class GeneratedHostComponent {
    selected = '';
    readonly loading = signal(false);
    readonly formats = ['hex', 'rgb'];
}

describe('TabsComponent with generated and wrapped triggers (browser)', () => {
    it.each([
        ['', ['0', '-1', '-1', '-1']],
        ['general settings', ['-1', '-1', '-1', '0']],
    ])('with "%s" selected puts exactly one trigger in the tab order', async (selected, tabindexes) => {
        const fixture = TestBed.createComponent(GeneratedHostComponent);
        fixture.componentInstance.selected = selected;
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const triggers = Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));

        expect(triggers.map(t => t.getAttribute('tabindex'))).toEqual(tabindexes);

        triggers[3].click();
        await fixture.whenStable();
        const panel = root.querySelector('[role="tabpanel"]')!;
        expect(triggers[3].getAttribute('aria-controls')).toBe(panel.id);
        expect(panel.id).not.toMatch(/\s/);
        expect(panel.getAttribute('aria-labelledby')).toBe(triggers[3].id);
    });
});

describe('TabsComponent after its skeleton list (browser)', () => {
    it('puts the first trigger in the tab order', async () => {
        const fixture = TestBed.createComponent(GeneratedHostComponent);
        fixture.componentInstance.loading.set(true);
        await fixture.whenStable();
        fixture.componentInstance.loading.set(false);
        await fixture.whenStable();

        const triggers = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]'));
        expect(triggers.map(t => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
    });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabsComponent } from './tabs.component';
import { TabsListComponent } from './sub/tabs-list.component';
import { TabsTriggerComponent } from './sub/tabs-trigger.component';
import { TabsContentComponent } from './sub/tabs-content.component';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';

// Test host component for integration tests
@Component({
    template: `
        <ui-tabs [defaultValue]="defaultValue()" (tabChange)="onTabChange($event)">
            <ui-tabs-list>
                <ui-tabs-trigger value="tab1">Tab 1</ui-tabs-trigger>
                <ui-tabs-trigger value="tab2">Tab 2</ui-tabs-trigger>
                <ui-tabs-trigger value="tab3">Tab 3</ui-tabs-trigger>
            </ui-tabs-list>
            <ui-tabs-content value="tab1">Content 1</ui-tabs-content>
            <ui-tabs-content value="tab2">Content 2</ui-tabs-content>
            <ui-tabs-content value="tab3">Content 3</ui-tabs-content>
        </ui-tabs>
    `,
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent, TabsContentComponent]
})
class TestHostComponent {
    defaultValue = signal('tab1');
    selectedTab = '';
    onTabChange(value: string) {
        this.selectedTab = value;
    }
}

describe('TabsComponent', () => {
    let fixture: ComponentFixture<TabsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TabsComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TabsComponent);
        fixture.detectChanges();
    });

    it('should have data-slot="tabs"', () => {
        const div = fixture.debugElement.query(By.css('[data-slot="tabs"]'));
        expect(div).toBeTruthy();
    });
});

describe('TabsListComponent', () => {
    let fixture: ComponentFixture<TabsListComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TabsListComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TabsListComponent);
        fixture.detectChanges();
    });

    it('should have data-slot="tabs-list"', () => {
        const div = fixture.debugElement.query(By.css('[data-slot="tabs-list"]'));
        expect(div).toBeTruthy();
    });

    it('should have role="tablist"', () => {
        const div = fixture.debugElement.query(By.css('[role="tablist"]'));
        expect(div).toBeTruthy();
    });

    it('should render skeleton pills instead of the tablist when skeleton is true', () => {
        fixture.componentRef.setInput('skeleton', true);
        fixture.detectChanges();
        expect(fixture.debugElement.queryAll(By.css('ui-skeleton'))).toHaveLength(3);
        expect(fixture.debugElement.query(By.css('[role="tablist"]'))).toBeNull();
    });

    it('should render skeletonCount skeleton pills', () => {
        fixture.componentRef.setInput('skeleton', true);
        fixture.componentRef.setInput('skeletonCount', 5);
        fixture.detectChanges();
        expect(fixture.debugElement.queryAll(By.css('ui-skeleton'))).toHaveLength(5);
    });
});

describe('Tabs Integration', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let component: TestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should show default tab content initially', () => {
        const content = fixture.debugElement.query(By.css('[data-slot="tabs-content"]'));
        expect(content).toBeTruthy();
        expect(content.nativeElement.textContent).toContain('Content 1');
    });

    it('should have active trigger marked', () => {
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="tabs-trigger"]'));
        expect(triggers[0].nativeElement.getAttribute('aria-selected')).toBe('true');
        expect(triggers[0].nativeElement.dataset.state).toBe('active');
    });

    it('should switch tabs on trigger click', async () => {
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="tabs-trigger"]'));
        triggers[1].nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const content = fixture.debugElement.query(By.css('[data-slot="tabs-content"]'));
        expect(content.nativeElement.textContent).toContain('Content 2');
    });

    it('should emit tabChange on tab switch', async () => {
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="tabs-trigger"]'));
        triggers[2].nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.selectedTab).toBe('tab3');
    });

    it('should update aria-selected on tab switch', async () => {
        const triggers = fixture.debugElement.queryAll(By.css('[data-slot="tabs-trigger"]'));
        triggers[1].nativeElement.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(triggers[0].nativeElement.getAttribute('aria-selected')).toBe('false');
        expect(triggers[1].nativeElement.getAttribute('aria-selected')).toBe('true');
    });
});

@Component({
    imports: [TabsComponent, TabsListComponent, TabsTriggerComponent],
    template: `
        <ui-tabs defaultValue="a">
            <ui-tabs-list>
                <ui-tabs-trigger value="a">A</ui-tabs-trigger>
                <ui-tabs-trigger value="b">B</ui-tabs-trigger>
                <ui-tabs-trigger value="c">C</ui-tabs-trigger>
            </ui-tabs-list>
        </ui-tabs>
    `,
})
class ArrowedTabsHost {}

describe('TabsComponent arrow keys', () => {
    it('move focus and the active tab, wrapping, and leave chords and other keys alone', () => {
        const fixture = TestBed.createComponent(ArrowedTabsHost);
        fixture.detectChanges();
        const tabs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]'));
        let at = tabs[0];
        const press = (key: string, modifiers: KeyboardEventInit = {}): string => {
            at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
            fixture.detectChanges();
            at = tabs.find(tab => tab.getAttribute('aria-selected') === 'true')!;
            return at.textContent!.trim();
        };

        expect(press('ArrowRight')).toBe('B');
        expect(document.activeElement).toBe(tabs[1]);
        expect(press('End')).toBe('C');
        expect(press('ArrowRight')).toBe('A');
        expect(press('ArrowLeft')).toBe('C');
        expect(press('Home')).toBe('A');
        expect(press('ArrowRight', { altKey: true })).toBe('A');
        expect(press('a')).toBe('A');
    });
});

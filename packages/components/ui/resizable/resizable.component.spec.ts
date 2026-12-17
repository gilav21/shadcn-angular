import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import {
    ResizablePanelGroupComponent,
    ResizablePanelComponent,
    ResizableHandleComponent
} from './index';
import { describe, it, expect, beforeEach } from 'vitest';

@Component({
    template: `
    <ui-resizable-panel-group [direction]="direction()">
      <ui-resizable-panel [defaultSize]="50" class="panel-a">Left</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="50" class="panel-b">Right</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class TestHostComponent {
    direction = signal<'horizontal' | 'vertical'>('horizontal');
}

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-panel [defaultSize]="30">Left</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="70">Right</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class SplitHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group>
      @if (compact()) {
        <ui-resizable-panel [defaultSize]="20" [minSize]="15" [maxSize]="35">Compact</ui-resizable-panel>
      } @else {
        <ui-resizable-panel [defaultSize]="40">Wide</ui-resizable-panel>
      }
      <ui-resizable-handle />
      <ui-resizable-panel [defaultSize]="60">Right</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class SwappedPanelHostComponent {
    readonly compact = signal(false);
}

describe('ResizableComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let component: TestHostComponent;

    // Helper to mock layout
    const mockLayout = (element: HTMLElement, size: number) => {
        Object.defineProperty(element, 'offsetWidth', { configurable: true, value: size });
        Object.defineProperty(element, 'offsetHeight', { configurable: true, value: size });
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable(); // For initial setTimeout in panel
    });

    it('lays the panels out at their defaultSize from the first render', () => {
        const split = TestBed.createComponent(SplitHostComponent);
        split.detectChanges();
        const panels = split.debugElement.queryAll(By.directive(ResizablePanelComponent));
        expect(panels[0].nativeElement.style.flexBasis).toBe('30%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('70%');
    });

    it('should resize horizontal panels on touch drag, whatever a second finger does', () => {
        const group = fixture.debugElement.query(By.css('[data-slot="resizable-panel-group"]')).nativeElement;
        mockLayout(group, 1000);

        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        mockLayout(panels[0].nativeElement, 500);
        mockLayout(panels[1].nativeElement, 500);

        const handle = fixture.debugElement.query(By.directive(ResizableHandleComponent));
        const handleEl = handle.query(By.css('[data-slot="resizable-handle"]'));
        const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 0 });
        const other = { identifier: 9, clientX: 20, clientY: 300 };
        const touch = (type: string, touches: object[], changedTouches: object[]): Event =>
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches });

        // A thumb already rests elsewhere on the screen when the finger grabs the handle.
        handleEl.triggerEventHandler('touchstart', {
            preventDefault: () => { },
            touches: [other, finger(500)], targetTouches: [finger(500)], changedTouches: [finger(500)],
        });
        const second = { identifier: 11, clientX: 400, clientY: 0 };
        handleEl.triggerEventHandler('touchstart', {
            preventDefault: () => { },
            touches: [finger(500), second], targetTouches: [second], changedTouches: [second],
        });
        document.dispatchEvent(touch('touchend', [finger(500)], [other]));
        document.dispatchEvent(touch('touchmove', [other, finger(600)], [finger(600)]));
        fixture.detectChanges();

        expect(panels[0].nativeElement.style.flexBasis).toBe('60%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('40%');

        document.dispatchEvent(touch('touchend', [], [finger(600)]));
    });

    it('should ignore multi-touch start', () => {
        const group = fixture.debugElement.query(By.css('[data-slot="resizable-panel-group"]')).nativeElement;
        mockLayout(group, 1000);
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        mockLayout(panels[0].nativeElement, 500);
        mockLayout(panels[1].nativeElement, 500);
        const handle = fixture.debugElement.query(By.directive(ResizableHandleComponent));
        const handleEl = handle.query(By.css('[data-slot="resizable-handle"]'));

        handleEl.triggerEventHandler('touchstart', {
            preventDefault: () => { },
            touches: [{ clientX: 500, clientY: 0 }, { clientX: 520, clientY: 10 }],
            targetTouches: [{ clientX: 500, clientY: 0 }, { clientX: 520, clientY: 10 }]
        });
        // A pinch that then lifts a finger must not have started a drag.
        const move = new Event('touchmove', { bubbles: true, cancelable: true });
        (move as unknown as { touches: { clientX: number; clientY: number }[] }).touches = [{ clientX: 600, clientY: 0 }];
        document.dispatchEvent(move);
        fixture.detectChanges();

        expect(panels[0].nativeElement.style.flexBasis).toBe('50%');
        expect(document.body.style.cursor).toBe('');
        document.dispatchEvent(new Event('touchend', { bubbles: true }));
    });

    it('should resize horizontal panels on drag', () => {
        const group = fixture.debugElement.query(By.css('[data-slot="resizable-panel-group"]')).nativeElement;
        mockLayout(group, 1000); // 1000px width

        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        mockLayout(panels[0].nativeElement, 500);
        mockLayout(panels[1].nativeElement, 500);

        const handle = fixture.debugElement.query(By.directive(ResizableHandleComponent));

        const handleEl = handle.query(By.css('[data-slot="resizable-handle"]'));

        // Start drag at 500px
        handleEl.triggerEventHandler('mousedown', {
            button: 0,
            preventDefault: () => { },
            clientX: 500,
            clientY: 0
        });

        // Move to 600px (delta +100px -> +10%)
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 0 }));
        fixture.detectChanges();

        // Panel A should grow to 60%, Panel B shrink to 40%
        expect(panels[0].nativeElement.style.flexBasis).toBe('60%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('40%');

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('re-orients the handle when the group direction changes after init', async () => {
        const handle = (): HTMLElement => fixture.nativeElement.querySelector('[data-slot="resizable-handle"]');
        const panelA = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent))[0]
            .componentInstance as ResizablePanelComponent;
        const press = (key: string): void => {
            handle().dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
            fixture.detectChanges();
        };
        expect(handle().getAttribute('aria-orientation')).toBe('vertical');

        component.direction.set('vertical');
        fixture.detectChanges();

        expect(handle().getAttribute('aria-orientation')).toBe('horizontal');
        press('ArrowRight');
        expect(panelA.size()).toBe(50);
        press('ArrowDown');
        expect(panelA.size()).toBe(55);
    });

    it('should resize vertical panels on drag', async () => {
        component.direction.set('vertical');
        fixture.detectChanges();
        await fixture.whenStable();

        const group = fixture.debugElement.query(By.css('[data-slot="resizable-panel-group"]')).nativeElement;
        mockLayout(group, 1000); // 1000px height

        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        mockLayout(panels[0].nativeElement, 500);
        mockLayout(panels[1].nativeElement, 500);

        const handle = fixture.debugElement.query(By.directive(ResizableHandleComponent));

        const handleEl = handle.query(By.css('[data-slot="resizable-handle"]'));

        // Start drag at 500px
        handleEl.triggerEventHandler('mousedown', {
            button: 0,
            preventDefault: () => { },
            clientX: 0,
            clientY: 500
        });

        // Move to 600px (delta +100px -> +10%)
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 0, clientY: 600 }));
        fixture.detectChanges();

        // Panel A should grow to 60%, Panel B shrink to 40%
        expect(panels[0].nativeElement.style.flexBasis).toBe('60%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('40%');

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
});

@Component({
    template: `<ui-resizable-handle></ui-resizable-handle>`,
    imports: [ResizableHandleComponent]
})
class NoGroupHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-handle></ui-resizable-handle>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizableHandleComponent]
})
class NoPanelsHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-panel [defaultSize]="50">Panel</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <div data-slot="resizable-panel" style="flex-basis: 50%">Plain element</div>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class PlainNeighbourHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group>
      <ui-resizable-panel [defaultSize]="30">A</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="40">B</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="30">C</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class ThreePanelHostComponent { }

describe('Resizable drag guards', () => {
    it('resizes the two panels around the handle that took the key, not an earlier pair', () => {
        const fixture = TestBed.createComponent(ThreePanelHostComponent);
        fixture.detectChanges();
        fixture.detectChanges();
        const bars = fixture.nativeElement.querySelectorAll('[data-slot="resizable-handle"]') as NodeListOf<HTMLElement>;
        const sizes = (): number[] => fixture.debugElement.queryAll(By.directive(ResizablePanelComponent))
            .map((panel) => (panel.componentInstance as ResizablePanelComponent).size());
        expect(bars[1].getAttribute('aria-valuenow')).toBe('40');

        bars[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));

        expect(sizes()).toEqual([30, 45, 25]);
    });

    it('takes one finger at a time across the handles of a group, which share panels', () => {
        const fixture = TestBed.createComponent(ThreePanelHostComponent);
        fixture.detectChanges();
        const sized = fixture.nativeElement.querySelectorAll(
            '[data-slot="resizable-panel-group"], [data-slot="resizable-panel"]');
        sized.forEach((el: HTMLElement, i: number) =>
            Object.defineProperty(el, 'offsetWidth', { configurable: true, value: i === 0 ? 1000 : 333 }));
        const [first, second] = fixture.debugElement.queryAll(By.directive(ResizableHandleComponent));
        const bar = (handle: typeof first) => handle.query(By.css('[data-slot="resizable-handle"]'));
        const held = { identifier: 1, clientX: 100, clientY: 0 };
        const other = { identifier: 2, clientX: 700, clientY: 0 };
        const land = (handle: typeof first, touches: object[], finger: object): void => {
            bar(handle).triggerEventHandler('touchstart', {
                preventDefault: () => { }, touches, targetTouches: [finger], changedTouches: [finger],
            });
        };
        const touch = (type: string, touches: object[], changedTouches: object[]): void => {
            document.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }));
        };
        let secondResized = 0;
        second.componentInstance.resized.subscribe(() => secondResized++);
        const moved = { ...other, clientX: 720 };

        land(first, [held], held);
        // A mouse drag elsewhere in the group leaves the finger's hold in place.
        bar(second).triggerEventHandler('mousedown', { button: 0, preventDefault: () => { }, clientX: 700, clientY: 0 });
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        land(second, [held, other], other);
        touch('touchmove', [held, moved], [moved]);
        expect(secondResized).toBe(0);

        // Released: a resting finger that is given the same identifier holds nothing.
        touch('touchend', [], [held]);
        land(second, [held, other], other);
        touch('touchmove', [held, moved], [moved]);
        expect(secondResized).toBe(1);
        touch('touchend', [], [held, moved]);
    });

    it('starts no drag from a right or middle press', () => {
        const fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
        const size = (el: HTMLElement, value: number): void => {
            Object.defineProperty(el, 'offsetWidth', { configurable: true, value });
        };
        size(fixture.nativeElement.querySelector('[data-slot="resizable-panel-group"]'), 1000);
        fixture.nativeElement.querySelectorAll('[data-slot="resizable-panel"]').forEach((el: HTMLElement) => size(el, 500));
        let resized = 0;
        fixture.debugElement.query(By.directive(ResizableHandleComponent)).componentInstance.resized.subscribe(() => resized++);
        const bar = fixture.nativeElement.querySelector('[data-slot="resizable-handle"]') as HTMLElement;
        const drag = (button: number): void => {
            bar.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 500, bubbles: true, cancelable: true }));
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 550, bubbles: true }));
            document.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
        };

        drag(1);
        drag(2);
        expect(resized).toBe(0);

        drag(0);
        expect(resized).toBe(1);
    });

    const triggerDrag = (fixture: ComponentFixture<unknown>) => {
        const handleEl = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'));
        handleEl.triggerEventHandler('mousedown', {
            button: 0,
            preventDefault: () => { },
            clientX: 0,
            clientY: 0
        });
    };

    it('does nothing when the handle has no panel group ancestor', async () => {
        await TestBed.configureTestingModule({ imports: [NoGroupHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(NoGroupHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();

        triggerDrag(fixture);
        expect(document.body.style.cursor).toBe('');
    });

    it('resizes a plain element marked as a panel through its flex-basis', async () => {
        await TestBed.configureTestingModule({ imports: [PlainNeighbourHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(PlainNeighbourHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const group = fixture.nativeElement.querySelector('[data-slot="resizable-panel-group"]') as HTMLElement;
        const [panel, plain] = Array.from(group.querySelectorAll<HTMLElement>('[data-slot="resizable-panel"]'));
        for (const [el, size] of [[group, 1000], [panel, 500], [plain, 500]] as const) {
            Object.defineProperty(el, 'offsetWidth', { configurable: true, value: size });
        }

        fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'))
            .triggerEventHandler('mousedown', { button: 0, preventDefault: () => { }, clientX: 500, clientY: 0 });
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 0 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        fixture.detectChanges();

        expect(panel.style.flexBasis).toBe('60%');
        expect(plain.style.flexBasis).toBe('40%');
    });

    it('does nothing when there are no adjacent panels', async () => {
        await TestBed.configureTestingModule({ imports: [NoPanelsHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(NoPanelsHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();

        triggerDrag(fixture);
        expect(document.body.style.cursor).toBe('');
    });
});

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-panel [defaultSize]="50">A</ui-resizable-panel>
      <ui-resizable-handle />
      <ui-resizable-panel [defaultSize]="50" [minSize]="30" [maxSize]="60">B</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class AfterLimitedHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-panel [defaultSize]="50" [minSize]="40" [maxSize]="70" class="panel-a">A</ui-resizable-panel>
      <ui-resizable-handle></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="50" class="panel-b">B</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class LimitsHostComponent { }

@Component({
    template: `
    <ui-resizable-panel-group direction="vertical">
      <ui-resizable-panel [defaultSize]="50">Top</ui-resizable-panel>
      <ui-resizable-handle [withHandle]="withHandle()"></ui-resizable-handle>
      <ui-resizable-panel [defaultSize]="50">Bottom</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent]
})
class VerticalHostComponent {
    readonly withHandle = signal(false);
}

describe('Resizable vertical group', () => {
    const setup = async (): Promise<ComponentFixture<VerticalHostComponent>> => {
        await TestBed.configureTestingModule({ imports: [VerticalHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(VerticalHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    };

    it('is a horizontal separator that ArrowDown and ArrowUp resize, ignoring the horizontal arrows', async () => {
        const fixture = await setup();
        const top = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent))[0]
            .componentInstance as ResizablePanelComponent;
        const handle = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'));

        expect(handle.nativeElement.getAttribute('aria-orientation')).toBe('horizontal');

        handle.triggerEventHandler('keydown', { key: 'ArrowDown', preventDefault: () => { } });
        expect(top.size()).toBe(55);
        handle.triggerEventHandler('keydown', { key: 'ArrowRight', preventDefault: () => { } });
        expect(top.size()).toBe(55);
        handle.triggerEventHandler('keydown', { key: 'ArrowUp', preventDefault: () => { } });
        handle.triggerEventHandler('keydown', { key: 'ArrowUp', preventDefault: () => { } });
        expect(top.size()).toBe(45);
    });

    it('draws the grip inside the divider only while withHandle is on', async () => {
        const fixture = await setup();
        const divider = (): HTMLElement => fixture.nativeElement.querySelector('[data-slot="resizable-handle"]');
        expect(divider().querySelector('svg')).toBeNull();

        fixture.componentInstance.withHandle.set(true);
        fixture.detectChanges();
        expect(divider().querySelector('svg circle')).not.toBeNull();
    });
});

describe('Resizable panel limits and state', () => {
    const mockLayout = (element: HTMLElement, size: number) => {
        Object.defineProperty(element, 'offsetWidth', { configurable: true, value: size });
        Object.defineProperty(element, 'offsetHeight', { configurable: true, value: size });
    };

    const setupLimitsFixture = async (): Promise<ComponentFixture<LimitsHostComponent>> => {
        await TestBed.configureTestingModule({ imports: [LimitsHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(LimitsHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    };

    const startHorizontalDrag = (fixture: ComponentFixture<unknown>) => {
        const group = fixture.debugElement.query(By.css('[data-slot="resizable-panel-group"]')).nativeElement;
        mockLayout(group, 1000);
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        mockLayout(panels[0].nativeElement, 500);
        mockLayout(panels[1].nativeElement, 500);

        const handleEl = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'));
        handleEl.triggerEventHandler('mousedown', { button: 0, preventDefault: () => { }, clientX: 500, clientY: 0 });
        return panels;
    };

    it('settles a drag that overshoots a panel minSize on that limit', async () => {
        const fixture = await setupLimitsFixture();
        const panels = startHorizontalDrag(fixture);

        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 450, clientY: 0 }));
        fixture.detectChanges();
        expect(panels[0].nativeElement.style.flexBasis).toBe('45%');

        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 350, clientY: 0 }));
        fixture.detectChanges();
        expect(panels[0].nativeElement.style.flexBasis).toBe('40%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('60%');

        // Held past the limit, the pair no longer moves: nothing more is announced.
        const sizes: number[][] = [];
        const handle = fixture.debugElement.query(By.directive(ResizableHandleComponent)).componentInstance as ResizableHandleComponent;
        handle.resized.subscribe(e => sizes.push(e.sizes));
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 0 }));
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 250, clientY: 0 }));
        expect(sizes).toEqual([]);

        // Coming back inside the range resumes the drag.
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 450, clientY: 0 }));
        expect(sizes).toEqual([[45, 55]]);

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('settles a drag that overshoots a panel maxSize on that limit', async () => {
        const fixture = await setupLimitsFixture();
        const panels = startHorizontalDrag(fixture);

        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 750, clientY: 0 }));
        fixture.detectChanges();
        expect(panels[0].nativeElement.style.flexBasis).toBe('70%');
        expect(panels[1].nativeElement.style.flexBasis).toBe('30%');

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('routes a drag through the panels so size and sizeChange stay in step', async () => {
        const fixture = await setupLimitsFixture();
        const panels = startHorizontalDrag(fixture);
        const panelA = panels[0].componentInstance as ResizablePanelComponent;
        const panelB = panels[1].componentInstance as ResizablePanelComponent;

        const emitted: number[] = [];
        panelA.sizeChange.subscribe((v: number) => emitted.push(v));

        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 0 }));
        fixture.detectChanges();

        expect(panelA.size()).toBe(60);
        expect(panelB.size()).toBe(40);
        expect(emitted).toEqual([60]);

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('resizes with the arrow keys along the group axis', async () => {
        const fixture = await setupLimitsFixture();
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        const panelA = panels[0].componentInstance as ResizablePanelComponent;
        const panelB = panels[1].componentInstance as ResizablePanelComponent;
        const handleEl = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'));

        const resizedEvents: { delta: number; sizes: number[] }[] = [];
        (fixture.debugElement.query(By.directive(ResizableHandleComponent))
            .componentInstance as ResizableHandleComponent)
            .resized.subscribe(e => resizedEvents.push(e));

        handleEl.triggerEventHandler('keydown', { key: 'ArrowRight', preventDefault: () => { } });
        fixture.detectChanges();

        expect(panelA.size()).toBe(55);
        expect(panelB.size()).toBe(45);
        expect(panels[0].nativeElement.style.flexBasis).toBe('55%');
        expect(resizedEvents).toEqual([{ delta: 0, sizes: [55, 45] }]);

        handleEl.triggerEventHandler('keydown', { key: 'ArrowLeft', preventDefault: () => { } });
        fixture.detectChanges();
        expect(panelA.size()).toBe(50);

        // Shift takes a larger step, and Home and End go to the panel's own limits (40 and 70).
        const press = (key: string, shiftKey = false): void => {
            handleEl.triggerEventHandler('keydown', { key, shiftKey, preventDefault: () => { } });
        };
        press('ArrowRight', true);
        expect([panelA.size(), panelB.size()]).toEqual([60, 40]);
        press('End');
        expect([panelA.size(), panelB.size()]).toEqual([70, 30]);
        press('Home');
        expect([panelA.size(), panelB.size()]).toEqual([40, 60]);
    });

    it('follows the neighbours a view change swaps in', async () => {
        const fixture = TestBed.createComponent(SwappedPanelHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const divider = fixture.nativeElement.querySelector('[data-slot="resizable-handle"]') as HTMLElement;
        const values = (): (string | null)[] =>
            ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map(name => divider.getAttribute(name));
        expect(values()).toEqual(['40', '10', '90']);

        fixture.componentInstance.compact.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(values()).toEqual(['20', '15', '35']);
    });

    it('keeps the group full when a panel is swapped, the new one at its own size', async () => {
        const fixture = TestBed.createComponent(SwappedPanelHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const sizes = () => fixture.debugElement
            .queryAll(By.directive(ResizablePanelComponent))
            .map(panel => (panel.componentInstance as ResizablePanelComponent).size());

        fixture.componentInstance.compact.set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(sizes()).toEqual([20, 80]);

        fixture.componentInstance.compact.set(false);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(sizes()).toEqual([40, 60]);
    });

    it('ignores keys that are not on the group axis', async () => {
        const fixture = await setupLimitsFixture();
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        const panelA = panels[0].componentInstance as ResizablePanelComponent;
        const handleEl = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'));

        handleEl.triggerEventHandler('keydown', { key: 'ArrowUp', preventDefault: () => { } });
        handleEl.triggerEventHandler('keydown', { key: 'a', preventDefault: () => { } });
        fixture.detectChanges();

        expect(panelA.size()).toBe(50);
    });

    it('reports as its bounds where Home and End stop, limits of the panel after included', async () => {
        const fixture = TestBed.createComponent(AfterLimitedHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const divider = fixture.nativeElement.querySelector('[data-slot="resizable-handle"]') as HTMLElement;
        const stopsAt = (key: string) => {
            divider.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
            fixture.detectChanges();
            return divider.getAttribute('aria-valuenow');
        };
        const bounds = [divider.getAttribute('aria-valuemin'), divider.getAttribute('aria-valuemax')];

        expect(bounds).toEqual(['40', '70']);
        expect([stopsAt('Home'), stopsAt('End')]).toEqual(bounds);
    });

    it('publishes the real panel values on the separator', async () => {
        const fixture = await setupLimitsFixture();
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        const panelA = panels[0].componentInstance as ResizablePanelComponent;
        const handleEl = fixture.debugElement.query(By.css('[data-slot="resizable-handle"]'))
            .nativeElement as HTMLElement;

        expect(handleEl.getAttribute('aria-valuemin')).toBe('40');
        expect(handleEl.getAttribute('aria-valuemax')).toBe('70');

        panelA.updateSize(65);
        fixture.detectChanges();

        expect(handleEl.getAttribute('aria-valuenow')).toBe('65');
    });

    it('clamps updateSize and takes the difference out of the sibling', async () => {
        const fixture = await setupLimitsFixture();
        const panels = fixture.debugElement.queryAll(By.directive(ResizablePanelComponent));
        const panelA = panels[0].componentInstance as ResizablePanelComponent;
        const panelB = panels[1].componentInstance as ResizablePanelComponent;

        panelA.updateSize(95);
        fixture.detectChanges();

        expect(panelA.size()).toBe(70);
        expect(panelB.size()).toBe(30);
        expect(panelA.size() + panelB.size()).toBe(100);
    });
});

@Component({
    template: `
    <ui-resizable-panel-group direction="horizontal">
      <ui-resizable-panel [defaultSize]="100">Only</ui-resizable-panel>
    </ui-resizable-panel-group>
  `,
    imports: [ResizablePanelGroupComponent, ResizablePanelComponent]
})
class LonePanelHostComponent { }

describe('ResizablePanel updateSize', () => {
    it('takes the difference from the previous panel when it is the last, and from no one when it is alone', async () => {
        await TestBed.configureTestingModule({ imports: [SplitHostComponent, LonePanelHostComponent] }).compileComponents();
        const split = TestBed.createComponent(SplitHostComponent);
        split.detectChanges();
        await split.whenStable();
        const [first, last] = split.debugElement.queryAll(By.directive(ResizablePanelComponent))
            .map(d => d.componentInstance as ResizablePanelComponent);

        last.updateSize(60);
        expect([first.size(), last.size()]).toEqual([40, 60]);

        const lone = TestBed.createComponent(LonePanelHostComponent);
        lone.detectChanges();
        await lone.whenStable();
        const only = lone.debugElement.query(By.directive(ResizablePanelComponent))
            .componentInstance as ResizablePanelComponent;

        only.updateSize(70);
        expect(only.size()).toBe(70);
    });

    it('updates its size and emits the change', async () => {
        await TestBed.configureTestingModule({ imports: [TestHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();

        const panel = fixture.debugElement.query(By.directive(ResizablePanelComponent))
            .componentInstance as ResizablePanelComponent;

        let emitted = 0;
        panel.sizeChange.subscribe((v: number) => (emitted = v));
        panel.updateSize(72);
        fixture.detectChanges();

        expect(panel.size()).toBe(72);
        expect(emitted).toBe(72);
        expect(panel.el.nativeElement.style.flexBasis).toBe('72%');
    });
});

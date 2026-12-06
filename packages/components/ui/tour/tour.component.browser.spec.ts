import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect } from 'vitest';
import { userEvent } from 'vitest/browser';
import { TourComponent, type TourStep } from './tour.component';

@Component({
    imports: [TourComponent],
    template: `
        <div id="real-step1" style="position:fixed;top:100px;left:100px;width:200px;height:50px;">Step 1 Target</div>
        <div id="real-step2" style="position:fixed;top:300px;left:100px;width:200px;height:50px;">Step 2 Target</div>
        <ui-tour [steps]="steps" [(active)]="active" (done)="doneCount = doneCount + 1" />
    `,
})
class Host {
    readonly steps: TourStep[] = [
        { target: '#real-step1', title: 'Step 1', description: 'First step description' },
        { target: '#real-step2', title: 'Step 2', description: 'Second step description' },
    ];
    readonly active = signal(true);
    doneCount = 0;
}

async function flush(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

describe('TourComponent (real keyboard)', () => {
    it('advances exactly one step when Enter is pressed on the focused Next button', async () => {
        const fixture = TestBed.createComponent(Host);
        await flush(fixture);
        const tour = fixture.debugElement.query(By.directive(TourComponent)).componentInstance as TourComponent;
        const root: HTMLElement = fixture.nativeElement;
        await expect.poll(() => root.querySelectorAll('[data-slot="tour-card"] button').length).toBeGreaterThan(0);
        const buttons = root.querySelectorAll<HTMLButtonElement>('[data-slot="tour-card"] button');

        buttons[buttons.length - 1].focus();
        await userEvent.keyboard('{Enter}');
        await flush(fixture);

        expect(tour.currentIndex()).toBe(1);
        expect(fixture.componentInstance.doneCount).toBe(0);
        fixture.destroy();
    });
});

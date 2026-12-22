import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, ApplicationRef } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CopyToDirective } from './copy-to.directive';
import { motionScale } from '../lib/media';

function clickButton(button: HTMLButtonElement): void {
	button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

// The indicator is created in a clipboard.writeText().then() microtask that the
// zone whenStable doesn't drain under the jest leg. Flush microtasks explicitly
// (Promise-only, so it is safe under fake timers).
function flushPromises(): Promise<void> {
	return Promise.resolve().then(() => Promise.resolve());
}

@Component({
	template: `
		<button [uiCopyTo]="textToCopy" (copied)="onCopied()">
			Copy Text
		</button>
	`,
	imports: [CopyToDirective],
})
class TestHostComponent {
	textToCopy = 'Hello, World!';
	copiedCount = 0;

	onCopied() {
		this.copiedCount++;
	}
}

describe('CopyToDirective', () => {
	let fixture: ComponentFixture<TestHostComponent>;
	let host: TestHostComponent;
	let appRef: ApplicationRef;

	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [TestHostComponent],
		}).compileComponents();

		fixture = TestBed.createComponent(TestHostComponent);
		host = fixture.componentInstance;
		appRef = TestBed.inject(ApplicationRef);
		fixture.detectChanges();
		await fixture.whenStable();

		// Mock clipboard API - use defineProperty to bypass readonly
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				writeText: vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()),
			},
			writable: true,
			configurable: true,
		});
	});

	afterEach(() => {
		// Clean up any remaining indicator elements
		document.body.querySelectorAll('.ui-copy-indicator').forEach((el) => el.remove());
		vi.restoreAllMocks();
	});

	it('should copy text to clipboard on click', async () => {
		const copyWriteTextSpy = vi.spyOn(navigator.clipboard, 'writeText');
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

		clickButton(button);
		await fixture.whenStable();

		expect(copyWriteTextSpy).toHaveBeenCalledWith('Hello, World!');
	});

	it('should stay silent when the clipboard write is rejected', async () => {
		vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'));
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
		const initialCount = host.copiedCount;
		const unhandled: PromiseRejectionEvent[] = [];
		const record = (e: PromiseRejectionEvent) => {
			e.preventDefault();
			unhandled.push(e);
		};
		globalThis.addEventListener('unhandledrejection', record);

		clickButton(button);
		await fixture.whenStable();
		// The browser reports an unhandled rejection after the microtask queue drains.
		await new Promise(resolve => setTimeout(resolve, 20));
		globalThis.removeEventListener('unhandledrejection', record);

		expect(unhandled).toHaveLength(0);
		expect(host.copiedCount).toBe(initialCount);
		expect(document.body.querySelector('.ui-copy-indicator')).toBeNull();
	});

	it('should stay silent where the clipboard API does not exist', async () => {
		Object.defineProperty(navigator, 'clipboard', { value: undefined, writable: true, configurable: true });
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
		const initialCount = host.copiedCount;

		clickButton(button);
		// A throwing listener is reported to Angular's error handler, which the test app rethrows.
		await fixture.whenStable();
		appRef.tick();

		expect(host.copiedCount).toBe(initialCount);
		expect(document.body.querySelector('.ui-copy-indicator')).toBeNull();
	});

	it('should emit copied output after successful copy', async () => {
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
		const initialCount = host.copiedCount;

		clickButton(button);
		appRef.tick();
		await fixture.whenStable();

		expect(host.copiedCount).toBe(initialCount + 1);
	});

	it('should show indicator element after copy', async () => {
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

		expect(document.body.querySelector('.ui-copy-indicator')).toBeNull();

		document.documentElement.style.setProperty('--motion', '1.5');
		// Still 0 where the machine asks for reduced motion.
		const scale = motionScale();
		clickButton(button);
		appRef.tick();
		await flushPromises();
		document.documentElement.style.removeProperty('--motion');

		const indicator = document.body.querySelector('.ui-copy-indicator');
		expect(indicator).toBeTruthy();
		expect(indicator?.textContent).toBe('Copied!');
		// It fades in. Not in jsdom, which has no animations at all.
		if (indicator && 'getAnimations' in indicator) {
			const durations = indicator.getAnimations().map(a => a.effect?.getTiming().duration);
			expect(durations).toEqual(scale ? [150 * scale] : []);
		}
	});

	it('should remove indicator after timeout', async () => {
		vi.useFakeTimers();
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

		clickButton(button);
		appRef.tick();
		await flushPromises();

		expect(document.body.querySelector('.ui-copy-indicator')).toBeTruthy();

		// Fast-forward time by 1500ms
		vi.advanceTimersByTime(1500);

		expect(document.body.querySelector('.ui-copy-indicator')).toBeNull();

		vi.useRealTimers();
	});

	it('should clean up on destroy', async () => {
		const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

		clickButton(button);
		appRef.tick();
		await flushPromises();

		const indicator = document.body.querySelector('.ui-copy-indicator');
		expect(indicator).toBeTruthy();

		fixture.destroy();

		// After destroy, the directive's ngOnDestroy should clean up the indicator
		const indicatorAfterDestroy = document.body.querySelector('.ui-copy-indicator');
		expect(indicatorAfterDestroy).toBeNull();
	});
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChipListComponent } from './chip-list.component';
import { BadgeComponent } from '../badge';
import { Component } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, vi } from 'vitest';

@Component({
    template: `
    <ui-chip-list [(ngModel)]="chips" [placeholder]="placeholder"></ui-chip-list>
  `,
    imports: [ChipListComponent, FormsModule]
})
class TestHostComponent {
    chips: string[] = ['React', 'Angular'];
    placeholder = 'Add tech...';
}

describe('ChipListComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent, ChipListComponent, BadgeComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();

        // Manually write value to ensure initialization if ngModel is async
        const chipList = fixture.debugElement.query(By.directive(ChipListComponent)).componentInstance;
        chipList.writeValue(host.chips);
        fixture.detectChanges();
    });

    it('should render initial chips', () => {
        fixture.detectChanges();
        const chips = fixture.debugElement.queryAll(By.directive(BadgeComponent));
        expect(chips).toHaveLength(2);
        expect(chips[0].nativeElement.textContent).toContain('React');
        expect(chips[1].nativeElement.textContent).toContain('Angular');
    });

    it('should add chip on Enter', async () => {
        const chipListDebug = fixture.debugElement.query(By.directive(ChipListComponent));
        const chipList = chipListDebug.componentInstance as ChipListComponent;
        const inputDebug = fixture.debugElement.query(By.css('input'));
        const input = inputDebug.nativeElement as HTMLInputElement;

        input.value = 'Vue';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();

        input.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            bubbles: true,
            cancelable: true,
            composed: true
        }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Check component's internal state
        expect(chipList.chips()).toHaveLength(3);
        expect(chipList.chips()).toContain('Vue');
        expect(chipList.inputValue()).toBe(''); // Should clear input
    });

    it('should remove chip on delete button click', () => {
        const chips = fixture.debugElement.queryAll(By.directive(BadgeComponent));
        const removeBtn = chips[0].query(By.css('button[data-slot="chip-remove"]'));

        removeBtn.nativeElement.click();
        fixture.detectChanges();

        expect(host.chips).toHaveLength(1);
        expect(host.chips).not.toContain('React');
        expect(host.chips).toContain('Angular');
    });

    it('renders a compact remove button (not the 36px ui-button) so chips stay chip-sized', () => {
        const chips = fixture.debugElement.queryAll(By.directive(BadgeComponent));
        const removeBtn = chips[0].query(By.css('button[data-slot="chip-remove"]'));
        // The remove control must be a plain <button>, not a ui-button whose
        // density CSS forces a 36px box and inflates the whole chip.
        expect(removeBtn).toBeTruthy();
        expect(removeBtn.query(By.css('ui-button'))).toBeNull();
        expect(removeBtn.nativeElement.tagName.toLowerCase()).toBe('button');
        const rect = removeBtn.nativeElement.getBoundingClientRect();
        expect(rect.height).toBeLessThanOrEqual(24);
        expect(rect.width).toBeLessThanOrEqual(24);
    });

    it('should remove last chip on Backspace if input empty', async () => {
        const inputDebug = fixture.debugElement.query(By.css('input'));
        const input = inputDebug.nativeElement;

        expect(input.value).toBe('');

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host.chips).toHaveLength(1);
        // Should remove 'Angular' (last one)
        expect(host.chips).toEqual(['React']);
    });
});

describe('ChipListComponent (standalone unit)', () => {
    let fixture: ComponentFixture<ChipListComponent>;
    let component: ChipListComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ChipListComponent, FormsModule]
        }).compileComponents();

        fixture = TestBed.createComponent(ChipListComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('names each remove button after its chip, in the active locale', () => {
        component.writeValue(['React', 'Angular']);
        fixture.detectChanges();
        const labels = () => Array.from(
            fixture.nativeElement.querySelectorAll('button[data-slot="chip-remove"]') as NodeListOf<HTMLButtonElement>,
            (b) => b.getAttribute('aria-label'),
        );
        expect(labels()).toEqual(['Remove React', 'Remove Angular']);

        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(labels()).toEqual(['הסר את React', 'הסר את Angular']);
    });

    // The cap itself is stylesheet-derived, so its size is asserted as rendered layout in the browser spec.
    it('scrolls instead of growing only when maxRows is set', () => {
        expect(component.containerClasses()).not.toContain('overflow-y-auto');

        fixture.componentRef.setInput('maxRows', 3);
        fixture.detectChanges();

        const box = fixture.nativeElement.querySelector('[data-slot="chip-list"]');
        expect(component.containerClasses()).toContain('overflow-y-auto');
        expect(box.hasAttribute('data-max-rows')).toBe(true);
        expect(box.style.getPropertyValue('--_rows')).toBe('3');
    });

    it('containerClasses reflects the disabled state', () => {
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        expect(component.containerClasses()).toContain('opacity-50');
        expect(component.containerClasses()).toContain('cursor-not-allowed');
    });

    it('focusInput does nothing when disabled', () => {
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        const focusSpy = vi.spyOn(component.inputComponent(), 'focus');
        component.focusInput();
        expect(focusSpy).not.toHaveBeenCalled();
    });

    it('focusInput focuses the input when enabled', () => {
        const focusSpy = vi.spyOn(component.inputComponent(), 'focus').mockImplementation(() => { });
        component.focusInput();
        expect(focusSpy).toHaveBeenCalledTimes(1);
    });

    it('addChip ignores blank/whitespace-only values', () => {
        const added: string[] = [];
        component.chipAdded.subscribe(v => added.push(v));
        component.addChip('   ');
        expect(component.chips()).toHaveLength(0);
        expect(added).toHaveLength(0);
    });

    it('addChip drops duplicates (allowDuplicates=false) and clears the input', () => {
        const added: string[] = [];
        component.chipAdded.subscribe(v => added.push(v));
        component.addChip('React');
        expect(component.chips()).toEqual(['React']);
        expect(added).toEqual(['React']);

        component.inputValue.set('React');
        component.addChip('React');
        // Still one chip; input cleared; no second emit
        expect(component.chips()).toEqual(['React']);
        expect(component.inputValue()).toBe('');
        expect(added).toEqual(['React']);
    });

    it('addChip keeps duplicates when allowDuplicates=true', () => {
        fixture.componentRef.setInput('allowDuplicates', true);
        fixture.detectChanges();
        component.addChip('React');
        component.addChip('React');
        expect(component.chips()).toEqual(['React', 'React']);
    });

    it('onKeyDown adds a chip when a separator key is pressed', () => {
        fixture.componentRef.setInput('separatorKeys', [',']);
        fixture.detectChanges();
        component.inputValue.set('Svelte');
        const event = new KeyboardEvent('keydown', { key: ',', cancelable: true });
        const preventSpy = vi.spyOn(event, 'preventDefault');
        component.onKeyDown(event);
        expect(preventSpy).toHaveBeenCalled();
        expect(component.chips()).toEqual(['Svelte']);
    });

    describe('pasting', () => {
        const paste = (text: string): ClipboardEvent => {
            const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
            Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
            fixture.nativeElement.querySelector('input').dispatchEvent(event);
            fixture.detectChanges();
            return event;
        };

        it('makes one chip per item of a pasted list, each added once, and keeps what stood after the caret', () => {
            fixture.componentRef.setInput('separatorKeys', [',']);
            fixture.detectChanges();
            const added: string[] = [];
            component.chipAdded.subscribe(chip => added.push(chip));
            component.inputValue.set('tail');
            fixture.detectChanges();
            const field: HTMLInputElement = fixture.nativeElement.querySelector('input');
            field.setSelectionRange(0, 0);

            paste('red, green\nblue, red, teal');

            expect(component.chips()).toEqual(['red', 'green', 'blue', 'teal']);
            expect(added).toEqual(['red', 'green', 'blue', 'teal']);
            expect(component.inputValue()).toBe('tail');
        });

        it.each([
            ['text with no separator in it', [','], 'plain'],
            ['a list with no separator configured', [], 'a,b\nc'],
        ])('leaves %s to the browser', (...[, separators, text]) => {
            fixture.componentRef.setInput('separatorKeys', separators);
            fixture.detectChanges();

            const event = paste(text as string);

            expect(event.defaultPrevented).toBe(false);
            expect(component.chips()).toEqual([]);
        });
    });

    it('onKeyDown on Enter with empty value does not add a chip', () => {
        component.inputValue.set('   ');
        const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
        component.onKeyDown(event);
        expect(component.chips()).toHaveLength(0);
    });

    it('onKeyDown Backspace removes the last chip only when input is empty', () => {
        const removed: string[] = [];
        component.chipRemoved.subscribe(v => removed.push(v));
        component.writeValue(['a', 'b']);
        component.inputValue.set('');
        component.onKeyDown(new KeyboardEvent('keydown', { key: 'Backspace' }));
        expect(component.chips()).toEqual(['a']);
        expect(removed).toEqual(['b']);
    });

    it('onKeyDown Backspace is a no-op when the input still has text', () => {
        component.writeValue(['a', 'b']);
        component.inputValue.set('typing');
        component.onKeyDown(new KeyboardEvent('keydown', { key: 'Backspace' }));
        expect(component.chips()).toEqual(['a', 'b']);
    });

    it('onInputChange updates the inputValue signal', () => {
        component.onInputChange('hello');
        expect(component.inputValue()).toBe('hello');
    });

    it('paints chip text black on a light colour, white on a dark one, and leaves unpainted chips alone', () => {
        fixture.componentRef.setInput('chipColors', { React: '#ffffff', Go: '#1e293b' });
        component.writeValue(['React', 'Go', 'Angular']);
        fixture.detectChanges();
        const colors = Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-badge'),
            chip => chip.style.color,
        );
        expect(colors).toEqual(['rgb(0, 0, 0)', 'rgb(255, 255, 255)', '']);
    });

    it('removeChip removes the chip, emits, stops propagation, and re-focuses after the timeout', () => {
        vi.useFakeTimers();
        const focusSpy = vi.spyOn(component.inputComponent(), 'focus').mockImplementation(() => { });
        const removed: string[] = [];
        component.chipRemoved.subscribe(v => removed.push(v));
        component.writeValue(['a', 'b', 'c']);
        const event = new Event('click');
        const stopSpy = vi.spyOn(event, 'stopPropagation');
        component.removeChip(1, event);
        expect(stopSpy).toHaveBeenCalled();
        expect(component.chips()).toEqual(['a', 'c']);
        expect(removed).toEqual(['b']);
        // The deferred focus (setTimeout) restores focus to the input after removal.
        focusSpy.mockClear();
        vi.runAllTimers();
        expect(focusSpy).toHaveBeenCalled();
        vi.useRealTimers();
    });

    it('onBlur marks the control as touched', () => {
        let touched = false;
        component.registerOnTouched(() => { touched = true; });
        component.onBlur();
        expect(touched).toBe(true);
    });

    it('writeValue tolerates a null value', () => {
        component.writeValue(null as unknown as string[]);
        expect(component.chips()).toEqual([]);
    });

    it('setDisabledState disables the control without the disabled input', () => {
        component.writeValue(['React']);
        fixture.detectChanges();
        expect(component.isDisabled()).toBe(false);
        expect(fixture.nativeElement.querySelector('[data-slot="chip-remove"]')).not.toBeNull();

        component.setDisabledState(true);
        fixture.detectChanges();

        expect(component.isDisabled()).toBe(true);
        const fieldset = fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement;
        expect(fieldset.disabled).toBe(true);
        expect(fieldset.dataset['disabled']).toBe('true');
        expect(fixture.nativeElement.querySelector('[data-slot="chip-remove"]')).toBeNull();

        component.setDisabledState(false);
        fixture.detectChanges();
        expect(component.isDisabled()).toBe(false);
    });

    it('keeps the disabled input authoritative while the form re-enables', () => {
        fixture.componentRef.setInput('disabled', true);
        component.setDisabledState(false);
        fixture.detectChanges();
        expect(component.isDisabled()).toBe(true);
    });
});

/**
 * A REAL blur, not `component.onBlur()`.
 *
 * `ui-input` exposes no `blur` output and `blur` does not bubble, so the old
 * `(blur)` binding on it never fired — the control was never marked touched,
 * and any validation message gated on `ng-touched` never appeared. Every
 * existing blur test called the method directly, which is exactly why none of
 * them noticed.
 */
describe('ChipListComponent — touched on a real blur', () => {
    @Component({
        standalone: true,
        imports: [ChipListComponent, ReactiveFormsModule],
        template: `<ui-chip-list [formControl]="control" />`,
    })
    class BlurHostComponent {
        readonly control = new FormControl('');
    }

    it('marks the control touched when the field is blurred', async () => {
        await TestBed.resetTestingModule();
        await TestBed.configureTestingModule({ imports: [BlurHostComponent] }).compileComponents();
        const blurFixture = TestBed.createComponent(BlurHostComponent);
        blurFixture.detectChanges();
        await blurFixture.whenStable();
        blurFixture.detectChanges();

        const field: HTMLInputElement = blurFixture.nativeElement.querySelector('input');
        expect(blurFixture.componentInstance.control.touched).toBe(false);

        field.focus();
        field.blur();
        blurFixture.detectChanges();
        await blurFixture.whenStable();

        expect(blurFixture.componentInstance.control.touched).toBe(true);
        blurFixture.destroy();
    });
});

describe('ChipListComponent — IME composition and duplicate chips', () => {
    const setup = (): ComponentFixture<ChipListComponent> => {
        const fixture = TestBed.createComponent(ChipListComponent);
        fixture.componentRef.setInput('separatorKeys', [',']);
        fixture.detectChanges();
        return fixture;
    };
    const field = (fixture: ComponentFixture<ChipListComponent>): HTMLInputElement =>
        fixture.nativeElement.querySelector('input');
    const draft = (fixture: ComponentFixture<ChipListComponent>, text: string): void => {
        field(fixture).value = text;
        field(fixture).dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const press = (fixture: ComponentFixture<ChipListComponent>, init: KeyboardEventInit): void => {
        field(fixture).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
        fixture.detectChanges();
    };

    it('does not commit a chip while an IME composition is active', () => {
        const fixture = setup();
        const chips = fixture.componentInstance.chips;
        draft(fixture, '中');

        press(fixture, { key: 'Enter', isComposing: true });
        expect(chips()).toEqual([]);
        expect(fixture.componentInstance.inputValue()).toBe('中');

        press(fixture, { key: 'Enter', isComposing: false, keyCode: 229 });
        expect(chips()).toEqual([]);

        press(fixture, { key: ',', isComposing: true });
        expect(chips()).toEqual([]);

        press(fixture, { key: 'Enter' });
        expect(chips()).toEqual(['中']);
    });

    it('renders and removes duplicate chips without a duplicate-key error', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const fixture = setup();
        fixture.componentRef.setInput('allowDuplicates', true);
        fixture.componentInstance.writeValue(['a', 'b', 'a']);
        fixture.detectChanges();
        const chipTexts = (): (string | undefined)[] =>
            Array.from(fixture.nativeElement.querySelectorAll('ui-badge') as NodeListOf<HTMLElement>)
                .map(chip => chip.textContent?.trim());
        const removeChip = (index: number): void => {
            (fixture.nativeElement.querySelectorAll('[data-slot="chip-remove"]')[index] as HTMLElement).click();
            fixture.detectChanges();
        };
        expect(chipTexts()).toEqual(['a', 'b', 'a']);

        // Angular checks track keys only while it reconciles an already-rendered list: removing the
        // middle chip leaves two equal ones, which is where a text key collides (NG0955)
        removeChip(1);
        expect(chipTexts()).toEqual(['a', 'a']);

        removeChip(1);
        expect(fixture.componentInstance.chips()).toEqual(['a']);
        expect(chipTexts()).toEqual(['a']);
        const logged = [...warn.mock.calls, ...error.mock.calls].flat().map(String);
        expect(logged.filter(line => line.includes('NG0955'))).toEqual([]);
        warn.mockRestore();
        error.mockRestore();
    });
});

describe('ChipListComponent keys on the container', () => {
    it('go to the text field only when pressed on the container itself', () => {
        const fixture = TestBed.createComponent(ChipListComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const box = host.querySelector<HTMLElement>('[data-slot="chip-list"]')!;
        const field = host.querySelector('input')!;
        const child = box.appendChild(document.createElement('button'));
        const enter = (target: HTMLElement) =>
            target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

        enter(child);
        expect(document.activeElement).not.toBe(field);

        enter(box);
        expect(document.activeElement).toBe(field);
    });
});

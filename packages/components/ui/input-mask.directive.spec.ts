import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal, viewChild } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { InputMaskDirective } from './input-mask.directive';
import { InputComponent } from './input';
import { describe, it, expect, beforeEach } from 'vitest';

@Component({
    template: `
        <ui-input [uiInputMask]="'(999) 999-9999'" [ngModel]="'5551234567'" />
        <ui-input [uiInputMask]="'(999) 999-9999'" [formControl]="control" />
        <input data-testid="native" [uiInputMask]="'(999) 999-9999'" [ngModel]="'5551234567'" />
    `,
    imports: [InputMaskDirective, InputComponent, FormsModule, ReactiveFormsModule],
})
class InitialModelHostComponent {
    readonly control = new FormControl('5551234567');
}

describe('InputMaskDirective with an initial model value', () => {
    it('formats the value a form writes in, on a ui-input and on a native input', async () => {
        await TestBed.configureTestingModule({ imports: [InitialModelHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(InitialModelHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();

        const [uiField, controlField, nativeField] = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input'));
        expect(uiField.value).toBe('(555) 123-4567');
        expect(controlField.value).toBe('(555) 123-4567');
        expect(nativeField.value).toBe('(555) 123-4567');
    });
});

@Component({
    template: `<input uiInputMask="(000) 000-0000" />`,
    imports: [InputMaskDirective]
})
class TestHostComponent {}

@Component({
    template: `<input uiInputMask="00/00/0000" />`,
    imports: [InputMaskDirective]
})
class DateMaskTestHostComponent {}

@Component({
    template: `<input uiInputMask="(000) 000-0000" [showMaskTyped]="true" />`,
    imports: [InputMaskDirective]
})
class ShowMaskTypedTestHostComponent {}

@Component({
    template: `<input uiInputMask="aaa-0000" />`,
    imports: [InputMaskDirective]
})
class AlphaNumericMaskTestHostComponent {}

@Component({
    template: `<input [uiInputMask]="mask()" />`,
    imports: [InputMaskDirective]
})
class BoundMaskTestHostComponent {
    readonly mask = signal('(999) 999-9999');
}

describe('InputMaskDirective with a bound mask', () => {
    it('should apply a mask bound as an input, and a mask changed at runtime on the next keystroke', async () => {
        await TestBed.configureTestingModule({ imports: [BoundMaskTestHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(BoundMaskTestHostComponent);
        fixture.detectChanges();
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        const type = (text: string): void => {
            input.value = text;
            input.dispatchEvent(new Event('input'));
        };

        type('5551234567');
        expect(input.value).toBe('(555) 123-4567');

        fixture.componentInstance.mask.set('99-99');
        fixture.detectChanges();
        type('1234');
        expect(input.value).toBe('12-34');
    });
});

@Component({
    template: `
        <input
            [uiInputMask]="mask()"
            [showMaskTyped]="fills()"
            [requireComplete]="strict()"
            [formControl]="control"
            #maskRef="uiInputMask"
            (unmaskedChange)="changes.push($event)"
        />
    `,
    imports: [InputMaskDirective, ReactiveFormsModule],
})
class MaskDataHostComponent {
    readonly mask = signal('');
    readonly fills = signal(false);
    readonly strict = signal(false);
    readonly control = new FormControl('');
    readonly changes: string[] = [];
    readonly directive = viewChild.required<InputMaskDirective>('maskRef');
}

describe('InputMaskDirective data and literals', () => {
    let fixture: ComponentFixture<MaskDataHostComponent>;
    let field: HTMLInputElement;
    const typeEach = (text: string): void => {
        for (const char of text) {
            field.value += char;
            field.setSelectionRange(field.value.length, field.value.length);
            field.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: char }));
        }
    };
    const setMask = (mask: string): void => {
        fixture.componentInstance.mask.set(mask);
        fixture.detectChanges();
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [MaskDataHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(MaskDataHostComponent);
        fixture.detectChanges();
        field = fixture.nativeElement.querySelector('input');
    });

    it('keeps a typed digit that is also a literal of the mask, typed, pasted, or pasted with the prefix', () => {
        setMask('+1 (999) 999-9999');
        typeEach('2125551234');
        expect(field.value).toBe('+1 (212) 555-1234');

        for (const pasted of ['2125551234', '12125551234', '+1 (212) 555-1234']) {
            field.value = pasted;
            field.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
            expect(field.value).toBe('+1 (212) 555-1234');
        }
    });

    it('leaves the characters behind a deletion in their own slot type when the mask mixes letters and digits', () => {
        setMask('aaa-999');
        field.value = 'BC-123';
        field.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
        expect(field.value).toBe('BC-123');
        expect(fixture.componentInstance.directive().unmaskedValue()).toBe('BC123');

        fixture.componentInstance.fills.set(true);
        fixture.detectChanges();
        field.value = 'BC-123';
        field.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
        expect(field.value).toBe('BC_-123');
    });

    it('keeps the unmasked data in step with what a form writes, a reset and a repeated value included', () => {
        setMask('(999) 999-9999');
        const { control, directive } = fixture.componentInstance;
        typeEach('555');
        expect(directive().unmaskedValue()).toBe('555');

        control.setValue('999');
        expect(directive().unmaskedValue()).toBe('999');
        control.setValue('(555) ');
        expect(directive().unmaskedValue()).toBe('555');

        control.reset();
        expect(field.value).toBe('');
        expect(directive().unmaskedValue()).toBe('');
        expect(directive().complete()).toBe(false);
        expect(fixture.componentInstance.changes.at(-1)).toBe('');
    });

    it('is complete, and valid, when no slot of the mask is required', () => {
        setMask('?999');
        fixture.componentInstance.strict.set(true);
        fixture.detectChanges();

        typeEach('5');
        expect(fixture.componentInstance.directive().complete()).toBe(true);
        expect(fixture.componentInstance.control.errors).toBeNull();
    });

    it('re-reads the data it holds when the mask changes under it', () => {
        setMask('(999) 999-9999');
        typeEach('5551234567');
        expect(fixture.componentInstance.directive().unmaskedValue()).toBe('5551234567');

        setMask('99-99');
        expect(fixture.componentInstance.directive().unmaskedValue()).toBe('5551');
        expect(fixture.componentInstance.directive().complete()).toBe(true);
    });

    it('leaves the subscribers of the control alone while completeness is not enforced', async () => {
        const other = TestBed.createComponent(MaskDataHostComponent);
        let emissions = 0;
        other.componentInstance.control.valueChanges.subscribe(() => emissions++);
        other.detectChanges();
        await other.whenStable();

        expect(emissions).toBe(0);
    });

    it('reports the unmasked data and whether the required slots are full, and can make an incomplete value invalid', () => {
        setMask('(999) 999-9999? x99');
        fixture.componentInstance.strict.set(true);
        fixture.detectChanges();

        typeEach('555');
        expect(fixture.componentInstance.directive().unmaskedValue()).toBe('555');
        expect(fixture.componentInstance.directive().complete()).toBe(false);
        expect(fixture.componentInstance.control.errors).toEqual({ maskIncomplete: true });

        typeEach('1234567');
        expect(field.value).toBe('(555) 123-4567');
        expect(fixture.componentInstance.directive().complete()).toBe(true);
        expect(fixture.componentInstance.control.errors).toBeNull();
        expect(fixture.componentInstance.changes.at(-1)).toBe('5551234567');

        typeEach('9');
        expect(field.value).toBe('(555) 123-4567 x9');
        expect(fixture.componentInstance.directive().unmaskedValue()).toBe('55512345679');

        field.value = '';
        field.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
        expect(fixture.componentInstance.control.errors).toBeNull();
    });
});

@Component({
    template: `
        <span>{{ unmasked() }}</span>
        <input uiInputMask="(999) 999-9999" [formControl]="control" (unmaskedChange)="unmasked.set($event)" />
    `,
    imports: [InputMaskDirective, ReactiveFormsModule],
})
class InitialUnmaskedHostComponent {
    readonly unmasked = signal('');
    readonly control = new FormControl('5551234567');
}

describe('InputMaskDirective initial unmasked value', () => {
    it('is formatted from the control at creation without announcing itself from inside the first check', async () => {
        await TestBed.configureTestingModule({ imports: [InitialUnmaskedHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(InitialUnmaskedHostComponent);

        expect(() => fixture.detectChanges()).not.toThrow();
        expect(fixture.nativeElement.querySelector('input').value).toBe('(555) 123-4567');
        expect(fixture.componentInstance.unmasked()).toBe('');
    });
});

describe('InputMaskDirective caret', () => {
    it('should land the caret after a digit typed before a literal that the re-mask moves', async () => {
        await TestBed.configureTestingModule({ imports: [BoundMaskTestHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(BoundMaskTestHostComponent);
        fixture.componentInstance.mask.set('999-999');
        fixture.detectChanges();
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '1239-456';
        input.setSelectionRange(4, 4);
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('123-945');
        expect(input.selectionStart).toBe(5);
    });
});

@Component({
    template: `
        <input data-testid="native" uiInputMask="999-999" [formControl]="nativeControl" />
        <ui-input uiInputMask="999-999" [formControl]="uiControl" />
    `,
    imports: [InputMaskDirective, InputComponent, ReactiveFormsModule],
})
class ReactiveCaretHostComponent {
    readonly nativeControl = new FormControl('');
    readonly uiControl = new FormControl('');
}

describe('InputMaskDirective caret in a form-bound field', () => {
    it('keeps the caret after the typed digit when editing mid-string on a native input and on a ui-input', async () => {
        await TestBed.configureTestingModule({ imports: [ReactiveCaretHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ReactiveCaretHostComponent);
        fixture.detectChanges();
        const inputs = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input'));

        for (const input of inputs) {
            input.value = '1239-456';
            input.setSelectionRange(4, 4);
            input.dispatchEvent(new Event('input'));
            expect(input.value).toBe('123-945');
            expect(input.selectionStart).toBe(5);
        }
        expect(fixture.componentInstance.nativeControl.value).toBe('123-945');
        expect(fixture.componentInstance.uiControl.value).toBe('123-945');
    });
});

describe('InputMaskDirective', () => {
    let fixture: ComponentFixture<TestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        fixture.detectChanges();
    });

    describe('Mask formatting', () => {
        it('should format a full phone number correctly', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = '1234567890';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(123) 456-7890');
        });

        it('should format a partial input with 3 digits including trailing literal', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = '123';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(123) ');
        });

        it('should format a partial input with 1 digit', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = '1';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(1');
        });
    });

    describe('Invalid characters rejected', () => {
        it('should strip non-digit characters from phone mask input', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = 'abc';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(');
        });

        it('should strip mixed invalid characters and keep valid digits', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = 'a1b2c3';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(123) ');
        });

        it('should handle already-formatted input passed back in', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = '(123) 456-7890';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(123) 456-7890');
        });
    });

    describe('Excess input truncation', () => {
        it('should truncate digits beyond the mask length', () => {
            const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
            input.value = '12345678901234';
            input.dispatchEvent(new Event('input'));

            expect(input.value).toBe('(123) 456-7890');
        });
    });
});

describe('InputMaskDirective with date mask', () => {
    let fixture: ComponentFixture<DateMaskTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DateMaskTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(DateMaskTestHostComponent);
        fixture.detectChanges();
    });

    it('should format a date correctly with 00/00/0000 mask', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '12252024';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('12/25/2024');
    });

    it('should format partial date input including trailing literal', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '12';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('12/');
    });
});

describe('InputMaskDirective with showMaskTyped', () => {
    let fixture: ComponentFixture<ShowMaskTypedTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ShowMaskTypedTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(ShowMaskTypedTestHostComponent);
        fixture.detectChanges();
    });

    it('should show placeholder slot characters for every unfilled slot, keeping the literals after them', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '123';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('(123) ___-____');

        // Typing into the slotted value: the slot characters already shown are not data.
        input.value = '(123) 4___-____';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('(123) 4__-____');
    });
});

describe('InputMaskDirective with alpha mask', () => {
    let fixture: ComponentFixture<AlphaNumericMaskTestHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AlphaNumericMaskTestHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(AlphaNumericMaskTestHostComponent);
        fixture.detectChanges();
    });

    it('should accept letters in alpha slots and digits in digit slots', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = 'abc1234';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('abc-1234');
    });

    it('should reject digits in alpha-only slots', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = '1231234';
        input.dispatchEvent(new Event('input'));

        // Every digit is skipped by the alpha slots until the raw input runs out.
        expect(input.value).toBe('');
    });

    it('should reject letters in digit-only slots', () => {
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = 'abcdefg';
        input.dispatchEvent(new Event('input'));

        expect(input.value).toBe('abc-');
    });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TextareaComponent } from './textarea.component';
import { Component, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';
import { UI_INPUT_GROUP } from '../../lib/input-group.token';

// Reactive forms test host
@Component({
    template: `<ui-textarea [formControl]="control" [placeholder]="placeholder()" />`,
    imports: [TextareaComponent, ReactiveFormsModule]
})
class ReactiveFormTestHost {
    control = new FormControl('');
    placeholder = signal('Enter your message...');
}

describe('TextareaComponent', () => {
    let component: TextareaComponent;
    let fixture: ComponentFixture<TextareaComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TextareaComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TextareaComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should have data-slot="textarea"', () => {
        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.dataset.slot).toBe('textarea');
    });

    it('should render a skeleton instead of the textarea when skeleton is true', () => {
        fixture.componentRef.setInput('skeleton', true);
        fixture.detectChanges();
        expect(fixture.debugElement.query(By.css('ui-skeleton'))).toBeTruthy();
        expect(fixture.debugElement.query(By.css('textarea'))).toBeNull();
    });

    it('should apply placeholder', () => {
        fixture.componentRef.setInput('placeholder', 'Enter text...');
        fixture.detectChanges();

        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.placeholder).toBe('Enter text...');
    });

    it('should be disabled when disabled input is true', async () => {
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        await fixture.whenStable();

        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.disabled).toBe(true);
    });

    it('should set rows attribute', () => {
        fixture.componentRef.setInput('rows', 5);
        fixture.detectChanges();

        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.rows).toBe(5);
    });

    it('should apply custom class', () => {
        fixture.componentRef.setInput('class', 'my-textarea');
        fixture.detectChanges();

        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.className).toContain('my-textarea');
    });

    it('should reflect the current value through toString()', () => {
        component.onValueChange('serialized');
        expect(component.toString()).toBe('serialized');
    });

    it('should coerce a null value to an empty string in writeValue', () => {
        component.value.set('previous');
        component.writeValue(null as unknown as string);
        expect(component.value()).toBe('');
    });
});

describe('Textarea inside an input group', () => {
    let fixture: ComponentFixture<TextareaComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TextareaComponent],
            providers: [
                {
                    provide: UI_INPUT_GROUP,
                    useValue: { disabled: signal(false) },
                },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(TextareaComponent);
        fixture.detectChanges();
    });

    it('should downgrade the default outline variant to ghost when grouped', () => {
        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.className).toContain('border-none');
        expect(textarea.nativeElement.className).not.toContain('rounded-md');
    });

    it('should keep an explicit variant unchanged when grouped', () => {
        fixture.componentRef.setInput('variant', 'underline');
        fixture.detectChanges();
        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.className).toContain('border-b');
    });
});

describe('Textarea ControlValueAccessor', () => {
    let fixture: ComponentFixture<ReactiveFormTestHost>;
    let component: ReactiveFormTestHost;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ReactiveFormTestHost]
        }).compileComponents();

        fixture = TestBed.createComponent(ReactiveFormTestHost);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should update FormControl on input', async () => {
        const textarea = fixture.debugElement.query(By.css('textarea'));
        textarea.nativeElement.value = 'test message';
        textarea.nativeElement.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.control.value).toBe('test message');
    });

    it('should update textarea when FormControl value changes', async () => {
        component.control.setValue('programmatic text');
        fixture.detectChanges();
        await fixture.whenStable();

        const textarea = fixture.debugElement.query(By.css('textarea'));
        expect(textarea.nativeElement.value).toBe('programmatic text');
    });
});

@Component({
    template: `
        <label for="bio">Bio</label>
        <ui-textarea elementId="bio" />
    `,
    imports: [TextareaComponent],
})
class ExternalLabelTextareaHost { }

@Component({
    template: `
        <label for="bio-native">Bio</label>
        <ui-textarea id="bio-native" />
    `,
    imports: [TextareaComponent],
})
class NativeIdTextareaHost { }

@Component({
    template: `<ui-textarea />`,
    imports: [TextareaComponent],
})
class PlainTextareaHost { }

/**
 * Label association, mirroring `ui-input`. The host is `display: contents`, so an
 * id left on it is not a labelable control and `<label for>` associates with
 * nothing — the control reaches screen readers unlabeled, which a non-empty
 * placeholder masks from everything except axe.
 */
describe('TextareaComponent — label association', () => {
    const textarea = (fixture: ComponentFixture<unknown>): HTMLTextAreaElement =>
        fixture.debugElement.query(By.css('textarea')).nativeElement;

    it('forwards elementId to the inner textarea so an external label binds', () => {
        const fixture = TestBed.createComponent(ExternalLabelTextareaHost);
        fixture.detectChanges();

        expect(textarea(fixture).id).toBe('bio');
        expect(textarea(fixture).labels?.[0]?.textContent?.trim()).toBe('Bio');
    });

    it('moves a natively-written host id onto the inner textarea and strips it from the host', () => {
        const fixture = TestBed.createComponent(NativeIdTextareaHost);
        fixture.detectChanges();

        expect(textarea(fixture).id).toBe('bio-native');
        expect(fixture.debugElement.query(By.directive(TextareaComponent)).nativeElement.getAttribute('id')).toBeNull();
        expect(textarea(fixture).labels?.[0]?.textContent?.trim()).toBe('Bio');
    });

    it('falls back to a generated id when neither spelling is used', () => {
        const fixture = TestBed.createComponent(PlainTextareaHost);
        fixture.detectChanges();

        expect(textarea(fixture).id).toMatch(/^ui-textarea-\d+$/);
    });

    it('forwards name and the three aria attributes', () => {
        const fixture = TestBed.createComponent(TextareaComponent);
        fixture.componentRef.setInput('name', 'bio');
        fixture.componentRef.setInput('ariaLabel', 'Biography');
        fixture.componentRef.setInput('ariaLabelledby', 'bio-label');
        fixture.componentRef.setInput('ariaDescribedby', 'bio-hint');
        fixture.detectChanges();

        const el = textarea(fixture);
        expect(el.getAttribute('name')).toBe('bio');
        expect(el.getAttribute('aria-label')).toBe('Biography');
        expect(el.getAttribute('aria-labelledby')).toBe('bio-label');
        expect(el.getAttribute('aria-describedby')).toBe('bio-hint');
    });

    it('omits the optional attributes entirely when unset', () => {
        const fixture = TestBed.createComponent(TextareaComponent);
        fixture.detectChanges();

        const el = textarea(fixture);
        expect(el.hasAttribute('name')).toBe(false);
        expect(el.hasAttribute('aria-label')).toBe(false);
        expect(el.hasAttribute('aria-labelledby')).toBe(false);
        expect(el.hasAttribute('aria-describedby')).toBe(false);
    });
});

describe('TextareaComponent in a reactive form', () => {
    @Component({
        template: `<ui-textarea [formControl]="control" />`,
        imports: [TextareaComponent, ReactiveFormsModule],
    })
    class FormHost {
        readonly control = new FormControl('');
    }

    it('follows the disabled state of its form control', async () => {
        const fixture = TestBed.createComponent(FormHost);
        fixture.detectChanges();
        const field = (): HTMLTextAreaElement => fixture.nativeElement.querySelector('textarea');

        fixture.componentInstance.control.disable();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(field().disabled).toBe(true);

        fixture.componentInstance.control.enable();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(field().disabled).toBe(false);
    });
});

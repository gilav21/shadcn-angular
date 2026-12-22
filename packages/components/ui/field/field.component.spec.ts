import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';
import { FormControl, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { provideUiLocale } from '../../lib/i18n/i18n.token';
import { FIELD_ERROR_LOCALES } from './field.locales';
import {
    richTextMaxLength,
    richTextMinWords,
} from '../rich-text-editor';
import {
    FieldComponent,
    FieldGroupComponent,
    FieldSetComponent,
    FieldLabelComponent,
    FieldLegendComponent,
    FieldDescriptionComponent,
    FieldErrorComponent,
    FieldSeparatorComponent,
    FieldAutoErrorsComponent
} from './index';

@Component({
    template: `
    <ui-field-group>
      <ui-field-set>
        <ui-field-legend>Personal Info</ui-field-legend>
        
        <ui-field [orientation]="orientation">
          <ui-field-label for="name">Name</ui-field-label>
          <input id="name" type="text" />
          <ui-field-description>Your full name</ui-field-description>
          <ui-field-error>Name is required</ui-field-error>
        </ui-field>

        <ui-field-separator></ui-field-separator>

      </ui-field-set>
    </ui-field-group>
  `,
    imports: [
        FieldComponent,
        FieldGroupComponent,
        FieldSetComponent,
        FieldLabelComponent,
        FieldLegendComponent,
        FieldDescriptionComponent,
        FieldErrorComponent,
        FieldSeparatorComponent
    ]
})
class TestHostComponent {
    orientation: 'vertical' | 'horizontal' = 'vertical';
}

describe('FieldComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                TestHostComponent,
                FieldComponent,
                FieldGroupComponent,
                FieldSetComponent,
                FieldLabelComponent,
                FieldLegendComponent,
                FieldDescriptionComponent,
                FieldErrorComponent,
                FieldSeparatorComponent
            ]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        // Manual detectChanges management
    });

    it('should render correct html structure', () => {
        fixture.detectChanges();
        const fieldset = fixture.debugElement.query(By.css('fieldset'));
        expect(fieldset).toBeTruthy();
        const legend = fixture.debugElement.query(By.css('legend'));
        expect(legend).toBeTruthy();
        const label = fixture.debugElement.query(By.css('label'));
        expect(label).toBeTruthy();
        const hr = fixture.debugElement.query(By.css('hr'));
        expect(hr).toBeTruthy();
    });

    it('should handle orientation prop', () => {
        host.orientation = 'horizontal';
        fixture.detectChanges();
        const field = fixture.debugElement.query(By.css('[data-slot="field"]'));
        expect(field.nativeElement.getAttribute('data-orientation')).toBe('horizontal');
    });

    it('should apply label attributes', () => {
        fixture.detectChanges();
        const label = fixture.debugElement.query(By.css('label'));
        expect(label.nativeElement.getAttribute('for')).toBe('name');
    });

    it('should apply error role', () => {
        fixture.detectChanges();
        const error = fixture.debugElement.query(By.css('[data-slot="field-error"]'));
        expect(error.nativeElement.getAttribute('role')).toBe('alert');
        expect(error.nativeElement.classList.contains('text-destructive')).toBe(true);
    });

    it('combines registered describedBy ids from projected description and error', () => {
        fixture.detectChanges();
        const field = fixture.debugElement.query(By.directive(FieldComponent))
            .componentInstance as FieldComponent;
        const description = fixture.debugElement.query(By.directive(FieldDescriptionComponent))
            .componentInstance as FieldDescriptionComponent;
        const error = fixture.debugElement.query(By.directive(FieldErrorComponent))
            .componentInstance as FieldErrorComponent;
        expect(description.resolvedId()).not.toBe('');
        expect(error.resolvedId()).not.toBe('');
        expect(field.describedBy()).toBe(`${description.resolvedId()} ${error.resolvedId()}`);
    });

});

describe('FieldComponent describedBy without registrations', () => {
    it('returns null when no describedBy ids are registered', async () => {
        @Component({
            template: `<ui-field><input /></ui-field>`,
            imports: [FieldComponent]
        })
        class BareFieldHost {}

        await TestBed.configureTestingModule({ imports: [BareFieldHost] }).compileComponents();
        const fixture = TestBed.createComponent(BareFieldHost);
        fixture.detectChanges();
        const field = fixture.debugElement.query(By.directive(FieldComponent))
            .componentInstance as FieldComponent;
        expect(field.describedBy()).toBeNull();
    });
});

@Component({
    template: `
    <ui-field>
      <ui-field-label for="email">Email</ui-field-label>
      <input id="email" [formControl]="email" />
      <ui-field-auto-errors [messages]="messages" [locale]="locale" />
    </ui-field>
  `,
    imports: [FieldComponent, FieldLabelComponent, FieldAutoErrorsComponent, ReactiveFormsModule]
})
class AutoErrorsHostComponent {
    email = new FormControl('', [Validators.required, Validators.minLength(5)]);
    messages: Record<string, string> = {};
    locale?: string;
}

@Component({
    template: `<ui-field-auto-errors [control]="ctrl" />`,
    imports: [FieldAutoErrorsComponent]
})
class ExplicitControlHostComponent {
    ctrl = new FormControl('', [Validators.required]);
}

@Component({
    template: `
        <ui-field>
            @if (extra()) { <input [formControl]="other" /> }
            @if (loaded()) { <input [formControl]="control()" /> }
            <ui-field-auto-errors />
        </ui-field>
    `,
    imports: [FieldComponent, FieldAutoErrorsComponent, ReactiveFormsModule],
})
class LateControlHostComponent {
    readonly loaded = signal(false);
    readonly email = new FormControl('', [Validators.required]);
    readonly control = signal(this.email);
    readonly extra = signal(false);
    readonly other = new FormControl('');
}

function errorText(fixture: ComponentFixture<unknown>): string | null {
    const el = fixture.debugElement.query(By.css('[data-slot="field-error"]'));
    return el ? el.nativeElement.textContent.trim() : null;
}

describe('FieldAutoErrorsComponent', () => {
    let fixture: ComponentFixture<AutoErrorsHostComponent>;
    let host: AutoErrorsHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AutoErrorsHostComponent, ExplicitControlHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(AutoErrorsHostComponent);
        host = fixture.componentInstance;
    });

    it('reports on a control that appears after the field rendered', async () => {
        const late = TestBed.createComponent(LateControlHostComponent);
        late.autoDetectChanges();
        await late.whenStable();
        late.componentInstance.loaded.set(true);
        late.componentInstance.email.markAsTouched();
        await late.whenStable();

        expect(errorText(late)).toBe('This field is required');
    });

    it('keeps reporting its control when another appears above it', async () => {
        const late = TestBed.createComponent(LateControlHostComponent);
        late.autoDetectChanges();
        late.componentInstance.loaded.set(true);
        late.componentInstance.email.markAsTouched();
        await late.whenStable();
        late.componentInstance.extra.set(true);
        await late.whenStable();

        expect(errorText(late)).toBe('This field is required');
    });

    it('follows a control swapped under the same input', async () => {
        const swapped = TestBed.createComponent(LateControlHostComponent);
        swapped.autoDetectChanges();
        swapped.componentInstance.loaded.set(true);
        swapped.componentInstance.email.markAsTouched();
        await swapped.whenStable();

        const next = new FormControl('abc', [Validators.minLength(5)]);
        next.markAsTouched();
        swapped.componentInstance.control.set(next);
        await swapped.whenStable();

        expect(errorText(swapped)).toBe('Minimum 5 characters');
    });

    it('renders nothing while the control is pristine and untouched', () => {
        fixture.detectChanges();
        expect(errorText(fixture)).toBeNull();
    });

    it('interpolates validation error values into the template', async () => {
        fixture.detectChanges();
        host.email.setValue('ab');
        host.email.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBe('Minimum 5 characters');
    });

    it('clears the message when the control becomes valid', async () => {
        fixture.detectChanges();
        host.email.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBe('This field is required');

        host.email.setValue('valid input');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBeNull();
    });

    it('per-instance messages input wins over the locale dictionary', async () => {
        host.messages = { required: 'Custom required!' };
        fixture.detectChanges();
        host.email.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBe('Custom required!');
    });

    it('locale input switches the message language', async () => {
        host.locale = 'he';
        fixture.detectChanges();
        host.email.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBe('שדה חובה');
    });

    it('works with an explicit control input (no surrounding field control)', async () => {
        const explicitFixture = TestBed.createComponent(ExplicitControlHostComponent);
        explicitFixture.detectChanges();
        explicitFixture.componentInstance.ctrl.markAsTouched();
        await explicitFixture.whenStable();
        explicitFixture.detectChanges();
        expect(errorText(explicitFixture)).toBe('This field is required');
    });

    it('falls back to the raw error key when no message or locale entry exists', async () => {
        const unknownFixture = TestBed.createComponent(ExplicitControlHostComponent);
        const ctrl = unknownFixture.componentInstance.ctrl;
        ctrl.setValue('anything');
        ctrl.setErrors({ someUnknownKey: true });
        ctrl.markAsDirty();
        unknownFixture.detectChanges();
        await unknownFixture.whenStable();
        unknownFixture.detectChanges();
        expect(errorText(unknownFixture)).toBe('someUnknownKey');
    });
});

describe('FieldAutoErrorsComponent with global UI_LOCALE_ID', () => {
    it('uses the app-wide locale when no locale input is set', async () => {
        await TestBed.configureTestingModule({
            imports: [AutoErrorsHostComponent],
            providers: [provideUiLocale('he')]
        }).compileComponents();

        const fixture = TestBed.createComponent(AutoErrorsHostComponent);
        fixture.detectChanges();
        fixture.componentInstance.email.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(errorText(fixture)).toBe('שדה חובה');
    });
});

@Component({
    template: `<ui-field-auto-errors [control]="ctrl" />`,
    imports: [FieldAutoErrorsComponent],
})
class RichTextErrorsHostComponent {
    ctrl = new FormControl('');
}

// T-19
describe('FieldAutoErrorsComponent — rich-text validators', () => {
    /** Build the host with the given validators and value, then touch it. */
    async function renderWith(validators: ValidatorFn[], value: string): Promise<ComponentFixture<RichTextErrorsHostComponent>> {
        await TestBed.configureTestingModule({
            imports: [RichTextErrorsHostComponent],
        }).compileComponents();
        const fixture = TestBed.createComponent(RichTextErrorsHostComponent);
        fixture.componentInstance.ctrl = new FormControl(value, validators);
        fixture.detectChanges();
        fixture.componentInstance.ctrl.markAsTouched();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }

    it('renders the maxlength message with the interpolated limit', async () => {
        const fixture = await renderWith([richTextMaxLength(10)], '<p><b>hello</b> world</p>');

        expect(errorText(fixture)).toBe('Maximum 10 characters');
    });

    it('renders the minWords message with the interpolated requirement', async () => {
        const fixture = await renderWith([richTextMinWords(3)], '<p>two words</p>');

        expect(errorText(fixture)).toBe('Minimum 3 words');
    });

    it('every FIELD_ERROR_LOCALES dictionary carries a non-empty minWords string', () => {
        const entries = Object.entries(FIELD_ERROR_LOCALES);
        expect(entries.length).toBeGreaterThan(0);
        for (const [code, locale] of entries) {
            expect(locale.minWords, code).toBeTruthy();
            expect(locale.minWords, code).toContain('{requiredWords}');
        }
    });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach } from 'vitest';
import { NativeSelectComponent } from './native-select.component';

@Component({
    template: `
    <ui-native-select [formControl]="control">
        <option value="">Select</option>
        <option value="1">Option 1</option>
        <option value="2">Option 2</option>
    </ui-native-select>
    <ui-native-select class="custom-class" size="sm" [invalid]="true"></ui-native-select>
  `,
    imports: [NativeSelectComponent, ReactiveFormsModule]
})
class TestHostComponent {
    control = new FormControl('1');
}

describe('NativeSelectComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent, NativeSelectComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should apply initial value from FormControl', async () => {
        await fixture.whenStable(); // Wait for CVA writeValue
        fixture.detectChanges();

        const select = fixture.debugElement.query(By.css('select'));
        expect(select.nativeElement.value).toBe('1');
    });

    it('should propagate change to FormControl', () => {
        const select = fixture.debugElement.query(By.css('select'));
        select.nativeElement.value = '2';
        select.nativeElement.dispatchEvent(new Event('change'));
        fixture.detectChanges();

        expect(host.control.value).toBe('2');
    });

    it('should handle disabled state via FormControl', () => {
        host.control.disable();
        fixture.detectChanges();

        const select = fixture.debugElement.query(By.css('select'));
        expect(select.nativeElement.disabled).toBe(true);
        expect(fixture.debugElement.query(By.css('.opacity-50'))).toBeTruthy(); // Wrapper styling
    });

    it('should apply custom styling inputs', () => {
        const selects = fixture.debugElement.queryAll(By.directive(NativeSelectComponent));
        const customSelect = selects[1].nativeElement.querySelector('select'); // The second one

        expect(customSelect.getAttribute('data-size')).toBe('sm'); // size="sm" => data-size attribute drives the scoped density CSS
        expect(customSelect.classList.contains('border-destructive')).toBe(true); // invalid=true
        expect(customSelect.classList.contains('custom-class')).toBe(true);
    });
});

@Component({
    template: `
    <ui-native-select [formControl]="control">
        @for (option of options(); track option) {
            <option [value]="option.id">{{ option.id }}</option>
        }
    </ui-native-select>
    <span>{{ checks() }}</span>
  `,
    imports: [NativeSelectComponent, ReactiveFormsModule]
})
class LiveOptionsHostComponent {
    readonly checks = signal(0);
    readonly control = new FormControl<string | number>('b');
    readonly options = signal<{ id: string | number }[]>([]);
    readonly load = (...ids: (string | number)[]) => this.options.set(ids.map(id => ({ id })));
}

describe('NativeSelectComponent with options that change after the value', () => {
    let fixture: ComponentFixture<LiveOptionsHostComponent>;
    let select: HTMLSelectElement;

    beforeEach(() => {
        fixture = TestBed.createComponent(LiveOptionsHostComponent);
        fixture.detectChanges();
        select = fixture.nativeElement.querySelector('select');
    });

    it('shows the stored value once its option arrives', () => {
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();
        expect(select.value).toBe('b');
    });

    it('matches a numeric form value against option values', () => {
        fixture.componentInstance.control.setValue(2);
        fixture.detectChanges();
        fixture.componentInstance.load(1, 2, 3);
        fixture.detectChanges();
        expect(select.value).toBe('2');
    });

    it('keeps the value when the list is refetched as new objects', () => {
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();
        expect(select.value).toBe('b');
    });

    it('follows a later form value', () => {
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();
        fixture.componentInstance.control.setValue('c');
        fixture.detectChanges();
        expect(select.value).toBe('c');
    });

    it('leaves the browser fallback in place when the written value loses its option, instead of blanking the select', () => {
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();
        fixture.componentInstance.control.setValue('c');
        fixture.detectChanges();

        fixture.componentInstance.load('a', 'b');
        fixture.detectChanges();
        expect(select.selectedIndex).toBe(0);
    });

    it('does not snap back a value the browser moved before it fired change when a check runs in between', () => {
        fixture.componentInstance.load('a', 'b', 'c');
        fixture.detectChanges();

        select.value = 'c';
        select.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.componentInstance.checks.update(n => n + 1);
        fixture.detectChanges();
        expect(select.value).toBe('c');

        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(fixture.componentInstance.control.value).toBe('c');
    });
});

@Component({
    template: `
    <ui-native-select>
        <option value="">Pick</option>
        @for (option of options(); track option) {
            <option [value]="option" [selected]="option === 'b'">{{ option }}</option>
        }
    </ui-native-select>
  `,
    imports: [NativeSelectComponent]
})
class UncontrolledHostComponent {
    readonly options = signal<string[]>([]);
}

describe('NativeSelectComponent without a form control', () => {
    it('leaves an option the markup marks as selected alone when the options load late', () => {
        const fixture = TestBed.createComponent(UncontrolledHostComponent);
        fixture.detectChanges();

        fixture.componentInstance.options.set(['a', 'b', 'c']);
        fixture.detectChanges();
        const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');
        expect(select.value).toBe('b');
    });
});

@Component({
    template: `
    <ui-native-select [ngModel]="''" (ngModelChange)="picked.push($event)">
        <option value="">Add link</option>
        @for (option of options(); track option) {
            <option [value]="option">{{ option }}</option>
        }
    </ui-native-select>
  `,
    imports: [NativeSelectComponent, FormsModule]
})
class OneWayHostComponent {
    readonly picked: string[] = [];
    readonly options = signal<string[]>(['x', 'y']);
}

describe('NativeSelectComponent behind a one-way binding that never echoes a pick', () => {
    it('does not bring a picked option back when the host removes it and later offers it again', async () => {
        const fixture = TestBed.createComponent(OneWayHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');

        select.value = 'x';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();
        fixture.componentInstance.options.set(['y']);
        fixture.detectChanges();
        fixture.componentInstance.options.set(['x', 'y']);
        fixture.detectChanges();

        expect(fixture.componentInstance.picked).toEqual(['x']);
        expect(select.value).toBe('');
    });
});

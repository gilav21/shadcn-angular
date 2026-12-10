import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormRendererComponent } from '@/components/ui/form-renderer';
import type { FormSchema, FormValue } from '@/components/lib/form-schema';

const JOB_APPLICATION: FormSchema = {
    version: 1,
    title: 'Apply: Senior Frontend Engineer',
    nodes: [
        {
            kind: 'section',
            title: 'Personal details',
            columns: 2,
            nodes: [
                { kind: 'field', key: 'firstName', type: 'text', label: 'First name', validators: [{ kind: 'required' }] },
                { kind: 'field', key: 'email', type: 'email', label: 'Email', validators: [{ kind: 'required' }, { kind: 'email' }] },
            ],
        },
        {
            kind: 'field', key: 'skills', type: 'checkboxes', label: 'Skills',
            options: [
                { value: 'angular', label: 'Angular' },
                { value: 'typescript', label: 'TypeScript' },
                { value: 'css', label: 'CSS' },
            ],
            defaultValue: ['angular'],
            validators: [{ kind: 'minItems', value: 2 }],
        },
        { kind: 'field', key: 'needsVisa', type: 'switch', label: 'Do you need a visa to work here?' },
        {
            kind: 'field', key: 'visaType', type: 'select', label: 'Visa type',
            options: [{ value: 'skilled', label: 'Skilled worker' }, { value: 'graduate', label: 'Graduate' }],
            validators: [{ kind: 'required' }],
            visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'needsVisa', operator: 'isTrue' }] },
        },
    ],
};

/** A consumer's job application: fill it, reveal the visa follow-up, submit. */
@Component({
    selector: 'app-form-renderer-demo',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FormRendererComponent],
    template: `
        <main class="p-8">
            <ui-form-renderer data-testid="root" [schema]="schema" (formSubmit)="onSubmit($event)" />
            <p data-testid="submissions">{{ submissions() }}</p>
            <pre data-testid="submitted">{{ submitted() ? json(submitted()) : '' }}</pre>
        </main>
    `,
})
export class FormRendererDemoComponent {
    protected readonly schema = JOB_APPLICATION;
    protected readonly submitted = signal<FormValue | null>(null);
    protected readonly submissions = signal(0);

    protected onSubmit(value: FormValue): void {
        this.submitted.set(value);
        this.submissions.update((count) => count + 1);
    }

    protected json(value: FormValue | null): string {
        return JSON.stringify(value);
    }
}

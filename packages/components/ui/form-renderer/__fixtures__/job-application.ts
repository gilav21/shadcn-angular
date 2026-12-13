import type { FormSchema } from '../../../lib/form-schema';

/**
 * A job application: a two-column personal-details section, a CV upload,
 * a skills checklist, and a visa question that reveals a required follow-up.
 * Test and story fixture — never imported by shipped code.
 */
export const JOB_APPLICATION: FormSchema = {
    version: 1,
    title: 'Apply: Senior Frontend Engineer',
    description: 'Tell us about yourself. Fields marked required must be filled in.',
    nodes: [
        {
            kind: 'section',
            title: 'Personal details',
            columns: 2,
            nodes: [
                { kind: 'field', key: 'firstName', type: 'text', label: 'First name', placeholder: 'Ada', validators: [{ kind: 'required' }, { kind: 'maxLength', value: 50 }] },
                { kind: 'field', key: 'lastName', type: 'text', label: 'Last name', placeholder: 'Lovelace', validators: [{ kind: 'required' }] },
                { kind: 'field', key: 'email', type: 'email', label: 'Email', description: 'We only use it to contact you about this role.', validators: [{ kind: 'required' }, { kind: 'email' }] },
                { kind: 'field', key: 'phone', type: 'phone', label: 'Phone', props: { defaultCountry: 'GB' } },
                { kind: 'field', key: 'dateOfBirth', type: 'date', label: 'Date of birth', validators: [{ kind: 'max', value: '2008-12-31', message: 'You must be 18 or older' }] },
                { kind: 'field', key: 'yearsExperience', type: 'number', label: 'Years of experience', defaultValue: 3, props: { min: 0, max: 60 }, validators: [{ kind: 'min', value: 0 }, { kind: 'max', value: 60 }] },
            ],
        },
        { kind: 'divider' },
        { kind: 'heading', text: 'Your experience' },
        { kind: 'field', key: 'cv', type: 'file', label: 'CV', description: 'PDF or Word, one file.', props: { accept: '.pdf,.doc,.docx' }, validators: [{ kind: 'required' }, { kind: 'maxItems', value: 1 }] },
        {
            kind: 'field', key: 'skills', type: 'checkboxes', label: 'Skills',
            options: [
                { value: 'angular', label: 'Angular' },
                { value: 'typescript', label: 'TypeScript' },
                { value: 'css', label: 'CSS' },
                { value: 'a11y', label: 'Accessibility' },
            ],
            defaultValue: ['angular'],
            validators: [{ kind: 'minItems', value: 2 }],
        },
        { kind: 'field', key: 'portfolio', type: 'url', label: 'Portfolio', placeholder: 'https://', validators: [{ kind: 'url' }] },
        { kind: 'field', key: 'coverLetter', type: 'textarea', label: 'Cover letter', props: { rows: 5 }, validators: [{ kind: 'maxLength', value: 2000 }] },
        { kind: 'field', key: 'needsVisa', type: 'switch', label: 'Do you need a visa to work here?' },
        {
            kind: 'field', key: 'visaType', type: 'select', label: 'Visa type',
            options: [{ value: 'skilled', label: 'Skilled worker' }, { value: 'graduate', label: 'Graduate' }, { value: 'other', label: 'Other' }],
            validators: [{ kind: 'required' }],
            visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'needsVisa', operator: 'isTrue' }] },
        },
    ],
};

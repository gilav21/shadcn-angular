import type { FormSchema } from '../../../lib/form-schema';

/**
 * A three-step insurance claim: policy, incident details with conditional
 * required fields, and a signed declaration.
 * Test and story fixture — never imported by shipped code.
 */
export const INSURANCE_CLAIM: FormSchema = {
    version: 1,
    title: 'File a claim',
    steps: [
        {
            title: 'Policy',
            description: 'Find the policy number on your certificate.',
            nodes: [
                { kind: 'field', key: 'policyNumber', type: 'text', label: 'Policy number', placeholder: 'HM-123456', validators: [{ kind: 'required' }, { kind: 'pattern', value: String.raw`[a-z]{2}-\d{6}`, flags: 'i', message: 'Use the format AB-123456' }] },
                {
                    kind: 'field', key: 'claimType', type: 'radio', label: 'What happened?', defaultValue: 'home',
                    options: [{ value: 'home', label: 'Home damage' }, { value: 'car', label: 'Car accident' }, { value: 'theft', label: 'Theft' }],
                    validators: [{ kind: 'required' }],
                },
                { kind: 'field', key: 'incidentDate', type: 'date', label: 'Date of the incident', validators: [{ kind: 'required' }, { kind: 'min', value: '2026-01-01' }] },
            ],
        },
        {
            title: 'Details',
            nodes: [
                {
                    kind: 'section', columns: 2, nodes: [
                        { kind: 'field', key: 'amount', type: 'currency', label: 'Estimated loss', props: { currency: 'EUR' }, validators: [{ kind: 'required' }, { kind: 'min', value: 1 }, { kind: 'max', value: 250000 }] },
                        { kind: 'field', key: 'incidentTime', type: 'time', label: 'Time of the incident' },
                    ],
                },
                { kind: 'field', key: 'description', type: 'textarea', label: 'Describe what happened', validators: [{ kind: 'required' }, { kind: 'minLength', value: 20 }] },
                { kind: 'field', key: 'policeReport', type: 'checkbox', label: 'I reported this to the police' },
                {
                    kind: 'field', key: 'policeReference', type: 'text', label: 'Police reference number',
                    requiredWhen: { type: 'group', combinator: 'or', rules: [
                        { type: 'condition', field: 'policeReport', operator: 'isTrue' },
                        { type: 'condition', field: 'claimType', operator: 'equals', value: 'theft' },
                    ] },
                },
                {
                    kind: 'field', key: 'carRegistration', type: 'text', label: 'Car registration',
                    visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'claimType', operator: 'equals', value: 'car' }] },
                    validators: [{ kind: 'required' }],
                },
            ],
        },
        {
            title: 'Declaration',
            nodes: [
                { kind: 'text', text: 'I declare that the information I have given is true and complete.' },
                { kind: 'field', key: 'signature', type: 'signature', label: 'Signature', validators: [{ kind: 'required' }] },
                { kind: 'field', key: 'agree', type: 'checkbox', label: 'I agree to the terms', validators: [{ kind: 'required', message: 'You must agree before submitting' }] },
            ],
        },
    ],
};

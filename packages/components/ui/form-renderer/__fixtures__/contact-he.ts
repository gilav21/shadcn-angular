import type { FormSchema } from '../../../lib/form-schema';

/**
 * A contact form in Hebrew and English. `topic`'s placeholder exists only in
 * Hebrew and the phone description only in French, to exercise the fallback
 * chain (locale → `en` → first key).
 * Test and story fixture — never imported by shipped code.
 */
export const CONTACT_HE: FormSchema = {
    version: 1,
    title: { en: 'Contact us', he: 'צרו קשר' },
    nodes: [
        {
            kind: 'section', columns: 2, title: { en: 'Your details', he: 'הפרטים שלך' }, nodes: [
                { kind: 'field', key: 'name', type: 'text', label: { en: 'Name', he: 'שם' }, validators: [{ kind: 'required', message: { en: 'Tell us your name', he: 'נא למלא שם' } }] },
                { kind: 'field', key: 'email', type: 'email', label: { en: 'Email', he: 'אימייל' }, validators: [{ kind: 'required' }, { kind: 'email' }] },
                { kind: 'field', key: 'phone', type: 'phone', label: { en: 'Phone', he: 'טלפון' }, description: { fr: 'Facultatif' }, props: { defaultCountry: 'IL' } },
            ],
        },
        {
            kind: 'field', key: 'topic', type: 'select', label: { en: 'Topic', he: 'נושא' }, placeholder: { he: 'בחרו נושא' },
            options: [
                { value: 'sales', label: { en: 'Sales', he: 'מכירות' } },
                { value: 'support', label: { en: 'Support', he: 'תמיכה' } },
            ],
        },
        { kind: 'field', key: 'message', type: 'textarea', label: { en: 'Message', he: 'הודעה' }, validators: [{ kind: 'required' }, { kind: 'minLength', value: 10 }] },
    ],
};

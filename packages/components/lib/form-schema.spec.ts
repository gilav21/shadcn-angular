import { describe, expect, it } from 'vitest';
import {
    compileFormSchema,
    defaultFormValue,
    FORM_SCHEMA_ISSUES_KEY,
    formFields,
    pruneHiddenValues,
    suitsFormField,
    resolveLocalizedText,
    validateFormSchema,
    validateFieldValue,
    validateFormValue,
    validatorAppliesTo,
    visibleFieldKeys,
    withFormDefaults,
    type FormCustomValidator,
    type FormErrors,
    type FormFieldNode,
    type FormSchema,
    type FormSchemaIssue,
    type FormValue,
} from './form-schema';
import type { QueryGroup } from './query';
import { JOB_APPLICATION } from '../ui/form-renderer/__fixtures__/job-application';
import { INSURANCE_CLAIM } from '../ui/form-renderer/__fixtures__/insurance-claim';
import { CONTACT_HE } from '../ui/form-renderer/__fixtures__/contact-he';

const cv = new File(['%PDF-1.7'], 'ada-lovelace-cv.pdf', { type: 'application/pdf' });

/** A complete, valid job application as a candidate would submit it. */
const ADA: FormValue = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@analytical.engine',
    phone: '+442071234567',
    dateOfBirth: '1990-12-10',
    yearsExperience: 12,
    cv: [cv],
    skills: ['angular', 'typescript', 'a11y'],
    portfolio: 'https://ada.dev/work',
    coverLetter: 'I have spent a decade building accessible Angular applications.',
    needsVisa: true,
    visaType: 'skilled',
};

const codes = (errors: FormErrors): Record<string, string[]> =>
    Object.fromEntries(Object.entries(errors).map(([key, list]) => [key, list.map((e) => e.code)]));

const field = (overrides: Partial<FormFieldNode> & Pick<FormFieldNode, 'key' | 'type'>): FormFieldNode =>
    ({ kind: 'field', label: overrides.key, ...overrides });

const single = (...nodes: FormFieldNode[]): FormSchema => ({ version: 1, nodes });

describe('T-3 validateFormValue', () => {
    it('a complete application has no errors; an empty one fails exactly the required and minimum checks', () => {
        expect(validateFormValue(JOB_APPLICATION, ADA)).toEqual({});
        expect(validateFormValue(JOB_APPLICATION, { ...ADA, firstName: 'A'.repeat(50), skills: ['angular', 'css'] })).toEqual({});

        const empty = defaultFormValue(JOB_APPLICATION);
        expect(codes(validateFormValue(JOB_APPLICATION, empty))).toEqual({
            firstName: ['required'],
            lastName: ['required'],
            email: ['required'],
            cv: ['required'],
            skills: ['minItems'],
        });
    });

    it('judges the value as given: a missing key is empty until withFormDefaults fills its default', () => {
        const seats = single(field({ key: 'seats', type: 'number', defaultValue: 2, validators: [{ kind: 'required' }, { kind: 'min', value: 1 }] }));
        expect(codes(validateFormValue(seats, {}))).toEqual({ seats: ['required'] });
        // A posted body that is no object holds no answers: checked as an empty form, never thrown on.
        for (const body of [null, ['2'], '2']) {
            expect(codes(validateFormValue(seats, body))).toEqual({ seats: ['required'] });
            expect(pruneHiddenValues(seats, body)).toEqual({});
        }
        expect(withFormDefaults(seats, {})).toEqual({ seats: 2 });
        // A key held as undefined, as a Partial<T> model holds it, is missing too.
        expect(withFormDefaults(seats, { seats: undefined })).toEqual({ seats: 2 });
        expect(validateFormValue(seats, withFormDefaults(seats, {}))).toEqual({});
        // A given key wins over its default, even when it is invalid.
        expect(codes(validateFormValue(seats, withFormDefaults(seats, { seats: 0 })))).toEqual({ seats: ['min'] });
        // Anything but a plain object is an empty form.
        for (const notARecord of [null, 'seats', [3]]) expect(withFormDefaults(seats, notARecord)).toEqual({ seats: 2 });
        // A schema that is no schema (a stored column holding null) has no defaults to add, and does not throw.
        expect(withFormDefaults(null as unknown as FormSchema, { seats: 4 })).toEqual({ seats: 4 });
        // A broken schema, which the renderer shows as its dev panel, is never valid and is not compiled: no throw anywhere.
        const brokenSchemas = [
            null,
            single(field({ key: 'seats', type: 'number', validators: {} as unknown as [] })),
            single(field({ key: 'seats', type: 'number', visibleWhen: { type: 'group', rules: [] } as unknown as QueryGroup })),
        ] as unknown as FormSchema[];
        for (const broken of brokenSchemas) {
            expect(validateFormValue(broken, { seats: 4 }, { messages: { formSchemaIssues: 'Schema broken ({count})' } })[FORM_SCHEMA_ISSUES_KEY]).toEqual([
                { code: 'formSchemaIssues', message: 'Schema broken (1)', params: { count: 1 } },
            ]);
            expect(pruneHiddenValues(broken, { seats: 4 })).toEqual({ seats: 4 });
        }
        // A custom type's own default fills its key too.
        const stars = single(field({ key: 'stars', type: 'stars' }));
        expect(withFormDefaults(stars, {}, [{ type: 'stars', component: class {}, defaultValue: 3 }])).toEqual({ stars: 3 });
    });

    it('each validator kind fails on a real-shaped bad value and names its limit', () => {
        const bad: FormValue = {
            ...ADA,
            firstName: 'A'.repeat(51),
            email: 'ada@localhost',
            dateOfBirth: '2010-05-01',
            yearsExperience: 61,
            cv: [cv, new File(['x'], 'portfolio.docx')],
            skills: ['css'],
            portfolio: 'javascript:alert(1)',
            coverLetter: 'x'.repeat(2001),
        };
        const errors = validateFormValue(JOB_APPLICATION, bad);
        expect(codes(errors)).toEqual({
            firstName: ['maxLength'],
            email: ['email'],
            dateOfBirth: ['max'],
            yearsExperience: ['max'],
            cv: ['maxItems'],
            skills: ['minItems'],
            portfolio: ['url'],
            coverLetter: ['maxLength'],
        });
        expect(errors['firstName'][0]).toEqual({ code: 'maxLength', message: 'Maximum 50 characters', params: { requiredLength: 50, actualLength: 51 } });
        expect(errors['yearsExperience'][0].message).toBe('Must be at most 60');
        expect(errors['skills'][0].message).toBe('Select at least 2');
        for (const portfolio of ['ada.dev', 'mailto:ada@ada.dev', 'ftp://ada.dev/cv.pdf']) {
            expect(codes(validateFormValue(JOB_APPLICATION, { ...ADA, portfolio }))).toEqual({ portfolio: ['url'] });
        }
        for (const email of ['ada@', 'ada lovelace@ada.dev', '@ada.dev', 'ada@ada.']) {
            expect(codes(validateFormValue(JOB_APPLICATION, { ...ADA, email }))).toEqual({ email: ['email'] });
        }
        expect(validateFormValue(JOB_APPLICATION, { ...ADA, email: 'ada.lovelace+jobs@mail.ada.dev', portfolio: 'http://ada.dev' })).toEqual({});

        const claim = { ...defaultFormValue(INSURANCE_CLAIM), policyNumber: 'HM123456', incidentDate: '2025-12-31', amount: 0, description: 'Water leak.' };
        expect(codes(validateFormValue(INSURANCE_CLAIM, claim))).toEqual({
            policyNumber: ['pattern'],
            incidentDate: ['min'],
            amount: ['min'],
            description: ['minLength'],
            signature: ['required'],
            agree: ['required'],
        });
    });

    it('a pattern matches the whole value and honours its flags', () => {
        const base = { ...defaultFormValue(INSURANCE_CLAIM), incidentDate: '2026-03-02', amount: 900, description: 'A burst pipe flooded the kitchen floor.', signature: 'data:image/png;base64,AAAA', agree: true };
        expect(validateFormValue(INSURANCE_CLAIM, { ...base, policyNumber: 'hm-123456' })).toEqual({});
        expect(codes(validateFormValue(INSURANCE_CLAIM, { ...base, policyNumber: 'ref HM-123456' }))).toEqual({ policyNumber: ['pattern'] });

        // A global flag would make RegExp.test stateful: the same value would pass, then fail.
        const global = single(field({ key: 'code', type: 'text', validators: [{ kind: 'pattern', value: '[a-z]{3}', flags: 'gi' }] }));
        expect(validateFormValue(global, { code: 'ABC' })).toEqual({});
        expect(validateFormValue(global, { code: 'ABC' })).toEqual({});
        // A multiline flag would let one line stand for the whole value.
        const lines = single(field({ key: 'code', type: 'textarea', validators: [{ kind: 'pattern', value: '[A-Z0-9]+', flags: 'm' }] }));
        expect([validateFormValue(lines, { code: 'ABC123' }), codes(validateFormValue(lines, { code: 'ABC\n<b>x</b>' }))]).toEqual([{}, { code: ['pattern'] }]);
    });

    it('a rating of 0 is "not rated" for required; a number 0 is a value', () => {
        const schema = single(
            field({ key: 'stars', type: 'rating', validators: [{ kind: 'required' }] }),
            field({ key: 'children', type: 'number', validators: [{ kind: 'required' }] }),
        );
        expect(codes(validateFormValue(schema, { stars: 0, children: 0 }))).toEqual({ stars: ['required'] });
        expect(validateFormValue(schema, { stars: 4, children: 0 })).toEqual({});
    });

    it('validateFieldValue reads the whole form only for a custom validator', () => {
        let reads = 0;
        const form = (): FormValue => {
            reads++;
            return { password: 'secret-1', confirm: 'secret-2' };
        };
        const same: FormCustomValidator = (value, context) => (value === context.value['password'] ? null : 'Passwords differ');
        const compiled = compileFormSchema(single(
            field({ key: 'password', type: 'password', validators: [{ kind: 'minLength', value: 8 }] }),
            field({ key: 'confirm', type: 'password', validators: [{ kind: 'custom', name: 'same' }] }),
        ));
        const state = { visible: true, enabled: true, required: false };
        const [password, confirm] = compiled.fields;

        expect(validateFieldValue(password, state, { value: 'secret-1', form })).toEqual([]);
        expect(reads).toBe(0);
        expect(validateFieldValue(confirm, state, { value: 'secret-2', form }, { validators: { same } }).map((e) => e.code)).toEqual(['same']);
        expect(reads).toBe(1);
        expect(compiled.fields.map((f) => f.dependencies)).toEqual([[], []]);
    });

    it('optional checks pass an empty value; required treats whitespace, false, [] and null as empty', () => {
        expect(validateFormValue(JOB_APPLICATION, { ...ADA, portfolio: '', dateOfBirth: null, coverLetter: '' })).toEqual({});
        const schema = single(
            field({ key: 'name', type: 'text', validators: [{ kind: 'required' }] }),
            field({ key: 'agree', type: 'checkbox', validators: [{ kind: 'required' }] }),
            field({ key: 'tags', type: 'tags', validators: [{ kind: 'required' }] }),
            field({ key: 'age', type: 'number', validators: [{ kind: 'required' }] }),
        );
        expect(codes(validateFormValue(schema, { name: '   ', agree: false, tags: [], age: null }))).toEqual({
            name: ['required'], agree: ['required'], tags: ['required'], age: ['required'],
        });
        expect(validateFormValue(schema, { name: 'Ada', agree: true, tags: ['x'], age: 0 })).toEqual({});
    });

    it('a named custom validator runs with the whole value; its message yields to the schema message', () => {
        const isbn: FormCustomValidator = (value) => (/^97[89]\d{10}$/.test(String(value)) ? null : 'Not an ISBN-13');
        const matchesEmail: FormCustomValidator = (value, { value: form, params }) =>
            (value === form[String(params['other'])] ? null : 'Emails differ');
        const schema = single(
            field({ key: 'isbn', type: 'text', validators: [{ kind: 'custom', name: 'isbn' }] }),
            field({ key: 'email', type: 'email' }),
            field({ key: 'confirm', type: 'email', validators: [{ kind: 'custom', name: 'same', params: { other: 'email' }, message: 'Type the same email twice' }] }),
        );
        const validators = { isbn, same: matchesEmail };

        expect(validateFormValue(schema, { isbn: '9780262033848', email: 'a@b.co', confirm: 'a@b.co' }, { validators })).toEqual({});
        const errors = validateFormValue(schema, { isbn: '12345', email: 'a@b.co', confirm: 'a@b.com' }, { validators });
        expect(errors).toEqual({
            isbn: [{ code: 'isbn', message: 'Not an ISBN-13', params: {} }],
            confirm: [{ code: 'same', message: 'Type the same email twice', params: { other: 'email' } }],
        });
        // A validator the caller did not supply (renamed, left undefined, or a server checking without it) cannot run, so its
        // field fails, saying why: the schema message describes the check, not the missing function.
        const missing = { code: 'same', message: 'No validator named "same" was supplied', params: { other: 'email' } };
        expect(validateFormValue(schema, { isbn: '9780262033848', email: 'a@b.co', confirm: 'a@b.co' }, { validators: { isbn } })).toEqual({ confirm: [missing] });
        const leftUndefined = { isbn, same: undefined } as unknown as Record<string, FormCustomValidator>;
        expect(validateFormValue(schema, { isbn: '9780262033848', email: 'a@b.co', confirm: 'a@b.co' }, { validators: leftUndefined })).toEqual({ confirm: [missing] });
        expect(validateFormSchema(schema, { validators: leftUndefined }).map((issue) => issue.code)).toEqual(['unknownValidator']);
        // The diagnostic is localized like every other message.
        expect(validateFormValue(schema, { isbn: '9780262033848', email: 'a@b.co', confirm: 'a@b.co' }, { validators: { isbn }, messages: { missingValidator: 'אין בודק בשם {name}' } })['confirm'][0].message).toBe('אין בודק בשם same');
        expect(validateFormValue(schema, { isbn: '9780262033848', email: 'a@b.co', confirm: 'a@b.co' })['isbn']).toEqual([{ code: 'isbn', message: 'No validator named "isbn" was supplied', params: {} }]);
    });

    it('a custom validator runs on an empty value too, and its schema message interpolates its params', () => {
        const oneOf: FormCustomValidator = (value, { value: form, params }) =>
            (isEmpty(value) && isEmpty(form[String(params['other'])]) ? 'Fill one in' : null);
        const isEmpty = (v: unknown): boolean => v === '' || v === null || v === undefined;
        const schema = single(
            field({ key: 'phone', type: 'phone', validators: [{ kind: 'custom', name: 'oneOf', params: { other: 'email', min: 1, flags: ['x'] }, message: 'Give a phone or an {other} ({min}+, {flags})' }] }),
            field({ key: 'email', type: 'email' }),
        );
        const errors = validateFormValue(schema, { phone: null, email: '' }, { validators: { oneOf } });
        expect(errors).toEqual({ phone: [{ code: 'oneOf', message: 'Give a phone or an email (1+, {flags})', params: { other: 'email', min: 1 } }] });
        expect(validateFormValue(schema, { phone: null, email: 'a@b.co' }, { validators: { oneOf } })).toEqual({});

        // A hidden field's leftover value must not satisfy the cross-check: the validator sees what the rules see.
        const gated = single(
            field({ key: 'contactByEmail', type: 'switch' }),
            field({ key: 'phone', type: 'phone', validators: [{ kind: 'custom', name: 'oneOf', params: { other: 'email' } }] }),
            field({ key: 'email', type: 'email', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'contactByEmail', operator: 'isTrue' }] } }),
        );
        expect(codes(validateFormValue(gated, { contactByEmail: false, phone: null, email: 'a@b.co' }, { validators: { oneOf } }))).toEqual({ phone: ['oneOf'] });
        expect(validateFormValue(gated, { contactByEmail: true, phone: null, email: 'a@b.co' }, { validators: { oneOf } })).toEqual({});
    });

    it('message precedence: schema message > supplied locale messages > English default, localized and interpolated', () => {
        const he = { required: 'שדה חובה', minLength: 'מינימום {requiredLength} תווים' };
        const value = { name: '', email: 'x@y.io', message: 'קצר' };

        const errors = validateFormValue(CONTACT_HE, value, { messages: he, locale: 'he' });
        expect(errors['name'][0].message).toBe('נא למלא שם');
        expect(errors['message'][0].message).toBe('מינימום 10 תווים');

        const english = validateFormValue(CONTACT_HE, value);
        expect(english['name'][0].message).toBe('Tell us your name');
        expect(english['message'][0].message).toBe('Minimum 10 characters');

        const hinted = single(field({ key: 'bio', type: 'textarea', validators: [{ kind: 'minLength', value: 10, message: 'At least {requiredLength} ({hint})' }] }));
        expect(validateFormValue(hinted, { bio: 'Short' })['bio'][0].message).toBe('At least 10 ({hint})');
    });

    it('hidden and disabled fields are skipped; requiredWhen adds required while its rule matches', () => {
        const noVisa = { ...ADA, needsVisa: false, visaType: null };
        expect(validateFormValue(JOB_APPLICATION, noVisa)).toEqual({});
        expect(codes(validateFormValue(JOB_APPLICATION, { ...noVisa, needsVisa: true }))).toEqual({ visaType: ['required'] });

        const details = {
            ...defaultFormValue(INSURANCE_CLAIM), policyNumber: 'HM-123456', incidentDate: '2026-02-14', amount: 1200,
            description: 'Someone broke the back window and took a laptop.', signature: 'data:image/png;base64,AAAA', agree: true,
        };
        expect(validateFormValue(INSURANCE_CLAIM, details)).toEqual({});
        expect(codes(validateFormValue(INSURANCE_CLAIM, { ...details, claimType: 'theft' }))).toEqual({ policeReference: ['required'] });
        expect(codes(validateFormValue(INSURANCE_CLAIM, { ...details, policeReport: true }))).toEqual({ policeReference: ['required'] });
        expect(codes(validateFormValue(INSURANCE_CLAIM, { ...details, claimType: 'car' }))).toEqual({ carRegistration: ['required'] });

        const gated = single(
            field({ key: 'company', type: 'switch' }),
            field({ key: 'vat', type: 'text', validators: [{ kind: 'required' }], enabledWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'company', operator: 'isTrue' }] } }),
        );
        expect(validateFormValue(gated, { company: false, vat: '' })).toEqual({});
        expect(codes(validateFormValue(gated, { company: true, vat: '' }))).toEqual({ vat: ['required'] });
    });

    it('a value its control could not produce (a posted record) is invalidValue, not judged by the checks it would slip past', () => {
        const schema = single(
            field({ key: 'name', type: 'text', validators: [{ kind: 'minLength', value: 3 }, { kind: 'email' }, { kind: 'pattern', value: 'a+' }] }),
            field({ key: 'tags', type: 'tags', validators: [{ kind: 'minItems', value: 2 }] }),
            field({ key: 'qty', type: 'number', validators: [{ kind: 'max', value: 120 }] }),
            field({ key: 'plan', type: 'select', options: [{ value: 'free', label: 'Free' }, { value: 'pro', label: 'Pro' }] }),
            field({ key: 'start', type: 'date' }),
        );
        const posted = { name: 42, tags: 'vip', qty: '9999', plan: 'enterprise', start: '14/02/2026' };
        expect(codes(validateFormValue(schema, posted))).toEqual({ name: ['invalidValue'], tags: ['invalidValue'], qty: ['invalidValue'], plan: ['invalidValue'], start: ['invalidValue'] });
        // Empty is no excuse: a blank of the wrong kind is no answer the control gives. Its own blanks pass.
        expect(codes(validateFormValue(schema, { name: [], tags: false, qty: '   ', plan: false, start: [] }))).toEqual({ name: ['invalidValue'], tags: ['invalidValue'], qty: ['invalidValue'], plan: ['invalidValue'], start: ['invalidValue'] });
        expect(validateFormValue(schema, { name: '', tags: null, qty: null, plan: null, start: null })).toEqual({});
        // Values of the right kind are judged by their checks again.
        expect(codes(validateFormValue(schema, { name: 'aaa', tags: ['a', 'b'], qty: 130, plan: 'pro', start: '2026-02-14' }))).toEqual({ name: ['email'], qty: ['max'] });
    });

    it('min / max compare numbers as numbers, dates as calendar days and times with or without seconds', () => {
        const schema = single(
            field({ key: 'qty', type: 'number', validators: [{ kind: 'min', value: 2 }, { kind: 'max', value: 10 }] }),
            field({ key: 'from', type: 'date', validators: [{ kind: 'min', value: '2026-12-01' }, { kind: 'max', value: '2026-12-31' }] }),
            field({ key: 'at', type: 'time', validators: [{ kind: 'min', value: '09:00' }, { kind: 'max', value: '17:30' }] }),
            field({ key: 'opens', type: 'time', validators: [{ kind: 'min', value: '09:00:00' }] }),
        );
        expect(validateFormValue(schema, { qty: 9, from: '2026-12-10', at: '17:30', opens: '09:00' })).toEqual({});
        // A picker with seconds gives 17:30:00, which is the maximum, not past it.
        expect(validateFormValue(schema, { qty: 2, from: '2026-12-01', at: '17:30:00', opens: '09:00:00' })).toEqual({});
        expect(codes(validateFormValue(schema, { qty: 11, from: '2026-11-30', at: '08:59:59', opens: '08:59' }))).toEqual({ qty: ['max'], from: ['min'], at: ['min'], opens: ['min'] });
        expect(codes(validateFormValue(schema, { qty: 1, from: '2027-01-01', at: '17:30:01' }))).toEqual({ qty: ['min'], from: ['max'], at: ['max'] });
    });
});

describe('defaults, visibility and pruning', () => {
    it('defaultFormValue types each field, and keeps schema defaults', () => {
        expect(defaultFormValue(JOB_APPLICATION)).toEqual({
            firstName: '', lastName: '', email: '', phone: null, dateOfBirth: null, yearsExperience: 3,
            cv: [], skills: ['angular'], portfolio: '', coverLetter: '', needsVisa: false, visaType: null,
        });
        expect(defaultFormValue(INSURANCE_CLAIM)).toMatchObject({ claimType: 'home', amount: null, policeReport: false, signature: null, incidentTime: null });
    });

    it('defaults follow each control: slider from its min, a multiple toggle-group a list, a custom type its own default; an empty schema an empty value', () => {
        const stars = { type: 'stars', component: class {}, defaultValue: { rating: 0 } };
        const schema = single(
            field({ key: 'volume', type: 'slider', props: { min: 10 } }),
            field({ key: 'zoom', type: 'slider' }),
            field({ key: 'days', type: 'toggle-group', props: { type: 'multiple' } }),
            field({ key: 'size', type: 'toggle-group' }),
            field({ key: 'score', type: 'stars' }),
            field({ key: 'mood', type: 'emoji' }),
        );
        const value = defaultFormValue(schema, [stars]);
        expect(value).toEqual({ volume: 10, zoom: 0, days: [], size: null, score: { rating: 0 }, mood: null });
        expect(value['score']).not.toBe(stars.defaultValue);
        expect(defaultFormValue({ version: 1 })).toEqual({});
    });

    it('a hidden field reads as empty to the rules that depend on it, so a chain collapses', () => {
        const chain = single(
            field({ key: 'employed', type: 'switch' }),
            field({ key: 'remote', type: 'switch', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'employed', operator: 'isTrue' }] } }),
            field({ key: 'country', type: 'text', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'remote', operator: 'isTrue' }] } }),
        );
        expect([...visibleFieldKeys(chain, { employed: true, remote: true, country: '' })]).toEqual(['employed', 'remote', 'country']);
        expect([...visibleFieldKeys(chain, { employed: false, remote: true, country: '' })]).toEqual(['employed']);
    });

    it("suitsFormField accepts what the field's control shows: its kind of value, one of its options, the files it lists", () => {
        const levels = field({ key: 'level', type: 'select', options: [{ value: 1, label: 'Junior' }, { value: 2, label: 'Senior' }] });
        const passport = field({ key: 'passport', type: 'file' });
        const scan = new File(['%PDF'], 'passport.pdf', { type: 'application/pdf' });
        expect([[levels, 2], [levels, 3], [levels, null], [field({ key: 'age', type: 'number' }), '30'], [passport, [scan]], [passport, [new Blob(['%PDF'])]], [passport, null]]
            .map(([node, value]) => suitsFormField(node as FormFieldNode, value))).toEqual([true, false, true, false, true, false, false]);
    });

    it('pruneHiddenValues drops hidden keys and keys no field declares', () => {
        const value = { ...ADA, needsVisa: false, visaType: 'skilled', legacy: 'x' };
        const expected: FormValue = { ...ADA, needsVisa: false, portfolio: '', cv: [] };
        delete expected['visaType'];
        expect(pruneHiddenValues(JOB_APPLICATION, { ...value, portfolio: '', cv: [] })).toEqual(expected);
    });

    it('field keys are opaque: dots and Unicode are plain names, never paths', () => {
        const schema = single(
            field({ key: 'address.city', type: 'text', validators: [{ kind: 'required' }] }),
            field({ key: 'שם', type: 'text', validators: [{ kind: 'required' }], visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'address.city', operator: 'isNotEmpty' }] } }),
        );
        expect(codes(validateFormValue(schema, { 'address.city': 'Haifa', 'שם': '' }))).toEqual({ 'שם': ['required'] });
        expect(validateFormValue(schema, { 'address.city': 'Haifa', 'שם': 'נועה' })).toEqual({});
        expect(formFields(schema).map((f) => f.key)).toEqual(['address.city', 'שם']);

        // So are names Object.prototype defines: a missing one is empty, never the inherited function.
        const site = single(
            field({ key: 'constructor', type: 'text', validators: [{ kind: 'required' }] }),
            field({ key: 'licence', type: 'text', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'constructor', operator: 'isNotEmpty' }] } }),
        );
        expect(codes(validateFormValue(site, {}))).toEqual({ constructor: ['required'] });
        expect([...visibleFieldKeys(site, {})]).toEqual(['constructor']);
    });

    it('resolveLocalizedText: the locale, its language, then en, then the first key', () => {
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'he')).toBe('שם');
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'he-IL')).toBe('שם');
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'HE_il')).toBe('שם');
        expect(resolveLocalizedText({ 'en-US': 'Color', 'en-GB': 'Colour' }, 'en-gb')).toBe('Colour');
        expect(resolveLocalizedText({ es: 'Nombre', 'pt-BR': 'Nome' }, 'pt-PT')).toBe('Nome');
        expect(resolveLocalizedText({ 'zh-Hans': '名称', 'zh-Hant': '名稱' }, 'zh-Hant-TW')).toBe('名稱');
        expect(resolveLocalizedText({ fr: 'Nom', 'en-GB': 'Name' }, 'de')).toBe('Name');
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'de')).toBe('Name');
        expect(resolveLocalizedText({ fr: 'Facultatif' }, 'he')).toBe('Facultatif');
        expect(resolveLocalizedText('Plain', 'he')).toBe('Plain');
        expect(resolveLocalizedText(undefined, 'he')).toBe('');
        expect(resolveLocalizedText({}, 'he')).toBe('');
        expect(resolveLocalizedText(null as never, 'he')).toBe('');
    });
});

const issues = (schema: unknown, options?: Parameters<typeof validateFormSchema>[1]): Pick<FormSchemaIssue, 'path' | 'code'>[] =>
    validateFormSchema(schema as FormSchema, options).map(({ path, code }) => ({ path, code }));

describe('T-12 validateFormSchema (unit)', () => {
    it('the fixtures are valid schemas', () => {
        expect(validateFormSchema(JOB_APPLICATION)).toEqual([]);
        expect(validateFormSchema(INSURANCE_CLAIM)).toEqual([]);
        expect(validateFormSchema(CONTACT_HE)).toEqual([]);
    });

    it('reports each mistake class with its path', () => {
        const broken = {
            version: 1,
            steps: [
                { title: 'One', nodes: [{ kind: 'field', key: 'name', type: 'text', label: 'Name' }] },
                {
                    title: 'Two',
                    nodes: [
                        { kind: 'field', key: 'age', type: 'number', label: 'Age', validators: [{ kind: 'min', value: 120 }, { kind: 'max', value: 18 }] },
                        { kind: 'field', key: 'code', type: 'text', label: 'Code', span: 5, validators: [{ kind: 'pattern', value: '[a-z' }] },
                        { kind: 'field', key: 'colour', type: 'hue-wheel', label: 'Colour' },
                        { kind: 'field', key: 'name', type: 'text', label: 'Name again' },
                        { kind: 'field', key: '', type: 'text', label: 'No key' },
                        { kind: 'field', key: 'pets', type: 'number', label: 'Pets', defaultValue: 'two' },
                        { kind: 'field', key: 'notes', type: 'textarea', label: 'Notes', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'group', combinator: 'or', rules: [{ type: 'condition', field: 'nickname', operator: 'isNotEmpty' }] }] } },
                        { kind: 'field', key: 'isbn', type: 'text', label: 'ISBN', validators: [{ kind: 'custom', name: 'isbn' }, { kind: 'between' }, { kind: 'custom' } as never] },
                        { kind: 'section', columns: 6, nodes: [{ kind: 'banner' }] },
                        { kind: 'field', key: '__proto__', type: 'text', label: 'Prototype', validators: [{ kind: 'required' }] },
                        { kind: 'field', key: 'seats', type: 'radio', label: 'Seats', options: [{ value: 1, label: 'One' }, { value: '1', label: 'Uno' }] },
                        { kind: 'field', key: 'voucher', type: 'text', label: 'Voucher', validators: [{ kind: 'pattern', value: '[A-Z0-9]+)|(.*' }] },
                    ],
                },
            ],
        };
        expect(issues(broken, { validators: {} })).toEqual([
            { path: 'steps[1].nodes[0].validators[0]', code: 'minAboveMax' },
            { path: 'steps[1].nodes[1].span', code: 'invalidLayout' },
            { path: 'steps[1].nodes[1].validators[0].value', code: 'invalidPattern' },
            { path: 'steps[1].nodes[2].type', code: 'unknownType' },
            { path: 'steps[1].nodes[3].key', code: 'duplicateKey' },
            { path: 'steps[1].nodes[4].key', code: 'missingKey' },
            { path: 'steps[1].nodes[5].defaultValue', code: 'invalidDefault' },
            { path: 'steps[1].nodes[6].visibleWhen', code: 'unknownRuleField' },
            { path: 'steps[1].nodes[7].validators[0].name', code: 'unknownValidator' },
            { path: 'steps[1].nodes[7].validators[1].kind', code: 'unknownValidator' },
            { path: 'steps[1].nodes[7].validators[2].name', code: 'invalidShape' },
            { path: 'steps[1].nodes[8].columns', code: 'invalidLayout' },
            { path: 'steps[1].nodes[8].nodes[0].kind', code: 'unknownNodeKind' },
            { path: 'steps[1].nodes[9].key', code: 'reservedKey' },
            { path: 'steps[1].nodes[10].options[1].value', code: 'invalidShape' },
            { path: 'steps[1].nodes[11].validators[0].value', code: 'invalidPattern' },
        ]);
    });

    it('rejects an unsupported version and a schema with both or neither of nodes and steps', () => {
        expect(issues({ version: 2, nodes: [] })).toEqual([{ path: 'version', code: 'unsupportedVersion' }]);
        expect(issues({ version: 1, nodes: [], steps: [] })).toEqual([{ path: '', code: 'nodesOrSteps' }]);
        expect(issues({ version: 1 })).toEqual([{ path: '', code: 'nodesOrSteps' }]);
        expect(issues({ version: 1, nodes: [] })).toEqual([]);
    });

    it('reports a rule that refers to its own field, and a visibility loop even when its rule also names an unknown field', () => {
        const rule = (other: string) => ({ type: 'group', combinator: 'and', rules: [{ type: 'condition', field: other, operator: 'isNotEmpty' }] });
        expect(issues({
            version: 1,
            nodes: [
                { kind: 'field', key: 'a', type: 'text', label: 'A', visibleWhen: { type: 'group', combinator: 'or', rules: [...rule('b').rules, ...rule('ghost').rules] } },
                { kind: 'field', key: 'b', type: 'text', label: 'B', visibleWhen: rule('a') },
                { kind: 'field', key: 'c', type: 'text', label: 'C', enabledWhen: rule('c') },
            ],
        })).toEqual([
            { path: 'nodes[0].visibleWhen', code: 'unknownRuleField' },
            { path: 'nodes[0].visibleWhen', code: 'ruleCycle' },
            { path: 'nodes[2].enabledWhen', code: 'ruleCycle' },
        ]);
    });

    it('never throws on malformed JSON: each broken object becomes an issue with its path', () => {
        expect(issues(null)).toEqual([{ path: '', code: 'invalidShape' }]);
        expect(issues({
            version: 1,
            steps: [
                { title: 'No nodes' },
                null,
                {
                    title: 'Broken parts',
                    nodes: [
                        null,
                        { kind: 'section', nodes: 'name, email' },
                        { kind: 'field', key: 'a', type: 'text', label: 'A', validators: { kind: 'required' } },
                        { kind: 'field', key: 'b', type: 'text', label: 'B', validators: [null], visibleWhen: { type: 'condition', field: 'a', operator: 'isNotEmpty' } },
                        { kind: 'field', key: 'c', type: 'text', label: 'C', enabledWhen: { type: 'group', combinator: 'and', rules: [null] } },
                        { kind: 'field', key: 'd', type: 'select', label: { en: 5 }, options: 'x,y', props: 'wide', defaultValue: 'x', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'd', operator: 'equals', value: 'x' }] } },
                        { kind: 'field', key: 'e', type: 'checkboxes', label: 'E', description: ['no'], options: [null, { value: {} }], defaultValue: [null], validators: [{ kind: 'required', message: 42 }] },
                    ],
                },
            ],
        })).toEqual([
            { path: 'steps[0].nodes', code: 'invalidShape' },
            { path: 'steps[1]', code: 'invalidShape' },
            { path: 'steps[2].nodes[0]', code: 'invalidShape' },
            { path: 'steps[2].nodes[1].nodes', code: 'invalidShape' },
            { path: 'steps[2].nodes[2].validators', code: 'invalidShape' },
            { path: 'steps[2].nodes[3].validators[0].kind', code: 'unknownValidator' },
            { path: 'steps[2].nodes[3].visibleWhen', code: 'invalidRule' },
            { path: 'steps[2].nodes[4].enabledWhen', code: 'invalidRule' },
            { path: 'steps[2].nodes[5].label', code: 'invalidShape' },
            { path: 'steps[2].nodes[5].options', code: 'invalidShape' },
            { path: 'steps[2].nodes[5].props', code: 'invalidShape' },
            { path: 'steps[2].nodes[5].visibleWhen', code: 'ruleCycle' },
            { path: 'steps[2].nodes[6].defaultValue', code: 'invalidDefault' },
            { path: 'steps[2].nodes[6].description', code: 'invalidShape' },
            { path: 'steps[2].nodes[6].options', code: 'invalidShape' },
            { path: 'steps[2].nodes[6].validators[0].message', code: 'invalidShape' },
        ]);
    });

    it('checks every text the renderer shows: titles, static text, option labels', () => {
        expect(issues({ version: 1, title: 5, steps: {} })).toEqual([
            { path: 'steps', code: 'invalidShape' },
            { path: 'title', code: 'invalidShape' },
        ]);
        expect(issues({
            version: 1,
            description: { en: 'ok' },
            steps: [{
                description: null,
                nodes: [
                    { kind: 'section', title: null, nodes: [{ kind: 'heading', text: { en: 5 } }, { kind: 'divider' }] },
                    { kind: 'field', key: 'size', type: 'radio', label: 'Size', options: [{ value: 's', label: null }] },
                ],
            }],
        })).toEqual([
            { path: 'steps[0].description', code: 'invalidShape' },
            { path: 'steps[0].nodes[0].nodes[0].text', code: 'invalidShape' },
            { path: 'steps[0].nodes[0].title', code: 'invalidShape' },
            { path: 'steps[0].nodes[1].options', code: 'invalidShape' },
            { path: 'steps[0].title', code: 'invalidShape' },
        ]);
    });

    it('validatorAppliesTo lists what a designer may offer for a field', () => {
        const kinds = ['required', 'minLength', 'email', 'minItems', 'min', 'pattern', 'custom'] as const;
        const offered = (type: string) => kinds.filter((kind) => validatorAppliesTo(kind, field({ key: 'x', type })));
        expect(offered('text')).toEqual(['required', 'minLength', 'email', 'pattern', 'custom']);
        expect(offered('date')).toEqual(['required', 'min', 'custom']);
        expect(offered('checkboxes')).toEqual(['required', 'minItems', 'custom']);
        expect(offered('stars')).toEqual([...kinds]);
    });

    it("reports a validator that cannot check its field's value, so it would never fail", () => {
        expect(issues(single(
            field({ key: 'age', type: 'number', validators: [{ kind: 'minLength', value: 3 }, { kind: 'email' }] }),
            field({ key: 'name', type: 'text', validators: [{ kind: 'minItems', value: 2 }, { kind: 'required' }, { kind: 'custom', name: 'x' }] }),
            field({ key: 'tags', type: 'tags', validators: [{ kind: 'pattern', value: 'a' }, { kind: 'maxItems', value: 3 }] }),
            field({ key: 'score', type: 'stars', validators: [{ kind: 'minLength', value: 3 }] }),
        ), { fieldTypes: [{ type: 'stars', component: class {} }] })).toEqual([
            { path: 'nodes[0].validators[0].kind', code: 'validatorNotApplicable' },
            { path: 'nodes[0].validators[1].kind', code: 'validatorNotApplicable' },
            { path: 'nodes[1].validators[0].kind', code: 'validatorNotApplicable' },
            { path: 'nodes[2].validators[0].kind', code: 'validatorNotApplicable' },
        ]);
    });

    it('reports a bound that does not suit its field, so the check would never run', () => {
        expect(issues(single(
            field({ key: 'age', type: 'number', validators: [{ kind: 'min', value: '18' }] }),
            field({ key: 'born', type: 'date', validators: [{ kind: 'max', value: 2008 }] }),
            field({ key: 'at', type: 'time', validators: [{ kind: 'min', value: '9am' }] }),
            field({ key: 'name', type: 'text', validators: [{ kind: 'minLength', value: '3' } as never, { kind: 'max', value: 10 }] }),
            field({ key: 'tags', type: 'tags', validators: [{ kind: 'maxItems', value: -1 }] }),
            field({ key: 'code', type: 'text', validators: [{ kind: 'pattern', value: 42 } as never] }),
            field({ key: 'score', type: 'stars', validators: [{ kind: 'min', value: true } as never] }),
            // Stored without its limit or pattern at all.
            field({ key: 'zip', type: 'text', validators: [{ kind: 'pattern' } as never, { kind: 'maxLength' } as never] }),
            // A kind that takes no value ignores a stray one a builder stored.
            field({ key: 'mail', type: 'email', validators: [{ kind: 'required', value: true } as never, { kind: 'email', value: 'x' } as never] }),
        ), { fieldTypes: [{ type: 'stars', component: class {} }] })).toEqual([
            { path: 'nodes[0].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[1].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[2].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[3].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[3].validators[1].kind', code: 'validatorNotApplicable' },
            { path: 'nodes[4].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[5].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[6].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[7].validators[0].value', code: 'invalidBound' },
            { path: 'nodes[7].validators[1].value', code: 'invalidBound' },
        ]);
        expect(issues(single(
            field({ key: 'at', type: 'time', validators: [{ kind: 'min', value: '09:00' }] }),
            field({ key: 'score', type: 'stars', validators: [{ kind: 'min', value: 1 }, { kind: 'max', value: 'five' }] }),
        ), { fieldTypes: [{ type: 'stars', component: class {} }] })).toEqual([]);
    });

    it("checks every rule condition as the query builder does: an operator the field's type lacks, a missing value", () => {
        const when = (fieldKey: string, operator: string, value?: unknown) => ({ type: 'group' as const, combinator: 'and' as const, rules: [{ type: 'condition' as const, field: fieldKey, operator: operator as 'equals', value }] });
        expect(issues(single(
            field({ key: 'company', type: 'switch' }),
            field({ key: 'opens', type: 'time' }),
            field({ key: 'vat', type: 'text', visibleWhen: when('company', 'contains', 'x') }),
            field({ key: 'early', type: 'switch', visibleWhen: when('opens', 'lt', '08:00') }),
            field({ key: 'size', type: 'number', requiredWhen: when('vat', 'equals') }),
        ))).toEqual([
            { path: 'nodes[2].visibleWhen', code: 'invalidRule' },
            { path: 'nodes[3].visibleWhen', code: 'invalidRule' },
            { path: 'nodes[4].requiredWhen', code: 'invalidRule' },
        ]);
    });

    it('a custom type is known once registered; its default is not type-checked', () => {
        const schema = { version: 1, nodes: [{ kind: 'field', key: 'stars', type: 'stars', label: 'Stars', defaultValue: { half: true } }] };
        expect(issues(schema)).toEqual([{ path: 'nodes[0].type', code: 'unknownType' }]);
        expect(issues(schema, { fieldTypes: [{ type: 'stars', component: class {} }] })).toEqual([]);
        // A custom type under a built-in name would render its component while the value follows the built-in: reported.
        const rated = { version: 1, nodes: [{ kind: 'field', key: 'stars', type: 'rating', label: 'Stars' }] };
        expect(issues(rated, { fieldTypes: [{ type: 'rating', component: class {} }] })).toEqual([{ path: 'nodes[0].type', code: 'shadowedType' }]);

        const stars = { type: 'stars', component: class {}, ruleType: 'number' as const };
        const mood = { type: 'mood-picker', component: class {} };
        const gated = single(
            field({ key: 'score', type: 'stars' }),
            field({ key: 'mood', type: 'mood-picker' }),
            field({ key: 'why', type: 'textarea', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'score', operator: 'lt', value: 3 }] } }),
            field({ key: 'which', type: 'text', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'mood', operator: 'equals', value: 'sad' }] } }),
        );
        expect([...visibleFieldKeys(gated, { score: 2, mood: 'SAD' }, [stars, mood])]).toEqual(['score', 'mood', 'why', 'which']);
        expect([...visibleFieldKeys(gated, { score: 10, mood: 'happy' }, [stars, mood])]).toEqual(['score', 'mood']);

        const types = [stars, mood];
        expect(compileFormSchema(gated, types)).toBe(compileFormSchema(gated, types));
        expect(compileFormSchema(gated, types)).not.toBe(compileFormSchema(gated));
        expect(compileFormSchema(gated, types).fields.map((f) => f.dependencies)).toEqual([[], [], ['score'], ['mood']]);
    });

    it('reports a default that does not suit its field, for every value shape', () => {
        const defaults: [string, unknown, Partial<FormFieldNode>?][] = [
            ['text', 5], ['number', '5'], ['number', Number.NaN], ['switch', 'yes'], ['switch', null], ['checkboxes', 'angular'],
            ['date', '2026-02-30'], ['date', '14/02/2026'], ['time', '9am'],
            ['select', 'fr', { options: [{ value: 'en', label: 'English' }] }], ['radio', { value: 'en' }],
            ['checkboxes', ['cobol'], { options: [{ value: 'ts', label: 'TypeScript' }] }], ['time', '99:99'], ['date', '2026-02-14T10:00'],
        ];
        const bad = { version: 1, nodes: defaults.map(([type, defaultValue, extra], index) => ({ kind: 'field', key: `f${index}`, type, label: type, defaultValue, ...extra })) };
        expect(issues(bad).map((issue) => issue.code)).toEqual(defaults.map(() => 'invalidDefault'));

        const good = [['text', null], ['number', 0], ['switch', false], ['tags', []], ['date', '2026-02-28'], ['time', '09:30'], ['select', 'en'], ['radio', 2], ['time', '23:59:59']];
        const fine = { version: 1, nodes: good.map(([type, defaultValue], index) => ({ kind: 'field', key: `f${index}`, type, label: type, defaultValue })) };
        expect(issues(fine)).toEqual([]);
    });

    it('every issue carries an English message that names the fix; a duplicated key keeps its first field', () => {
        const duplicated = single(field({ key: 'x', type: 'text', validators: [{ kind: 'required' }] }), field({ key: 'x', type: 'email' }));
        const [issue] = validateFormSchema(duplicated);
        expect(issue.message).toMatch(/"x".*nodes\[0\]/);
        expect(compileFormSchema(duplicated).fields.map((f) => f.node.type)).toEqual(['text']);
        expect(codes(validateFormValue(duplicated, { x: '' }))).toEqual({ [FORM_SCHEMA_ISSUES_KEY]: ['formSchemaIssues'] });
    });
});

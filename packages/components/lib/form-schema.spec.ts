import { describe, expect, it } from 'vitest';
import {
    defaultFormValue,
    formFields,
    pruneHiddenValues,
    resolveLocalizedText,
    validateFormSchema,
    validateFormValue,
    visibleFieldKeys,
    type FormCustomValidator,
    type FormErrors,
    type FormFieldNode,
    type FormSchema,
    type FormSchemaIssue,
    type FormValue,
} from './form-schema';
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

        const empty = defaultFormValue(JOB_APPLICATION);
        expect(codes(validateFormValue(JOB_APPLICATION, empty))).toEqual({
            firstName: ['required'],
            lastName: ['required'],
            email: ['required'],
            cv: ['required'],
            skills: ['minItems'],
        });
    });

    it('each validator kind fails on a real-shaped bad value and names its limit', () => {
        const bad: FormValue = {
            ...ADA,
            firstName: 'A'.repeat(51),
            email: 'ada@',
            dateOfBirth: '2010-05-01',
            yearsExperience: 61,
            cv: [cv, new File(['x'], 'portfolio.docx')],
            skills: ['css'],
            portfolio: 'ada.dev',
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
            confirm: [{ code: 'same', message: 'Type the same email twice', params: {} }],
        });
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

    it('a value of the wrong type fails no check but required — the controls never produce one', () => {
        const schema = single(
            field({ key: 'name', type: 'text', validators: [{ kind: 'minLength', value: 3 }, { kind: 'email' }, { kind: 'pattern', value: 'a+' }] }),
            field({ key: 'tags', type: 'tags', validators: [{ kind: 'minItems', value: 2 }] }),
            field({ key: 'qty', type: 'number', validators: [{ kind: 'min', value: 5 }] }),
        );
        expect(validateFormValue(schema, { name: 42, tags: 'vip', qty: '3' })).toEqual({});
    });

    it('min / max compare numbers as numbers and dates as calendar days', () => {
        const schema = single(
            field({ key: 'qty', type: 'number', validators: [{ kind: 'min', value: 2 }, { kind: 'max', value: 10 }] }),
            field({ key: 'from', type: 'date', validators: [{ kind: 'min', value: '2026-12-01' }, { kind: 'max', value: '2026-12-31' }] }),
            field({ key: 'at', type: 'time', validators: [{ kind: 'min', value: '09:00' }, { kind: 'max', value: '17:30' }] }),
        );
        expect(validateFormValue(schema, { qty: 9, from: '2026-12-10', at: '17:30' })).toEqual({});
        expect(codes(validateFormValue(schema, { qty: 11, from: '2026-11-30', at: '08:59' }))).toEqual({ qty: ['max'], from: ['min'], at: ['min'] });
        expect(codes(validateFormValue(schema, { qty: 1, from: '2027-01-01', at: '18:00' }))).toEqual({ qty: ['min'], from: ['max'], at: ['max'] });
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

    it('pruneHiddenValues drops hidden keys and keys no field declares', () => {
        const value = { ...ADA, needsVisa: false, visaType: 'skilled', legacy: 'x' };
        const pruned = pruneHiddenValues(JOB_APPLICATION, value);
        expect(Object.keys(pruned)).not.toContain('visaType');
        expect(Object.keys(pruned)).not.toContain('legacy');
        expect(pruned['firstName']).toBe('Ada');
    });

    it('field keys are opaque: dots and Unicode are plain names, never paths', () => {
        const schema = single(
            field({ key: 'address.city', type: 'text', validators: [{ kind: 'required' }] }),
            field({ key: 'שם', type: 'text', validators: [{ kind: 'required' }], visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'address.city', operator: 'isNotEmpty' }] } }),
        );
        expect(codes(validateFormValue(schema, { 'address.city': 'Haifa', 'שם': '' }))).toEqual({ 'שם': ['required'] });
        expect(validateFormValue(schema, { 'address.city': 'Haifa', 'שם': 'נועה' })).toEqual({});
        expect(formFields(schema).map((f) => f.key)).toEqual(['address.city', 'שם']);
    });

    it('resolveLocalizedText: the locale, its language, then en, then the first key', () => {
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'he')).toBe('שם');
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'he-IL')).toBe('שם');
        expect(resolveLocalizedText({ en: 'Name', he: 'שם' }, 'de')).toBe('Name');
        expect(resolveLocalizedText({ fr: 'Facultatif' }, 'he')).toBe('Facultatif');
        expect(resolveLocalizedText('Plain', 'he')).toBe('Plain');
        expect(resolveLocalizedText(undefined, 'he')).toBe('');
        expect(resolveLocalizedText({}, 'he')).toBe('');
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
                        { kind: 'field', key: 'isbn', type: 'text', label: 'ISBN', validators: [{ kind: 'custom', name: 'isbn' }, { kind: 'between' }] },
                        { kind: 'section', columns: 6, nodes: [{ kind: 'banner' }] },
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
            { path: 'steps[1].nodes[8].columns', code: 'invalidLayout' },
            { path: 'steps[1].nodes[8].nodes[0].kind', code: 'unknownNodeKind' },
        ]);
    });

    it('rejects an unsupported version and a schema with both or neither of nodes and steps', () => {
        expect(issues({ version: 2, nodes: [] })).toEqual([{ path: 'version', code: 'unsupportedVersion' }]);
        expect(issues({ version: 1, nodes: [], steps: [] })).toEqual([{ path: '', code: 'nodesOrSteps' }]);
        expect(issues({ version: 1 })).toEqual([{ path: '', code: 'nodesOrSteps' }]);
        expect(issues({ version: 1, nodes: [] })).toEqual([]);
    });

    it('reports a rule that refers to its own field and a visibility cycle', () => {
        const rule = (other: string) => ({ type: 'group', combinator: 'and', rules: [{ type: 'condition', field: other, operator: 'isNotEmpty' }] });
        expect(issues({
            version: 1,
            nodes: [
                { kind: 'field', key: 'a', type: 'text', label: 'A', visibleWhen: rule('b') },
                { kind: 'field', key: 'b', type: 'text', label: 'B', visibleWhen: { type: 'group', combinator: 'or', rules: [...rule('a').rules, ...rule('ghost').rules] } },
                { kind: 'field', key: 'c', type: 'text', label: 'C', enabledWhen: rule('c') },
            ],
        })).toEqual([
            { path: 'nodes[0].visibleWhen', code: 'ruleCycle' },
            { path: 'nodes[1].visibleWhen', code: 'unknownRuleField' },
            { path: 'nodes[2].enabledWhen', code: 'ruleCycle' },
        ]);
    });

    it('a custom type is known once registered; its default is not type-checked', () => {
        const schema = { version: 1, nodes: [{ kind: 'field', key: 'stars', type: 'stars', label: 'Stars', defaultValue: { half: true } }] };
        expect(issues(schema)).toEqual([{ path: 'nodes[0].type', code: 'unknownType' }]);
        expect(issues(schema, { fieldTypes: [{ type: 'stars', component: class {} }] })).toEqual([]);

        const stars = { type: 'stars', component: class {}, ruleType: 'number' as const };
        const gated = single(
            field({ key: 'score', type: 'stars' }),
            field({ key: 'mood', type: 'mood-picker' }),
            field({ key: 'why', type: 'textarea', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'score', operator: 'lt', value: 3 }] } }),
            field({ key: 'which', type: 'text', visibleWhen: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'mood', operator: 'equals', value: 'sad' }] } }),
        );
        expect([...visibleFieldKeys(gated, { score: 2, mood: 'SAD' }, [stars])]).toEqual(['score', 'mood', 'why', 'which']);
        expect([...visibleFieldKeys(gated, { score: 10, mood: 'happy' }, [stars])]).toEqual(['score', 'mood']);
    });

    it('reports a default that does not suit its field, for every value shape', () => {
        const defaults: [string, unknown, Partial<FormFieldNode>?][] = [
            ['text', 5], ['number', '5'], ['number', Number.NaN], ['switch', 'yes'], ['switch', null], ['checkboxes', 'angular'],
            ['date', '2026-02-30'], ['date', '14/02/2026'], ['time', '9am'],
            ['select', 'fr', { options: [{ value: 'en', label: 'English' }] }], ['radio', { value: 'en' }],
        ];
        const bad = { version: 1, nodes: defaults.map(([type, defaultValue, extra], index) => ({ kind: 'field', key: `f${index}`, type, label: type, defaultValue, ...extra })) };
        expect(issues(bad).map((issue) => issue.code)).toEqual(defaults.map(() => 'invalidDefault'));

        const good = [['text', null], ['number', 0], ['switch', false], ['tags', []], ['date', '2026-02-28'], ['time', '09:30'], ['select', 'en'], ['radio', 2]];
        const fine = { version: 1, nodes: good.map(([type, defaultValue], index) => ({ kind: 'field', key: `f${index}`, type, label: type, defaultValue })) };
        expect(issues(fine)).toEqual([]);
    });

    it('every issue carries an English message that names the fix; a duplicated key keeps its first field', () => {
        const duplicated = single(field({ key: 'x', type: 'text', validators: [{ kind: 'required' }] }), field({ key: 'x', type: 'email' }));
        const [issue] = validateFormSchema(duplicated);
        expect(issue.message).toMatch(/"x".*nodes\[0\]/);
        expect(codes(validateFormValue(duplicated, { x: '' }))).toEqual({ x: ['required'] });
    });
});

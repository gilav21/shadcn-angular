import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { defineSchedulerAdapter } from './adapter';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { applyFormValue, createItem, formFieldKeys, isCreatable, isEditable, itemFormValue, resolveItemType } from './item-types';
import type { SchedulerItemType } from './item-types';
import type { SchedulerEvent } from './types';
import { apptAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS } from './__fixtures__/clinic-appointments';
import type { Appt } from './__fixtures__/clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';

const MINUTE = 60_000;

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const SHIFT_FORM = {
    version: 1,
    nodes: [
        { kind: 'field', key: 'workerId', type: 'select', label: 'Worker' },
        {
            kind: 'section', label: 'Details', children: [
                { kind: 'field', key: 'role', type: 'radio', label: 'Role', validators: [{ kind: 'required' }] },
                { kind: 'field', key: 'breakMin', type: 'number', label: 'Break (minutes)' },
            ],
        },
        { kind: 'text', content: 'Breaks are unpaid.' },
    ],
};

const shiftType: SchedulerItemType<Shift> = {
    id: 'shift', label: 'Shift', color: 'var(--chart-2)', defaultDuration: 8 * 60, form: SHIFT_FORM,
    defaults: draft => ({ breakMin: draft.durationMinutes >= 6 * 60 ? 30 : 0, role: 'nurse', wardId: 'ward-a', workerId: null }),
};

const apptTypes: SchedulerItemType<Appt>[] = [
    { id: 'first', label: 'First visit', defaultDuration: 30 },
    {
        id: 'follow-up', label: 'Follow-up', defaultDuration: 15, creatable: true,
        form: { version: 1, nodes: [{ kind: 'field', key: 'patient', type: 'text', label: 'Patient' }] },
        toFormValue: appt => ({ patient: appt.patientName }),
        fromFormValue: values => ({ patientName: String(values['patient']) }),
    },
];

describe('item types', () => {
    it('T-6: an item resolves to its own type; an unknown type falls back to the first with a dev warning', () => {
        vi.stubGlobal('ngDevMode', true);
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const followUp = CLINIC_APPOINTMENTS.find(appt => appt.kind === 'follow-up');
        expect(resolveItemType(followUp as Appt, apptAdapter, apptTypes)?.id).toBe('follow-up');
        expect(warn).not.toHaveBeenCalled();

        const odd = { ...CLINIC_APPOINTMENTS[0], kind: 'telehealth' } as unknown as Appt;
        expect(resolveItemType(odd, apptAdapter, apptTypes)?.id).toBe('first');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"telehealth"'));
        expect(resolveItemType(odd, apptAdapter, [])).toBeUndefined();
        // An adapter without a type accessor: every item is the first type.
        const untypedAdapter = defineSchedulerAdapter<Appt>({ ...apptAdapter.config, type: undefined });
        expect(resolveItemType(followUp as Appt, untypedAdapter, apptTypes)?.id).toBe('first');
        // Outside dev mode the fallback is silent.
        vi.stubGlobal('ngDevMode', false);
        warn.mockClear();
        expect(resolveItemType(odd, apptAdapter, apptTypes)?.id).toBe('first');
        expect(warn).not.toHaveBeenCalled();
    });

    it('T-6: a new item gets the type\'s defaults and default duration, under the values the user gave', () => {
        const start = Date.parse('2026-03-23T06:00:00Z');
        const created = createItem(shiftAdapter, shiftType, { id: 'new', start, dimensions: { worker: ['w02'], ward: ['ward-b'] }, values: { role: 'doctor' } }, ROSTER_ZONE);
        // The keys the item was created on beat the type's default ward and worker.
        expect(created).toEqual({
            id: 'new', workerId: 'w02', wardId: 'ward-b', role: 'doctor', breakMin: 30,
            startsAt: '2026-03-23T07:00:00+01:00', endsAt: '2026-03-23T15:00:00+01:00',
        });
        const short = createItem(shiftAdapter, shiftType, { id: 'short', start, end: start + 4 * 60 * MINUTE, dimensions: {}, values: {} }, ROSTER_ZONE);
        expect(short).toMatchObject({ breakMin: 0, wardId: 'ward-a', workerId: null });
        expect(short.endsAt).toBe('2026-03-23T11:00:00+01:00');
        // No type: a 60-minute default.
        const untyped = createItem(apptAdapter, undefined, { start, dimensions: {} });
        expect(untyped.end).toBe(start + 60 * MINUTE);
        expect(untyped.apptId).toMatch(/^[\da-f-]{36}$/);
        // An all-day item with no end lasts the whole day: the type's length is for timed items.
        const leaveType: SchedulerItemType<SchedulerEvent> = { id: 'leave', label: 'Leave', defaultDuration: 8 * 60 };
        const leave = createItem(SCHEDULER_EVENT_ADAPTER, leaveType, { id: 'leave', start: Date.parse('2026-03-15T23:00:00Z'), allDay: true, values: { title: 'Leave' } }, ROSTER_ZONE);
        expect(leave).toMatchObject({ id: 'leave', start: '2026-03-16', end: '2026-03-17', allDay: true, title: 'Leave' });
    });

    it('T-6: creatable and editable default to true; the type and the adapter must both allow an edit', () => {
        expect(isCreatable(apptTypes[0])).toBe(true);
        expect(isCreatable(undefined)).toBe(true);
        expect(isCreatable({ ...apptTypes[0], creatable: false })).toBe(false);
        const visit = CLINIC_APPOINTMENTS[0];
        expect(isEditable(visit, apptAdapter, apptTypes[0])).toBe(true);
        expect(isEditable(visit, apptAdapter, { ...apptTypes[0], editable: false })).toBe(false);
        const pastOnly: SchedulerItemType<Appt> = { ...apptTypes[0], editable: appt => appt.start > visit.start };
        expect(isEditable(visit, apptAdapter, pastOnly)).toBe(false);
        expect(isEditable(CLINIC_APPOINTMENTS[1], apptAdapter, pastOnly)).toBe(true);
        type Lockable = Appt & { locked?: boolean };
        const locked = defineSchedulerAdapter<Lockable>({ id: 'apptId', start: 'start', end: 'end', editable: appt => !appt.locked });
        expect(isEditable({ ...visit, locked: true }, locked, undefined)).toBe(false);
    });

    it('T-7: form fields read and write the item\'s properties of the same key, at any depth', () => {
        expect(formFieldKeys(SHIFT_FORM)).toEqual(['workerId', 'role', 'breakMin']);
        expect(formFieldKeys(undefined)).toEqual([]);
        // A stored form nested past what a designer builds is read only so far, never past the stack.
        const deep = Array.from({ length: 20_000 }).reduce<object>((inner) => ({ kind: 'section', nodes: [inner] }), { kind: 'field', key: 'lost' });
        expect(formFieldKeys({ version: 1, nodes: [deep] })).toEqual([]);
        // A stepped form holds its fields under steps: missing them, every form value would be written as a property.
        const stepped = { version: 1, steps: [{ title: 'Who', nodes: [{ kind: 'field', key: 'workerId' }] }, { title: 'Break', nodes: [{ kind: 'section', nodes: [{ kind: 'field', key: 'breakMin' }] }] }] };
        expect(formFieldKeys(stepped)).toEqual(['workerId', 'breakMin']);
        const steppedType = { ...shiftType, form: stepped };
        expect(applyFormValue(ROSTER_SHIFTS[0], { workerId: 'w09', breakMin: 15, wardId: 'ward-c' }, steppedType, shiftAdapter, ROSTER_ZONE)).toEqual({ ...ROSTER_SHIFTS[0], workerId: 'w09', breakMin: 15 });
        // A form with no fields (headings only) writes nothing; only a type with no form at all takes every value.
        const readOnly = { ...shiftType, form: { version: 1, nodes: [{ kind: 'heading', text: 'Published shift' }] } };
        expect(applyFormValue(ROSTER_SHIFTS[0], { workerId: 'w09', wardId: 'ward-c' }, readOnly, shiftAdapter, ROSTER_ZONE)).toEqual(ROSTER_SHIFTS[0]);
        // A type stored as JSON with `form: null` has no form, so it takes every value, as `undefined` does.
        expect(applyFormValue(ROSTER_SHIFTS[0], { workerId: 'w09' }, { ...shiftType, form: null }, shiftAdapter, ROSTER_ZONE)).toEqual({ ...ROSTER_SHIFTS[0], workerId: 'w09' });
        const shift = ROSTER_SHIFTS[0];
        expect(itemFormValue(shift, shiftType)).toEqual({ workerId: shift.workerId, role: shift.role, breakMin: shift.breakMin });
        // Keys that are not fields of the form are not written.
        const edited = applyFormValue(shift, { workerId: 'w09', breakMin: 15, wardId: 'ward-c' }, shiftType, shiftAdapter, ROSTER_ZONE);
        expect(edited).toEqual({ ...shift, workerId: 'w09', breakMin: 15 });
        // A field named after an Object.prototype member is written only when the form value holds it.
        const site = { ...shiftType, form: { version: 1, nodes: [{ kind: 'field', key: 'constructor', type: 'text', label: 'Constructor' }] } };
        expect(applyFormValue(shift, {}, site, shiftAdapter, ROSTER_ZONE)).toEqual(shift);
        expect(applyFormValue(shift, itemFormValue(shift, site), site, shiftAdapter, ROSTER_ZONE)).toEqual({ ...shift, constructor: undefined });
    });

    it('T-7: custom toFormValue / fromFormValue hooks map anything else', () => {
        const followUp = apptTypes[1];
        const visit = CLINIC_APPOINTMENTS[2];
        expect(itemFormValue(visit, followUp)).toEqual({ patient: visit.patientName });
        expect(applyFormValue(visit, { patient: 'Yael Cohen-Katz' }, followUp, apptAdapter)).toEqual({ ...visit, patientName: 'Yael Cohen-Katz' });
        const created = createItem(apptAdapter, followUp, { id: 'n', start: 0, dimensions: { doctor: ['dr-b'] }, values: { patient: 'Gil Amar' } });
        expect(created).toEqual({ apptId: 'n', doctor: 'dr-b', kind: 'follow-up', start: 0, end: 15 * MINUTE, patientName: 'Gil Amar' });
    });

    it('T-20: item types and their hooks are typed as the developer\'s T', () => {
        expectTypeOf(shiftType.defaults).parameter(0).toHaveProperty('durationMinutes').toEqualTypeOf<number>();
        expectTypeOf(createItem(shiftAdapter, shiftType, { id: 'x', start: 0, dimensions: {}, values: {} })).toEqualTypeOf<Shift>();
        expectTypeOf<ReturnType<NonNullable<SchedulerItemType<Shift>['fromFormValue']>>>().toEqualTypeOf<Partial<Shift>>();
        expect(shiftType.id).toBe('shift');
    });
});

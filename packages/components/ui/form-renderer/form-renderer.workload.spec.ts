import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import type { FormFieldNode, FormSchema, FormValue } from '../../lib/form-schema';
import type { QueryGroup } from '../../lib/query';
import { FormRendererComponent } from './form-renderer.component';

/**
 * T-17 (UC-15: "a 200-field schema with 50 conditional rules renders < 150 ms
 * p95 and a keystroke re-evaluates rules/validation < 8 ms p95") — a
 * benchmark, skipped by the default run: `WORKLOAD=1 npx vitest --run <this
 * file>`. Logs the first render, the keystroke p95 in a field no rule reads,
 * and the p95 of flipping a switch five rules read (re-evaluating them and
 * showing or hiding their fields), best of three.
 *
 * One change-detection pass is timed (`detectChanges(false)`), without the
 * dev-only `checkNoChanges` pass. Still dev mode, JIT, under TestBed — not an
 * AOT production build — so the figures are an upper bound. See the spec's
 * build log for the measurements.
 */

const FIELDS = 200;
const RULES = 50;
const KEYSTROKES = 40;
const RUNS = 3;

/** Text, number, select, switch and email in turn; every third field from the 51st on shows only when one of the first 50 fields' switches is on. */
const KINDS: readonly Omit<FormFieldNode, 'kind' | 'key' | 'label'>[] = [
    { type: 'text', validators: [{ kind: 'required' }, { kind: 'maxLength', value: 40 }] },
    { type: 'number', validators: [{ kind: 'min', value: 0 }, { kind: 'max', value: 100 }] },
    { type: 'select', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    // Index 3 of every five is a switch: the first 50 fields' switches gate the rules.
    { type: 'switch' },
    { type: 'email', validators: [{ kind: 'email' }] },
];

function perfSchema(): FormSchema {
    const nodes: FormFieldNode[] = [];
    let rules = 0;
    for (let i = 0; i < FIELDS; i++) {
        const gated = i > 50 && i % 3 === 0 && rules < RULES;
        const visibleWhen: QueryGroup | undefined = gated
            ? { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: `f${3 + 5 * (i % 10)}`, operator: 'isTrue' }] }
            : undefined;
        if (gated) rules++;
        nodes.push({ kind: 'field', key: `f${i}`, label: `Field ${i}`, ...KINDS[i % KINDS.length], visibleWhen });
    }
    return { version: 1, nodes: [{ kind: 'section', columns: 2, nodes }] };
}

@Component({
    imports: [FormRendererComponent],
    template: `<ui-form-renderer [schema]="schema" [(value)]="value" />`,
})
class Host {
    readonly schema = perfSchema();
    readonly value = signal<FormValue>({});
}

function percentile(samples: readonly number[], p: number): number {
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

interface Run {
    readonly render: number;
    readonly keystrokeP95: number;
    readonly ruleP95: number;
}

function measureOnce(): Run {
    const fixture = TestBed.createComponent(Host);
    const start = performance.now();
    fixture.detectChanges(false);
    const render = performance.now() - start;
    const renderer = fixture.debugElement.query(By.directive(FormRendererComponent)).componentInstance as FormRendererComponent;
    const samples: number[] = [];
    let text = '';
    for (let i = 0; i < KEYSTROKES; i++) {
        text += String.fromCodePoint(97 + (i % 26));
        const t0 = performance.now();
        renderer.setFieldValue('f0', text);
        fixture.detectChanges(false);
        samples.push(performance.now() - t0);
    }
    // The series below must time real rule work: flipping f3 shows its five dependants.
    const shown = (): number => fixture.nativeElement.querySelectorAll('[data-key]').length;
    const before = shown();
    renderer.setFieldValue('f3', true);
    fixture.detectChanges(false);
    expect(shown() - before).toBe(5);
    const ruleSamples: number[] = [];
    for (let i = 0; i < KEYSTROKES; i++) {
        const t0 = performance.now();
        renderer.setFieldValue('f3', i % 2 === 0);
        fixture.detectChanges(false);
        ruleSamples.push(performance.now() - t0);
    }
    fixture.destroy();
    TestBed.resetTestingModule();
    return { render, keystrokeP95: percentile(samples, 95), ruleP95: percentile(ruleSamples, 95) };
}

describe('T-17 performance', () => {
    it(`${FIELDS} fields with ${RULES} rules: first render and keystroke p95, best of ${RUNS}`, () => {
        const schema = perfSchema();
        const section = schema.nodes?.[0];
        const fields = section?.kind === 'section' ? section.nodes : [];
        expect(fields).toHaveLength(FIELDS);
        expect(fields.filter((node) => node.kind === 'field' && node.visibleWhen)).toHaveLength(RULES);

        const runs = Array.from({ length: RUNS }, () => measureOnce());
        const render = Math.min(...runs.map((run) => run.render));
        const keystroke = Math.min(...runs.map((run) => run.keystrokeP95));
        const rule = Math.min(...runs.map((run) => run.ruleP95));
        console.error(`[T-17] render ${render.toFixed(1)} ms (budget 150), keystroke p95 ${keystroke.toFixed(2)} ms, rule-source switch p95 ${rule.toFixed(2)} ms (budget 8 each); runs ${JSON.stringify(runs.map((run) => [Math.round(run.render), Number(run.keystrokeP95.toFixed(2)), Number(run.ruleP95.toFixed(2))]))}`);
    });
});

import { describe, expect, it } from 'vitest';
import { computeTextDiff } from './text-diff';

/** The time a diff past its cost cap may take. Wall clock, so it runs only with `WORKLOAD=1`. */
const BUDGET_MS = 400;

describe('computeTextDiff workload', () => {
    it('gives up on two unrelated 25,000-line texts within its budget', () => {
        const header = Array.from({ length: 5000 }, (...[, i]) => `// header line ${i}`);
        const oldText = [...header, ...Array.from({ length: 20000 }, (...[, i]) => `old ${i * 7919}`)].join('\n');
        const newText = [...header, ...Array.from({ length: 20000 }, (...[, i]) => `new ${i * 104729}`)].join('\n');

        const started = performance.now();
        const diff = computeTextDiff(oldText, newText);

        expect(performance.now() - started).toBeLessThan(BUDGET_MS);
        expect(diff.degraded).toBe(true);
    });
});

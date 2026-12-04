/**
 * UC-16: the scheduler library is pure and Angular-free, so a Node server can
 * compute reminders or validate a schedule with the same code.
 *
 * The default suite runs this in the browser like everything else. It also
 * runs unchanged in plain Node, which is the real proof:
 *
 *     npx vitest --run --browser.enabled=false --environment=node packages/components/lib/scheduler/node-only.spec.ts
 */
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true });
const modules = import.meta.glob(['./*.ts', '!./*.spec.ts'], { eager: true });

/** Every import specifier of a module's source. */
function importsOf(source: string): string[] {
    const patterns = [/\bfrom\s+'([^']+)'/g, /\bimport\s*\(\s*'([^']+)'/g, /\bimport\s+'([^']+)'/g];
    return patterns.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1]));
}

describe('lib/scheduler without Angular', () => {
    it('node-only import: every lib/scheduler module loads and runs in plain vitest node env without Angular', async () => {
        const files = Object.keys(sources);
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) {
            const source = String(sources[file]);
            // Only sibling modules: no Angular, no other part of the library.
            for (const specifier of importsOf(source)) expect(`${file} → ${specifier}`).toMatch(/ → \.\/[\w.-]+$/);
            // No browser globals: a server has none of them.
            expect(source, file).not.toMatch(/\b(?:window|document|navigator|localStorage|sessionStorage)\.\w/);
        }
        // Each module evaluated without throwing and exposes a runtime export.
        for (const file of files) expect(Object.keys(modules[file] as object).length, file).toBeGreaterThan(0);

        const { zonedParts, addDays } = await import('./zoned');
        const { weekStartFor } = await import('./week-start');
        expect(zonedParts(addDays('2026-03-07T14:00:00Z', 1, 'America/New_York'), 'America/New_York').hour).toBe(9);
        expect(weekStartFor('en-GB')).toBe(1);
    });
});

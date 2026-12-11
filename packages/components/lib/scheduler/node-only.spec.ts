/**
 * UC-16: the scheduler library is pure and Angular-free, so a Node server can
 * compute reminders or validate a schedule with the same code.
 *
 * The default suite runs in the browser, where Angular and the DOM exist, so
 * running there proves nothing by itself. The proof is static: every module may
 * import only its siblings (and `lib/query.ts`, which imports nothing: rules
 * as data read their queries with it, UC-50) and may touch no browser global, which this test
 * checks on the source text, so nothing can reach Angular or the DOM.
 *
 * The repo's Vitest config always loads a browser setup file, so the Node smoke
 * check runs without Vitest (prints 9):
 *
 *     npx tsx -e "const s = require('./packages/components/lib/scheduler/index.ts'); console.log(s.zonedParts(s.addDays('2026-03-07T14:00:00Z', 1, 'America/New_York'), 'America/New_York').hour)"
 */
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true });
const modules = import.meta.glob(['./*.ts', '!./*.spec.ts'], { eager: true });
const query = import.meta.glob('../query.ts', { query: '?raw', import: 'default', eager: true });

/** Every import specifier of a module's source. */
function importsOf(source: string): string[] {
    const patterns = [/\bfrom\s+['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]/g, /\bimport\s+['"]([^'"]+)['"]/g];
    return patterns.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1]));
}

describe('lib/scheduler without Angular', () => {
    it('node-only import: every lib/scheduler module imports only its siblings, touches no browser global, and loads and runs', async () => {
        const files = Object.keys(sources);
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) {
            const source = String(sources[file]);
            // Only sibling modules and the query library: no Angular, no other part of the library.
            for (const specifier of importsOf(source)) expect(`${file} → ${specifier}`).toMatch(/ → (?:\.\/[\w.-]+|\.\.\/query)$/);
            // No browser globals: a server has none of them.
            expect(source, file).not.toMatch(/\b(?:window|document|navigator|localStorage|sessionStorage)\.\w/);
        }
        expect(importsOf(String(query['../query.ts']))).toEqual([]);
        // Each module evaluated without throwing and exposes a runtime export.
        for (const file of files) expect(Object.keys(modules[file] as object).length, file).toBeGreaterThan(0);

        const { zonedParts, addDays } = await import('./zoned');
        const { weekStartFor } = await import('./week-start');
        expect(zonedParts(addDays('2026-03-07T14:00:00Z', 1, 'America/New_York'), 'America/New_York').hour).toBe(9);
        expect(weekStartFor('en-GB')).toBe(1);
    });
});

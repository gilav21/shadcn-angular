import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import chalk from 'chalk';
import { diff } from './diff.js';
import { getConfig, getDefaultConfig } from '../utils/config.js';
import { diffComponentFiles } from '../core/diff-core.js';
import { installedComponents } from '../core/plan.js';

chalk.level = 0;

vi.mock('../utils/config.js', async (importOriginal) => ({
    ...await importOriginal<typeof import('../utils/config.js')>(),
    getConfig: vi.fn(),
}));
vi.mock('../core/diff-core.js', () => ({ diffComponentFiles: vi.fn() }));
vi.mock('../core/plan.js', async (importOriginal) => ({
    ...await importOriginal<typeof import('../core/plan.js')>(),
    installedComponents: vi.fn(),
}));

describe('diff', () => {
    let logged: string[];

    beforeEach(() => {
        logged = [];
        vi.clearAllMocks();
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            logged.push(args.map(String).join(' '));
        });
        vi.mocked(getConfig).mockResolvedValue(getDefaultConfig());
        vi.mocked(diffComponentFiles).mockResolvedValue({ name: 'button', hasChanges: false, files: [] });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        process.exitCode = undefined;
    });

    const nothingChanged = { name: 'button', hasChanges: false, files: [] };

    it('diff reports Unknown component for an inherited name, still compares the rest, and fails', async () => {
        await diff(['hasOwnProperty', 'button'], { branch: 'master' });

        expect(logged).toContain('Unknown component: hasOwnProperty');
        expect(vi.mocked(diffComponentFiles).mock.calls.map(c => c[0])).toEqual(['button']);
        expect(logged.join('\n')).not.toContain('up to date');
        expect(process.exitCode).toBe(1);
    });

    it('says everything is up to date, and succeeds, only when every component was compared', async () => {
        vi.mocked(diffComponentFiles).mockResolvedValue(nothingChanged);

        await diff(['button'], { branch: 'master' });

        expect(logged.join('\n')).toContain('All installed components are up to date.');
        expect(process.exitCode).toBeUndefined();
    });

    it('fails, and does not count it as a difference, when the registry copy could not be fetched', async () => {
        vi.mocked(diffComponentFiles).mockResolvedValue({
            name: 'button', hasChanges: true, files: [{ file: 'button/button.component.ts', diff: null, error: 'offline' }],
        });

        await diff(['button'], { branch: 'master' });

        const out = logged.join('\n');
        expect(out).toContain('1 component(s) could not be compared with the registry.');
        expect(out).not.toContain('have differences');
        expect(out).not.toContain('up to date');
        expect(process.exitCode).toBe(1);
    });

    it('compares what is installed, not the whole registry, when no name is given', async () => {
        vi.mocked(installedComponents).mockResolvedValue(['button']);
        vi.mocked(diffComponentFiles).mockResolvedValue(nothingChanged);

        await diff([], { branch: 'master' });

        expect(vi.mocked(diffComponentFiles).mock.calls.map(c => c[0])).toEqual(['button']);
    });

    it('names a missing file and does not call the component up to date', async () => {
        vi.mocked(diffComponentFiles).mockResolvedValue({
            name: 'button', hasChanges: true, files: [{ file: 'button/index.ts', diff: null, missing: true }],
        });

        await diff(['button'], { branch: 'master' });

        const out = logged.join('\n');
        expect(out).toContain('Missing locally: button/index.ts');
        expect(out).toContain('1 component(s) have differences.');
        expect(out).not.toContain('up to date');
    });

    it('reports a real difference without failing', async () => {
        vi.mocked(diffComponentFiles).mockResolvedValue({
            name: 'button', hasChanges: true, files: [{ file: 'button/button.component.ts', diff: '@@ -1 +1 @@\n-a\n+b' }],
        });

        await diff(['button'], { branch: 'master' });

        expect(logged.join('\n')).toContain('1 component(s) have differences.');
        expect(process.exitCode).toBeUndefined();
    });
});

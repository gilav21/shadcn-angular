import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { setTestRunnerCore } from './set-test-runner.js';
import { getConfig, type Config } from '../utils/config.js';
import { fileStatus, hashContent, readManifest } from '../core/manifest.js';

const SPEC_REL = 'button/button.component.spec.ts';
const SPEC_SRC = "import { describe, it, expect, vi } from 'vitest';\n\ndescribe('button', () => { it('works', () => expect(1).toBe(1)); });\n";
const SHIM_REL = 'testing/vitest-compat.ts';
const OPTIONS = { branch: 'master' };

describe('setTestRunnerCore', () => {
    let dir: string;
    let uiDir: string;
    let libDir: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'set-runner-'));
        await fs.writeJson(path.join(dir, 'components.json'), {
            style: 'default',
            tailwind: { css: 'src/styles.scss', baseColor: 'neutral', theme: 'zinc', cssVariables: true },
            aliases: { components: '@/components', utils: '@/components/lib', ui: '@/components/ui' },
        });
        uiDir = path.join(dir, 'src', 'components', 'ui');
        libDir = path.join(dir, 'src', 'components', 'lib');
        await fs.ensureDir(path.join(uiDir, 'button'));
        await fs.writeFile(path.join(uiDir, SPEC_REL), SPEC_SRC);
        await fs.writeJson(path.join(dir, 'components.lock.json'), {
            version: 2,
            files: { [SPEC_REL]: { sha256: 'stale', component: 'button' } },
        });
    });

    afterEach(async () => { await fs.remove(dir); });

    const readSpec = (): Promise<string> => fs.readFile(path.join(uiDir, SPEC_REL), 'utf-8');
    const shimExists = (): Promise<boolean> => fs.pathExists(path.join(libDir, SHIM_REL));
    const readConfig = async (): Promise<Config> => await getConfig(dir) as Config;

    it('switches vitest → jest: rewrites the import, keeps local spec edits, installs the shim, persists the runner', async () => {
        await fs.writeFile(path.join(uiDir, SPEC_REL), SPEC_SRC.replace("it('works'", "it('is edited'"));

        const result = await setTestRunnerCore('jest', dir, OPTIONS);

        expect(result.runner).toBe('jest');
        expect(result.rewritten).toEqual([SPEC_REL]);
        expect(result.shim).toBe('installed');
        expect(await readSpec()).toContain("from '@/components/lib/testing/vitest-compat'");
        expect(await readSpec()).not.toContain("from 'vitest'");
        expect(await readSpec()).toContain("it('is edited'");
        expect(await shimExists()).toBe(true);
        expect((await readConfig()).tests).toEqual({ include: true, runner: 'jest' });
    });

    it('does not opt a project into shipping specs just by choosing a runner', async () => {
        await fs.remove(path.join(dir, 'components.lock.json'));
        await fs.remove(path.join(uiDir, SPEC_REL));

        await setTestRunnerCore('jest', dir, OPTIONS);

        expect((await readConfig()).tests).toEqual({ include: false, runner: 'jest' });
    });

    it('round-trips jest → vitest: rewrites back, removes the shim', async () => {
        await setTestRunnerCore('jest', dir, OPTIONS);
        const result = await setTestRunnerCore('vitest', dir, OPTIONS);

        expect(result.runner).toBe('vitest');
        expect(result.rewritten).toEqual([SPEC_REL]);
        expect(result.shim).toBe('removed');
        expect(await readSpec()).toContain("from 'vitest'");
        expect(await shimExists()).toBe(false);
        expect((await readConfig()).tests?.runner).toBe('vitest');
    });

    it('keeps a shim the user edited when switching back to vitest', async () => {
        await setTestRunnerCore('jest', dir, OPTIONS);
        const shimPath = path.join(libDir, SHIM_REL);
        const mine = (await fs.readFile(shimPath, 'utf-8')) + '\n// my own matcher\n';
        await fs.writeFile(shimPath, mine);

        const result = await setTestRunnerCore('vitest', dir, OPTIONS);

        expect(result.shim).toBe('unchanged');
        expect(result.warnings.join('\n')).toContain('vitest-compat');
        expect(await fs.readFile(shimPath, 'utf-8')).toBe(mine);
    });

    it('removes a pristine shim the manifest never recorded, and keeps an unrecognised one', async () => {
        await setTestRunnerCore('jest', dir, OPTIONS);
        const manifestPath = path.join(dir, 'components.lock.json');
        const manifest = await fs.readJson(manifestPath);
        delete manifest.files[SHIM_REL];
        await fs.writeJson(manifestPath, manifest);

        expect((await setTestRunnerCore('vitest', dir, OPTIONS)).shim).toBe('removed');

        await setTestRunnerCore('jest', dir, OPTIONS);
        await fs.writeJson(manifestPath, manifest);
        await fs.appendFile(path.join(libDir, SHIM_REL), '\n// mine\n');
        expect((await setTestRunnerCore('vitest', dir, OPTIONS)).shim).toBe('unchanged');
    });

    it('leaves an edited spec marked as edited, and a pristine one pristine', async () => {
        const edited = 'badge/badge.component.spec.ts';
        await fs.ensureDir(path.join(uiDir, 'badge'));
        await fs.writeFile(path.join(uiDir, edited), SPEC_SRC.replace("it('works'", "it('is edited'"));
        const baseline = { sha256: hashContent(SPEC_SRC), component: 'button' };
        await fs.writeJson(path.join(dir, 'components.lock.json'), {
            version: 2,
            files: { [SPEC_REL]: baseline, [edited]: { ...baseline, component: 'badge' } },
        });
        const statusOf = async (key: string): Promise<string> =>
            fileStatus(await readManifest(dir), key, await fs.readFile(path.join(uiDir, key), 'utf-8'));

        for (const runner of ['jest', 'vitest', 'jest'] as const) {
            await setTestRunnerCore(runner, dir, OPTIONS);
            expect([runner, await statusOf(SPEC_REL), await statusOf(edited)]).toEqual([runner, 'clean', 'modified']);
        }
    });

    it('is idempotent — switching to the current runner rewrites nothing', async () => {
        const result = await setTestRunnerCore('vitest', dir, OPTIONS);
        expect(result.rewritten).toEqual([]);
        expect(await readSpec()).toBe(SPEC_SRC);
    });

    it('dry-run writes nothing', async () => {
        const result = await setTestRunnerCore('jest', dir, { ...OPTIONS, dryRun: true });
        expect(result.dryRun).toBe(true);
        expect(result.rewritten).toEqual([SPEC_REL]);
        expect(await readSpec()).toBe(SPEC_SRC);
        expect(await shimExists()).toBe(false);
        expect((await readConfig()).tests).toBeUndefined();
    });

    it('throws when the project is not initialized', async () => {
        const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'set-runner-empty-'));
        try {
            await expect(setTestRunnerCore('jest', empty, OPTIONS)).rejects.toThrow(/not initialized/);
        } finally {
            await fs.remove(empty);
        }
    });
});

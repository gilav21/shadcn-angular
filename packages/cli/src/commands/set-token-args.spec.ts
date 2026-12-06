import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { resolveRadiusValue } from './set-radius.js';
import { setMotion } from './set-motion.js';
import { setDensity } from './set-density.js';
import { parseLevel } from '../utils/level.js';

const CSS = ':root {\n    --motion: 1;\n    --density: 1;\n}\n';

describe('token command arguments', () => {
    let dir: string;
    const cssPath = (): string => path.join(dir, 'src', 'styles.css');

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'token-args-'));
        await fs.writeJson(path.join(dir, 'components.json'), {
            style: 'default',
            tailwind: { css: 'src/styles.css', baseColor: 'neutral', theme: 'zinc', cssVariables: true },
            aliases: { components: '@/components', utils: '@/components/lib', ui: '@/components/ui' },
        });
        await fs.outputFile(cssPath(), CSS);
        vi.spyOn(process, 'exit').mockImplementation(code => { throw new Error(`exit ${code}`); });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.remove(dir);
    });

    it('accepts a radius only when it is one CSS number with a unit', () => {
        expect(['0.625rem', '.5rem', '8px', 'lg'].map(resolveRadiusValue)).toEqual(['0.625rem', '.5rem', '8px', '0.625rem']);
        for (const value of ['1.2.3rem', '..px', '1.rem', 'rem']) {
            expect(() => resolveRadiusValue(value), value).toThrow('Invalid radius value');
        }
    });

    it('reads a level only from whole digits', () => {
        expect(['0', '2', ' 3 ', '+4', '1.5', '2.9', '', '1e0', '-1'].map(parseLevel))
            .toEqual([0, 2, 3, 4, NaN, NaN, NaN, NaN, NaN]);
    });

    it('refuses a fractional level or an empty component list instead of applying something else', async () => {
        await expect(setMotion('1.5', dir)).rejects.toThrow('exit 1');
        await expect(setDensity('2.9', {}, dir)).rejects.toThrow('exit 1');
        await expect(setDensity('1', { component: ' , ' }, dir)).rejects.toThrow('exit 1');

        expect(await fs.readFile(cssPath(), 'utf-8')).toBe(CSS);
    });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { selectAffected } from './affected-lib';

const UI = 'packages/components/ui';
const LIB = 'packages/components/lib';

const FILES: Record<string, string> = {
    [`${LIB}/week/week-start.ts`]: 'export const first = 0;',
    [`${LIB}/week/index.ts`]: "export * from './week-start';",
    [`${LIB}/week/week-start.spec.ts`]: "import { first } from './week-start';",
    [`${LIB}/safety.spec.ts`]: "const all = import.meta.glob('./**/*.ts');",
    [`${UI}/calendar/calendar.component.ts`]: "import { first } from '../../lib/week';\n@Component({ templateUrl: './calendar.component.html', styleUrl: './calendar.component.css' }) class C {}",
    [`${UI}/calendar/calendar.component.html`]: '<div></div>',
    [`${UI}/calendar/calendar.component.css`]: ':host {}',
    [`${UI}/calendar/index.ts`]: "export * from './calendar.component';",
    [`${UI}/calendar/calendar.component.spec.ts`]: "import { C } from './calendar.component';",
    [`${UI}/calendar/calendar.stories.ts`]: "const lazy = () => import('./index');",
    [`${UI}/button/button.component.ts`]: 'export class Button {}',
    [`${UI}/button/button.component.spec.ts`]: "import { Button } from './button.component';",
    [`${UI}/button/button.stories.ts`]: "import { Button } from '@/components/ui/button/button.component';",
    'demo/src/app/demo.spec.ts': "import { C } from '../../../packages/components/ui/calendar';",
    'packages/components/registry.json': '{}',
    'packages/styles.css': ':root {}',
    'packages/test-setup.ts': "import './styles.css';",
    [`${UI}/calendar/sample.txt`]: 'text a spec might fetch',
    [`${UI}/button/button.component.raw.spec.ts`]: "import source from './button.component.ts?raw';",
    // What the demo loads from outside the walked trees.
    'demo/src/app/recipes.spec.ts': [
        "import { confirm } from '../../../e2e/recipes/confirm.recipe';",
        "import { STYLES } from '../../../packages/cli/src/templates/styles';",
        "import registry from '../../../packages/components/registry.json?raw';",
    ].join('\n'),
    'e2e/recipes/confirm.recipe.ts': "import { Button } from '@/components/ui/button/button.component';",
    'packages/cli/src/templates/styles.ts': "export { base as STYLES } from './base';",
    'packages/cli/src/templates/base.ts': 'export const base = 0;',
    [`${LIB}/week/week.workload.spec.ts`]: "import { first } from './week-start';",
};

let root: string;

beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'affected-'));
    for (const [file, content] of Object.entries(FILES)) {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        writeFileSync(path.join(root, file), content);
    }
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

const calendar = {
    tests: ['demo/src/app/demo.spec.ts', `${LIB}/safety.spec.ts`, `${UI}/calendar/calendar.component.spec.ts`],
    stories: [`${UI}/calendar/calendar.stories.ts`],
};

describe('selectAffected', () => {
    it('follows imports back from a lib file through barrels to the tests and stories that reach it', () => {
        expect(selectAffected([`${LIB}/week/week-start.ts`], root)).toEqual({
            tests: [...calendar.tests, `${LIB}/week/week-start.spec.ts`].sort((a, b) => a.localeCompare(b)),
            stories: calendar.stories,
        });
    });

    it('reaches a component through its template, and reads the consumer alias', () => {
        expect(selectAffected([`${UI}/calendar/calendar.component.html`], root)).toEqual(calendar);
        expect(selectAffected([`${UI}/button/button.component.ts`], root).stories).toEqual([`${UI}/button/button.stories.ts`]);
    });

    it('follows an import that carries a query', () => {
        expect(selectAffected([`${UI}/button/button.component.ts`], root).tests).toContain(`${UI}/button/button.component.raw.spec.ts`);
    });

    it('follows imports that lead outside the walked trees', () => {
        const recipes = 'demo/src/app/recipes.spec.ts';
        for (const file of ['e2e/recipes/confirm.recipe.ts', 'packages/cli/src/templates/base.ts', 'packages/components/registry.json']) {
            expect(selectAffected([file], root).tests, file).toContain(recipes);
        }
        // Through the recipe, a component change reaches the demo spec too.
        expect(selectAffected([`${UI}/button/button.component.ts`], root).tests).toContain(recipes);
    });

    it('selects no browser work for a change outside what the browser loads', () => {
        const outside = ['packages/cli/src/index.ts', 'scripts/preflight.mjs', 'eslint.config.mjs', 'docs/x.md', 'packages/components/api-docs.json', `${UI}/calendar/README.md`];

        expect(selectAffected(outside, root)).toEqual({ tests: [], stories: [] });
    });

    it('gives up where the imports cannot say what a change reaches', () => {
        for (const file of ['vitest.config.ts', 'package-lock.json', 'tsconfig.json', 'packages/test-setup.ts']) {
            expect(selectAffected([file], root).tests, file).toBe('all');
        }
        // No spec imports the setup, but every spec loads it, and it loads the global stylesheet.
        expect(selectAffected(['packages/styles.css'], root).tests).toBe('all');
        // Nothing imports it, so something else may load it.
        expect(selectAffected([`${UI}/calendar/sample.txt`], root).tests).toBe('all');
        // A deleted file has no importers left to follow.
        expect(selectAffected([`${UI}/calendar/gone.ts`], root)).toEqual({ tests: 'all', stories: 'all' });
        // Any stylesheet or Storybook change can change what axe sees.
        for (const file of [`${UI}/calendar/calendar.component.css`, '.storybook/preview.ts', 'packages/styles.css']) {
            expect(selectAffected([file], root).stories, file).toBe('all');
        }
    });
});

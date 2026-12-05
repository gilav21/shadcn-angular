import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    mineComponentBaselines,
    mineLegacyBaselines,
    mineLibBaselines,
    updateBaselines,
} from './baselines-lib.mjs';

/** Stands in for the runtime hash so an assertion can name the content it expects. */
const asIs = (content: string) => content;

let repo: string;

const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf-8' });

function commit(files: Record<string, string | null>, message: string): void {
    for (const [file, content] of Object.entries(files)) {
        const target = path.join(repo, file);
        if (content === null) {
            rmSync(target);
            continue;
        }
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, content);
    }
    git('add', '-A');
    git('commit', '--no-verify', '-m', message);
}

const ui = 'packages/components/ui';
const lib = 'packages/components/lib';
const template = 'packages/cli/src/templates/utils.ts';

beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'baselines-'));
    git('init', '-q', '-b', 'master');
    git('config', 'user.email', 'dev@example.com');
    git('config', 'user.name', 'Dev');
    git('config', 'core.autocrlf', 'false');
    git('config', 'commit.gpgsign', 'false');

    commit({
        [`${ui}/button.component.ts`]: 'button flat v1',
        [`${ui}/ripple.directive.ts`]: 'ripple v1',
        [`${lib}/touch.ts`]: 'touch v1',
        [`${lib}/touch.spec.ts`]: 'touch spec',
        [template]: 'export function getUtilsTemplate(): string {\n  return `const early = 1;`;\n}',
    }, 'first');
    commit({
        [template]: 'export const UTILS_TEMPLATE = `const a = \\`x\\${y}\\`;`;',
        [`${ui}/button.component.ts`]: null,
        [`${ui}/button/button.component.ts`]: 'button folder v2',
        [`${ui}/button/button.component.html`]: 'button template — é',
        [`${ui}/button/button.component.spec.ts`]: 'button spec',
        [`${ui}/button/button.stories.ts`]: 'button stories',
    }, 'move into a folder');

    // A merged side branch whose change the merge discarded.
    git('switch', '-q', '-c', 'discarded');
    commit({ [`${ui}/ripple.directive.ts`]: 'ripple side' }, 'side');
    git('switch', '-q', 'master');
    git('merge', '--no-ff', '--no-verify', '-q', '-s', 'ours', '-m', 'merge, keep ours', 'discarded');

    // A merge whose resolution exists in the merge commit only.
    git('switch', '-q', '-c', 'conflicting');
    commit({ [`${lib}/touch.ts`]: 'touch theirs' }, 'theirs');
    git('switch', '-q', 'master');
    commit({ [`${lib}/touch.ts`]: 'touch ours' }, 'ours');
    git('merge', '--no-ff', '--no-commit', '-q', '-s', 'ours', 'conflicting');
    commit({ [`${lib}/touch.ts`]: 'touch resolved — é' }, 'merge, resolved');

    git('switch', '-q', '-c', 'unmerged');
    commit({
        [`${ui}/button/button.component.ts`]: 'button unreleased',
        [`${ui}/wip.component.ts`]: 'wip unreleased',
        [`${lib}/touch.ts`]: 'touch unreleased',
        [template]: 'export const UTILS_TEMPLATE = `unreleased`;',
    }, 'not merged');
    git('switch', '-q', 'master');
});

afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
});

describe('mining history', () => {
    it('takes every component source version HEAD can reach and nothing from an unmerged branch', () => {
        expect(mineComponentBaselines(repo, asIs)).toEqual([
            'button flat v1',
            'button folder v2',
            'button template — é',
            'ripple side',
            'ripple v1',
        ]);
    });

    it('keys legacy baselines by the name of each flat component file', () => {
        expect(mineLegacyBaselines(repo, asIs)).toEqual({ button: ['button flat v1'] });
    });

    it('keys lib baselines by lib path and records what the utils template writes', () => {
        const mined = mineLibBaselines(repo, asIs);

        expect(Object.keys(mined).sort((a, b) => a.localeCompare(b))).toEqual(['touch.ts', 'utils.ts']);
        expect(new Set(mined['touch.ts'])).toEqual(
            new Set(['touch v1', 'touch theirs', 'touch ours', 'touch resolved — é']),
        );
        expect(new Set(mined['utils.ts'])).toEqual(new Set(['const early = 1;', 'const a = `x${y}`;']));
    });

    it('says which versions it left without a baseline', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const refusesTemplates = (content: string) => {
            if (content.includes('template')) throw new Error('unreadable');
            return content;
        };

        expect(mineComponentBaselines(repo, refusesTemplates)).not.toContain('button template — é');
        commit({ [template]: 'export const OTHER = 1;' }, 'a template shape the miner does not know');
        mineLibBaselines(repo, asIs);

        expect(warn.mock.calls.flat()).toEqual([
            `No baseline for a version of ${ui}/button/button.component.html: unreadable`,
            `No baseline for a version of ${template}: no template literal found in it`,
        ]);
        warn.mockRestore();
    });
});

describe('updateBaselines', () => {
    const header = '// GENERATED\nexport const B: Readonly<Record<string, readonly string[]>> =';
    const valueIn = (file: string) =>
        JSON.parse(readFileSync(file, 'utf-8').slice(header.length, -' as const;\n'.length));

    it('keeps every committed hash, including ones history no longer yields', () => {
        const file = path.join(repo, 'keyed.ts');
        updateBaselines(file, header, { gone: ['aaa'], kept: ['ccc'] });

        const result = updateBaselines(file, header, { kept: ['bbb', 'ccc'] });

        expect(valueIn(file)).toEqual({ gone: ['aaa'], kept: ['bbb', 'ccc'] });
        expect(result).toEqual({ total: 3, added: 1 });

        const list = path.join(repo, 'list.ts');
        updateBaselines(list, header, ['bbb']);
        updateBaselines(list, header, ['aaa']);
        expect(valueIn(list)).toEqual(['aaa', 'bbb']);
    });

    it('refuses to overwrite a file it cannot read back', () => {
        const file = path.join(repo, 'hand-edited.ts');
        writeFileSync(file, 'export const B = buildBaselines();\n');

        expect(() => updateBaselines(file, header, ['aaa'])).toThrow('not overwriting');
        expect(readFileSync(file, 'utf-8')).toBe('export const B = buildBaselines();\n');
    });
});

/**
 * The compodoc → `api-docs.json` reduction. Everything downstream (llms.txt,
 * the demo app's API tables) reads this extract, so a mistake here silently
 * corrupts every generated surface at once.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    extractApiDocs,
    publicApiMethods,
    inferType,
    normalizeDescription,
    serializeApiDocs,
    type ApiDocs,
    type RawClass,
    type RawDocumentation,
} from './gen-api-docs-lib.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const committed = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'packages/components/api-docs.json'), 'utf-8'),
) as ApiDocs;

function raw(over: Partial<RawClass> & { name: string; file: string }): RawClass {
    return { ...over };
}

describe('normalizeDescription', () => {
    it('collapses compodoc\'s multi-line JSDoc into one line', () => {
        expect(normalizeDescription('\nFirst line.\n  Second line.\n')).toBe('First line. Second line.');
    });

    it('returns an empty string for a missing description', () => {
        expect(normalizeDescription(undefined)).toBe('');
    });
});

describe('inferType', () => {
    it('keeps a declared type verbatim', () => {
        expect(inferType({ name: 'x', type: "'a' | 'b'" })).toBe("'a' | 'b'");
    });

    it('recovers the type of a signal input from its initializer', () => {
        expect(inferType({ name: 'class', defaultValue: "''" })).toBe('string');
        expect(inferType({ name: 'disabled', defaultValue: 'false' })).toBe('boolean');
        expect(inferType({ name: 'size', defaultValue: '12' })).toBe('number');
        expect(inferType({ name: 'size', defaultValue: '-1.5' })).toBe('number');
        expect(inferType({ name: 'items', defaultValue: '[]' })).toBe('unknown[]');
    });

    it('falls back to unknown when there is nothing to infer from', () => {
        expect(inferType({ name: 'x' })).toBe('unknown');
        expect(inferType({ name: 'x', type: '', defaultValue: 'someFn()' })).toBe('unknown');
    });
});

/** No source on disk for these fixtures, so no method opts in. */
const noSource = (): string => '';

describe('extractApiDocs', () => {
    const docs: RawDocumentation = {
        components: [
            raw({
                name: 'BoxComponent',
                file: 'packages/components/ui/box/box.component.ts',
                selector: 'ui-box',
                rawdescription: '\nA box.\n',
                templateData: '<div><ng-content /></div>',
                inputsClass: [
                    { name: 'b', type: 'string', required: true, rawdescription: 'Second.' },
                    { name: 'a', type: 'number', defaultValue: '3', rawdescription: 'First.' },
                ],
                outputsClass: [{ name: 'closed', type: 'void' }],
            }),
            raw({ name: 'DemoComponent', file: 'demo/src/app/demo.component.ts' }),
            raw({ name: 'ReviewApp', file: 'packages/components/ui/box/box.review-fixtures.ts' }),
        ],
        directives: [
            raw({
                name: 'FlashDirective',
                file: 'packages/components/ui/flash.directive.ts',
                selector: '[uiFlash]',
            }),
        ],
    };

    const extract = extractApiDocs(docs, noSource);

    it('keeps only library sources, dropping demo and app classes and test hosts', () => {
        expect(extract.classes.map(c => c.name)).toEqual(['BoxComponent', 'FlashDirective']);
    });

    it('tags each class with its kind', () => {
        expect(extract.classes.map(c => c.kind)).toEqual(['component', 'directive']);
    });

    it('sorts inputs and outputs by name so the output is stable', () => {
        expect(extract.classes[0].inputs.map(i => i.name)).toEqual(['a', 'b']);
    });

    it('carries required, default and description through', () => {
        const [a, b] = extract.classes[0].inputs;
        expect(a).toEqual({ name: 'a', type: 'number', description: 'First.', default: '3' });
        expect(b).toEqual({ name: 'b', type: 'string', description: 'Second.', required: true });
    });

    it('names an aliased input as a template binds it, with the options off its default', () => {
        const extract = extractApiDocs({
            components: [raw({
                name: 'BoxComponent', file: 'packages/components/ui/box/box.component.ts',
                inputsClass: [
                    { name: 'valueInput', type: 'string', defaultValue: "undefined, { alias: 'value' }" },
                    { name: 'lowerBound', type: 'number', defaultValue: "0, { alias: 'min' }" },
                    { name: 'outlet', type: 'string', defaultValue: "{ alias: 'uiBox' }", required: true },
                ],
            })],
        }, noSource);

        expect(extract.classes[0].inputs).toEqual([
            { name: 'min', type: 'number', description: '', default: '0' },
            { name: 'uiBox', type: 'string', description: '', required: true },
            { name: 'value', type: 'string', description: '' },
        ]);
    });

    it('names the output of a model as a template binds it, leaving a declared output alone', () => {
        const extract = extractApiDocs({
            components: [raw({
                name: 'BoxComponent', file: 'packages/components/ui/box/box.component.ts',
                inputsClass: [
                    { name: 'open', type: 'boolean', defaultValue: 'false' },
                    { name: 'queryText', type: 'string', defaultValue: "'', { alias: 'query' }" },
                ],
                outputsClass: [
                    { name: 'open', type: 'boolean' },
                    { name: 'queryText', type: 'string', defaultValue: "'', { alias: 'query' }" },
                    { name: 'closed', type: 'void' },
                ],
            })],
        }, noSource);

        expect(extract.classes[0].outputs.map(output => output.name)).toEqual(['closed', 'openChange', 'queryChange']);
    });

    it('omits an absent or literally-undefined default', () => {
        const [{ classes }] = [extractApiDocs({
            components: [raw({
                name: 'C', file: 'packages/components/ui/c/c.component.ts',
                inputsClass: [{ name: 'x', type: 'string', defaultValue: 'undefined' }],
            })],
        }, noSource)];
        expect(classes[0].inputs[0]).not.toHaveProperty('default');
    });

    it('records a deprecation message', () => {
        const { classes } = extractApiDocs({
            components: [raw({
                name: 'C', file: 'packages/components/ui/c/c.component.ts',
                inputsClass: [
                    { name: 'x', type: 'string', deprecated: true, deprecationMessage: 'Use y.' },
                    { name: 'y', type: 'string', deprecated: true },
                ],
            })],
        }, noSource);
        expect(classes[0].inputs[0].deprecated).toBe('Use y.');
        expect(classes[0].inputs[1].deprecated).toBe('deprecated');
    });

    it('detects content projection from the resolved template', () => {
        expect(extract.classes[0].projectsContent).toBe(true);
        expect(extract.classes[1].projectsContent).toBe(false);
    });

    it('breaks a same-file tie on class name', () => {
        const file = 'packages/components/ui/pair/pair.component.ts';
        const { classes } = extractApiDocs({
            components: [raw({ name: 'ZComponent', file }), raw({ name: 'AComponent', file })],
        }, noSource);
        expect(classes.map(c => c.name)).toEqual(['AComponent', 'ZComponent']);
    });

    it('is deterministic', () => {
        expect(serializeApiDocs(extractApiDocs(docs, noSource))).toBe(serializeApiDocs(extract));
    });

    it('tolerates a documentation.json with neither key', () => {
        expect(extractApiDocs({}, noSource).classes).toEqual([]);
    });
});

describe('the committed extract', () => {
    it('is at the schema version the readers expect', () => {
        expect(committed.version).toBe(2);
    });

    it('covers the whole library, not a slice of it', () => {
        expect(committed.classes.length).toBeGreaterThan(300);
    });

    it('only contains library sources', () => {
        for (const cls of committed.classes) {
            expect(cls.file.startsWith('packages/components/ui/'), cls.file).toBe(true);
        }
    });

    it('has no leftover `unknown` types on inputs that declare a default', () => {
        const button = committed.classes.find(c => c.name === 'ButtonComponent');
        const classInput = button?.inputs.find(i => i.name === 'class');
        expect(classInput?.type).toBe('string');
    });

    it('is sorted by file then class name', () => {
        const keys = committed.classes.map(c => `${c.file}::${c.name}`);
        expect(keys).toEqual([...keys].sort((a, b) => a.localeCompare(b)));
    });
});

describe('@publicApi methods', () => {
    const SOURCE = `
        /** Not published. */
        undocumented(): void {}

        /**
         * Erase everything.
         *
         * @publicApi Reachable from a custom toolbar.
         */
        clear(): void {}

        /**
         * Another format.
         *
         * @publicApi
         */
        async toDataURL(type?: string): Promise<string> {}

        /** @publicApi */
        readonly notAMethod = input('');
    `;

    it('picks up only the methods that opted in', () => {
        expect([...publicApiMethods(SOURCE)].sort((a, b) => a.localeCompare(b)))
            .toEqual(['clear', 'toDataURL']);
    });

    it('ignores a property carrying the tag, since only methods are callable', () => {
        expect(publicApiMethods(SOURCE).has('notAMethod')).toBe(false);
    });

    it('finds nothing in a file that marks nothing', () => {
        expect(publicApiMethods('/** Plain. */ clear(): void {}').size).toBe(0);
    });

    it('survives an unterminated comment block', () => {
        expect(publicApiMethods('/** @publicApi never closed').size).toBe(0);
    });

    /*
     * The marker is read from source because compodoc discards tags it does
     * not know: `jsdoctags` carries only `@param`, and the tag line is stripped
     * from the description too. A method compodoc reports but the source never
     * marked must therefore stay out.
     */
    it('publishes a compodoc method only when the source marked it', () => {
        const file = 'packages/components/ui/pad/pad.component.ts';
        const { classes } = extractApiDocs({
            components: [raw({
                name: 'PadComponent',
                file,
                methodsClass: [
                    { name: 'clear', returnType: 'void', rawdescription: 'Erase everything.' },
                    { name: 'undocumented', returnType: 'void' },
                ],
            })],
        }, () => SOURCE);

        expect(classes[0].methods.map(m => m.name)).toEqual(['clear']);
        expect(classes[0].methods[0].description).toBe('Erase everything.');
    });

    it('renders a signature with its parameters and return type', () => {
        const { classes } = extractApiDocs({
            components: [raw({
                name: 'PadComponent',
                file: 'packages/components/ui/pad/pad.component.ts',
                methodsClass: [{
                    name: 'toDataURL',
                    returnType: 'string | null',
                    args: [{ name: 'type', type: 'string', defaultValue: "'image/png'" }],
                }],
            })],
        }, () => SOURCE);

        const [method] = classes[0].methods;
        expect(method.signature).toBe('toDataURL(type?: string)');
        expect(method.returns).toBe('string | null');
        expect(method.params[0]).toEqual({ name: 'type', type: 'string', optional: true, default: "'image/png'" });
    });

    it('gives a class that publishes nothing an empty list, not a missing key', () => {
        const { classes } = extractApiDocs({
            components: [raw({ name: 'C', file: 'packages/components/ui/c/c.component.ts' })],
        }, noSource);
        expect(classes[0].methods).toEqual([]);
    });
});

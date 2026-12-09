import { describe, it, expect } from 'vitest';
import { hasBlock, readPageVar, readVarLayers, setVarsInBlock, syntaxOf } from './css-block.js';

describe('which rule is the token rule', () => {
    it.each([
        ['a compound selector is not the page-wide rule',
            '.sidebar.dark {\n    --primary: red;\n}\n.dark {\n    --primary: blue;\n}\n', '.dark', '--primary',
            '.sidebar.dark {\n    --primary: red;\n}\n.dark {\n    --primary: green;\n}\n'],
        ['a rule inside @media is not the page-wide rule',
            '@media print {\n    :root {\n        --radius: 4px;\n    }\n}\n:root {\n    --radius: 1rem;\n}\n', ':root', '--radius',
            '@media print {\n    :root {\n        --radius: 4px;\n    }\n}\n:root {\n    --radius: green;\n}\n'],
        ['a rule inside @layer is not the page-wide rule',
            '@layer base {\n    :root {\n        --radius: 4px;\n    }\n}\n:root {\n    --radius: 1rem;\n}\n', ':root', '--radius',
            '@layer base {\n    :root {\n        --radius: 4px;\n    }\n}\n:root {\n    --radius: green;\n}\n'],
    ])('%s', (...[, before, selector, name, after]) => {
        expect(setVarsInBlock(before, selector, { [name]: 'green' }, 'css')).toBe(after);
    });

    it('has no page-wide rule when the selector only appears nested or compound', () => {
        const css = '@media print { :root { --a: 1; } }\n.card.dark { --a: 2; }\n';
        expect(hasBlock(css, ':root', 'css')).toBe(false);
        expect(hasBlock(css, '.dark', 'css')).toBe(false);
    });
});

describe('a file whose tokens all sit in @layer', () => {
    const layered = '@layer base {\n    :root {\n        --radius: 1rem;\n    }\n    .dark {\n        --primary: black;\n    }\n}\n';

    it('is read and edited, since there is no other rule', () => {
        expect(hasBlock(layered, ':root', 'css')).toBe(true);
        expect(readPageVar(layered, ':root', '--radius', 'css')).toBe('1rem');
        expect(setVarsInBlock(layered, '.dark', { '--primary': 'white', '--ring': 'gray' }, 'css'))
            .toBe('@layer base {\n    :root {\n        --radius: 1rem;\n    }\n    .dark {\n        --primary: white;\n        --ring: gray;\n    }\n}\n');
    });

    it('still gives a variable the top-level rules do not set, and loses to them where they do', () => {
        const both = `${layered}:root {\n    --density: 1;\n    --radius: 2px;\n}\n`;
        expect(readVarLayers(both, ':root', '--radius', 'css')).toEqual({ unlayered: '2px', layered: '1rem' });
        expect(readPageVar(both, ':root', '--radius', 'css')).toBe('2px');
        expect(readPageVar(`${layered}:root {\n    --density: 1;\n}\n`, ':root', '--radius', 'css')).toBe('1rem');
    });

    it('is written through the top-level rule once the file has one, as that is what wins', () => {
        const both = `${layered}:root {\n    --density: 1;\n}\n`;
        expect(setVarsInBlock(both, ':root', { '--radius': '0' }, 'css'))
            .toBe(`${layered}:root {\n    --density: 1;\n    --radius: 0;\n}\n`);
    });

    it('does not reach a rule inside @media inside the layer', () => {
        expect(hasBlock('@layer base {\n    @media print {\n        :root { --a: 1; }\n    }\n}\n', ':root', 'css')).toBe(false);
    });
});

describe('a selector with more than one rule', () => {
    const css = ':root {\n    --radius: 1rem;\n}\n:root {\n    --radius: 4px;\n    --motion: 1;\n}\n';

    it('edits the declaration that wins', () => {
        expect(setVarsInBlock(css, ':root', { '--radius': '0' }, 'css'))
            .toBe(':root {\n    --radius: 1rem;\n}\n:root {\n    --radius: 0;\n    --motion: 1;\n}\n');
    });

    it('adds a new variable to the last rule, where nothing after it can override', () => {
        expect(setVarsInBlock(css, ':root', { '--density': '2' }, 'css'))
            .toBe(':root {\n    --radius: 1rem;\n}\n:root {\n    --radius: 4px;\n    --motion: 1;\n    --density: 2;\n}\n');
    });

    it('reads the value that wins', () => {
        expect(readPageVar(css, ':root', '--radius', 'css')).toBe('4px');
    });
});

describe('a // after code', () => {
    it('is a comment in SCSS', () => {
        const css = ':root {\n    --radius: 1rem; // closes }\n}\n';
        expect(setVarsInBlock(css, ':root', { '--motion': '0' }, 'scss'))
            .toBe(':root {\n    --radius: 1rem; // closes }\n    --motion: 0;\n}\n');
    });

    it('is part of the value in plain CSS', () => {
        expect(setVarsInBlock(':root { --sep: //; --radius: 1rem; }\n', ':root', { '--radius': '0' }, 'css'))
            .toBe(':root { --sep: //; --radius: 0; }\n');
    });

    it('is decided by the file extension', () => {
        expect(['a.scss', 'a.sass', 'a.less', 'a.css'].map(syntaxOf)).toEqual(['scss', 'scss', 'scss', 'css']);
    });
});

describe('adding a variable to a rule', () => {
    it.each([
        ['a CRLF file, keeping its line endings',
            ':root {\r\n    --a: 1;\r\n}\r\n', ':root {\r\n    --a: 1;\r\n    --b: 2;\r\n}\r\n'],
        ['a rule indented with tabs',
            ':root {\n\t--a: 1;\n}\n', ':root {\n\t--a: 1;\n\t--b: 2;\n}\n'],
        ['a rule whose first line is a comment at column 0',
            ':root {\n/* tokens */\n    --a: 1;\n}\n', ':root {\n/* tokens */\n    --a: 1;\n    --b: 2;\n}\n'],
        ['a rule whose last lines are a nested rule and a long value',
            ':root {\n  --a: 1;\n  @media print {\n        --p: 4px;\n  }\n  --font:\n        a,\n        b;\n}\n',
            ':root {\n  --a: 1;\n  @media print {\n        --p: 4px;\n  }\n  --font:\n        a,\n        b;\n  --b: 2;\n}\n'],
        ['a rule that ends with a nested rule',
            ':root {\n  --a: 1;\n  @media print {\n        --p: 4px;\n  }\n}\n',
            ':root {\n  --a: 1;\n  @media print {\n        --p: 4px;\n  }\n  --b: 2;\n}\n'],
        ['a SCSS rule that ends with a nested rule whose selector has a colon',
            ':root {\n  --a: 1;\n    a:hover {\n      color: red;\n    }\n}\n',
            ':root {\n  --a: 1;\n    a:hover {\n      color: red;\n    }\n  --b: 2;\n}\n'],
        ['an empty rule',
            ':root {\n}\n', ':root {\n    --b: 2;\n}\n'],
        ['a rule whose closing brace is indented',
            ':root {\n    --a: 1;\n  }\n', ':root {\n    --a: 1;\n    --b: 2;\n  }\n'],
    ])('into %s', (...[, before, after]) => {
        expect(setVarsInBlock(before, ':root', { '--b': '2' }, 'css')).toBe(after);
    });
});

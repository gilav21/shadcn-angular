import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { readRootVar, readBlockVar, readEffectiveVar, resolveTokenCssPath, setRootVar, setTokenVars } from './styles-vars.js';

const CSS = `
@import "tailwindcss";

:root {
    --radius: 0.625rem;
    --density: 1;         /* spacing/size multiplier */
    --motion: 1.5;
    /* --density-button:   0.75; */
    --density-card: 1.25;
    --primary: oklch(0.205 0 0);
    --primary-foreground: oklch(0.985 0 0);
}

.dark {
    --primary: oklch(0.985 0 0);
}
`;

describe('readRootVar', () => {
    it('reads an uncommented var from :root', () => {
        expect(readRootVar(CSS, '--radius')).toBe('0.625rem');
        expect(readRootVar(CSS, '--motion')).toBe('1.5');
    });

    it('ignores commented-out vars', () => {
        expect(readRootVar(CSS, '--density-button')).toBeNull();
    });

    it('reads an uncommented override next to commented ones', () => {
        expect(readRootVar(CSS, '--density-card')).toBe('1.25');
    });

    it('does not match a longer var name sharing the same prefix', () => {
        expect(readRootVar(CSS, '--density')).toBe('1');
        expect(readRootVar(CSS, '--primary')).toBe('oklch(0.205 0 0)');
    });

    it('does not match a var name that is a suffix of another', () => {
        expect(readRootVar(':root { --primary-foreground: red; }', '--foreground')).toBeNull();
    });

    it('reads the later of two declarations, which is the one in effect', () => {
        expect(readRootVar(':root { --radius: 1rem; --radius: 2rem; }', '--radius')).toBe('2rem');
    });

    it('returns null for a missing var', () => {
        expect(readRootVar(CSS, '--nonexistent')).toBeNull();
    });

    it('returns null when there is no :root block', () => {
        expect(readRootVar('.dark { --primary: red; }', '--primary')).toBeNull();
    });

    it('ignores a trailing comment after the value', () => {
        expect(readRootVar(CSS, '--density')).toBe('1');
    });
});

describe('readEffectiveVar', () => {
    it('finds your value after a selector with an escaped quote in it', () => {
        const own = ".it\\'s { content: 'a'; }\n:root { --radius: 2px; }\n";
        expect(readEffectiveVar(own, ':root { --radius: 1rem; }', '--radius')).toBe('2px');
    });
});

describe('readBlockVar', () => {
    it('reads a var from a named block', () => {
        expect(readBlockVar(CSS, '.dark', '--primary')).toBe('oklch(0.985 0 0)');
    });

    it('returns null when the block is missing', () => {
        expect(readBlockVar(CSS, '.light', '--primary')).toBeNull();
    });

    it('returns null when the var is missing from the block', () => {
        expect(readBlockVar(CSS, '.dark', '--radius')).toBeNull();
    });
});

describe('resolveTokenCssPath', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'styles-vars-'));
    });

    afterEach(async () => {
        await fs.remove(dir);
    });

    it('returns the configured file when its :root holds the palette', async () => {
        const configured = path.join(dir, 'styles.scss');
        await fs.writeFile(configured, ':root { --background: white; --primary: black; }');
        await fs.writeFile(path.join(dir, 'tailwind.css'), ':root { --density: 2; }');
        expect(await resolveTokenCssPath(configured)).toBe(configured);
    });

    it('falls back to the sibling tailwind.css when the configured file has no :root block', async () => {
        const configured = path.join(dir, 'styles.scss');
        const sibling = path.join(dir, 'tailwind.css');
        await fs.writeFile(configured, '@import "./tailwind.css";\n');
        await fs.writeFile(sibling, ':root { --density: 1; }');
        expect(await resolveTokenCssPath(configured)).toBe(sibling);
    });

    it('falls back to the sibling tailwind.css when the configured file does not exist', async () => {
        const configured = path.join(dir, 'styles.scss');
        const sibling = path.join(dir, 'tailwind.css');
        await fs.writeFile(sibling, ':root { --density: 1; }');
        expect(await resolveTokenCssPath(configured)).toBe(sibling);
    });

    it('passes over a :root that holds only your own variables', async () => {
        const configured = path.join(dir, 'styles.scss');
        const sibling = path.join(dir, 'tailwind.css');
        await fs.writeFile(configured, '@import "./tailwind.css";\n:root { --header-height: 64px; --background: white; }\n');
        await fs.writeFile(sibling, ':root { --density: 1; }');
        expect(await resolveTokenCssPath(configured)).toBe(sibling);
    });

    it('keeps the configured file when the sibling has no :root block', async () => {
        const configured = path.join(dir, 'styles.scss');
        await fs.writeFile(configured, ':root { --radius: 1rem; }');
        await fs.writeFile(path.join(dir, 'tailwind.css'), '@import "tailwindcss";\n');
        expect(await resolveTokenCssPath(configured)).toBe(configured);
    });

    it('returns the configured file when no sibling tailwind.css exists', async () => {
        const configured = path.join(dir, 'styles.scss');
        await fs.writeFile(configured, '@import "something";\n');
        expect(await resolveTokenCssPath(configured)).toBe(configured);
    });

    it('returns the configured path unchanged when the configured file IS tailwind.css without :root', async () => {
        const configured = path.join(dir, 'tailwind.css');
        await fs.writeFile(configured, '@import "tailwindcss";\n');
        expect(await resolveTokenCssPath(configured)).toBe(configured);
    });
});

describe('setting variables in a stylesheet', () => {
    let dir: string;
    let file: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'styles-vars-'));
        file = path.join(dir, 'tailwind.css');
    });

    afterEach(async () => {
        await fs.remove(dir);
    });

    it.each([
        ['a live value below a commented-out copy of it',
            ':root {\n    /* --radius: 0.5rem; */\n    --radius: 1rem;\n}\n', '--radius',
            ':root {\n    /* --radius: 0.5rem; */\n    --radius: 0;\n}\n'],
        ['a live value below a SCSS line comment',
            ':root {\n    // --radius: 0.5rem;\n    --radius: 1rem;\n}\n', '--radius',
            ':root {\n    // --radius: 0.5rem;\n    --radius: 0;\n}\n'],
        ['a block whose last declaration has no semicolon',
            ':root {\n    --radius: 1rem /* corners */\n}\n', '--motion',
            ':root {\n    --radius: 1rem; /* corners */\n    --motion: 0;\n}\n'],
        ['a block with braces inside a comment',
            ':root {\n    /* steps: {sm} */\n    --radius: 1rem;\n}\n', '--motion',
            ':root {\n    /* steps: {sm} */\n    --radius: 1rem;\n    --motion: 0;\n}\n'],
        ['a variable that is only there commented out',
            ':root {\n    /* --density-card:   1; */\n}\n', '--density-card',
            ':root {\n    --density-card:   0;\n}\n'],
        ['a value whose SCSS comment names the variable again',
            ':root {\n    --radius: 1rem; // was --radius: 0.5rem\n    --motion: 1;\n}\n', '--radius',
            ':root {\n    --radius: 0; // was --radius: 0.5rem\n    --motion: 1;\n}\n'],
        ['a last declaration with no semicolon before a SCSS comment',
            ':root {\n    --radius: 1rem // corners\n}\n', '--motion',
            ':root {\n    --radius: 1rem; // corners\n    --motion: 0;\n}\n'],
        ['a value after an unquoted url with a space before its slashes',
            ':root { --logo: url( //cdn.example.com/a.svg ); --radius: 1rem; }\n', '--radius',
            ':root { --logo: url( //cdn.example.com/a.svg ); --radius: 0; }\n'],
        ['a variable commented out twice over, by a line comment around a block one',
            ':root {\n    // /* --motion: 1; */\n}\n', '--motion',
            ':root {\n    // /* --motion: 1; */\n    --motion: 0;\n}\n'],
        ['a value made with SCSS interpolation',
            ':root {\n    --radius: #{$corner};\n}\n', '--radius',
            ':root {\n    --radius: 0;\n}\n'],
        ['a commented-out variable below a declaration with no semicolon',
            ':root {\n    --radius: 1rem\n    /* --density-card: 1; */\n}\n', '--density-card',
            ':root {\n    --radius: 1rem;\n    --density-card: 0;\n}\n'],
        ['a variable commented out only inside a nested rule',
            ':root {\n    @media print {\n        /* --motion: 1; */\n    }\n}\n', '--motion',
            ':root {\n    @media print {\n        /* --motion: 1; */\n    }\n    --motion: 0;\n}\n'],
        ['every declaration of a variable declared twice',
            ':root {\n    --radius: 1rem;\n    --radius: 2rem;\n}\n', '--radius',
            ':root {\n    --radius: 0;\n    --radius: 0;\n}\n'],
        ['a block with a nested rule of its own',
            ':root {\n    --radius: 1rem;\n    @media print {\n        --radius: 4px;\n    }\n}\n', '--radius',
            ':root {\n    --radius: 0;\n    @media print {\n        --radius: 4px;\n    }\n}\n'],
    ])('edits %s', async (...[, before, name, after]) => {
        await fs.writeFile(file, before);
        await setRootVar(file, name, '0');
        expect(await fs.readFile(file, 'utf-8')).toBe(after);
    });

    it('writes the token file and says when your own stylesheet still overrides the value', async () => {
        const configured = path.join(dir, 'styles.scss');
        const own = '@import "./tailwind.css";\n:root { --header-height: 64px; }\n:root { --radius: 4px; }\n:root.dark { --motion: 0; }\n';
        await fs.writeFile(configured, own);
        await fs.writeFile(file, ':root {\n    --radius: 1rem;\n}\n');

        const note = await setTokenVars(configured, { '--radius': '0', '--motion': '1' });

        expect(await fs.readFile(file, 'utf-8')).toBe(':root {\n    --radius: 0;\n    --motion: 1;\n}\n');
        expect(await fs.readFile(configured, 'utf-8')).toBe(own);
        expect(note).toContain('styles.scss also sets --radius, --motion');
    });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import chalk from 'chalk';
import { detectTheme, status, statusCore } from './status.js';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { themeColors } from '../templates/styles.js';
import { getConfig, getDefaultConfig } from '../utils/config.js';
import { collectDoctorReport, type DoctorReport } from './doctor.js';

chalk.level = 0;

vi.mock('../utils/config.js', async (importOriginal) => ({
    ...await importOriginal<typeof import('../utils/config.js')>(),
    getConfig: vi.fn(),
}));
vi.mock('./doctor.js', () => ({ collectDoctorReport: vi.fn() }));
vi.mock('../core/plan.js', async (importOriginal) => ({
    ...await importOriginal<typeof import('../core/plan.js')>(),
    installedComponents: vi.fn(async () => ['button', 'card']),
}));

describe('status component problems', () => {
    afterEach(() => vi.restoreAllMocks());

    it('names every kind of problem the doctor found, not only that the project is unhealthy', async () => {
        const report: DoctorReport = {
            missingFiles: [], modified: [], userEdited: [], updateAvailable: [], legacy: [],
            unchecked: ['card'], missingNpmDeps: [], libStale: ['touch.ts'], libMissing: ['color.ts'],
            libUserEdited: [], conflicted: ['badge'], ok: false,
            stale: [
                { file: 'old-card/old-card.component.ts', action: 'prune' },
                {
                    file: 'page-builder/page-renderer.component.ts', action: 'migrate',
                    move: {
                        fromFile: 'page-builder/page-renderer.component.ts', toComponent: 'page-renderer',
                        fromImport: 'page-builder/page-renderer.component', toImport: 'page-renderer',
                    },
                },
                { file: 'legacy/legacy.component.ts', action: 'keep-warn' },
            ],
        };
        vi.mocked(getConfig).mockResolvedValue(getDefaultConfig());
        vi.mocked(collectDoctorReport).mockResolvedValue(report);
        const logged: string[] = [];
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(' ')); });

        await status({ branch: 'master' });

        const out = logged.join('\n');
        expect(out).not.toContain('All installed components are healthy.');
        expect(out).toContain('Could not check (registry unreachable) (1): card');
        expect(out).toContain('Shared lib files missing (1): color.ts');
        expect(out).toContain('Shared lib files behind the registry (1): touch.ts');
        expect(out).toContain('Unresolved conflict markers (1): badge');
        expect(out).toContain('Stale files the registry no longer ships — run `doctor --fix` (1): old-card/old-card.component.ts');
        expect(out).toContain('Moved to another component — run `doctor --fix` (1): page-builder/page-renderer.component.ts → page-renderer');
        expect(out).not.toContain('legacy/legacy.component.ts');
    });
});


describe('status design tokens', () => {
    afterEach(() => vi.restoreAllMocks());

    it('reports the value your own stylesheet sets over the one in the token file', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'status-tokens-'));
        const config = getDefaultConfig();
        const own = path.join(dir, config.tailwind.css);
        await fs.outputFile(own, [
            '@import "./tailwind.css";',
            ':root { --header-height: 64px; --radius: 2px; }',
            ':root, :host { --radius: 4px; }',
            '.compact:root { --density: 0.5; }',
            '@layer base { :root { --density: 0.75; } }',
            '@media (prefers-reduced-motion: reduce) { :root { --motion: 0; } }',
        ].join('\n'));
        await fs.outputFile(path.join(path.dirname(own), 'tailwind.css'), ':root { --radius: 1rem; --density: 1; --motion: 1; }\n');
        vi.mocked(getConfig).mockResolvedValue(config);
        vi.mocked(collectDoctorReport).mockResolvedValue({
            missingFiles: [], modified: [], userEdited: [], updateAvailable: [], legacy: [], unchecked: [],
            missingNpmDeps: [], libStale: [], libMissing: [], libUserEdited: [], conflicted: [], stale: [], ok: true,
        });

        const { tokens } = await statusCore(dir, { branch: 'master' });
        await fs.remove(dir);

        expect(tokens.radius.value).toBe('4px');
        expect(tokens.density.value).toBe('1');
        expect(tokens.motion.value).toBe('1');
    });
});

describe('detectTheme', () => {
    it('returns "unknown" when --primary is not set', () => {
        expect(detectTheme(null, null, undefined)).toBe('unknown');
    });

    it('returns "custom" for an unrecognized --primary value', () => {
        expect(detectTheme('oklch(0.5 0.2 200)', null, undefined)).toBe('custom');
    });

    it('detects each preset with a distinctive --primary from that value alone', () => {
        // A preset that shared its --primary with another would be reported as the wrong theme.
        for (const theme of ['red', 'rose', 'blue', 'yellow', 'amber', 'slate', 'stone', 'gray'] as const) {
            expect(detectTheme(themeColors[theme].light['--primary'], null, undefined), theme).toBe(theme);
        }
    });

    describe('zinc/neutral ambiguity (identical --primary)', () => {
        const primary = themeColors.zinc.light['--primary'];

        it('prefers the configured theme when it is a candidate', () => {
            expect(detectTheme(primary, null, 'zinc')).toBe('zinc');
            expect(detectTheme(primary, null, 'neutral')).toBe('neutral');
        });

        it('ignores a configured theme that is not a candidate', () => {
            expect(detectTheme(primary, 'oklch(0.141 0.005 285.823)', 'rose')).toBe('zinc');
        });

        it('falls back to the base palette --foreground', () => {
            expect(detectTheme(primary, 'oklch(0.141 0.005 285.823)', undefined)).toBe('zinc');
            expect(detectTheme(primary, 'oklch(0.145 0 0)', undefined)).toBe('neutral');
        });

        it('falls back to the first candidate when nothing disambiguates', () => {
            expect(detectTheme(primary, null, undefined)).toBe('neutral');
        });
    });
});

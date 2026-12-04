import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.spec.ts', 'scripts/**/*.spec.ts'],
        // Same guard as the root vitest.config.cli.ts: a run from packages/cli
        // under a git hook must not hand the hook's GIT_DIR to fixture git calls.
        setupFiles: ['../../vitest.setup.cli.ts'],
    },
});

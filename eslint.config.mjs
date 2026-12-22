// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import angular from 'angular-eslint';
import sonarjs from 'eslint-plugin-sonarjs';

/**
 * Flat ESLint config for the shadcn-angular monorepo.
 *
 * Mirrors the previous `.eslintrc.json`: typescript-eslint + angular-eslint with
 * a strict "client" ruleset enforced on shipped components and lib utils, scoped
 * off for test/story/demo scaffolding and CLI/e2e/scripts tooling.
 */
export default tseslint.config(
  {
    // Generated / vendored / non-source.
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.angular/**',
      '**/storybook-static/**',
      'documentation/**',
      // Matches `.gitignore`'s `coverage-*/`, not just the two directories the
      // scripts write today: an lcov HTML report is a tree of `.ts.html` files
      // that the Angular template parser chokes on, so a stray `coverage-x/`
      // fails lint with hundreds of errors in files that aren't source.
      'coverage*/**',
      '.storybook/**',
      'e2e/fixture-app/**',
      // The Angular 21 fixture the compiled-package e2e legs install into —
      // a second pristine consumer app, not source (same reason as above).
      'e2e/fixture-app-21/**',
      // Generated verbatim copies of a registry closure, produced by
      // `stage:package` and compiled by ng-packagr. Linting them would report
      // every component's findings a second time, in files nobody edits.
      'packages/*-package/src/**',
      'packages/*-package/schematics/**',
      // The parallel e2e runner clones that same fixture per worker into
      // `e2e/.workers/w<N>/fixture-app/`, which `.gitignore` already covers
      // (`e2e/.workers/`). Listing only `e2e/fixture-app/**` above matched the
      // sequential layout alone, so a `npm run e2e` followed by `npm run lint`
      // failed with ~57 parserOptions.project errors in vendored component
      // copies that are not source — the same lesson as `coverage*/**` above.
      'e2e/.workers/**',
      // Transient consumer install used by the jest-fixpoint — gitignored
      // vendored copies of components, not source (tsconfig excludes it too).
      'e2e/jest-fixture/src/components/**',
      // Nested git worktrees (`.claude/worktrees/<branch>/`) are separate
      // checkouts of this repo — they are linted by their own runs, and their
      // files aren't in this checkout's tsconfig, so parserOptions.project
      // rejects every one of them.
      '**/.claude/worktrees/**',
      '**/*.config.js',
      '**/*.config.mjs',
    ],
  },

  // --- TypeScript (all source) ---
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.eslint.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Control characters have no business in a regex. A literal  backspace
      // reached four separate regexes in this repo -- an editing tool had
      // interpreted "" -- and in one case it silently made a regex
      // alternation never match, which cost a long debugging detour because the
      // running behaviour could not be explained by reading the file. Zero-width
      // characters in ordinary strings stay allowed -- the editor legitimately
      // uses them as caret anchors.
      'no-control-regex': 'error',
      // One standard, no underscore escape hatch. `after-used` flags an unused trailing parameter, which can
      // simply be removed; tsc's noUnusedParameters (on) covers a leading one, which `...[, used]` skips.
      '@typescript-eslint/no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'all', ignoreRestSiblings: true }],
      'max-lines-per-function': [
        'warn',
        { max: 50, skipComments: true, skipBlankLines: true },
      ],
      complexity: ['warn', 15],
      'max-depth': ['warn', 3],
      'max-params': ['warn', 7],
      'no-console': ['warn', { allow: ['error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      // Still flags `someObject || default` (should be `??`), but allows
      // intentional falsy fallbacks on primitives (e.g. `count || 50`,
      // `name || 'file'`) without per-line disables.
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignorePrimitives: { string: true, number: true, boolean: true } },
      ],
      '@typescript-eslint/explicit-function-return-type': [
        'warn',
        { allowExpressions: true, allowTypedFunctionExpressions: true },
      ],
    },
  },

  // --- SonarQube "Sonar way" wide base (via eslint-plugin-sonarjs) ---
  sonarjs.configs.recommended,
  {
    // No `files` key — applies to every linted file (incl. .mjs tooling).
    rules: {
      // Security Hotspots — manual-review items in SonarQube (not gate-failing
      // bugs) and predominantly false-positives in a UI component library +
      // build CLI, so they are not enforced in CI:
      //  - pseudo-random: Math.random() drives visual effects (colors,
      //    particles, confetti, animations) — never security/crypto.
      //  - slow-regex: regexes run over build-time tooling / bounded parser input.
      //  - os-command / no-os-command-from-path: the CLI + e2e runner invoke
      //    npm/git/node by name intentionally.
      //  - no-clear-text-protocols: only example URLs in test fixtures.
      //  - no-hardcoded-passwords: matches UI locale labels ("Password"), not secrets.
      'sonarjs/pseudo-random': 'off',
      'sonarjs/slow-regex': 'off',
      'sonarjs/os-command': 'off',
      'sonarjs/no-os-command-from-path': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      'sonarjs/no-hardcoded-passwords': 'off',
      // False positive: angular.processInlineTemplates extracts inline test-host
      // templates from *.spec.ts, breaking sonarjs's test-case detection — these
      // specs DO contain tests (3475 pass).
      'sonarjs/no-empty-test-file': 'off',
      // Defer to @typescript-eslint/no-unused-vars (already enforced).
      'sonarjs/no-unused-vars': 'off',
    },
  },

  // --- Angular template context guards: the one place a `_` name remains ---
  // `static ngTemplateContextGuard(_dir, _ctx: unknown): _ctx is Context` names its predicate target with a
  // parameter nothing else reads. A type predicate cannot point at a skipped (`...[, x]`) parameter, and both
  // TypeScript's noUnusedParameters and this rule still report a plainly named one, so the underscore is the only
  // spelling of an unused parameter that passes. These files (the only ones with a guard) are the single
  // exception to "no underscore names". No eslint-disable comment: those would ship into consumers' projects.
  {
    files: [
      'packages/components/ui/diff-viewer/sub/diff-viewer-avatar.directive.ts',
      'packages/components/ui/diff-viewer/sub/diff-viewer-thread.directive.ts',
      'packages/components/ui/field-mapper/sub/field-mapper-item.directive.ts',
      'packages/components/ui/field-mapper/sub/field-mapper-link-label.directive.ts',
      'packages/components/ui/form-renderer/form-renderer.directives.ts',
      'packages/components/ui/infinite-canvas/addons/node-editor/node-editor-node.directive.ts',
      'packages/components/ui/infinite-canvas/infinite-canvas-item.directive.ts',
      'packages/components/ui/sortable/sortable.component.ts',
      'packages/components/ui/scheduler/sub/scheduler-day-header.directive.ts',
      'packages/components/ui/scheduler/sub/scheduler-event.directive.ts',
      'packages/components/ui/scheduler/sub/scheduler-item.directive.ts',
      'packages/components/ui/sortable/sub/sortable-ghost.directive.ts',
      'packages/components/ui/sortable/sub/sortable-placeholder.directive.ts',
      'packages/components/ui/virtual-scroll/virtual-scroll.component.ts',
    ],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'after-used', caughtErrors: 'all', ignoreRestSiblings: true, argsIgnorePattern: '^_' },
      ],
    },
  },

  // --- ui-input's `min` / `max` ---
  // The public names have to be the native ones, and the properties behind them cannot be called `min` / `max`:
  // Signal Forms reserves those for numeric inputs, and a date or time field takes a string bound.
  {
    files: ['packages/components/ui/input/input.component.ts'],
    rules: { '@angular-eslint/no-input-rename': 'off' },
  },

  // The page builder reads a widget's inputs by reflection; its spec needs a widget with an aliased one.
  {
    files: ['packages/components/ui/page-builder/page-builder.component.spec.ts'],
    rules: { '@angular-eslint/no-input-rename': 'off' },
  },

  // --- Component library (shipped): enforce the "ui" selector prefix ---
  {
    files: ['packages/components/**/*.ts'],
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'ui', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'ui', style: 'kebab-case' },
      ],
    },
  },

  // --- Shipped-component conventions the CLAUDE.md checklist promises ---
  // `class` / `data-slot` are enforced by the completeness gate
  // (packages/cli/scripts/check-completeness.ts); these two are covered by
  // angular-eslint directly. Query decorators and public `readonly` are
  // deliberately not required (CLAUDE.md's own template uses `@ContentChild`).
  {
    files: ['packages/components/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.stories.ts', '**/*-demo.component.ts', '**/*-fixtures.ts'],
    rules: {
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
      '@angular-eslint/prefer-signals': [
        'error',
        {
          preferInputSignals: true,
          preferQuerySignals: false,
          preferReadonlySignalProperties: false,
        },
      ],
    },
  },

  // --- Accepted sonarjs findings on shipped source (file-scoped) ---
  // These suppressions used to live as inline `// eslint-disable sonarjs/*`
  // comments in the source, but that shipped the disables into consumers'
  // projects (where sonarjs isn't installed), surfacing as lint errors. They
  // are kept here, out of the shipped files, with the original rationale.
  {
    // typeof null === 'object' / Record index returns undefined / CVA writes
    // undefined on reset — the runtime-vs-type mismatch checks are intentional
    // defensive guards and DOM-identity sentinels.
    files: [
      'packages/components/ui/autocomplete/autocomplete.component.ts',
      'packages/components/ui/calendar/calendar.component.ts',
      'packages/components/ui/radio-group/radio-group.component.ts',
      'packages/components/ui/rich-text-editor/rich-text-editor.component.ts',
      'packages/components/ui/slider/slider.component.ts',
      'packages/components/ui/sortable/sortable.component.ts',
      'packages/components/lib/parsers/pdf-pixel-perfect.ts',
    ],
    rules: {
      'sonarjs/different-types-comparison': 'off',
    },
  },
  {
    // The syntax-highlighter keyword lists are intrinsically long regexes.
    files: ['packages/components/ui/code-block/code-block.component.ts'],
    rules: {
      'sonarjs/regex-complexity': 'off',
    },
  },
  {
    // bypassSecurityTrust* is only ever called on trusted internally-produced
    // content (blob: URLs, our own parser HTML, static SVG icon constants),
    // never on raw user input.
    files: [
      'packages/components/ui/file-viewer/file-viewer.component.ts',
      'packages/components/ui/icon/icon.component.ts',
      'packages/components/ui/rich-text-editor/addons/emoji/rich-text-emoji-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/colors/rich-text-colors-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/typography/rich-text-typography-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/links/rich-text-links-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/tables/rich-text-tables-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/images/rich-text-images-button.component.ts',
      'packages/components/ui/rich-text-editor/addons/images/rich-text-images-resizer.component.ts',
      'packages/components/ui/rich-text-editor/addons/file-import/rich-text-file-import-button.component.ts',
      'packages/components/ui/rich-text-editor/sub/rich-text-toolbar.component.ts',
      // Renders REVISION CONTENT, not a static icon — so unlike its neighbours
      // here the input really is user data. It is put through the editor's own
      // sanitizer first (the same allowlist as the live document); the bypass
      // only stops Angular's second pass from stripping the style attributes
      // that make the preview faithful. See docs/sonarqube-accepted-findings.md.
      'packages/components/ui/rich-text-editor/addons/history/rich-text-history-panel.component.ts',
      'demo/src/app/demos/data-display/pdf-readable-compare-demo.component.ts',
      // Demo-only. Unlike every other entry here this one frames USER input,
      // and is documented separately in docs/sonarqube-accepted-findings.md.
      'demo/src/app/demos/layout/node-editor-demo/nodes/browser-node.component.ts',
    ],
    rules: {
      'sonarjs/no-angular-bypass-sanitization': 'off',
    },
  },
  {
    // Safari fires the Enter/Escape that ends an IME composition *after*
    // `compositionend`, with `isComposing` already false; `keyCode === 229` is
    // the only signal left on that event, and no non-deprecated property carries it.
    files: ['packages/components/lib/ime.ts'],
    rules: {
      'sonarjs/deprecation': 'off',
    },
  },
  {
    // AcceptResult is intentionally `boolean | { ok; reason }`; the bare boolean
    // is the documented shorthand.
    files: ['packages/components/ui/sortable/sortable.component.ts'],
    rules: {
      'sonarjs/function-return-type': 'off',
    },
  },

  {
    // `Math.min(...arr)` passes one argument per element and V8 throws a
    // RangeError past ~100k of them. Chart data is caller-sized, so ranges go
    // through `extent()` in lib/chart.utils.ts.
    files: [
      'packages/components/ui/*chart*/**/*.ts',
      'packages/components/ui/{boxplot,candlestick,heatmap,calendar-heatmap,histogram,treemap}/**/*.ts',
      'packages/components/lib/chart*.ts',
    ],
    ignores: ['**/*.spec.ts', '**/*.stories.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name=/^(min|max)$/] > SpreadElement",
          message: 'Math.min/max(...array) throws RangeError on large arrays; use extent() from lib/chart.utils.',
        },
      ],
    },
  },

  // --- Test / story / demo scaffolding: relax non-shipped-code rules ---
  {
    files: [
      '**/*.spec.ts',
      '**/*.stories.ts',
      '**/*-demo.component.ts',
      '**/*-fixtures.ts',
    ],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'max-lines-per-function': 'off',
      '@angular-eslint/component-selector': 'off',
      '@angular-eslint/directive-selector': 'off',
    },
  },

  // --- CLI / e2e / scripts tooling: stdout is intended ---
  {
    files: ['packages/cli/**/*.ts', 'e2e/**/*.ts', 'scripts/**/*.ts'],
    rules: {
      'no-console': 'off',
    },
  },

  // --- Angular HTML templates ---
  {
    files: ['**/*.html'],
    extends: [
      ...angular.configs.templateRecommended,
      ...angular.configs.templateAccessibility,
    ],
    rules: {
      '@angular-eslint/template/use-track-by-function': 'error',
    },
  },

  // Shipped templates land inside consumers' forms, where an untyped <button> submits.
  {
    files: ['packages/components/ui/**/*.html'],
    ignores: ['**/*.spec.ts/**', '**/*.stories.ts/**'],
    rules: {
      '@angular-eslint/template/button-has-type': 'error',
    },
  },
);

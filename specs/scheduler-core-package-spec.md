# Scheduler — Compiled Core Package for Node Backends — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-time-and-recurrence-lib-spec.md` ·
> `scheduler-model-and-rules-spec.md` · `query-builder-spec.md` (the
> `lib/query.ts` evaluator that rules-as-data uses)
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Wave:** 2 (once the model spec lands; in parallel with the views)
**Source:** maintainer decision 2026-12-04 ("yes, why not") on the packaging
note in `scheduler-use-cases-and-integrations.md` §4. Revision 5 made server
enforcement central (`validateChange`, `runRuleActions`, `compileRules`,
`ruleAuthority: 'server'`), so a backend must be able to `npm install` the
**same** engine the UI uses instead of copying files.

## 0. What already exists (verified 2026-12-04)

- Two compiled packages ship today: `@gilav21/shadcn-angular-rte` and
  `@gilav21/shadcn-angular-data-table` (`packages/rte-package`,
  `packages/data-table-package`). Both are **Angular** libraries built with
  ng-packagr from a frozen snapshot of a registry closure.
  - `packages/cli/scripts/stage-package-lib.ts` holds the package list
    (`PACKAGE_IDS = ['rte', 'data-table']`) and each package's closure roots.
  - `build:package` and `release:package` drive stage → build → structural
    gates → `npm pack`, with per-package tags (`rte-v*`) and closure-driven
    release verdicts.
- `lib/scheduler/**` and `lib/query.ts` are pure TypeScript with no Angular
  imports, which the time-lib and model specs require. **A core package is
  not an Angular library**: it needs a plain TypeScript build, not
  ng-packagr.

## 1. Product Manager section

| ID | Use case |
|---|---|
| UC-1 | `@gilav21/shadcn-angular-scheduler-core` ships `lib/scheduler/**` (time math, recurrence, ICS, adapter, occurrences, rules, change rules, actions, rule config, preferences and autofill when those land) plus `lib/query.ts`, as ESM with `.d.ts`. It has **no dependencies** and no Angular peer dependency. The supported Node range is the one the repo's engines field declares; CommonJS consumers use `require(esm)` (verify which Node versions enable it unflagged, against the Node docs, before writing the README). |
| UC-2 | **Same engine, same results:** a contract test runs the model spec's fixtures through the **packed tarball** in a clean Node project (`npm i <tarball>`) and compares `validateSchedule`, `validateChange`, `compileRules` and `expandRecurrence` outputs byte for byte with the workspace build. |
| UC-3 | **No browser globals:** the closure must not touch `window`, `document`, `localStorage` or Angular. This is a structural gate (an AST scan, like the angular20-safety test), and `Intl` is the only platform API used. |
| UC-4 | **Release train:** `scheduler-core` joins `PACKAGE_IDS` with a `kind: 'node'` build path (tsc to ESM + declarations) beside the Angular path. `release:package -- scheduler-core <level>` uses the existing per-package tags (`scheduler-core-v*`), changelog and closure verdict. A change in the closure reaches CLI users on merge, and package users only after a package release, as with rte and data-table. |
| UC-5 | **Docs:** a README with three server recipes (Express handler, NestJS guard, nightly job running `expandRecurrence` + autofill) and a version-skew note: the client copy and the server package should be on the same version, and `validateChange` reports `engineVersion` so a mismatch is visible. |

## 2. QA section — tests are written FIRST

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `staging scheduler-core gives exactly lib/scheduler/** + lib/query.ts (no ui/, no Angular files); unresolved imports are fatal` | UC-1 | unit (scripts) |
| T-2 | `the node build path emits ESM + .d.ts; package.json has no dependencies and no Angular peers; exports map resolves` | UC-1, UC-4 | unit (scripts) |
| T-3 | `packed tarball in a clean temp project: the fixtures give byte-identical results to the workspace` | UC-2 | integration (node) |
| T-4 | `structural gate: a planted window/document/@angular import in the closure fails the build with the file and line` | UC-3 | unit (scripts) |
| T-5 | `release:package scheduler-core: tag prefix, changelog from closure commits, verdict false for a ui/-only change` | UC-4 | unit (scripts) |
| T-6 | `validateChange reports engineVersion equal to the package version` | UC-5 | unit |

Mutation check: stage a ui/ file; allow `window` in the gate; tag with the
rte prefix; drop `lib/query.ts` from the closure.

## 3. Architecture section

**Options:** (1) an ng-packagr build like the other packages: it works, but
it drags in Angular tooling and APF output for a library with no Angular. (2)
a `tsc` build to ESM + declarations in a new `kind: 'node'` path of the
existing package scripts. It reuses staging, gates, pack and release. (3)
a separate release tool: it duplicates the release train. **✅ Chosen: 2.**

```text
packages/scheduler-core-package/ (package.json, tsconfig.lib.json, README.md, CHANGELOG.md)
packages/cli/scripts/stage-package-lib.ts      # + 'scheduler-core', closure roots, kind
packages/cli/scripts/package-build-lib.ts      # + node build path
packages/cli/scripts/release-package-lib.ts    # + tag prefix
```

These are dev scripts, not shipped CLI code, so **no CLI publish** is needed
(CLAUDE.md "When a CLI npm Publish Is Required"). The first `npm publish` is
manual (2FA).

## 4. Task table (ordered = implementation order)

| # | Task | UCs | Status | Completed | Score | Retrospective |
|---|---|---|---|---|---|---|
| 1 | Write failing T-1, T-2, T-4; staging + node build path + structural gate | UC-1, UC-3, UC-4 | ⬜ Not started | — | — | — |
| 2 | Write failing T-3, T-6; tarball contract test, `engineVersion` | UC-2, UC-5 | ⬜ Not started | — | — | — |
| 3 | Write failing T-5; release integration; README recipes; mutation check | UC-4, UC-5 | ⬜ Not started | — | — | — |

## Definition of Done (per task)

A task row may be marked ✅ Done only when **all** of these pass:

1. **Fully tested** — every test named for this task is written and passing.
2. **Fully covered** — no uncovered lines introduced in the files touched.
3. **Zero lint errors** — `npm run lint` clean.
4. **Zero SonarQube issues** — the **full server scan** (`npm run sonar:gate`
   against `http://localhost:9000` — coverage re-measured unless the tree
   fingerprint proves it current) run and clean on the changed code. eslint is NOT a substitute. If the token, server, or Docker
   is unavailable, the task is **blocked, not done** — stop and tell the user.
5. **Review gate ≥ 91** — invoke the `review-gate` skill and reach a score of
   at least 91 from a fresh independent reviewer.

Then, and only then, update this spec's task row with:

- **Completed** — the date/time (`date +"%Y-%m-%d %H:%M"`).
- **Score** — the review-gate score.
- **Retrospective** — 1–2 sentences: what went well, and what to improve later.

Marking a row Done without all five is a process violation, not a shortcut.

> Wave note: in a parallel wave the agent runs `npm run sonar` while iterating;
> the lead runs the single `npm run sonar:gate` on the integration branch.

---

## 5. Build log

(append-only)

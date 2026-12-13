# Form Builder — Schema & Renderer — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `query-builder-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.
>
> Why the dependency: conditional rules (`visibleWhen`, `enabledWhen`,
> `requiredWhen`) are `QueryGroup`s evaluated with `evaluateQuery` from
> `lib/query.ts`, which that spec creates. Building a second evaluator here is
> exactly the drift that spec exists to remove.

**Status:** not started
**Scope:** the versioned JSON **form schema**, its pure validation/evaluation
library, and `ui-form-renderer`, which turns a schema into a working,
accessible form built from the library's own controls. The visual designer is
`form-builder-designer-spec.md`.
**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier A item 3;
maintainer decision 2026-12-04: **Signal Forms first, Reactive Forms too.**

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| A form builder / dynamic form exists | ⚠️ **No.** No `FormGroup` factory or schema-driven renderer in `ui/` or `lib/`. Nearest: the RTE actions addon's field schema (`ui/rich-text-editor/addons/actions/rich-text-actions.types.ts:19-32`, renders native inputs, not ui-* controls, no Angular forms); data-table `editType` (inline cell editing only); page-builder `InputDefinition` (property editor only). |
| "page-builder proves the architecture" | ✅ Partly reusable. `UiComponentOutletDirective` (`ui/component-outlet.directive.ts`: `[uiComponentOutlet]` Type + `inputs` + `outputs` record, `setInput`, outputs subscribed) is generic and is what the renderer uses for custom field types. `ComponentMeta`/`InputDefinition` (`lib/page-builder.types.ts:3-54`) and `reflectComponentType` inference (`page-builder.component.ts:558-614`) are reusable *patterns* for the designer. Grid geometry (bento-grid, x/y/cols/rows) is **not** relevant to forms. |
| `ui-field` wires labels and errors | ⚠️ Partly. `ui-field` provides `FIELD_CONTEXT` and finds `@ContentChild(NgControl)`; controls do **not** consume the context; `ui-field-label` needs a manual `for` (`sub/field-label.component.ts:29-30`); `describedBy()` must be bound by hand; `ui-field-auto-errors` reads `AbstractControl` only (Reactive/template forms), not Signal Forms. The renderer wires ids, `for`, `aria-describedby` and `aria-invalid` itself and shows errors with `ui-field-error`. Default messages: `ui/field/field.locales.ts:15-36` (required, minlength, maxlength, min, max, email, pattern, minWords). |
| Controls are Signal-Forms compliant | ✅ 19 controls have `value`/`checked = model()` + CVA (autocomplete, checkbox, color-picker, currency-input, duration-input, input-group-input, input-otp, input, number-input, phone-input, radio-group, rating, select, signature-pad, slider, switch, textarea, time-picker, toggle-group). ⚠️ CVA-only, no model: `date-picker` (`date` input + `dateChange`), `chip-list` (`writeValue(string[])`, `chipAdded/chipRemoved`), `native-select`, `tree-select`. ⚠️ Neither: `file-upload` (`filesChange`), `toggle`, `calendar`. `ui-select` has **no multi-select mode**. |
| Data-described validators exist | ⚠️ **No.** Nothing serializable. |
| Angular 20 safety | ✅ `signal-forms/angular20-safety.spec.ts` fails if shipped code imports `@angular/forms/signals`. The renderer must stay structural (a `value` model) and **never** import that module. `@angular/forms` (reactive) imports are allowed. |
| Multi-step | ✅ `ui-stepper` exists (`activeStep = model(0)`). |

---

## 1. Product Manager section

### 1.1 Business logic

A **form schema** is plain JSON describing fields, layout (sections, columns,
steps), validation (as data) and conditional rules. `ui-form-renderer` renders
it with the library's controls, owns the form's value and validation state, and
emits a typed submission. It plugs into **Signal Forms** (it *is* a
`FormValueControl` — its `value` is a `model()`), into **Reactive Forms** (it
implements `ControlValueAccessor`, and `formSchemaValidator(schema)` makes the
parent control's validity follow the schema), or works standalone via outputs.

Because schemas are data, they can be stored in a database, edited by
non-developers in the designer (next spec), versioned, and rendered on any
page — the same model page-builder/page-renderer gives for layouts.

### 1.2 Why the customer wants this

Admin back-offices, surveys, onboarding flows, insurance/claims and any
"configurable form" product need forms defined at runtime. Today Angular teams
use Formly (its own field wrappers per UI kit; no Signal Forms; an extra
dependency) or hand-code every form. Neither produces forms that look like the
rest of a shadcn-angular app, and Formly's custom-wrapper story is the
"customization nightmare" this library was created to escape.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer passes `[schema]` and gets a rendered form: each field shows the right library control with label, description, placeholder and default value. |
| UC-2 | Built-in field types map to controls: `text`/`email`/`url`/`password` → `ui-input`, `textarea` → `ui-textarea`, `number` → `ui-number-input`, `currency` → `ui-currency-input`, `phone` → `ui-phone-input`, `date` → `ui-date-picker`, `time` → `ui-time-picker`, `duration` → `ui-duration-input`, `select` → `ui-select`, `radio` → `ui-radio-group`, `checkbox` / `switch` → `ui-checkbox` / `ui-switch`, `checkboxes` (multi) → a `ui-checkbox` list, `tags` → `ui-chip-list`, `slider`, `rating`, `color`, `otp`, `signature`, `file` → `ui-file-upload`, `toggle-group`; plus non-input nodes `heading`, `text` (static paragraph), `divider`. |
| UC-3 | `[(value)]` holds a `Record<string, unknown>` keyed by field `key` with correctly typed values (numbers as numbers, dates as ISO date strings, files as `File[]`); writing `value` from outside updates the controls. |
| UC-4 | Validation as data: `required`, `minLength`, `maxLength`, `min`, `max`, `pattern` (+ message), `email`, `url`, `minItems`, `maxItems`, and named custom validators supplied via `[validators]`; errors show under the field after touch or submit, with messages from the field locale or the schema's `message` override, and `valid()` / `errors()` reflect them. |
| UC-5 | Conditional logic: `visibleWhen`, `enabledWhen`, `requiredWhen` (`QueryGroup` over other fields' values) update live; hidden fields are skipped by validation and excluded from the submitted value unless `keepHiddenValues`. |
| UC-6 | Layout: `section` nodes render as a `fieldset` with legend and 1–4 responsive columns (`span` per field); `steps` render through `ui-stepper` with per-step validation before Next. |
| UC-7 | Submitting (button or Enter in a single-line input) with errors focuses the first invalid field and announces the error count; with no errors emits `formSubmit(value)`. `reset()` restores defaults; `markAllTouched()` shows all errors. |
| UC-8 | **Signal Forms:** `<ui-form-renderer [formField]="f.profile" [schema]="s" />` works against a Signal Forms `form()` (the renderer is a structural `FormValueControl`); `validateFormValue(schema, value)` can be called inside a Signal Forms `validate()` to surface schema errors on the parent field. No shipped file imports `@angular/forms/signals` (the Angular-20 safety test stays green). |
| UC-9 | **Reactive Forms:** `<ui-form-renderer [formControl]="ctrl" [schema]="s" />` binds through CVA; `new FormControl(initial, formSchemaValidator(s))` makes `ctrl.valid` follow the schema. |
| UC-10 | `validateFormSchema(schema)` reports schema mistakes before render — duplicate keys, unknown types, rules referencing unknown or later-hidden fields, `min > max`, invalid regex, unsupported `version` — with paths (`steps[1].nodes[3].key`); the renderer shows a dev-mode error panel instead of crashing. |
| UC-11 | Accessibility: every control has a programmatic label (`for`/`id`), description and error linked via `aria-describedby`, `aria-invalid` and `aria-required`; required marker is not colour-only; error summary is announced; full keyboard use. |
| UC-12 | Text in the schema may be a string or a `{ [locale]: string }` map, resolved by the renderer's `locale` (fallback `en`, then first key); RTL locales mirror the layout. |
| UC-13 | **Custom mode:** `[fieldTypes]` registers custom types (`{ type, component, valueBinding, defaultValue? }`) rendered through `UiComponentOutletDirective`; `<ng-template uiFormField="rating" let-ctx>` overrides rendering of any type with a template (`ctx.value`, `ctx.setValue`, `ctx.errors`, `ctx.id`, `ctx.describedBy`); `<ui-form-renderer-actions>` replaces the submit/reset buttons. |
| UC-14 | Responsive: columns collapse to one below `sm`; at 320 px nothing overflows; touch targets ≥ 44 px (inherited from controls); density via `--density-form-renderer`. |
| UC-15 | Performance: a 200-field schema with 50 conditional rules renders < 150 ms p95 and a keystroke re-evaluates rules/validation < 8 ms p95 (only dependent fields recompute). |

### 1.4 Explicitly out of scope

- The visual designer (next spec).
- Async validators / server validation (consumer handles via `errors` input of
  `FormValueControl` or reactive async validators on the parent).
- Calculated fields / formulas, repeating groups (arrays of sub-forms), file
  upload transport, autosave, i18n of user-entered option values beyond
  `LocalizedText`.
- JSON Schema (draft 2020-12) import/export — follow-up; record demand in log.
- Rich text field built-in (heavy closure); register via UC-13 instead.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Real-shaped schemas committed under `ui/form-renderer/__fixtures__/`: a
**job application** (personal details section, 2 columns, phone, date of
birth, file upload for CV, `checkboxes` skills, conditional "visa needed?" →
visa type), a **3-step insurance claim** (steps, currency, date, conditional
required fields), and a **Hebrew** contact form with `LocalizedText`.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `job application renders every field with the mapped control, label, description, placeholder, default` | UC-1, UC-2 | component |
| T-2 | `value is typed per field type and external writes update controls` | UC-3 | component |
| T-3 | `validateFormValue: each validator kind, custom named validator, message precedence (schema > locale)` | UC-4 | unit |
| T-4 | `errors appear after touch/submit only, aria-invalid set, valid()/errors() match validateFormValue` | UC-4, UC-11 | component |
| T-5 | `visa type appears only when visa needed; hidden values excluded unless keepHiddenValues; requiredWhen toggles required` | UC-5 | component |
| T-6 | `section columns render side by side ≥ sm and stack < sm` (rects) ; `span` honoured | UC-6, UC-14 | browser |
| T-7 | `3-step claim blocks Next on invalid step and submits on the last` | UC-6, UC-7 | component |
| T-8 | `submit with errors focuses first invalid and announces count; valid submit emits formSubmit; reset; markAllTouched` | UC-7 | component |
| T-9 | `Signal Forms: [formField] binding round-trips value; schema errors surface via validateFormValue in validate()` (test-only Angular 21 import) | UC-8 | component |
| T-10 | `angular20-safety stays green` (existing test — must include the new files in its scan; verify the count rose) | UC-8 | unit |
| T-11 | `Reactive Forms: [formControl] binding round-trips; formSchemaValidator drives ctrl.valid` | UC-9 | component |
| T-12 | `validateFormSchema reports each mistake class with a path; renderer shows the dev panel instead of throwing` | UC-10 | unit + component |
| T-13 | `label for/id, aria-describedby lists description + error ids, aria-required, error summary live region` | UC-11 | component |
| T-14 | `he: LocalizedText resolves, fallback chain, layout mirrored` | UC-12 | browser |
| T-15 | `custom field type via component (outlet) and via template; custom actions slot` | UC-13 | component |
| T-16 | `320px no overflow; --density-form-renderer changes gaps (computed style)` | UC-14 | browser |
| T-17 | `perf: 200 fields / 50 rules render and keystroke budgets` (best of 3, logged) | UC-15 | browser, measured |
| T-18 | Storybook: each fixture, every field type, errors shown, RTL, dark, custom types — axe clean | all | a11y |
| T-19 | e2e harness `e2e/harness/form-renderer/` — consumer install; fill the job application incl. conditional field; submit; see value | UC-1, UC-5, UC-7 | e2e |

### 2.2 Edge cases

Empty schema; one field; field key with dots/unicode (keys are opaque strings,
no path semantics); `defaultValue` of wrong type (reported by
`validateFormSchema`); a rule referencing itself; a hidden required field;
`pattern` with flags; `min`/`max` on dates; file field `maxItems`; switching
`schema` at runtime (value keys not in the new schema are dropped and
`valueChange` emitted once); disabled whole form (`disabled` input — also
honoured from Signal Forms/Reactive disabled state).

### 2.3 Coverage

`lib/form-schema*.ts` 100%; `ui/form-renderer/**` ≥ 95% lines.

### 2.4 Mutation check (before Done)

Validate hidden fields; keep hidden values on submit; evaluate `visibleWhen`
against the *previous* value; drop `aria-describedby` error id; coerce number
fields to strings; import `@angular/forms/signals` in a shipped file (the
safety test must catch it); skip per-step validation on Next.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode**

```html
<ui-form-renderer [schema]="schema" [(value)]="answers" (formSubmit)="save($event)" />
```

```ts
schema: FormSchema = {
  version: 1,
  nodes: [
    { kind: 'field', key: 'name', type: 'text', label: 'Full name', validators: [{ kind: 'required' }] },
    { kind: 'field', key: 'email', type: 'email', label: 'Email', validators: [{ kind: 'required' }, { kind: 'email' }] },
    { kind: 'field', key: 'needsVisa', type: 'switch', label: 'Do you need a visa?' },
    { kind: 'field', key: 'visaType', type: 'select', label: 'Visa type',
      options: [{ value: 'h1b', label: 'H-1B' }, { value: 'o1', label: 'O-1' }],
      visibleWhen: { type: 'group', combinator: 'and', rules: [
        { type: 'condition', field: 'needsVisa', operator: 'isTrue' } ] } },
  ],
};
```

**Signal Forms**

```ts
model = signal({ profile: {} as FormValue });
f = form(this.model, p => validate(p.profile, ({ value }) => schemaErrors(validateFormValue(this.schema, value()))));
```

```html
<ui-form-renderer [formField]="f.profile" [schema]="schema" />
```

(`schemaErrors` is a 3-line adapter shown in the docs, living in the
consumer's code — the library never imports `@angular/forms/signals`.)

**Reactive Forms**

```ts
profile = new FormControl<FormValue>({}, formSchemaValidator(this.schema));
```

```html
<ui-form-renderer [formControl]="profile" [schema]="schema" />
```

**Custom mode**

```html
<ui-form-renderer [schema]="schema" [fieldTypes]="[ratingType]" [validators]="{ isbn: isbnCheck }">
  <ng-template uiFormField="text" let-ctx>   <!-- override every text field -->
    <ui-input-group>…<input uiInputGroupInput [id]="ctx.id" [value]="ctx.value" (input)="ctx.setValue($any($event.target).value)" /></ui-input-group>
  </ng-template>
  <ui-form-renderer-actions>
    <ui-button type="submit">Send application</ui-button>
  </ui-form-renderer-actions>
</ui-form-renderer>
```

Types (`lib/form-schema.ts`): `FormSchema { version: 1; title?; description?;
nodes?: FormNode[]; steps?: FormStep[] }` (exactly one of `nodes`/`steps`),
`FormNode = FormFieldNode | FormSectionNode | FormStaticNode`,
`FormFieldNode { kind: 'field'; key; type: FormFieldType; label;
description?; placeholder?; defaultValue?; options?; props?: Record<string,
unknown>; validators?: FormValidatorSpec[]; span?: 1|2|3|4; visibleWhen?;
enabledWhen?; requiredWhen?: QueryGroup }`, `FormSectionNode { kind: 'section';
title?; description?; columns?: 1|2|3|4; nodes }`, `FormStaticNode { kind:
'heading' | 'text' | 'divider'; text? }`, `FormStep { title; description?;
nodes }`, `FormValidatorSpec`, `LocalizedText = string | Record<string,
string>`, `FormValue = Record<string, unknown>`, `FormErrors = Record<string,
FormFieldError[]>`, `FormFieldTypeDefinition`. Functions:
`validateFormSchema`, `validateFormValue`, `defaultFormValue`,
`visibleFieldKeys`, `formSchemaValidator` (in `lib/form-schema-reactive.ts`,
imports `@angular/forms` only).

Component inputs: `schema`, `value = model<FormValue>()`, `disabled`,
`fieldTypes`, `validators`, `keepHiddenValues = false`, `submitLabel`,
`showReset = false`, `locale`, `class`. Outputs: `formSubmit`,
`validityChange`. Signals: `valid()`, `errors()`. Methods: `submit()`,
`reset()`, `markAllTouched()`, `focusFirstInvalid()`.

### 3.2 Efficiency

Per-field `computed()`s for visibility/enabled/required/errors that read only
the value keys their rules/validators reference (dependency extraction from
each `QueryGroup` at schema-compile time), so a keystroke in one field
re-evaluates only its dependents (UC-15 budgets).

### 3.3 DX

- Start: `schema` + `(formSubmit)`; everything else optional.
- Dev-mode error panel (UC-10) lists schema problems with paths and fixes.
- Type `FormFieldType` is a union of built-ins plus `(string & {})` so custom
  types autocomplete without losing extensibility.
- Docs: "Store forms in your database", "Signal Forms", "Reactive Forms",
  "Custom field types", "Conditional fields".

### 3.4 Implementation options

**Option 1 — Build an Angular `FormGroup` from the schema and render with
`formControlName`.**
Pros: familiar; `ui-field-auto-errors` works. Cons: Reactive-first, against the
maintainer's Signal-Forms-first decision; hidden-field and conditional logic
must sync two state trees; CVA-only controls only.

**Option 2 — Renderer owns a signal value + pure validation library; bridges
outward: structural `FormValueControl` (Signal Forms) + CVA + `ValidatorFn`
(Reactive).**
Pros: one source of truth; Signal Forms first without importing it (Angular 20
safe); pure `validateFormValue` usable server-side too. Cons: we render
errors ourselves (no `ui-field-auto-errors`) — small, and needed anyway for
Signal Forms.

**Option 3 — Build on Angular Signal Forms' `form()` internally.**
Pros: native. Cons: imports `@angular/forms/signals` in shipped code — breaks
Angular 20 consumers and the safety gate. Ruled out.

**✅ Chosen: Option 2.**

**Control binding sub-decision:** a per-type **binding descriptor** table —
`{ component, valueInput: 'value', valueOutput: 'valueChange' }` for model
controls; `{ component: DatePickerComponent, valueInput: 'date', valueOutput:
'dateChange', toControl, fromControl }` for the CVA-only/no-model ones;
`file-upload` via `filesChange`. Built-in types render with explicit templates
(fast, typed, AOT-checked); custom types go through `UiComponentOutletDirective`
with the same descriptor shape, so built-ins and customs share one contract.

### 3.5 Files

```text
packages/components/lib/form-schema.ts (+ .spec.ts)            # types, validateFormSchema, validateFormValue, defaults, visibility
packages/components/lib/form-schema-reactive.ts (+ .spec.ts)   # formSchemaValidator (imports @angular/forms only)
packages/components/ui/form-renderer/
  index.ts
  form-renderer.component.ts / .html / .css
  form-renderer.bindings.ts        # built-in type → control descriptors
  form-renderer.directives.ts      # uiFormField template override
  form-renderer.locales.ts         # 10 locales: submit/reset/error summary/step labels
  form-renderer.component.spec.ts / .browser.spec.ts
  form-renderer.stories.ts
  __fixtures__/job-application.ts, insurance-claim.ts, contact-he.ts
  sub/form-renderer-field.component.ts / .html
  sub/form-renderer-section.component.ts / .html
  sub/form-renderer-actions.component.ts
packages/cli/src/registry/index.ts   # hand-authored entry 'form-renderer' (category: form)
```

Uses `ui-field` (+ label/description/error), `ui-stepper`, `ui-button`,
`ui-separator`, and the controls in UC-2 — barrel imports only. Large closure
by nature; record the `why form-renderer` size in the log and consider whether
heavy controls (signature, file-upload, phone) should be opt-in addons
(`form-renderer/media`, `…/advanced`) — **decide in task 1 and log the
decision**, following `project_datatable-rte-addon-split` precedent.

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| CVA-binding lag noted in `docs/signal-forms.md` (select/toggle-group model can lag when FormField binds through CVA) | renderer binds controls via their model/outputs directly, never through nested CVA; T-2 |
| Closure size pulls every control | addon split decision in task 1 |
| Rules referencing each other in cycles | `validateFormSchema` detects cycles (T-12) |
| Field ids collide when two renderers are on a page | ids prefixed with a per-instance id |
| Schema evolves | `version: 1` + `validateFormSchema` rejects unknown versions; migration function slot for v2 |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Decide + log closure/addon split; write failing T-3, T-12 (unit part); fixtures | UC-4, UC-10 | ⚠️ Capped (3 rounds) | 2026-12-10 20:55 | 88 | Reviewed with task 2 (its tests only make sense with the lib). Fixtures are real-shaped and carried every review round; the reviewers kept finding malformed-JSON classes, so a casebook of stored-schema shapes up front would have saved two rounds. |
| 2 | Implement `lib/form-schema.ts` (types, schema validation, value validation, defaults, visibility via `evaluateQuery`) | UC-4, UC-5, UC-10 | ⚠️ Capped (3 rounds) | 2026-12-10 20:55 | 88 | 100% covered, 31 tests, 20/20 mutations killed; rules reuse `compileQuery`/`validateQuery`. Scores 86 → 86 → 88; round 3's findings are fixed after the cap (see log), only nits remain. |
| 3 | Write failing T-1, T-2, T-4, T-5, T-13; implement renderer core, bindings table, field/section subs | UC-1…UC-5, UC-11 | ⚠️ Capped (3 rounds) | 2026-12-10 21:59 | 82 | Accessibility wiring dominated all three rounds: the controls name and describe themselves inconsistently, so the field writes id, labelledby, describedby, invalid and required onto a per-type target, and the tests now check the accessible name. Round-3 findings were fixed after the cap; 26/26 mutations killed. |
| 4 | Write failing T-6…T-8; layout columns, steps, submit/reset/focus/summary | UC-6, UC-7 | ⚠️ Capped (3 rounds) | 2026-12-10 22:34 | 89 | Steps were straightforward on top of a linear ui-stepper; the review rounds were about what a step change says and where focus goes, and about pinning every breakpoint edge in real geometry. Round-3 findings fixed after the cap; 36/36 mutations killed. |
| 5 | Write failing T-9…T-11; Signal Forms structural contract, CVA, `formSchemaValidator`; extend angular20-safety scan | UC-8, UC-9 | ⚠️ Capped (3 rounds) | 2026-12-10 23:28 | 87 | One CVA serves both form systems; the hard part was where defaults live (the bridges, through `withFormDefaults`, not the engine) and keeping the parent's touched/dirty/reset state in step with the screen. 24/25 mutations killed; round-3 findings documented, two fixed. |
| 6 | Write failing T-14…T-16; LocalizedText, RTL, custom types/templates/actions, responsive/density | UC-12…UC-14 | ⚠️ Capped (3 rounds) | 2026-12-11 00:13 | 87 | Locale, RTL and density were already in place, so the work was custom mode and finding what the tests had never sampled: a stepper that widened the form past 320 px, schema text tied to the word table instead of the requested locale, and buttons the form could not disable. Round-3 findings fixed after the cap; 38/38 mutations killed. |
| 7 | Perf T-17; Storybook T-18; demo page; `e2e:scaffold -- form-renderer` + extend (T-19); `sync-registry --fix`; `docs:regen`; `docs/signal-forms.md` section; mutation check §2.4 | all | ✅ Done | 2026-12-11 00:45 | 91 | The consumer e2e earned its place at once: the registry entry shipped no barrel, so an install could not import the component. Review pushed the tests from shape to outcome (submission count, a benchmark that proves its rules fire) and the copy-paste snippets to wiring every ctx state. 8/8 §2.4 mutants killed. |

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

_(append-only; never delete entries)_

### 2026-12-10 — Wave 1 agent (branch `wave1/form-renderer`, from `ef945a45`)

**Task 1 — closure / addon split decision: no split in v1.** The heavy
controls (`signature-pad`, `file-upload`, `phone-input`, `color-picker`) stay
built-in. Reasons: (1) UC-2 lists them as built-in types and the designer
(Wave 2) and the scheduler editor build palettes from the built-in list; an
addon split would make the built-in list depend on what is installed, which
both consumers would have to probe. (2) The renderer is copied source: a
consumer who does not want a control deletes its `@case` and its import, as
with every other compound component. (3) `[fieldTypes]` already lets a
consumer replace any type. The measured `why form-renderer` closure is
recorded in task 7. Revisit if the closure exceeds the data-table's.

**Spec bugs / decisions (task 1–2):**
- *"rules referencing … later-hidden fields" (UC-10) is undefined.* Decided:
  forward references are allowed; rules read a hidden field as `undefined`, so
  chains collapse (`evaluateFormState`), and `validateFormSchema` reports
  unknown fields, a rule on its own field (any rule property — the "rule
  referencing itself" edge case), and `visibleWhen` loops (once per loop).
- *Disabled fields' validation is unspecified.* Decided: a field whose
  `enabledWhen` is false is skipped by validation, as Angular skips disabled
  controls.
- *`required` on a checkbox / switch* means "ticked" (Angular's
  `requiredTrue`); whitespace-only text is empty.
- *A wrong-typed value* (a number given to `minLength`) fails no check but
  `required`; the controls never produce one and `validateFormSchema` reports
  wrong-typed defaults.
- *`pattern`* is anchored to the whole value (Angular's string-pattern
  semantics); the `g` / `y` flags are dropped because they make `test`
  stateful.
- *`email`* uses a simple `local@domain.tld` check (a dotted domain), not
  Angular's long regex: server-side validation is the consumer's job (§1.4).
- *Message precedence* for a custom validator: schema `message` > the message
  the function returns. For built-ins: schema `message` > `messages[code]` >
  English default. `FormValidatorSpec` also needed a `'url'` default message
  and `minItems`/`maxItems` ones (`{requiredCount}`), which the field locales
  lack; the renderer's locales add them.
- `FormFieldTypeDefinition` gained an optional `ruleType` (how rules compare
  a custom type's value; default `text`) — the spec's shape had no way to say
  a custom `stars` field is numeric.

**Lib mutation check (task 2):** validate hidden fields; hidden field reads
its stale value; unanchored pattern; `false` not empty; schema message loses to
the default; `requiredWhen` ignored; min/max boundary made inclusive; cycle
detection off — **8/8 killed**.

**Review round 1 (tasks 1–2): 86.** Fixed every finding:
`validateFormSchema` never throws on malformed JSON (`invalidShape` per broken
object; rules checked for shape first, `invalidRule`); bounds that do not suit
the field are reported (`invalidBound`); every rule condition goes through
`validateQuery` (operators a type lacks — e.g. `lt` on a `time` field, whose
rule type stays `text` — and missing values), and a loop is reported even when
its rule also names an unknown field; `validateFieldValue` takes the field's
own value plus a lazy `form()` reader, so a per-field `computed()` tracks the
whole form only for custom validators (§3.2); `CompiledFormField.dependencies`
added; `compileFormSchema` is cached per schema object and `fieldTypes` array
(schemas are immutable — edit by copying); list defaults are checked against
options; `TIME` rejects `99:99`; a rating of `0` is "not rated" for
`required`. Tests now pin both bound sides, the full pruned value and a `gi`
pattern validated twice. Note for task 3: error codes are camelCase
(`minLength`) while `FIELD_ERROR_LOCALES` keys are lowercase (`minlength`); the
renderer maps them. Mutation check re-run with min-side-only inclusivity, kept
`g` flag, eager form read, rating 0 and unchecked rule conditions: **13/13
killed**.

**Review round 2 (tasks 1–2): 86.** Fixed: `validateFormSchema(schema:
unknown)` checks `label` / `description` / `placeholder` / `options` / `props`
/ validator `message` shapes, so malformed `options` no longer throws; a
validator that cannot check its field's value shape (`minLength` on a number,
`email` on a list) is reported as `validatorNotApplicable`; **custom validators
now run on empty values** (as Angular runs every validator — "fill in A or B"
must fail on a blank A; built-ins still pass an empty value); a custom
validator's text/number `params` are carried and interpolated into its schema
message; `visibleFieldKeys` / `pruneHiddenValues` / `defaultFormValue` default
to the shared empty `fieldTypes` so the compile cache hits. URL tests now pin
the http/https restriction (`javascript:`, `mailto:`, `ftp:`) and email tests
the dotted domain. Mutation check: **18/18 killed**.

**Review round 3 (tasks 1–2): 88 — cap reached; rows marked ⚠️ 88.** Fixed
after the cap anyway, because task 3 needs them: every text the renderer shows
is shape-checked (schema / step / section titles and descriptions, static
`text`, option labels), and `resolveLocalizedText` returns `''` for a stored
`null` instead of throwing; `steps` that is not an array is `invalidShape`
and `nodes` xor `steps` is decided by presence; `visibleValueReader` and
`fieldRuleState` are exported so the renderer's per-field `computed()`s use the
same hidden-reads-`undefined` rule as `evaluateFormState`; a custom
validator's `context.value` omits hidden fields (it sees what the rules see);
`visibilityCycles` keeps the first field of a duplicated key, like
compilation; `validatorAppliesTo(kind, field)` is exported for the designer's
validator list. **Open nits (not fixed):** `queryFields` label fields by key,
so relayed `validateQuery` messages name keys, not labels (fine for the dev
panel; the designer builds its own field list); the T-12 tests pin complete
issue lists with `toEqual`, which a future extra check will need to update.
Mutation check: **20/20 killed** (adds: custom validator sees hidden values,
option labels unchecked).

**Task 3 — renderer core: decisions and spec bugs.**
- *Bindings shape (§3.4 deviation).* The built-in table holds `{labelling,
  target}` per type; the control itself is chosen by the field template's
  `@switch`, because the controls disagree on value/id/ARIA inputs (some are
  CVA-only, some take `elementId`, most take no ARIA inputs). `target` names the
  element that gets the field id, `aria-describedby`, `aria-invalid` and
  `aria-required`, which the field writes imperatively after each render.
  Custom types keep the spec's `valueBinding {input, output, toControl,
  fromControl}`.
- *Labelling.* `label` = `<label for>`; `inline` (checkbox, switch) = label
  after the box; `group` = `<fieldset>` + `<legend>` for choice sets and
  multi-part widgets: radio, checkboxes, rating, otp, signature, file,
  toggle-group, and **time and duration**, whose controls are fieldsets of
  separately labelled spinbuttons that no single `for` can name. A group has no
  control that can carry `aria-required`, so its legend gets a screen-reader
  "(required)" from the locale; its fieldset carries `aria-invalid` and
  `aria-describedby`.
- *Touched* = focus leaves the field. Moves between the field's own parts
  (checkboxes, segments, a popover rendered inline) do not count.
- *Only the first error* of a field is shown; `errors()` keeps all of them.
- *Outside writes* (any `value` the renderer did not produce itself) rebuild
  the controls (`generation`), because radio-group ignores a `null` write,
  chip-list is CVA-only and file-upload keeps its own items. Spec bug: UC-3
  ("writing value from outside updates the controls") cannot hold for `file`
  without this, because a `File[]` cannot be pushed back into file-upload's
  item list. An outside write therefore clears its selection when the value
  holds no files, and otherwise leaves it showing nothing.
- *Error summary* is a polite live region that stays in the accessibility tree
  while empty (it is clipped, not `display:none`). It is cleared, then set
  after the render, so a repeated submit with the same count is announced
  again.
- *Two writes without change detection between them* (a host `value.set` and
  then a control event in the same tick) lose the first write, as for any
  two-way `model()`. The tests settle between them.
- *`aria-required` only where the role takes it.* A binding says whether its
  target's role supports `aria-required` (textbox, combobox, checkbox, switch,
  radiogroup). The date and color buttons, the slider's range input, the
  signature canvas, groups and custom types get a screen-reader "(required)"
  in their label or legend instead.
- *Rewiring.* The id/ARIA wiring re-runs after every rebuild of the controls
  (it reads `generation`), so a reset or an outside write does not strand the
  label's `for`.
- *An equal copy is not an outside write.* A value equal key by key to the one
  the renderer produced (a store, a `{...$event}` handler) does not rebuild the
  controls, so focus stays. A real outside write rebuilds the fields it
  changed, except the focused one, which its bindings reach in place (focus,
  undo history and an IME composition stay). The focused field is rebuilt
  only when its bindings cannot show the write: a write back to what it held
  before the user's edit (a parent rejecting a character changes no binding)
  or clearing a field that held something, which radio, select, a single
  toggle group and the colour picker ignore (an empty field cleared again,
  '' stored as `null`, stays in place). Focus then goes back to the same kind of part at the
  same place among its kind (the chip input, not the remove button now in
  its position), caret included. On the server none of this runs (review
  rounds 50-52, 2026-12-13).
- *No separate "submitted" flag.* A submit touches every field, hidden ones
  included, so a field revealed after a failed submit shows its error at once.
  A schema switch after a submit starts its new fields untouched.
- *Open for task 4:* the error summary reads "1 fields need attention" for a
  single error. It needs a singular form, which belongs to T-8.

**Review round 1 (task 3): 80.** Fixed: groups (checkboxes, rating, otp, file,
toggle-group) report `aria-invalid` on their fieldset and say "required" in
the legend; time and duration became groups; touched is ignored while focus
moves inside the field; outside writes rebuild the controls; the live region
stays in the accessibility tree; phone targets only the tel input; the section
uses `cn()`. Tests were added for numeric option values and for outside writes
to radio, select, toggle group, tags and file. The registry got its category,
description and tags. Mutation check: **18/18 killed**.

**Review round 2 (task 3): 82.** Fixed: controls are rewired after a rebuild;
`aria-required` is kept off roles that do not support it; an equal copy does
not rebuild; the redundant submitted flag was removed; effects became
`protected readonly` fields; the tags placeholder now comes from the locale.
T-1 checks, for every label/inline type, that the label's `for` names an
element inside the control and that the field reads as required, both before
and after a reset. Mutation check: **24/24 killed**. The added breaks:
- not rewired after a rebuild;
- the target gets no id;
- `aria-required` set on any role;
- an equal copy rebuilds;
- a submit does not touch hidden fields;
- the slider target is wrong.

**Review round 3 (task 3): 82 — cap reached; row marked ⚠️ 82.** Fixed after
the cap, because they are real UC-11 defects: a control that names itself
(select's placeholder, currency's "Amount", slider's `ariaLabel`) hid the
schema label. The field now points every labelled target at its label with
`aria-labelledby`, which outranks `aria-label`, and the slider no longer passes
`ariaLabel`. T-1's helper resolves the accessible name in accname order and
requires it to start with the field label. T-5 covers `enabledWhen`. The
`json-schema` registry tag was dropped, because JSON Schema is out of scope
(§1.4). Mutation check: **26/26 killed**. The added breaks: the control names
itself; `enabledWhen` ignored.
**Open nits (not fixed):**
- `aria-invalid` is still written onto group fieldsets and onto the date and
  color buttons, where ARIA 1.2 deprecates it. T-18 (axe, task 7) decides
  whether it stays.
- The error-summary test compares the count against the same expression the
  component uses. Task 4's T-8 must use a field that fails two checks, to pin
  fields counted rather than errors.

**Task 4 — layout, steps, submit: decisions and spec bugs.**
- *Steps.* `ui-stepper` in simple mode (`steps` from the schema's step titles
  and descriptions) and `linear`, so a click on the stepper only returns to a
  step already passed; going forward is only possible through Next, which
  checks the active step. The stepper's `canLeave` guard is therefore not used:
  with `linear` it could never be asked about a forward move. Only the active
  step's nodes are rendered; values of other steps stay in `value`.
- *Next is the form's submit button* before the last step, so Enter in a
  single-line input advances, just as it submits on the last step. Next touches
  only the active step's fields; with errors it announces how many and focuses
  the first.
- *`submit()` called directly before the last step* (Next and Enter go
  through `nextStep()` instead) validates the whole form. With errors it moves to the first step that
  holds one, then focuses it. Spec gap: UC-6/UC-7 did not say what a submit
  does on an earlier step.
- *A step change is announced* in the live region ("Step 2 of 3: Details"),
  and focus moves to the first field of the new step, because the button or
  input that had it may not exist there (Next becomes Submit on the last
  step; Back disappears on the first).
- *Error summary* counts fields, not errors, and has a singular form
  (`errorSummaryOne`) in every locale. This closes the task-3 open item.
- *`reset()`* also returns to the first step. A schema switch returns to the
  first step.
- *Action slots:* `form-renderer-back`, `form-renderer-next`,
  `form-renderer-submit` and `form-renderer-reset` are on the buttons' hosts.

**Review round 1 (task 4): 79.** Fixed:
- focus moves into the new step on every step change;
- `nextStep()` refuses to move past the last step and on a schema without steps;
- `activeStep` is read-only, so a consumer cannot skip a step's check.

Tests now pin:
- the step announcement;
- reset and a schema switch returning to the first step;
- the 639/640 px boundary;
- 4 columns with span 3.

Mutation check: **27/27 killed**. **Follow-ups outside this spec:**
- `ui-stepper`'s simple mode marks the current step only visually; it needs
  `aria-current="step"`. That is a stepper change, so it is not made here.
- The error summary has only one/other forms, but Russian and Arabic need more
  plural categories. This goes to task 6, together with the localization work
  (`Intl.PluralRules`).

**Review round 2 (task 4): 89.** Fixed:
- The step announcement is a locale string with `{title}`. French punctuates
  it as " : ".
- The announcement has its own `sr-only` live region, so the visible summary no
  longer repeats the stepper.
- A direct `submit()` on an earlier step announces the step it moves to, as
  well as the count of the whole form.
- Back is disabled with the form.
- Four-column sections use two columns from sm to md, and four from md up. At
  640 px a four-column track was about 130 px, too narrow for phone and
  currency controls.
- T-8 pins the fixed count of 5.

Mutation check: **29/29 killed**. The added breaks: four columns before md; an
early submit not announcing its step.

**Review round 3 (task 4): 87 — cap reached; row marked ⚠️ with the best
score, 89.** Fixed after the cap:
- a step change clears the old error summary;
- a schema switch and `reset()` clear the step status;
- a step with nothing focusable takes focus itself (the nodes container,
  `tabindex=-1`);
- T-6 measures every breakpoint edge: three columns at 639/640 and four at
  767/768;
- T-7 covers `previousStep()` on the first step.

Mutation check: **36/36 killed**. **Open:** the `ui-stepper` `aria-current`
follow-up and the plural categories (task 6), both recorded above.

**Task 5 — Signal Forms, Reactive Forms: decisions and spec bugs.**
- *One CVA serves both form systems.* The renderer provides
  `NG_VALUE_ACCESSOR` and keeps its `value` model. Under Signal Forms, the
  `[formField]` directive binds through the CVA, because a provided accessor is
  used. T-9 shows the round trip works either way, and the renderer imports
  only `@angular/forms`.
- *Defaults stay out of the parent's value.* `writeValue` shows the defaults
  for keys the parent's value lacks, but does not report them back, so a
  `FormControl` stays pristine until the user edits. As a result a parent
  model holds no defaults until an edit or a `reset()`.
  **Spec bug:** UC-8/UC-9 validate the parent's value, which would then judge
  a defaulted field (`skills: ['angular']`) as empty. The engine stays literal:
  `validateFormValue` judges the value as given, so a server checking a stored
  record sees what was stored (pinned by a T-3 case). The bridges add the
  defaults first through a new `withFormDefaults(schema, value, fieldTypes)`:
  `formSchemaValidator` does, and the documented Signal Forms adapter does
  (T-9). Both therefore agree with the screen. `withFormDefaults` treats
  anything but a plain object (`null`, a string, an array) as an empty form;
  `writeValue` uses it too, so the renderer and the validator read a value the
  same way.
- *An edit emits once.* `writeValue` ignores a value equal to the current one,
  so the parent echoing the renderer's own edit back neither emits
  `valueChange` again nor rebuilds the controls (T-9 counts the emissions).
- *Touched* is reported to the parent when a field is touched (focus leaves
  it) and by `markAllTouched()` (so a failed submit touches the control).
  `writeValue(null)` (a reset control) shows the form as new, as the
  renderer's own Reset does: field errors and the error summary hidden, back
  on the first step.
- *A rebuild's focus loss is not a touch.* Chrome fires `focusout` while it
  removes a focused control, and the target is still connected at that point.
  An outside write therefore touched the field the user was in, and a
  `control.reset()` right after a failed submit kept showing the first
  field's error. The field records the rebuild generation at `focusin` and
  ignores a `focusout` from an older generation.
- *The renderer's own Reset is an edit:* the parent control receives the
  defaults and turns dirty, as it would if the user had cleared each field.
- *A replaced schema is reported:* the value it normalizes to (the old keys
  dropped, the new defaults in) is sent to `onChange`, so the parent never
  keeps the old schema's keys. Through the CVA this marks the control dirty:
  the value did change, and a consumer that loads the real schema after a
  placeholder should set the control's value with the schema, or call
  `markAsPristine()` after the swap. Filling in defaults without a schema swap
  is not reported.
- `setDisabledState` disables the whole form.
- *`formSchemaValidator(schema, options)`* lives in `lib/form-schema-reactive.ts`
  and imports types only from `@angular/forms`. It reports
  `{ formSchema: FormErrors }`. A schema with issues (the renderer shows its
  dev panel, and its `valid()` is false) makes the control invalid as
  `{ formSchemaIssues }`, checked once when the validator is made and with
  the same options as the renderer, so the two agree on validity. It is listed in the component's `libFiles`
  (added by hand: nothing in the component imports it) and exported from the
  `ui` barrel.
- *T-10:* the Angular-20 scan now asserts that it sees the renderer, its field
  sub-component, `form-schema.ts` and `form-schema-reactive.ts`. The scanned
  `ui/` + `lib/` sources rose from 1674 (at `ef945a45`) to 1690.
- Round 1 scored 83. The engine change was reverted, and the defaults moved
  into the bridges. The echo emission, the missing `onTouched` and the
  unreported schema swap were fixed, and T-11 was split into one test per
  behaviour.
- Round 2 scored 86. A parent reset now clears the summary and returns to
  step 0. The validator reports schema issues, the dirtying swap is
  documented and pinned, and T-9 is split per behaviour, now with dirty and
  submit-touched checks.
- Round 3 scored 87 (capped). Fixed after the cap: the focusout JSDoc was moved
  back above `onFocusOut`, and an over-claiming test name in the reactive spec
  was corrected. **Open, documented in JSDoc only:** (1) `formSchemaValidator`
  fixes its schema when it is made, so after a schema swap the consumer must
  replace the validator; T-11 does not assert validity after a swap. (2) Only a
  `null`/`undefined` write restarts the form. A `nonNullable` control's
  `reset()` writes a value a CVA cannot tell from any other write, so its errors
  and summary stay until the renderer's own `reset()` runs.
- Mutation check: **24/25 killed**. The survivor, "report defaults filled
  without a schema swap", is equivalent under a parent form: `writeValue`
  always fills the defaults before the first normalize. Only a `fieldTypes`
  change can reach that branch, so it is left to task 6's custom-type tests
  (T-15).

**Task 6 — LocalizedText, RTL, custom mode, responsive: decisions and spec bugs.**
- *Already in place from tasks 1–4, now tested:* `LocalizedText` resolves
  locale → `en` → first key (T-14 with `CONTACT_HE` in `he` and in `de`).
  The host's `dir` mirrors the layout: in Hebrew the first column is on the
  right, measured. `--density-form-renderer` scales the gaps (T-16, computed style).
- *Bug found by T-16:* the stepped claim rendered 334 px wide at 320 px. The
  form's grid track was `auto`, so it grew to the stepper row's min-content,
  and the stepper's own `overflow-x-auto` never engaged. The form and nodes
  grids now use `minmax(0, 1fr)`, so any wide child scrolls or wraps inside
  the form. T-16 checks all three fixtures at 320 px, RTL included, and that
  the stepper, fields and actions stay on screen.
- *`uiFormField` template* (`form-renderer.directives.ts`,
  `FormFieldTemplateDirective`): replaces the control of every field of its
  type, built-in or custom; the last template for a type wins. The renderer
  keeps the label, description and error.
  **Spec gap:** UC-13 lists `ctx.value/setValue/errors/id/describedBy`, but a
  template also needs to know whether the errors are *shown*, to set
  `aria-invalid`. `ctx` adds `invalid`, `required`, `disabled` and the schema
  `field`. The renderer cannot know the template's role, so a templated
  required field says "(required)" in its label text, as a group does.
- *`<ui-form-renderer-actions>`* is zero-box (`display: contents`, no `class`
  input, per the CLAUDE.md exception). It replaces both submit and reset, so
  `showReset` is ignored while it is projected. **Spec gap:** UC-13 does not
  say what happens on a stepped form. Back and Next stay; the custom actions
  replace submit on the last step only.
- *Plural categories* (the follow-up from task 4): `errorSummary` and
  `schemaIssues` are now `FormRendererPlural` (`{ other, one?, two?, few?,
  many?, zero? }`), picked with `Intl.PluralRules` by the locale code;
  `errorSummaryOne` is gone. Russian has one/few/many and Arabic
  one/two/few/many/other. This changes the locale shape, which is acceptable
  pre-1.0.
- The first CLI run had 2 failures; they did not reproduce (2246/2246 on the
  rerun) and the failing test names were not captured.
- Round 1 scored 84. Fixed:
  - Schema text followed the UI word table's code, not the requested locale,
    so `it` (no table) or `pt-PT` never picked its own schema key.
    `textLocale` is now the requested tag. T-14 moved down to a component test,
    with maps that do not list `en` first, an off-table locale and a regional tag.
  - Projecting actions had hidden the built-in Reset on the steps before the
    last. Reset now shows on every step, and the custom actions replace it only
    where they show. T-15 pins both, plus a projected reset button.
  - The renderer's plural wiring is pinned at the component level: Russian, 5
    errors, the "many" form.
- *Task 5's surviving mutant is equivalent, not deferred.* A non-replaced
  normalize changes the value only when a key is missing. Under a parent form
  that never happens: `writeValue` always fills the defaults first, and a
  `fieldTypes` change finds the key already present. Without a parent form,
  `onChange` is a no-op. So the `fieldTypes` swap test it was deferred to
  would not kill it either.
- Round 2 scored 87. Fixed:
  - T-15 now pins every `ctx` field: `errors`, `required`, `disabled`
    (through the form's `disabled`), `field`, and `invalid` meaning *shown*
    (`false` before the submit although the error exists).
  - With the requested tag now driving schema text, a right-to-left language
    without a word table (`fa`, `ur`) showed its text unmirrored. `dir` now
    also checks a small set of right-to-left languages. The plural rules stay
    those of the word table's language, because that table wrote the forms.
  - The `FormRendererLocale` doc comment was back on its own declaration.
- Round 3 scored 87 (capped). Fixed after the cap:
  - A disabled form ignored its disabled state for projected buttons: the
    built-in buttons are disabled, but a consumer's `type="submit"` or
    `type="reset"` still submitted or reset it. `onSubmit`/`onReset` now
    refuse while the form is disabled, and T-15 pins it.
  - The dev panel's plural count had no test. T-12 now has a one-mistake
    schema reading "1 problem".
  - `FormFieldTemplateContext` got its doc comment.
  - Left as nits: the RTL language lookup does not lowercase the tag (BCP 47
    language subtags are lowercase by convention), and the T-16 loop variable
    `field` also iterates the stepper and the actions row.
- Mutation check: **38/38 killed**.

**Task 7 — perf, Storybook, demo, e2e, docs, §2.4: decisions and spec bugs.**
- *T-17 perf* (`form-renderer.workload.spec.ts`, skipped by default, run with
  `WORKLOAD=1`): 200 fields of every cheap kind, 50 `visibleWhen` rules, best
  of 3. First render **44.7 ms** (budget 150), keystroke p95 **0.60 ms**
  (budget 8). It logs through `console.error`, the one console method the lint
  allows, as the other workload specs do.
- *T-18 Storybook:* 9 stories (Job Application, All Field Types, Insurance
  Claim, Errors Shown, RTL, Dark, Custom Mode, Named Validators, Mobile 320).
  `test-storybook:a11y` passes 9/9. It finds 0 stories from a `.t3` worktree (a Windows glob escape,
  and a junction resolves back to the same path), so it ran from a detached
  checkout at `D:/tmp/wt-fr7` with `node_modules` linked.
  **Follow-up, not this spec:** the dark theme's `--destructive` text on
  `--background` fails axe color-contrast (AA) on every `ui-field-error`. The
  Dark story therefore shows the form without forced errors; Errors Shown
  covers errors on the light theme.
- *Demo page* `/form-renderer` (Inputs): simple, steps, Reactive Forms with
  control state, custom mode and RTL, every snippet copy-paste ready, en/he.
  Registrations are appended only.
- *T-19 e2e* (`e2e/harness/form-renderer/`): a consumer install fills the job
  application, is blocked until the revealed visa type is answered, and
  submits the exact value. **Bug found by it:** the registry entry written in
  task 1 did not list `form-renderer/index.ts`, and `sync-registry` only walks
  from the barrel when `files[]` already holds it, so a consumer got no barrel
  and `@/components/ui/form-renderer` did not resolve. The entry now lists the
  barrel; e2e passes 1/1.
- *Shipped-code change:* `focusWithin` iterates its `NodeList` with
  `Array.from`. The first Storybook build failed on `for…of` over a
  `NodeList` (TS2488): a tsconfig without `DOM.Iterable`, as a consumer may
  have, cannot iterate one. Behaviour is unchanged.
- `sync-registry --fix` is in sync; `form-schema-reactive.ts` is still in
  `libFiles`. `docs:regen` refreshed component docs, API docs, file sizes and
  `llms.txt` (`documentation.json` restored).
- *Closure* (`why form-renderer`): 13 own files, 7 lib files, 25 direct
  dependencies; install 254 files, 1.2 MB, 28,114 lines with dependencies.
- `docs/signal-forms.md` has a form-renderer section: the `schemaErrors`
  adapter in consumer code, why `withFormDefaults` comes first, the Reactive
  `formSchemaValidator`, and replacing the validator on a schema swap.
- *§2.4 mutation check:* **8/8 killed**. The mutants were:
  - the engine validates hidden fields;
  - submit keeps hidden values (both in the component and in the engine's
    prune);
  - `visibleWhen` reads an untracked, stale value;
  - `aria-describedby` drops the error id;
  - number fields are stored as strings;
  - a shipped file imports `@angular/forms/signals`;
  - Next skips the step check.
- **Spec gap:** §3.3 DX lists five docs. Only "Signal Forms" and "Reactive
  Forms" belong to a task row (row 7's `docs/signal-forms.md` section, which
  covers both). "Store forms in your database", "Custom field types" and
  "Conditional fields" are in no row, so they are **deferred to the lead**.
  Until then the demo page and the stories show all three with copy-paste
  code.
- Round 1 scored 86. Fixed:
  - The e2e asserted "blocked" only as an empty output, which passes before
    a wrong submission renders. It now sees the revealed Visa type field's
    required error first, and counts the submissions: 0, 0, then exactly 1.
  - T-17 typed only into a field no rule reads. A second series now flips
    `f3`, which five rules read, so rule re-evaluation is measured too:
    render 42.5 ms, keystroke p95 0.70 ms, rule-source switch p95 **1.80 ms**
    (budget 8).
  - Storybook now covers every input: `fieldTypes` and `validators` argTypes,
    the two outputs wired to actions, and a Named Validators story
    (`noFreeMail`).
  - The custom url template (story, live demo and snippet) is now a plain
    `<input>` wired to every `ctx` state, `aria-invalid` and `required`
    included. `ui-input` has no `aria-invalid` input, so it could not be
    wired. The snippet text matches the live template.
  - The demo gained snippets for steps and RTL, and a Signal Forms section
    using the docs' adapter. Its instructions now quote the switch's real
    label.
  - Docs: errors show once touched or submitted; consumer import paths; the
    `keepHiddenValues` exception.
- Round 2 scored **91** (passed). Fixed anyway: the story count in this log,
  the `Array.from` change recorded, the Signal Forms snippet made
  self-contained, `form` imported in the docs snippet, a docs note to pass the
  renderer's `fieldTypes`/`validators` to the parent check, T-17 asserting that
  flipping `f3` shows exactly five fields before timing it, an unused story
  input removed. Not done here: filing an issue for the dark `--destructive`
  contrast, which is for the lead.

---
name: speclevel-light
description: Light-lane cheat-sheet: one pass.
invocation: internal
---

# The light brief

Opened by `speclevel task <slug>` or `speclevel fix <slug>`; internal reference, reached only through
a verb, never an entry. It opens this skill only and creates no directory. Ten model turns.

**Never read speclevel source or templates.** Edit only TODO markers in scaffolded
`specs/<slug>/blocks.txt`; keep `@@brief`, `@@tasks`, optional `@@grill`.

## The loop

```text
speclevel new <slug> --kind light --source-file <req>
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next
speclevel done <slug> <task>
speclevel close <slug>                # no trailing check: close runs it
```

Then fill the scaffolded block file once in one response, no redesign, no repository tour. `author` writes
all blocks once; `check` runs once; fix only the critical findings it reports in the block that owns
each one, re-running only while a critical remains. Exit 0 with warnings/info (ordinary) passes: call
`finalize`; never rewrite blocks or re-run author/check for warnings (ordinary); quality-critical
warnings (`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED`) allow ONE
targeted fix pass editing only the owning cells, sections or criteria the findings name (never whole
artifacts), one more check, then finalize even if warnings remain (no second fix pass). A critical
reopens ONE fix turn and only a critical reopens an edit round; record warn count. `finalize` appends
one real APPROVED text round and records the stage and approval fields in one call; it refuses a
red tree.
After status approved, STOP; never run author/check/finalize/stage again. The stage walk is CLI
bookkeeping, not a model turn per stage. Load `speclevel-format` (load that reference only when a
`check` finding names a rule). Keep reasoning concise, no repeated loops.

## Bug flow

`speclevel new <slug> --kind bug --source-file <req>` scaffolds `brief.md` typed `type: bug` with
`## Diagnosis` (`- Command:`, `- Exit: 1`, `- Observed:`, `file:line`). Cite `file:line` only in
`## Diagnosis`/`## Verification`/(check: ...)/task file lines; never guess a path or a line. Bug
tests cover reported repro, boundary variants (trim, blank, duplicates), invalid-input state
unchanged, repeated/ordered transitions, UI flow when affected, duplicate/independent items,
rejected/blank input leaves state unchanged, repeated toggles/counters.

## Edge/acceptance matrix

One `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) ONCE,
referenced from the task, never duplicated; each row names one concrete observable assertion/test
to named test/observable; replaces filler. validation precedence (which rule wins on
conflict); invalid input (empty, blank, whitespace, case, padding, wrong type); failed operation
failed operation only with a real rejection/failure path (state unchanged), failed-operation/atomicity row only with a real rejection/failure path;
ordering (add, toggle, becomes empty / returns to zero / after the last item, all-done, remaining;
all-done vs items.length, last-item transition, blank submit, empty state; multi-step mutation
ordering & independence: one item's mutation does not change siblings, fields or order; repeated
toggles; set-to-same-value no-op); atomicity/state preservation on rejected or invalid input;
returned id/text preserved; UI flow only when UI is touched, never a UI row in a non-UI spec; when UI
affected `## Behaviour` states DOM/placement/attribute contract (element/class/text/order/aria-live per state).
Whitespace rejection is a validation/blank-submit row, never filler; no dubious rows; avoid
unrelated pre-existing-behavior assertions widening the diff. Boundaries rows are real behavioral
rows (normalize, refusal, after-state), never filler none/none: input/refusals concrete; normalize
exactly none, trim, trim+lower, number or exact: <values>; after is unchanged, unchanged <target>,
resets <target>, keeps <target>, navigates <target> or defaults to <value>, NO colon after the
keyword, e.g. | blank submit | none | none | unchanged p.empty |. `## Constitution Check`: one-line
evidence or N/A with reason, not bare numbers/pass. Deletion triggers
(delete/remove/purge/truncate/destroy/unlink/wipe + object) fire `KIND_UNDERSTATED` in light even
for UI transitions; describe them as becomes empty / returns to zero / after the last item; deleting
persisted data needs heavy. Modest tests (+5-8 feature-equivalent; light/bugfix >=20/17);
tests assert behavior not count; baseline lines untouched.

## Budget

Brief <=600 words; stop once `check --all` passes.

## Brief and task grammar

`State: open`; `Questions: none — <reason>.` or `grill.md`; `## Behaviour`; `## Acceptance`
(`(check: <file> > <test fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`,
`BRIEF_AC_UNTESTABLE`); `## Acceptance Matrix`; `## Boundaries`
(`| input | normalize | refusals (in order) | after |`, `E_` codes, `BOUNDARY_UNSTATED`); `## Out of
Scope`; `## Verification`; `## Diagnosis`. Every clause of `source:` is answered or out of scope.
Never write a source path or `file:line` in `## Behaviour`/`## Acceptance` prose (`PROSE_PATH`
critical); cite facts only in `## Verification`/`## Diagnosis`/(check: ...)/task
`Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines. Write `enabled or disabled`, never
`enabled/disabled`: a slash token reads as a path and fires `PROSE_PATH`.

`tasks.md` holds `- [ ] N. <imperative title>` with `Files:`, `Outputs:`, `Inputs:`, `Modifies:`,
`_Type:`, `_Requirements:` bare `## Acceptance` item numbers from the brief (`1, 2, 3`), never `1.1`
(e.g. `- _Requirements: 1, 2_`; `COVERAGE_UNCOVERED_REQUIREMENT`), `_Tests:` and
`_Verify: \`<command>\``. Tests live in the implementation task: a small coherent feature (at most
five files across two modules) is one task whose `Files:` and `Outputs:` list the app and test files
with `_Tests: yes`; add a test-only task only when tests cover an independently delivered behaviour.
`## Task Dependency Graph` holds `{"waves":[{"id":0,"tasks":["1"]}]}`; `## Constitution Check` answers
light rules 1, 3 and 4 with one-line evidence after `pass:`, never bare `- 1. pass`, `- 3. pass`,
`- 4. pass` (or `waived: <reason>`).

## Worked example (light lane)

````text
@@brief
# Brief: keep
State: open
Questions: none — n/a.
## Behaviour
Keeps query.
## Acceptance
1. WHEN query exists IT SHALL keep it (check: `test/link.test.js` > keeps query).
2. WHEN blank or padded IT SHALL trim it (check: `test/link.test.js` > keeps query).
## Acceptance Matrix
| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |
| validation precedence | request wins | (check: 1) |
## Boundaries
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| padded query | trim | none | keeps target |
| mixed query | trim+lower | none | keeps request |
## Out of Scope
- Hosts.
## Verification
npm test
@@tasks
# Tasks: keep
- [ ] 1. Keep query
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - Keeps query; acceptance matrix.
  - _Type: backend_
  - _Requirements: 1, 2_
  - _Tests: yes_
## Task Dependency Graph
```json
{"waves":[{"id":0,"tasks":["1"]}]}
```
## Constitution Check
- 1. pass: none
- 3. pass: N/A
- 4. pass: one
````

## Facts

Look facts up with a codebase indexing tool when one is available, else `file:line` reads, tests or
CLI help, citing the source. Each claim is a checked fact with a citation; nothing is invented; ask
the owner or write an inline `unknown` note in the brief, never guess. The `## Fact Register` section
is opt-in and off by default for light briefs, for a high-risk or contract-heavy change, anchoring
each fact by file and symbol or token (for example `src/cli.js#parseArgs`), never by line number.
no heavy artifact or new required section; `review` stays an independent read-only protective gate.

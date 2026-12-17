---
name: speclevel-author
description: Heavy-lane authoring guide: one author, one check, one finalize.
invocation: internal
---

# Author a specification or a brief

Heavy (`spec`): internal reference reached only through a verb; never an entry, never loads itself.
Light: `speclevel-light`. `explore-spec` (.speclevel/explore/).

**Never read speclevel source or templates.** Edit only TODO markers in the scaffolded block file
once; never rename or add `@@` markers (`@@intent`, `@@architecture`, `@@contracts/<name>`, `@@tasks`,
`@@grill`; light: `@@brief`, `@@tasks`).

## One authoring pass

```text
speclevel new <slug> --source-file <req>
speclevel spec <slug>
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
```

`new` writes a fill-ready skeleton: Fill it once in one response, no redesign, no repository tour.
`author --file <path>` writes all artifacts in one call (`--file -` reads stdin). Run `check
specs/<slug> --all` once (run one whole-specification check); a second `--all` with nothing changed is the only redundant one. Fix only the critical findings it reports, each in the block that owns
it, and re-run only while a critical remains. Exit 0 with warnings or info is a pass: call `finalize`
now; never rewrite blocks or re-run author/check for warnings; only exit != 0 (critical) reopens ONE
fix turn; record the warn count. `speclevel-format` is loaded only
when a `check` finding names a rule; `--only=<artifact>` isolates one finding and is never a loop
step.

`finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"` is the one approval call: after
a green check it appends one real APPROVED text round to `review.md` (heading, date, reviewer,
verdict, check line), writes `stage-<name>` state and the approval fields; it refuses a red tree and
any status already approved. After status approved, STOP; never run author/check/finalize/stage
again. The stage walk is CLI bookkeeping only (`stage <slug> <name>`): no model turn per stage.
`review <slug>` opens the read-only text gate; `review <spec> --close --owner <name>` opens the
closing round before `close <slug>`.

Keep reasoning and output concise: no repeated loops; cite existing code as `file:line` only in
`## Verification`/`## Diagnosis`/`(check: ...)`/task file lines, never in prose.

## Tests live in the implementation task

A small coherent feature (at most five files across two modules) is ONE task: its `Files:` and
`Outputs:` list both the app files and the test files, with `_Tests: yes` in that same task. Add a
separate test-only task only when the tests cover an independently delivered behaviour.

## Compact edge/acceptance matrix

Keep one `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`)
ONCE in a contract or brief behaviour, referenced from the task, never duplicated. Each row names one
concrete observable assertion/test; categories: validation precedence (which rule wins on conflict);
invalid input (empty, blank, whitespace, case, padding, wrong type); failed
operation (state unchanged); ordering (add, toggle, becomes empty / returns to zero / after the last
item, all-done, remaining); UI flow only when UI is touched, never a UI row in a non-UI spec.
Boundaries rows are real behavioral rows (normalize, refusal, after-state), never filler none/none:
input/refusals concrete; normalize exactly none, trim, trim+lower, number or exact: <values>; after is
exactly unchanged, unchanged <target>, resets <target>, keeps <target>, navigates <target> or defaults
to <value>, NO colon after the keyword, e.g. | blank submit | none | none | unchanged p.empty |.
`## Constitution Check` gives one-line evidence or N/A with reason per principle, not bare
numbers/pass. Each non-N/A matrix or edge cell carries `(observable: ...)` or `(check: ...)`; `n/a`
allowed.

## Block and task grammar

Frontmatter is `new`'s; criteria carry `(check: <file> > <test name fragment>)`, `(check: cmd: <command>)`
or `(observable: <text>)`. A mutating requirement carries `| operation | empty | exhausted | position |
repeat | interleave | failure |`; input-consuming one `| input | normalize | refusals (in order) | after |`.
A task is `- [ ] N. <imperative title>` with `Files:`, `Outputs:`, `Inputs:`, `Modifies:`, `_Type:`,
`_Requirements:`, `_Tests:`, `_Verify: \`<command>\``. `tasks.md` ends with `## Task Dependency Graph`
holding `{"waves":[{"id":0,"tasks":["1"],"dependsOn":[]}],"after":{}}` and `## Constitution Check`.
`grill.md` has three `### Q<N>.` blocks with `**Recommended.**`, `**Answer.**`, `**Change.**`.

## Worked example (heavy lane)

````text
@@intent
# Intent: keep query
## Source Clauses
| clause | answer |
| --- | --- |
| Keep the query string across a redirect. | 1.1 |
## Scope
Keeps query.
## Non-Goals
- none
### Requirement 1: Keep query
#### Acceptance Criteria
1. WHEN query present THE REDIRECT SHALL keep query (check: `test/link.test.js` > keeps query).
2. WHEN blank or padded THE REDIRECT SHALL trim (check: `test/link.test.js` > keeps query).
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| blank query | trim | none | keeps target |
| mixed query | trim+lower | none | keeps request |
@@architecture
# Architecture: keep query
## Components
`redirect` in `src/link.js` keeps query.
## Data Model
None.
## Error Model
None.
## Verification
`npm test`.
## Contracts
`contracts/core.md` defines redirect.
@@contracts/core
# Contract: redirect
## Interface
`redirectUrl(target, requestUrl)` keeps query.
## Inputs
`requestUrl`: string.
## Outputs
`url`: string.
## Acceptance Matrix
| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |
| validation precedence | request wins | (check: 1.1) |
| invalid input | blank trims | (observable: trimmed) |
## Errors
| Code | Condition | Order | Exit | Criterion |
| --- | --- | --- | --- | --- |
| none | ok | 0 | 0 | n/a |
@@tasks
# Tasks: keep query
- [ ] 1. Carry query through redirect
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - Keeps query; covers acceptance matrix; test.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_
  - _Verify: `node --test test/link.test.js`_
## Task Dependency Graph
```json
{ "waves": [ { "id": 0, "tasks": ["1"] } ], "after": {} }
```
## Constitution Check
- 1. pass: no dependency
- 2. pass: N/A — no roles
- 3. pass: N/A — no refusals
- 4. pass: one transition
- 5. pass: N/A — no budget
- 6. pass: one-commit revert
@@grill
# Grill: keep query
### Q1. Keep once?
**Recommended.** Once.
**Answer.** Once, request wins.
**Change.** Requirement 1 criterion 1.1.
### Q2. Which hosts stay out?
**Recommended.** Other hosts.
**Answer.** Other hosts stay out.
**Change.** Requirement 1 criterion 1.1 boundary.
### Q3. Which module owns it?
**Recommended.** One.
**Answer.** Redirect module.
**Change.** contracts/core.md interface.
````

## Lean artifact budget

Keep heavy artifacts at or below 2200 words (target 1500-2200): the matrix replaces prose/filler;
stop when `check --all` passes.

## Compact checklist

- No placeholder (`NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME`, `???`) survives a finished block.
- Never write a source path or `file:line` in `## Behaviour`/`## Acceptance` or requirement prose
  (`PROSE_PATH` critical); cite source facts only in `## Verification`/`## Diagnosis`/`(check: ...)`
  or task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines, naming files in prose; write `enabled or
  disabled`, never `enabled/disabled`. Each file has one writing block naming one observable result
  and at most five paths.
- A task that changes a closed set updates every place that enumerates it in the same diff, and a
  task that names a count names the values. The project's own binding suite checks it and `check`
  reports `SET_UNVALUED` when a count omits them.

## Facts and the Fact Register

Look facts up with a codebase indexing tool when one is available, else `file:line` reads, tests or
CLI help, citing the source. Every claim is a checked fact with a citation — nothing is invented;
ask the owner or mark it `unknown` with a reason, never guess. A grill decision lives in the
criterion or contract it changes, never only in `grill.md`.

The `## Fact Register` is opt-in, off by default for ordinary feature specs; use it for a high-risk
or contract-heavy spec (public API/DTO/events, database schema or migrations, money,
auth/permissions, concurrency, data deletion). Anchor facts by file and symbol or token, not by
line number: header `| fact | source |`; source `path#<symbol>` (`src/cli.js#parseArgs`),
`cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`. A legacy `path:line` still resolves.

## What it never does

Never reads speclevel source or templates. Never runs a subset as a loop step; never self-approves;
never redesigns the scaffold, repeats loops, adds a test-only task, writes an unopened file, invents
a fact/path/number/threshold, or leaves a block past the critical ceiling (that width is a wave, not
a task).

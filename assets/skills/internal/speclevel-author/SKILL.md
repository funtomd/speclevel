---
name: speclevel-author
description: Heavy-lane authoring guide: one author, one check, one finalize.
invocation: internal
---

# Author a specification or a brief

Heavy `spec`: internal reference reached only through a verb; never an entry, never loads itself.
`explore-spec` (.speclevel/explore/).

**Never read speclevel source or templates.** Edit only TODO markers in the block file once; never
rename or add `@@` markers (`@@intent`, `@@architecture`, `@@contracts/<name>`, `@@tasks`, `@@grill`;
light: `@@brief`, `@@tasks`).

## One authoring pass

```text
speclevel new <slug> --source-file <req>
speclevel spec <slug>
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
```

`new` writes a fill-ready skeleton: Fill it once in one response, no redesign, no repository tour.
Fill blocks.txt ONCE in one write from scaffold; NEVER run word-count commands or edit blocks just
to trim length (word guidance is advisory; check does not enforce it). Write terse on first draft;
do not deliberate over wording or re-audit every rule; go straight to author -> check -> finalize. `author --file <path>` writes all artifacts in one call (`--file -` reads
stdin). Run `check specs/<slug> --all` once (run one whole-specification check); a second `--all` with nothing changed is the only redundant one.
Fix only the critical findings it reports, each in the block that owns it, and re-run only while a
critical remains. Exit 0 with warnings or info
(ordinary) passes: call `finalize` now; never rewrite blocks or re-run author/check for warnings
(ordinary); quality-critical warnings (`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`,
`EDGE_MATRIX_UNSTATED`) allow ONE targeted fix pass: edit only the owning cells, sections or
criteria the findings name, never whole artifacts, run one more check, then finalize even if
warnings remain (no second fix pass). Only exit != 0 (critical) reopens ONE fix turn; record the
warn count. `speclevel-format` is loaded only when a `check` finding names a rule;
`--only=<artifact>` isolates one finding and is never a loop step.

`finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"` appends one real APPROVED text
round to `review.md` (heading, date, reviewer, verdict, check line); it refuses a red tree and any
status already approved. After status approved, STOP; never run author/check/finalize/stage again.
The stage walk is CLI bookkeeping only: no model turn per stage. `review <slug>` opens the
read-only text gate; `review <spec> --close --owner <name>` opens the closing round before
`close <slug>`.

Keep reasoning and output concise: no repeated loops; cite existing code as `file:line` only in
`## Verification`/`## Diagnosis`/`(check: ...)`/task file lines.

## Tests live in the implementation task

A small coherent feature (at most five files across two modules) is ONE task: its `Files:` and
`Outputs:` list both the app files and the test files, with `_Tests: yes` in that same task. Add a
separate test-only task only when the tests cover an independently delivered behaviour. Add modest
tests (+5-8 feature-equivalent; light/bugfix keep >=20/17); tests assert behavior not count;
baseline lines untouched.

## Compact edge/acceptance matrix

Keep one `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`)
ONCE in a contract or brief, referenced from the task, never duplicated; replaces prose. Each row
names one concrete observable assertion/test to named test/observable.
Categories: validation precedence (which rule wins on conflict); invalid input (empty, blank,
whitespace, case, padding, wrong type); failed operation only with a real rejection or failure path
(state unchanged); multi-step mutation ordering & independence (add, toggle, becomes empty / returns
to zero / after the last item, all-done, remaining; one item's mutation does not change siblings, fields or order;
repeated toggles; set-to-same-value no-op); atomicity/state preservation on rejected or invalid
input; returned id/text preserved; UI flow only when UI is touched, never a UI row in a non-UI spec,
naming element/class/text/order/aria-live updates per state. Boundaries rows are real behavioral
rows (normalize, refusal, after-state), never filler none/none: input/refusals concrete; normalize
exactly none, trim, trim+lower, number or exact: <values>; after is unchanged, unchanged <target>,
resets <target>, keeps <target>, navigates <target> or defaults to <value>, NO colon after the
keyword, e.g. | blank submit | none | none | unchanged p.empty |. `## Constitution Check` gives
one-line evidence or N/A with reason, not bare numbers/pass. Each non-N/A matrix or edge cell
carries `(observable: ...)` or `(check: ...)`; `n/a` allowed.

## Block and task grammar

Criteria carry `(check: <file> > <test name fragment>)`, `(check: cmd: <command>)`
or `(observable: <text>)`. Write (check: path/to/file.test.ts > test name); no backticks around the
whole check value. A mutating requirement carries `| operation | empty | exhausted | position |
repeat | interleave | failure |`; an input one `| input | normalize | refusals (in order) | after |`.
A task is `- [ ] N. <imperative title>` with `Files:`, `Outputs:`, `Inputs:`, `Modifies:`, `_Type:`,
`_Requirements:`, `_Tests:`, `_Verify: \`<command>\``. `tasks.md` ends with `## Task Dependency Graph`
holding `{"waves":[{"id":0,"tasks":["1"],"dependsOn":[]}],"after":{}}` and `## Constitution Check`.

## Worked example (heavy lane)

````text
@@intent
# Intent: keep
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
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| blank query | trim | none | keeps target |
| mixed query | trim+lower | none | keeps request |
@@architecture
# Architecture: keep
## Components
`redirect` keeps query.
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
`redirectUrl` keeps query.
## Inputs
string.
## Outputs
string.
## Acceptance Matrix
| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |
## Errors
| Code | Condition | Order | Exit | Criterion |
| --- | --- | --- | --- | --- |
| none | ok | 0 | 0 | n/a |
@@tasks
# Tasks: keep
- [ ] 1. Keep query
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - Keeps query; acceptance matrix.
  - _Type: backend_
  - _Requirements: 1.1_
## Task Dependency Graph
```json
{ "waves": [ { "id": 0, "tasks": ["1"] } ], "after": {} }
```
## Constitution Check
- 1. pass: none
- 2. pass: N/A
- 3. pass: N/A
- 4. pass: one
- 5. pass: N/A
- 6. pass: one
@@grill
# Grill: keep
### Q1. Once?
**Recommended.** Once.
**Answer.** Request wins.
**Change.** Requirement 1 criterion 1.1.
### Q2. Hosts?
**Recommended.** Out.
**Answer.** Hosts out.
**Change.** Requirement 1 criterion 1.1.
### Q3. Module?
**Recommended.** One.
**Answer.** Redirect.
**Change.** contracts/core.md interface.
````

## Lean artifact budget

Keep heavy artifacts at or below 2200 words (target 1500-2200); stop when `check --all` passes.

## Compact checklist

- No placeholder survives a finished block.
- Never write a source path or `file:line` in `## Behaviour`/`## Acceptance` or requirement prose
  (`PROSE_PATH` critical); cite source facts only in `## Verification`/`## Diagnosis`/`(check: ...)`
  or task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines; write `enabled or disabled`, never
  `enabled/disabled`. Each file has one writing block naming one observable result and at most five paths.
- A task that changes a closed set updates every place that enumerates it in the same diff, and a
  task that names a count names the values. The project's own binding suite checks it and `check`
  reports `SET_UNVALUED` when a count omits them.

## Facts and the Fact Register

Look facts up with a codebase indexing tool when one is available, else `file:line` reads, tests or
CLI help, citing the source. Every claim is a checked fact with a citation — nothing is invented;
ask the owner or mark it `unknown` with a reason, never guess. A grill decision lives in the
criterion or contract it changes, never only in `grill.md`.
The `## Fact Register` is opt-in, off by default for ordinary feature specs; keep it for a high-risk
or contract-heavy spec (public API/DTO/events, database schema or migrations, money,
auth/permissions, concurrency, data deletion). Anchor facts by file and symbol or token, not by line
number: header `| fact | source |`; source `path#<symbol>` (`src/cli.js#parseArgs`), `cmd: <command>`,
`grill: Q<n>` or `unknown: <reason>`; legacy `path:line` still resolves.

## What it never does

Never reads speclevel source or templates. Never runs a subset as a loop step; never self-approves.

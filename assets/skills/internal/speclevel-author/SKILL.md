---
name: speclevel-author
description: Heavy-lane authoring guide: one author, one check, one finalize.
invocation: internal
---

# Author a specification or a brief

Heavy `spec`: internal reference reached only through a verb; never an entry, never loads itself. `explore-spec` (.speclevel/explore/).

**Never read speclevel source or templates.** Edit only TODO markers in the block file once; never rename or add `@@` markers (`@@intent`, `@@architecture`, `@@contracts/<name>`, `@@tasks`, `@@grill`; light: `@@brief`, `@@tasks`).

## One authoring pass

```text
speclevel new <slug> --source-file <req>
speclevel spec <slug>
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
```

`new` writes a fill-ready skeleton: Fill it once in one response, no redesign, no repository tour. Fill blocks.txt ONCE in one write from scaffold; NEVER run word-count commands or edit blocks just to trim length (word guidance advisory; check does not enforce it); terse first draft; do not deliberate over wording or re-audit every rule; go straight to author -> check -> finalize. `author --file <path>` writes every artifact in one call (`--file -` stdin). Run `check specs/<slug> --all` once (run one whole-specification check); a second `--all` with nothing changed is the only redundant one. Fix only the critical findings it reports, each in the block that owns it, and re-run only while a critical remains. Exit 0 with warnings: `finalize`; never rewrite blocks or re-run author/check for warnings; quality-critical warnings (`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED`) allow ONE targeted fix pass: edit only the named cells, then finalize (no second fix pass). Only exit != 0 (critical) reopens ONE fix turn; record the warn count. `speclevel-format` is loaded only when a `check` finding names a rule; `--only=<artifact>` isolates one finding and is never a loop step.

`finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"` appends one mechanical APPROVED text round to `review.md` (`- mechanical: true`; heading, date, reviewer, verdict, check line) and sets every stage field to `agent`; it refuses a red tree and any status already approved; approval stores `spec_digest`, and proof files and `cmd:` scripts must exist at approval. It writes no human round: the human approves a required stage with `speclevel stage <slug> <stage> --human --note "<why>"` before `start`; an independent non-mechanical APPROVED review is required before `exec` (and `start`), and a mechanical round is never recordable as approval. After status approved, STOP; never run author/check/finalize/stage again unless you run `speclevel stage <slug> <stage> --reopen --note "<why>"` first (returns status to `grilled` and clears approval fields). The stage walk is CLI bookkeeping only: no model turn per stage. `review <slug>` opens the read-only text gate; `review <spec> --close` opens the closing round before `close <slug>`. Keep reasoning and output concise: no repeated loops; cite existing code as `file:line` only in `## Verification`/`## Diagnosis`/`(check: ...)`/task file lines.

## Tests live in the implementation task

A small coherent feature (at most five files across two modules) is ONE task: its `Files:` and `Outputs:` list both the app files and the test files, with `_Tests: yes` in that same task; add a separate test-only task only when the tests cover an independently delivered behaviour. Tests assert behavior not count; baseline lines untouched. Reuse test helpers/harness, never duplicate; compact proportional diff (cut setup duplication, keep assertions); assert normalized/trimmed text or DOM; bugfix: repro failing pre-fix, duplicate/independent items (removing one leaves the other, id preserved), rejected/blank unchanged, toggles/counters, UI-flow in rendered DOM not store calls.

## Compact edge/acceptance matrix

Keep one `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) ONCE in a contract or brief, referenced from the task, never duplicated; replaces prose. Each row names one concrete observable assertion/test. validation precedence (which rule wins on conflict); invalid input (empty, blank, whitespace, case, padding, wrong type); failed operation only with a real rejection (state unchanged); ordering: add, toggle, becomes empty / returns to zero / after the last item, all-done; one item's mutation does not change siblings; repeated toggles; set-to-same-value no-op; atomicity/state preservation on rejected or invalid input; returned id/text preserved; UI flow only when UI is touched, never a UI row in a non-UI spec; when UI is affected state a compact UI/DOM + data-model contract: element/placement/classes/attributes, aria-live, state-to-view mapping, count/remaining text format invariant (exact or normalized/trimmed), view-state/rounding edges, empty vs all-done vs zero items.length==0, blank/whitespace submit, last-item transition, unchanged existing behaviour. Boundaries rows are real behavioral rows (normalize, refusal, after-state), never filler none/none: input/refusals concrete; normalize exactly none, trim, trim+lower, number or exact: <values>; after is unchanged, unchanged <target>, resets <target>, keeps <target>, navigates <target> or defaults to <value>, NO colon after the keyword, e.g. | blank submit | none | none | unchanged p.empty |. `## Constitution Check` gives one-line evidence or N/A with reason, not bare numbers/pass. Each non-N/A matrix or edge cell carries `(observable: ...)` or `(check: ...)`; `n/a` allowed.

## Block and task grammar

Criteria carry `(check: <file> > <test name fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`. Write (check: path/to/file.test.ts > test name); no backticks around the whole check value. Behaviour criteria name a real executable behavioural proof: static source-text token checks, grep or regex source scans, and worker-authored check scripts that cannot fail are not proofs. Every non-optional task needs `_Verify:` exercising the behaviour; a `(check: cmd: ...)` script absent at approval, running 0 tests or only `speclevel check` is not a proof; `_Tests: no` needs an executable runtime or headless check, or a recorded human-approved waiver. `owner semantic review still pending` is never an approval note. A task is `- [ ] N. <imperative title>` with `Files:`, `Outputs:`, `Inputs:`, `Modifies:`, `_Type:`, `_Requirements:`, `_Tests:`, `_Verify: \`<command>\``. `tasks.md` ends with `## Task Dependency Graph`.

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
{ "waves": [{ "id": 0, "tasks": ["1"] }], "after": {} }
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
**Change.** 1.1.
### Q2. Hosts?
**Recommended.** Out.
**Answer.** Hosts out.
**Change.** 1.1.
### Q3. Module?
**Recommended.** One.
**Answer.** Redirect.
**Change.** contracts/core.md.
````

## Lean artifact budget

Keep heavy artifacts at or below 2200 words (target 1500-2200); stop when `check --all` passes.

## Compact checklist

- No placeholder survives a finished block.
- Never write a source path or `file:line` in `## Behaviour`/`## Acceptance` or requirement prose (`PROSE_PATH` critical); cite source facts only in `## Verification`/`## Diagnosis`/`(check: ...)` or task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines; write `enabled or disabled`, never `enabled/disabled`. Each file has one writing block and at most five paths.
- A task that changes a closed set updates every place that enumerates it in the same diff, and a task that names a count names the values. The project's own binding suite checks it and `check` reports `SET_UNVALUED` when a count omits them.

## Facts and the Fact Register

Use a codebase indexing tool when one is available, `file:line` reads, tests or CLI help, citing the source. Every claim is a checked fact with a citation; nothing is invented; ask the owner or mark it `unknown` with a reason, never guess. A grill decision lives in the criterion or contract it changes, never only in `grill.md`. The `## Fact Register` is opt-in, off by default for ordinary feature specs; for a high-risk or contract-heavy spec (public API/DTO/events, database schema or migrations, money, auth/permissions, concurrency, data deletion), anchor facts by file and symbol or token, not by line number: header `| fact | source |`; source `path#<symbol>` (`src/cli.js#parseArgs`), `cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`; legacy `path:line` still resolves.

## What it never does

Never reads speclevel source or templates. Never runs a subset as a loop step; never self-approves.

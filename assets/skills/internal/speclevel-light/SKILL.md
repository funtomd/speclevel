---
name: speclevel-light
description: Light lane.
invocation: internal
---

# The light brief

Opened by `speclevel task <slug>` or `speclevel fix <slug>`; internal reference, reached only through a verb, never an entry; opens this skill only and creates no directory; ten model turns. **Never read speclevel source or templates.** Edit only TODO markers in `blocks.txt`; keep `@@brief`, `@@tasks`, optional `@@grill`.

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

Fill blocks.txt ONCE in one write from scaffold; fill the scaffolded block file once in one response; no redesign, no repository tour; NEVER run word-count commands or edit blocks just to trim length (advisory; check does not enforce it); terse first draft; do not deliberate over wording or re-audit every rule; go straight to author -> check -> finalize. `author` writes all blocks once; `check` runs once; fix only the critical findings it reports in the block that owns each one, re-running only while a critical remains. Exit 0 with warnings: `finalize`; never rewrite blocks or re-run author/check for warnings; quality-critical warnings (`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED`) allow ONE targeted fix pass editing only owning cells (never whole artifacts) then finalize regardless (no second fix pass). A critical reopens ONE fix turn; only a critical reopens an edit round; record warn count. `finalize` appends one mechanical APPROVED text round (`- mechanical: true`) and records the agent stage and approval fields in one call; it refuses a red tree and stores `spec_digest` (proof files and `cmd:` scripts must exist at approval). It writes no human round: the human approves the required stage with `speclevel stage <slug> requirements --human --note "<why>"`, and independent review is required before `exec` (and `start`); a mechanical round is never recordable as approval. After status approved, STOP; never run author/check/finalize/stage again unless editing: run `speclevel stage <slug> requirements --reopen --note "<why>"` first (resets status to `grilled`, clears approval fields). The stage walk is CLI bookkeeping, not a model turn per stage. Load `speclevel-format` (load that reference only when a `check` finding names a rule). Keep reasoning concise, no repeated loops. Brief <=600 words; stop once `check --all` passes.

## Bug flow

`speclevel new <slug> --kind bug --source-file <req>` scaffolds `brief.md` typed `type: bug` with `## Diagnosis` (`- Command:`, `- Exit: 1`, `- Observed:`, `file:line`); never guess a path or a line. Bugfix tests are proportionate and helper-based: reported repro failing pre-fix, boundary variants (trim, blank, duplicates), invalid-input state unchanged, repeated/ordered transitions, UI flow when affected, duplicate/independent items (removing one duplicate leaves the other, id preserved), rejected/blank input leaves state unchanged, repeated toggles/counters; a UI-flow bug ticks/removes the duplicate in rendered DOM, not only store calls.

## Edge/acceptance matrix

One `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) ONCE, referenced from the task, never duplicated; each row names one concrete observable assertion/test; replaces filler. validation precedence (which rule wins on conflict); invalid input (empty, blank, whitespace, case, padding, wrong type); failed operation/failed-operation/atomicity row only with a real rejection (state unchanged); ordering (add, toggle, becomes empty / returns to zero / after the last item; all-done vs items.length, last-item transition, blank submit, empty state; one item's mutation does not change siblings; repeated toggles; set-to-same-value no-op); atomicity/state preservation on rejected or invalid input; returned id/text preserved; UI flow only when UI is touched, never a UI row in a non-UI spec. When UI is affected `## Behaviour` carries an explicit UI/DOM + data-model contract from actual behaviour: DOM/placement/attribute contract (element/class/text/order/aria-live per state), element/placement/classes/attributes, state-to-view mapping, count/remaining text format invariant (exact or normalized/trimmed), view-state/rounding edges, empty vs all-done vs zero items (items.length==0), blank/whitespace submit, last-item transition, unchanged existing behaviour. Whitespace rejection is a validation/blank-submit row, never filler; no dubious rows; avoid unrelated pre-existing-behavior assertions widening the diff. Boundaries rows are real behavioral rows (normalize, refusal, after-state), never filler none/none: input/refusals concrete; normalize exactly none, trim, trim+lower, number or exact: <values>; after unchanged, unchanged <target>, resets <target>, keeps <target>, navigates <target> or defaults to <value>, NO colon after the keyword, | blank submit | none | none | unchanged p.empty |. `## Constitution Check`: one-line evidence or N/A with reason, not bare numbers/pass. Deletion (delete/remove/purge/truncate/destroy/unlink/wipe + object) fires `KIND_UNDERSTATED` in light even for UI transitions; say becomes empty / returns to zero / after the last item; deleting persisted data needs heavy. tests assert behavior not count; baseline lines untouched. Tests: inspect existing tests/helpers, reuse render/TestBed/DOM harness helper, never duplicate an equivalent; append focused tests at end of the existing test file (new file only if clearly needed); compact diff roughly proportional to the change (no hard cap cutting coverage; cut setup duplication, keep assertions); compare normalized/trimmed text or DOM structure where markup pads whitespace.

## Brief and task grammar

`State: open`; `## Behaviour`; `## Acceptance` (`(check: <file> > <test fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`); write (check: path/to/file.test.ts > test name); no backticks around the whole check value; behaviour criteria name a real executable behavioural proof (static source-text/grep checks and worker-authored check scripts that cannot fail are not proofs); every non-optional task needs `_Verify:` exercising the behaviour; `## Boundaries` (`| input | normalize | refusals (in order) | after |`); Every clause of `source:` answered. Never write a source path or `file:line` in `## Behaviour`/`## Acceptance` prose (`PROSE_PATH` critical); cite facts only in `## Verification`/`## Diagnosis`/(check: ...)/task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines; write `enabled or disabled`, never `enabled/disabled`: slash token reads as a path and fires `PROSE_PATH`.

`tasks.md`: `- [ ] N. <imperative title>`; `Files:`, `Outputs:`, `Inputs:`, `Modifies:`, `_Type:`, `_Requirements:` bare `## Acceptance` item numbers from the brief (`1, 2, 3`), never `1.1` (e.g. `- _Requirements: 1, 2_`; `COVERAGE_UNCOVERED_REQUIREMENT`), `_Tests:`. Tests live in the implementation task: a small coherent feature (at most five files across two modules) is one task whose `Files:` and `Outputs:` list the app and test files with `_Tests: yes`; add a test-only task only when tests cover an independently delivered behaviour. Never write bare `- 1. pass`, `- 3. pass`, `- 4. pass`.

## Example

````text
@@brief
# Brief: k
State: open
Questions: none — x.
## Behaviour
K.
## Acceptance
1. WHEN q THEN keep (check: `test/link.test.js` > q).
## Acceptance Matrix
| category | concrete assertion/test | proof (observable/check) |
## Boundaries
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| a | trim | none | keeps k |
| b | trim+lower | none | keeps k |
## Out of Scope
- z
## Verification
npm test
@@tasks
# Tasks: k
- [ ] 1. K
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - K; acceptance matrix.
  - _Type: backend_
  - _Requirements: 1_
## Task Dependency Graph
```json
{"waves":[{"id":0,"tasks":["1"]}]}
```
## Constitution Check
- 1. pass: x
- 3. pass: x
- 4. pass: x
````

## Facts

codebase indexing tool when one is available, `file:line` reads, tests or CLI help, citing the source; each claim is a checked fact with a citation; nothing is invented; ask the owner or write an inline `unknown` note in the brief, never guess. `## Fact Register` section is opt-in and off by default for light briefs, for a high-risk or contract-heavy change, anchoring each fact by file and symbol or token (for example `src/cli.js#parseArgs`), never by line number; no heavy artifact or new required section; `review` stays an independent read-only protective gate.

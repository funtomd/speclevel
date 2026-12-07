# Implementation Plan: seams

Mode: stabilize

## Overview

The checker, its catalogue row, its subset and the section list first, because everything else hangs on them.
Then three tasks in parallel: the executor's rule, the review's rule, and the template with its fixture. No
command surface changes, so the unit is proved by the checkers' tests, the two skill texts and one fixture.

## Tasks

- [ ] 1. The seam checker, its catalogue row, the subset and the section list
  - Files: `src/checker/seams.js`, `src/checker/architecture.js`, `src/findings.js`, `src/checker/index.js`, `src/commands/check.js`, `test/checker/seams.test.js`, `test/checker/architecture.test.js`, `test/commands/check-subset.test.js`
  - Outputs: `src/checker/seams.js`, `src/checker/architecture.js`, `src/findings.js`, `src/checker/index.js`, `src/commands/check.js`, `test/checker/seams.test.js`, `test/checker/architecture.test.js`, `test/commands/check-subset.test.js`
  - Inputs: `src/findings.js`, `src/tree.js`
  - A seam is a numbered heading with four fields: a missing field, a heading off the shape, a repeated number or a status outside the pair is reported at the offending heading line, and the `none` form or an empty body is handled by its own rule.
  - The section is demanded only of a specification that declares its lane, so a specification written before the lane format keeps the base section set and carries no warning it cannot fix.
  - The catalogue gains the row through `makeFinding`, the checker is wired into the report, and the `seams` subset joins the check vocabulary with its own exit code for an unknown specification.
  - The tests cover a block with no misses line, an unknown status, two blocks where one is valid, a repeated number, the `none` form, an empty section, and the subset running alone.
  - _BlockedBy: none_
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
  - _Tests: mvp_

- [ ] 2. The executor's seam rule
  - Files: `assets/skills/internal/speclevel-execute/SKILL.md`, `test/skill-execute.test.js`
  - Outputs: `assets/skills/internal/speclevel-execute/SKILL.md`, `test/skill-execute.test.js`
  - Inputs: `specs/seams/contracts/seams.md`
  - Before it writes a test the skill reads the seam the behaviour sits on; an unconfirmed seam stops the task with its own refusal code, the seam named, and the task released rather than marked done.
  - A task of a specification that declares its lane carries a `seams` array on its report row, holding one `<n> <status>` entry per seam its tests rely on; a specification with no seam section carries no such field, so a light task's row is unchanged.
  - The test reads the text for the stop, the release, the named seam, the report field and its absence.
  - _BlockedBy: 1_
  - _Type: docs_
  - _Requirements: 2.1, 2.2_
  - _Tests: mvp_

- [ ] 3. The review's seam rule
  - Files: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Outputs: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Inputs: `specs/seams/contracts/seams.md`
  - The merge pass answers two rubric questions and records both whether they pass or fail: whether each misses line names a blind spot the seam can produce, and whether a `none` section contradicts a task that declares owning tests.
  - A failing answer is a blocker citing the heading line or the `none` line; the blocker is ranked with the others and the answer still ends with the base verdict line.
  - The test reads the text for the two questions, the citation forms, the pass that owns them and the statement that neither is a `principles.md` rule.
  - _BlockedBy: 1_
  - _Type: docs_
  - _Requirements: 3.1, 3.2_
  - _Tests: mvp_

- [ ] 4. The seam section template, the block skeleton and the fixture
  - Files: `assets/templates/architecture.md`, `assets/blocks/seam.md`, `test/templates.test.js`, `test/fixtures/seam-incomplete/`, `test/fixtures.test.js`
  - Outputs: `assets/templates/architecture.md`, `assets/blocks/seam.md`, `test/templates.test.js`, `test/fixtures/seam-incomplete/`, `test/fixtures.test.js`
  - Inputs: `src/checker/seams.js`
  - The architecture template carries the section with one example block and the `none` form with its reason, and the block skeleton carries the four fields with a placeholder where the author must decide.
  - The fixture is one directory holding the specification files and the expected codes with their lines, so the catalogue completeness test keeps passing with the new row; the path is named concretely rather than as a glob, so no task claims a pattern whose expansion the checker cannot see.
  - _BlockedBy: 1_
  - _Type: docs_
  - _Requirements: 1.2, 1.3_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane", "verb-surface", "blocked-frontier"],
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2", "3", "4"], "dependsOn": [0] }
  ],
  "after": {}
}
```

## Notes

**Spec-level dependency, name by name.** `dependsOn` lists four specifications and each is a file this unit
edits:

- `speclevel-mvp` — the base format: the architecture checker, the finding catalogue, the check dispatcher, the
  execution skill and the review skill all come from it.
- `light-lane` — created `assets/templates/architecture.md` and `assets/blocks/`, which task 4 extends with the
  seam section and the seam skeleton. It did not create an architecture for a light specification, and this unit
  assumes none.
- `verb-surface` — renamed the two skills into `assets/skills/internal/speclevel-execute/` and
  `assets/skills/internal/speclevel-review/`, which are the exact paths tasks 2 and 3 edit.
- `blocked-frontier` — added the `_BlockedBy:` field this unit's tasks declare.

**Effect on existing specifications.** Every specification in this repository that declares `kind: heavy`
already carries a `## Seams` section, so this unit adds no warning to any of them; the frozen base specification
declares no `kind` and is exempt by the rule. That is verified against the tree, not assumed.

**Debt recorded, not hidden.** The frozen catalogue's `ARCH_MISSING_SECTION` sentence enumerates the five base
sections; a sixth is required here for a declared lane. The base specification is frozen and no task in this
unit may edit it, so the extension lives in `contracts/seams.md` and the stale sentence is debt for whoever next
owns that file. No task in this unit touches it.

**Why the code is `warn`.** The base contract reserves `critical` for a broken machine-readable contract and uses
`warn` for incomplete metadata, with `TASK_NO_TYPE` and `TASK_NO_TESTS` as the precedent. A malformed seam block
is unreadable metadata, not a broken contract, so the unit adds no severity exception.

**Why the fixture path is not a glob.** `test/fixtures/**` would name a pattern whose expansion neither
`TASK_NO_FILES` nor `TASK_DUPLICATE_OUTPUT` can compare; the task names one directory instead.

**Task type.** Task 4 is `docs` because it writes templates and one fixture directory, which is the precedent
set by the template task of `light-lane`; the repository's asset tasks are documentation.

**Deferred.** The repository README is updated once, by the last unit of the split. The light lane's brief, the
frontier, the register and the review mode are other units' work.

**Verification.** Every task runs the repository test command and the check over both specification trees; the
concurrency stays at four.

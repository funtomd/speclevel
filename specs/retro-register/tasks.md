# Implementation Plan: retro-register

Mode: stabilize

## Overview

The two grammars first, because both the verbs and the two readers consume their models; then the two verbs that
print a retro and stamp an application; then the two skill readers; then the templates and the fixtures. The
end-to-end run closes it by proving that a stamp touches one line and one commit, and that a mechanical finding
without a rule id fails the check.

## Tasks

- [ ] 1. The retro checker, its subsets and the dispatcher
  - Files: `src/checker/retro.js`, `src/checker/index.js`, `test/checker/retro.test.js`, `test/commands/check-subset.test.js`
  - Outputs: `src/checker/retro.js`, `src/checker/index.js`, `test/checker/retro.test.js`, `test/commands/check-subset.test.js`
  - Inputs: `src/findings.js`, `src/checker/amendments.js`, `specs/retro-register/contracts/amendments.md`
  - A finding is a numbered block of four bold lines: kind from the closed pair, evidence, proposal, and an applied line once it is stamped; the shape a kind does not allow is a critical finding.
  - A mechanical finding without a rule id is invalid, and a judgement finding without a question is invalid for the same reason; a missing evidence line or an empty retro is advice, not a malformed block.
  - The checker writes no file, a specification without a retro produces nothing, and this task owns `src/checker/index.js` for both new checkers and both subsets.
  - _BlockedBy: 2_
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
  - _Tests: mvp_

- [ ] 2. The rejected-register checker
  - Files: `src/checker/amendments.js`, `test/checker/amendments.test.js`
  - Outputs: `src/checker/amendments.js`, `test/checker/amendments.test.js`
  - Inputs: `src/findings.js`, `specs/retro-register/contracts/amendments.md`
  - A record is one file with a rejected heading, the request, the date and the author of the refusal, the reason, and the reopen line when one is known.
  - A record with no reason, no date or no author is critical — any one of the three — and a missing reopen line is a warning, because some refusals are final for a reason that is the non-goal itself.
  - A specification without the directory produces nothing, and the checker writes no file.
  - _BlockedBy: none_
  - _Type: backend_
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_
  - _Tests: mvp_

- [ ] 3. The `retro` and `amend apply` verbs
  - Files: `src/commands/retro.js`, `src/commands/amend.js`, `src/cli.js`, `src/verbs/table.json`, `test/commands/retro.test.js`, `test/commands/amend.test.js`, `test/verbs.test.js`
  - Outputs: `src/commands/retro.js`, `src/commands/amend.js`, `src/cli.js`, `src/verbs/table.json`, `test/commands/retro.test.js`, `test/commands/amend.test.js`, `test/verbs.test.js`
  - Inputs: `src/checker/retro.js`, `src/verbs.js`, `src/git.js`, `specs/retro-register/contracts/amendments.md`
  - The retro verb prints one row per finding with its number, kind, state and proposal, and the two edits a mechanical proposal needs; a specification with no retro prints nothing and exits zero, an unknown slug exits two.
  - The apply verb writes one applied line, rewrites that one line and commits exactly one path; an unknown or already applied index is a usage error, a dirty tree is a dirty refusal, and git absent or a failed commit is a git error with the file restored.
  - Both verbs join the table with their arguments, preconditions, artifacts and exit codes, and the row-for-row test covers them.
  - _BlockedBy: 1_
  - _Type: backend_
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - _Tests: mvp_

- [ ] 4. The register in the grill skill
  - Files: `assets/skills/internal/speclevel-grill/SKILL.md`, `test/skill-grill.test.js`
  - Outputs: `assets/skills/internal/speclevel-grill/SKILL.md`, `test/skill-grill.test.js`
  - Inputs: `specs/retro-register/contracts/amendments.md`
  - The skill reads every record of the specification before its first question, and refuses a change already refused without new evidence with its own refusal code and the record named.
  - A phrasing that misroutes becomes a mechanical retro finding whose rule id is `RESOLVE_TO_<VERB>`; the skill never edits the phrase table itself.
  - The test reads the text for the register step, the refusal, the id template, the phrase rule and the new-evidence condition.
  - _BlockedBy: 2_
  - _Type: docs_
  - _Requirements: 4.1, 5.1_
  - _Tests: mvp_

- [ ] 5. The register in the review skill
  - Files: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Outputs: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Inputs: `specs/retro-register/contracts/amendments.md`
  - The pass reads the register before it judges, and a blocker that repeats a refused change without new evidence names the record it repeats.
  - The verdict line and the ranking are the base ones, unchanged, and the round records the register it read.
  - _BlockedBy: 2_
  - _Type: docs_
  - _Requirements: 4.2_
  - _Tests: mvp_

- [ ] 6. The two templates, the block skeletons and the fixtures
  - Files: `assets/templates/retro.md`, `assets/templates/amendments/rejected.md`, `assets/blocks/retro-finding.md`, `assets/blocks/amendment.md`, `test/templates.test.js`, `test/fixtures/retro-invalid/`, `test/fixtures/amendment-invalid/`, `test/fixtures.test.js`
  - Outputs: `assets/templates/retro.md`, `assets/templates/amendments/rejected.md`, `assets/blocks/retro-finding.md`, `assets/blocks/amendment.md`, `test/templates.test.js`, `test/fixtures/retro-invalid/`, `test/fixtures/amendment-invalid/`, `test/fixtures.test.js`
  - Inputs: `src/checker/retro.js`, `src/checker/amendments.js`
  - The retro template carries one mechanical and one judgement finding with their four lines, including the applied line as an optional one, and the rejected template carries one record with its reopen line.
  - Each block skeleton states what its field must hold and carries a placeholder where the author must decide; the two fixture directories hold the files and the expected codes with their lines, one directory per family and named concretely.
  - _BlockedBy: 1, 2_
  - _Type: docs_
  - _Requirements: 1.1, 3.1_
  - _Tests: mvp_

- [ ] 7. End to end of a refusal and a stamp
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `src/commands/amend.js`, `src/commands/retro.js`, `src/checker/index.js`
  - In a temporary repository: a retro finding is stamped applied, the file shows one changed line and the commit holds one path, and a second stamp on the same finding is refused without touching the file.
  - A mechanical finding without a rule id fails the check at its line, and a register record without a reason fails it at its own, so both graders of this unit are visible end to end.
  - _BlockedBy: 3, 4, 5_
  - _Type: backend_
  - _Requirements: 2.1, 3.2_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane", "verb-surface", "blocked-frontier", "seams"],
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3", "4", "5"], "dependsOn": [0] },
    { "id": 2, "tasks": ["6", "7"], "dependsOn": [1] }
  ],
  "after": { "1": ["2"] }
}
```

## Notes

**Spec-level dependency.** `dependsOn` names the base specification, the light lane, the surface (whose table
gains two rows and whose namespaced skills this unit extends), the frontier unit (whose plan the check subsets
read) and the seams unit (whose reviewer this unit extends a second time). All five are total.

**Order in the split.** Fifth of six. The lightweight review mode follows.

**Shared files and single owners.** Task 2 owns the register checker and its test, and task 1 owns
`src/checker/index.js`, where both new checkers and both subsets are wired; task 1 imports task 2's module, which
is why the graph declares `"1": ["2"]` rather than leaving a same-wave consumption undeclared. Task 3 owns the two
command modules and the table rows. Tasks 4 and 5 own one skill text each. Task 6 owns the templates and the two
fixture directories; task 7 owns `test/e2e.test.js` and writes its own temporary retro, so it needs no edge to
task 6.

**Why `amend apply` does not write the rule.** A catalogue row and a fixture are code; writing them from a command
would make the tool a code generator, which the base format excludes. The verb records the application a person
performed and prints the two edits the rule needs.

**Why the grill refusal is not in the error table as a finding.** `makeFinding` takes severity from the catalogue,
and no catalogue entry exists or should exist for a refusal: the grill is an agent asset with no process exit
status. The refusal is listed with its condition in the contract's skill-refusal row and asserted by the skill
test, not by a fixture.

**Test policy.** The base format declares the policy with `Mode:` and with `_Tests:` on every task; it has no
top-level `_Tests:` field, and this unit adds none. Every task declares `_Tests: mvp`, with no exception.

**Deferred.** The repository README is updated once, by the last unit of the split.

**Verification.** Every task runs the repository test command and the check over both specification trees; the
concurrency stays at four.

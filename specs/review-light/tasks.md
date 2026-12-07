# Implementation Plan: review-light

Mode: stabilize

## Overview

The mode first, because the round's shape follows it; then the checker's round for a light specification;
then the worked example that proves the mode on a real tree; then the documentation that links it and the
end-to-end run that closes the split.

## Tasks

- [ ] 1. The light mode of the reviewing skill
  - Files: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Outputs: `assets/skills/internal/speclevel-review/SKILL.md`, `test/skill-review.test.js`
  - Inputs: `specs/review-light/contracts/review-light.md`
  - The skill selects the mode from the lane and runs one read-only pass in the light lane, opening with the mechanical line and asking its four questions over the brief, the diff, the register and the rounds.
  - Blockers are ranked first and cited by line, an uncited one is dropped, the answer ends with one verdict line, and a delta round is refused with its own code without replacing the verdict or closing a round.
  - The heavy lane keeps its per-artifact pass and its merge pass, and the test reads the text for both modes.
  - _BlockedBy: none_
  - _Type: docs_
  - _Requirements: 1.1, 1.2, 1.3, 2.2, 3.1, 3.2, 4.1_
  - _Tests: mvp_

- [ ] 2. The round of a light specification
  - Files: `src/checker/review.js`, `test/checker/review.test.js`
  - Outputs: `src/checker/review.js`, `test/checker/review.test.js`
  - Inputs: `src/findings.js`, `src/frontmatter.js`, `specs/review-light/contracts/review-light.md`
  - A round carries its number, date, agent, model and verdict in either lane, numbered strictly upward, and an earlier round is never edited.
  - The mode is recorded on the round, so a reader can tell a one-pass review from a fan-out one without opening the skill.
  - _BlockedBy: none_
  - _Type: backend_
  - _Requirements: 2.1, 2.3_
  - _Tests: mvp_

- [ ] 3. The worked light example
  - Files: `examples/todo-cli/specs/fix-order/brief.md`, `examples/todo-cli/specs/fix-order/retro.md`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`
  - Outputs: `examples/todo-cli/specs/fix-order/brief.md`, `examples/todo-cli/specs/fix-order/retro.md`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`
  - Inputs: `assets/templates/brief.md`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - A real defect in the example's store, written as a light specification in Russian like the rest of that example: the diagnosis records the command that fails and its exit code, the acceptance states the visible effect, the verification runs what the criterion names.
  - The fix lands in the example's code and its own test, and the specification ships with its state line done and the shipped commit recorded.
  - The retro carries one mechanical finding that proposes the rule the defect class needs and one judgement finding that proposes a review standard, and neither is applied; the deviations file gains the row that records the light specification beside the heavy one.
  - _BlockedBy: 1, 2_
  - _Type: backend_
  - _Requirements: 5.2_
  - _Tests: mvp_

- [ ] 4. The documentation of the split
  - Files: `README.md`, `docs/lanes.md`, `test/readme.test.js`
  - Outputs: `README.md`, `docs/lanes.md`, `test/readme.test.js`
  - Inputs: `examples/todo-cli/specs/fix-order/brief.md`, `specs/verb-surface/contracts/cli.md`
  - The README states the two lanes, names the table that decides between them, shows the verb surface with its resolved line, and gives the state report and the step command as the deterministic fallback.
  - The lane page carries the lane rules, the brief grammar, the diagnostic gate, the frontier, the seams and the register, each with the command that demonstrates it, and links the worked example.
  - The test reads both for those facts and fails on an adjective where a number or a command belongs.
  - _BlockedBy: 3_
  - _Type: docs_
  - _Requirements: 5.1, 5.2, 5.3_
  - _Tests: mvp_

- [ ] 5. End to end of both lanes
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `src/checker/index.js`, `examples/todo-cli/specs/fix-order/brief.md`
  - In a temporary repository: a light specification is reviewed in one round, its verdict lands in the frontmatter and in the round, and it is shipped; a heavy one keeps its fan-out shape.
  - A light specification asked for a delta round is refused with its own code and keeps its verdict, and the example's light specification checks green beside the heavy one.
  - _BlockedBy: 1, 2, 3_
  - _Type: backend_
  - _Requirements: 1.1, 3.1_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane", "verb-surface", "blocked-frontier", "seams", "retro-register"],
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3"], "dependsOn": [0] },
    { "id": 2, "tasks": ["4", "5"], "dependsOn": [1] }
  ],
  "after": {}
}
```

## Notes

**Spec-level dependency.** `dependsOn` names all five earlier units and the base specification: this unit
documents them, exercises the brief they define, and writes the review mode over the reviewer they extended.
Every name is total, so this unit is the last of the split and starts only when the other five are merged.

**Order in the split.** Sixth of six. With it the split is closed: the documentation deferred by every earlier
unit lands here, and the README is edited once.

**Shared files and single owners.** The review skill is edited by task 1 alone; the review checker by task 2.
The example is one task with its own file set, and the documentation task links it rather than repeating it.

**Why the example is here and not in the light lane unit.** The example is evidence about the whole split: it
uses the brief, the diagnostic gate, the retro and the review mode together. Written earlier it would have
been rewritten by each later unit.

**Verification.** Every task runs the repository test command and the check over both specification trees and
the example; the concurrency stays at four.

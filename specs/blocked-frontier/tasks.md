# Implementation Plan: blocked-frontier

Mode: stabilize

## Overview

The parser learns the field first, the checker second, and then the consumers: the plan, the claim with the
executor, and the graph's specification order. The fixtures close the new codes and the end-to-end run proves
that a blocked task is refused, released by its sibling, and dispatched without a wave boundary.

## Tasks

- [ ] 1. The declared blocker in the marker parser
  - Files: `src/markers.js`, `test/markers.test.js`
  - Outputs: `src/markers.js`, `test/markers.test.js`
  - Inputs: `src/findings.js`
  - The one parser reads `_BlockedBy:` from a task block and from `brief.md`: a comma-separated list or the word none, exposed sorted numerically so two runs of the plan agree.
  - A brief's ids keep their `<spec>#<task>` shape as given; the parser reports them and leaves the resolution of a specification to the caller that can see the tree.
  - A malformed value is reported by the caller, never thrown by the parser.
  - _BlockedBy: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: mvp_

- [ ] 2. The declared-blocker checker
  - Files: `src/checker/blockedby.js`, `test/checker/blockedby.test.js`
  - Outputs: `src/checker/blockedby.js`, `test/checker/blockedby.test.js`
  - Inputs: `src/markers.js`, `src/checker/graph.js`, `src/tree.js`, `specs/light-lane/contracts/brief.md`
  - A declared blocker that names no task is critical, a task that declares itself is critical, and a set of declared edges that closes a cycle with the derived ones is critical.
  - An edge that points at a task in a later wave contradicts the order the file states and is critical; an edge the waves already imply is not a duplicate and produces nothing.
  - A brief's identifiers are read as a specification and a task through the tree port, and either half missing is the same unknown-task finding; the checker itself never reads a directory.
  - The test covers a forward edge, a self edge, a two-step cycle, a cycle that runs through the wave order, an unknown specification, and a clean declaration.
  - The checker is wired into the report by the task that owns the dispatcher, so this task ships the module and its unit test only.
  - _BlockedBy: 1_
  - _Type: backend_
  - _Requirements: 1.2, 1.3, 1.4_
  - _Tests: mvp_

- [ ] 3. The frontier plan
  - Files: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Outputs: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Inputs: `src/markers.js`, `src/checker/graph.js`, `src/checker/blockedby.js`
  - The plan carries `waves`, `tasks`, `frontier` and `next`; each task carries its number, title, wave, state, the union of derived and declared blockers, and the open subset, with every list sorted numerically.
  - A manual task is never in the frontier, a task blocked by an open manual task is reported with that dependency, and a plan with nothing ready returns an empty frontier and a null next.
  - The single task of a light specification appears in the same shape, with the brief's declared set as its blockers.
  - The test covers a wave where one task finished and its sibling did not, a declared edge inside a wave, a brief's task, numeric ordering of `2` before `10`, and a fully done specification.
  - _BlockedBy: 1, 2_
  - _Type: backend_
  - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - _Tests: mvp_

- [ ] 4. The started refusal and the open-blocker refusal
  - Files: `src/commands/claim.js`, `assets/skills/internal/speclevel-execute/SKILL.md`, `test/commands/claim.test.js`, `test/skill-execute.test.js`
  - Outputs: `src/commands/claim.js`, `assets/skills/internal/speclevel-execute/SKILL.md`, `test/commands/claim.test.js`, `test/skill-execute.test.js`
  - Inputs: `src/lifecycle.js`, `src/commands/plan.js`
  - A claim on a specification whose status is `draft`, `grilled` or `approved` is refused with its own code and exit one, in both lanes, and nothing is written.
  - The execution skill keeps the base algorithm — the task comes from the plan, the claim comes before the code — and adds one refusal: a task whose declared blocker is open stops with its own code, the open ids named, and the task released.
  - The skill names itself `speclevel-execute`, the namespaced name that replaces the base contract's `execute-spec`; the directory is the convention and the frozen contract keeps its historical name.
  - _BlockedBy: 3_
  - _Type: backend_
  - _Requirements: 3.1, 3.2_
  - _Tests: mvp_

- [ ] 5. The specification order in the graph
  - Files: `src/checker/deps.js`, `src/checker/index.js`, `test/checker/deps.test.js`, `test/checker/index.test.js`
  - Outputs: `src/checker/deps.js`, `src/checker/index.js`, `test/checker/deps.test.js`, `test/checker/index.test.js`
  - Inputs: `src/tree.js`, `src/findings.js`, `src/checker/blockedby.js`, `specs/blocked-frontier/contracts/frontier.md`
  - A top-level `dependsOn` names specifications that must be merged first; a name that resolves to no specification is critical, and the names are read through the tree port rather than by the checker itself.
  - A cycle among specifications is critical, reported once per specification with the cycle named; a graph without the key produces nothing, and the `dependsOn` of a wave keeps its base meaning.
  - This task owns `src/checker/index.js` for the whole unit: it wires both new checkers — the declared blocker and the specification order — into the report and their subsets into the dispatcher, which is why no earlier task edits that file.
  - The test covers an unknown name, a two-specification cycle, a valid pair, the absent key, and that a wired report carries a blocker finding.
  - _BlockedBy: 2_
  - _Type: backend_
  - _Requirements: 4.1, 4.2, 4.3_
  - _Tests: mvp_

- [ ] 6. Fixtures for the six new codes
  - Files: `test/fixtures/blocked-by/`, `test/fixtures/spec-deps/`, `test/fixtures.test.js`
  - Outputs: `test/fixtures/blocked-by/`, `test/fixtures/spec-deps/`, `test/fixtures.test.js`
  - Inputs: `src/checker/index.js`
  - One fixture directory per family, each holding the specification files and the expected codes with their lines, so the catalogue completeness test finds a producer for every new code.
  - The blocker family covers the unknown id, the self edge, the cycle and the forward edge; the dependency family covers an unknown name and a two-specification cycle.
  - _BlockedBy: 5_
  - _Type: backend_
  - _Requirements: 1.2, 1.3, 4.1, 4.2_
  - _Tests: mvp_

- [ ] 7. End to end of readiness
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `src/commands/plan.js`, `src/commands/claim.js`
  - In a temporary repository: a task blocked by an open sibling is refused, the sibling finishes, and the blocked task is then dispatched without a new wave beginning.
  - A claim on a specification that was never started exits one, and the plan of a light specification reports its single task with the brief's declared set.
  - _BlockedBy: 3, 4, 5_
  - _Type: backend_
  - _Requirements: 2.1, 3.2_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane", "verb-surface"],
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3", "4", "5"], "dependsOn": [0] },
    { "id": 2, "tasks": ["6", "7"], "dependsOn": [1] }
  ],
  "after": { "2": ["1"], "3": ["2"], "4": ["3"] }
}
```

## Notes

**Spec-level dependency.** `dependsOn` names three specifications, each of which provides a file this unit
edits or reads: `speclevel-mvp` (the task grammar, the marker parser, the plan, the claim family and the
execution skill), `light-lane` (the brief whose `_BlockedBy:` line this unit adds, and its contract), and
`verb-surface` (the command surface and the namespaced skill path the refusal lives in).

**Order in the split.** Third of six. The seams, the retro and the register, and the review mode follow.

**Shared files and single owners.** The marker parser (1) is the only reader of the field; the checker (2), the
plan (3) and the claim (4) import it. `src/checker/index.js` is edited by task 5 alone, and that task wires both
new checkers into the report and both subsets into the dispatcher, so a finding produced by task 2 reaches the
check through the one wiring point. The intra-wave edges the graph states exist for exactly that reason: task 2
reads the parser, task 3 reads the checker, task 4 reads the plan.

**Why `D_NOT_READY` is a refusal and not a finding.** At authoring time every task of a later wave is blocked by
an open task by design, so a check finding would keep a specification red until it is finished. The checker
validates what is static, the plan reports what is open, and the executor refuses what is not ready. The code's
base condition is extended, not replaced, and the contract says so where the two documents could disagree.

**Placement of the specification order.** The round fixed six units; cross-specification order ships inside this
one because it validates the same graph the plan reads and reuses the same tree port and cycle machinery, and a
seventh unit would duplicate that reader. The grill records the placement as an assumption of the author, not an
answer of the owner.

**Test policy.** The base format declares the policy with `Mode:` and with `_Tests:` on every task; it has no
top-level `_Tests:` field and this unit adds none. `Mode: stabilize` asks for coverage to be first-class, and the
fixture task (6) is that coverage: it is what makes every new code reachable.

**Fixtures over a glob.** Each fixture is one directory, named concretely, so `TASK_NO_FILES` and
`TASK_DUPLICATE_OUTPUT` can compare what the task declares.

**Deferred.** The repository README is updated once, by the last unit of the split. Seams, the register and the
review mode are other units' work, and the `next` command belongs to `verb-surface`.

**Verification.** Every task runs the repository test command and the check over both specification trees; the
concurrency stays at four.

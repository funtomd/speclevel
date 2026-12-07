# Implementation Plan: light-lane

Mode: stabilize

## Overview

Data and parsers first, then the checkers that judge the new artifact, then the dispatch and the
commands, then the evidence. The trigger table precedes the verdict that reads it, the brief checker
precedes the plan that returns its single task, and the templates precede the creation command that
copies them.

The waves below are a grouping, not a barrier: the plan reports a frontier, and the executor
dispatches whatever is ready. No task in this unit declares a blocker yet; the frontier unit adds the
field, and the tasks below are ordered so that adding it later is a one-line edit per block.

## Tasks

- [ ] 1. The brief's state line in the shared marker parser
  - Files: `src/markers.js`, `test/markers.test.js`
  - Outputs: `src/markers.js`, `test/markers.test.js`
  - Inputs: `src/findings.js`
  - The one parser learns one line: a brief's state value from the closed three, with the owner comment in the shape a task line already uses.
  - The writer rewrites exactly that line and returns every other byte unchanged, so the claim family commits a one-line change in either lane.
  - A malformed value is reported by the caller, never thrown by the parser: the file being read is the input of a person who is still writing it.
  - _Type: backend_
  - _Requirements: 4.7_
  - _Tests: mvp_

- [ ] 2. The trigger table and the lane verdict
  - Files: `src/lanes.js`, `src/lane/triggers.json`, `test/lanes.test.js`
  - Outputs: `src/lanes.js`, `src/lane/triggers.json`, `test/lanes.test.js`
  - Inputs: `specs/light-lane/contracts/lanes.md`
  - The table ships as one data file with one row per trigger class and one pattern list per row; the module reads it and holds no second copy of a pattern.
  - The facts carry the sources they measured, so an unmeasured source is absent rather than zero; a word fact reads the behaviour and acceptance sections of a brief and never the boundary section.
  - The verdict is derived on every call and never stored: declared heavy wins, any fired trigger wins, and a light declaration beside a fired trigger is the understated case.
  - The test compares the data file with the contract table row for row, and proves that a heavier declaration is never a finding.
  - _Type: backend_
  - _Requirements: 2.1, 2.2, 2.3_
  - _Tests: mvp_

- [ ] 3. The prose rule
  - Files: `src/checker/prose.js`, `test/checker/prose.test.js`
  - Outputs: `src/checker/prose.js`, `test/checker/prose.test.js`
  - Inputs: `src/findings.js`
  - A path-shaped token outside its allowed carrier is reported at its line, and a fenced block outside its carrier is reported under its own code.
  - The allowed carriers are the file, output and input lines of a task block, and the verification and diagnosis blocks of a brief; a metadata line is a carrier and prose is not.
  - Pure over text: the module receives a task block or a brief body and returns findings, with no filesystem call and no throw.
  - The test enumerates a path with a directory separator, a path with a known extension, a dotted relative path, and a plain word that only looks like one.
  - _Type: backend_
  - _Requirements: 6.1, 6.2, 6.3_
  - _Tests: mvp_

- [ ] 4. The brief checker
  - Files: `src/checker/brief.js`, `test/checker/brief.test.js`
  - Outputs: `src/checker/brief.js`, `test/checker/brief.test.js`
  - Inputs: `src/findings.js`, `src/frontmatter.js`, `src/markers.js`
  - The required blocks are checked by name, the acceptance section by its numbered items and their check references, and the state line by its closed vocabulary and its agreement with the lifecycle.
  - A bug brief is checked for its diagnosis: a missing command or a recorded exit of zero is critical, a missing observed line is a warning, and the message names the block.
  - The model is returned even when the file is malformed, so the caller reports every defect in one run instead of one per run.
  - _Type: backend_
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.1_
  - _Tests: mvp_

- [ ] 5. The kind checker
  - Files: `src/checker/kind.js`, `test/checker/kind.test.js`
  - Outputs: `src/checker/kind.js`, `test/checker/kind.test.js`
  - Inputs: `src/lanes.js`, `src/findings.js`
  - The declared lane is read from the primary artifact: an absent field is advice, an unknown value is critical, and the required artifact set of the lane is reported under the base codes so a missing intent keeps its own name.
  - A light declaration beside a fired trigger is the understated finding; the same declaration passes once the facts change, and a heavy declaration never produces a lane finding.
  - The test proves both directions on the same fixture pair: one with the contract directory present, one with it removed and the touched paths under the limit.
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.3, 3.1, 3.2, 3.3, 3.4_
  - _Tests: mvp_

- [ ] 6. Templates and block skeletons
  - Files: `assets/templates/brief.md`, `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/blocks/behaviour.md`, `assets/blocks/acceptance.md`, `assets/blocks/out-of-scope.md`, `assets/blocks/verification.md`, `assets/blocks/diagnosis.md`, `assets/blocks/brief-state.md`, `test/templates.test.js`
  - Outputs: `assets/templates/brief.md`, `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/blocks/behaviour.md`, `assets/blocks/acceptance.md`, `assets/blocks/out-of-scope.md`, `assets/blocks/verification.md`, `assets/blocks/diagnosis.md`, `assets/blocks/brief-state.md`, `test/templates.test.js`
  - Inputs: `specs/light-lane/contracts/brief.md`, `specs/light-lane/contracts/lanes.md`
  - One skeleton per new block kind, under its own name in the block set, each stating what it must hold and carrying a placeholder marker where the author must decide, so a fresh skeleton is deliberately red.
  - The brief template carries the lane field, the type field, the state line and the five sections; the intent template gains the lane field, so a new heavy specification states its lane from birth.
  - The test asserts that every new artifact and block kind has a file, that every file carries a placeholder marker, and that a template with its placeholders filled passes the check of its own artifact.
  - _Type: docs_
  - _Requirements: 8.1, 8.2_
  - _Tests: mvp_

- [ ] 7. The diagnosis rule in the execution skill
  - Files: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - Outputs: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - Inputs: `specs/light-lane/contracts/brief.md`
  - The skill stops before the first claim of a bug task whose brief records no failing command, and it names the missing block instead of continuing.
  - It records the command and the exit code in its report, so a run that proceeded without one is visible after the fact.
  - The test reads the text for the stop, the named block and the report line; the command it documents is exercised end to end by a later task.
  - _Type: docs_
  - _Requirements: 5.3_
  - _Tests: mvp_

- [ ] 8. Lane-aware discovery, lifecycle and dispatch
  - Files: `src/checker/discover.js`, `src/checker/index.js`, `src/checker/location.js`, `src/checker/lifecycle.js`, `src/commands/check.js`, `test/checker/discover.test.js`, `test/checker/index.test.js`, `test/checker/location.test.js`, `test/checker/lifecycle.test.js`, `test/commands/check-subset.test.js`
  - Outputs: `src/checker/discover.js`, `src/checker/index.js`, `src/checker/location.js`, `src/checker/lifecycle.js`, `src/commands/check.js`, `test/checker/discover.test.js`, `test/checker/index.test.js`, `test/checker/location.test.js`, `test/checker/lifecycle.test.js`, `test/commands/check-subset.test.js`
  - Inputs: `src/checker/kind.js`, `src/checker/brief.js`, `src/checker/prose.js`
  - A directory holding only a brief is a specification, and a brief counts as an artifact for the outside-root scan, so the single-root rule covers the new kind without a second rule.
  - The frontmatter of a specification is read from the primary artifact of its lane; discovery, the archive skip and the gate read the status through that one function.
  - The lane selects the checker set exactly as the table in the contract lists it — the shared set, the one light-only checker and the seven heavy-only ones — and the report names the lane it judged.
  - The subset vocabulary gains the three new names, an unknown name stays a usage error, and a subset report says which artifact it ran.
  - The test proves that a light specification produces no missing-intent, missing-architecture, empty-contracts, missing-plan or missing-log finding.
  - _Type: backend_
  - _Requirements: 1.5, 7.1, 7.2, 7.3, 7.4, 7.5_
  - _Tests: mvp_

- [ ] 9. The lane skeleton in the creation command
  - Files: `src/commands/new.js`, `test/commands/new.test.js`
  - Outputs: `src/commands/new.js`, `test/commands/new.test.js`
  - Inputs: `assets/templates/brief.md`, `src/config.js`
  - The light form writes one brief and no other artifact; the heavy form keeps the base skeleton and writes the lane field into it.
  - A name that fails the slug pattern is refused before any path is built, an occupied target without the force flag is refused, and the project template set wins over the packaged one.
  - The two substitution tokens keep their single-pass meaning, and a template that names no lane field reads as the heavy lane.
  - _Type: backend_
  - _Requirements: 8.3_
  - _Tests: mvp_

- [ ] 10. The light lane's claim and transitions
  - Files: `src/commands/claim.js`, `src/commands/transition.js`, `test/commands/claim.test.js`, `test/commands/transition.test.js`
  - Outputs: `src/commands/claim.js`, `src/commands/transition.js`, `test/commands/claim.test.js`, `test/commands/transition.test.js`
  - Inputs: `src/checker/brief.js`, `src/lifecycle.js`, `src/markers.js`
  - The state line of a brief moves through the claim family with the same owner record, the same one-line write and the same single commit a task marker gets.
  - The three transitions rewrite the primary artifact of the lane, so a light specification keeps its state in the brief and every other byte of that file is preserved; the archive writes its date there too.
  - A claim on a specification whose status is earlier than in progress is refused with its own code and exit one, and a bug brief whose diagnosis is missing or passing is refused the same way.
  - The test covers the two refusals, the one-line write and the byte comparison around it.
  - _Type: backend_
  - _Requirements: 4.7, 5.2, 7.6_
  - _Tests: mvp_

- [ ] 11. The lane report and the diff facts of the gate
  - Files: `src/commands/lane.js`, `src/checker/gate.js`, `test/commands/lane.test.js`, `test/commands/gate.test.js`
  - Outputs: `src/commands/lane.js`, `src/checker/gate.js`, `test/commands/lane.test.js`, `test/commands/gate.test.js`
  - Inputs: `src/lanes.js`, `src/tree.js`, `src/evidence.js`, `src/checker/kind.js`
  - The report prints the declared lane, the facts with the sources it measured, the triggers that fired and the verdict, and exits zero for every verdict.
  - The work facts of a diff are reported only when a base ref was given, and the report says which sources it measured instead of printing a zero that reads as a measurement.
  - The gate gains the two facts a diff can prove that a directory cannot: the paths it touches and the paths it deletes, both fed into the same trigger table the check uses.
  - A gated specification whose declared lane is light and whose diff fires a trigger is refused, with the trigger named, beside the base gate refusals.
  - _Type: backend_
  - _Requirements: 2.4, 2.5_
  - _Tests: mvp_

- [ ] 12. The single task of a brief in the plan
  - Files: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Outputs: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Inputs: `src/markers.js`, `src/checker/brief.js`
  - A light specification yields one task, numbered one, whose title is the brief's title and whose state is the state line; the plan reports it with the same keys a heavy task carries.
  - A brief with no state line is reported as open, so a half-written file still answers the plan instead of failing it.
  - The heavy path of the planner is unchanged: a specification with a task plan keeps its waves and its order.
  - _Type: backend_
  - _Requirements: 4.6_
  - _Tests: mvp_

- [ ] 13. Fixtures for the new classes
  - Files: `test/fixtures/**`, `test/fixtures.test.js`
  - Outputs: `test/fixtures/**`, `test/fixtures.test.js`
  - Inputs: `src/checker/index.js`
  - At least one fixture per new code, each holding the specification files of its lane and the expected codes with their lines, so the completeness test walks the catalogue and fails on any code without a producer.
  - The set covers at least a light specification with only a brief, a brief with a passing diagnosis, a missing section, an untestable criterion, a state mismatch, a path in prose, a code block in prose, an absent lane field, an unknown lane value, and an understated lane both before and after the facts change.
  - _Type: backend_
  - _Requirements: 7.7_
  - _Tests: mvp_

- [ ] 14. End to end of the light lane
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `src/checker/index.js`, `src/commands/new.js`, `src/commands/claim.js`, `src/commands/plan.js`, `src/commands/lane.js`
  - In a temporary repository and inside a temporary git repository: a light specification created, claimed, checked and shipped through its brief, with the state line moving and every other byte of the file preserved.
  - A heavy specification still passes the base path, and a light one with a critical finding exits one with a line address.
  - _Type: backend_
  - _Requirements: 7.8_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp"],
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3"] },
    { "id": 1, "tasks": ["4", "5", "6", "7"], "dependsOn": [0] },
    { "id": 2, "tasks": ["8", "9", "10", "11", "12"], "dependsOn": [1] },
    { "id": 3, "tasks": ["13", "14"], "dependsOn": [2] }
  ],
  "after": {}
}
```

## Notes

**Spec-level dependency.** `dependsOn` names `speclevel-mvp`, which is total: this unit extends the
base task grammar, the lifecycle block, the claim family, the checker dispatch, the templates and the
execution skill. Files this unit rewrites are created by the base specification: the marker parser,
the discovery, location, lifecycle and gate checkers, the checker index, the creation, claim,
transition and plan commands, the two heavy templates, the execution skill and most of the test tree.

**Order in the split.** This is the first of six units; the surface, the frontier, the seams, the retro
and the register, and the lightweight review follow in that order. Each unit runs alone, because every
one of them adds rows to the shared finding catalogue and to the installer.

**Shared files and single owners.** The marker parser (1) is the only writer of a task line and of the
brief's state line; the brief checker (4), the claim family (10) and the plan (12) import it. The
trigger table (2) is read by the kind checker (5), the lane report and the gate (11); no module carries
a pattern of its own. The dispatcher (8) is edited by one task only.

**Deferred.** The repository README is updated once, by the last unit of the split. The brief's
declared blocker arrives with the frontier unit; the seams section, the retro and the register, and
the lightweight review mode are the other units' work and are named as non-goals here.

**Verification.** Every backend task runs the repository test command and the check over both
specification trees; a documentation task runs its own text test and the check. The test concurrency
stays at four.

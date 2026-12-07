# Implementation Plan: verb-surface

Mode: stabilize
_Tests: mvp

## Overview

The table first, because the dispatch has nothing to read until it exists; then the phrases and the resolution
that consumes the table; then the four skill tasks, which run in parallel because each owns its own file; then
the installer, which copies them; the end-to-end run closes the unit.

Task-level dependencies are declared per task; the specification-level ones are in the graph's `dependsOn`,
which is a launch order rather than a substitution for the field.

## Tasks

- [ ] 1. The verb table, the dispatch and the door
  - Files: `src/verbs.js`, `src/verbs/table.json`, `src/cli.js`, `src/commands/raise.js`, `test/verbs.test.js`, `test/cli.test.js`, `test/commands/raise.test.js`
  - Outputs: `src/verbs.js`, `src/verbs/table.json`, `src/cli.js`, `src/commands/raise.js`, `test/verbs.test.js`, `test/cli.test.js`, `test/commands/raise.test.js`
  - Inputs: `src/lanes.js`, `src/findings.js`
  - The table is one JSON object per verb with its argument, preconditions, artifact, skill, exit codes and aliases array; the dispatch reads it and holds no second list, which the add/remove criterion proves by observation.
  - The dispatch answers an unknown first argument with the table's own list and exit two, a bare call with the usage and one summary line per specification and exit zero, and a bad argument with a usage error rather than a question.
  - The door checks the preconditions against the state it is given and returns a refusal naming the reason and the verb that fixes it; `raise` sets the lane field, refuses a light target while a trigger fires, and has its own test.
  - _BlockedBy: none_
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 4.1, 4.2, 4.3, 4.4, 4.5_
  - _Tests: mvp_

- [ ] 2. The phrase table and the resolution
  - Files: `src/verbs/phrases.json`, `src/commands/resolve.js`, `test/phrases.test.js`, `test/commands/resolve.test.js`
  - Outputs: `src/verbs/phrases.json`, `src/commands/resolve.js`, `test/phrases.test.js`, `test/commands/resolve.test.js`
  - Inputs: `src/verbs/table.json`
  - The phrase table is one data file: one row per intent family to one verb, the Russian phrases stored as Unicode escapes; a text matching no row returns the verb list with one question and no verb.
  - The resolution normalises the text, matches whole phrases only, takes the longest, and returns the question when two matched phrases have the same character count, never the first row.
  - The command derives the slug by the contract's rule, resolves the lane from the verb, prints one line with the lane or without it, and offers the slug for correction instead of creating anything.
  - The tests walk every phrase row to its verb and assert both ambiguity outcomes, the derived slug, the line with and without a lane, and the alias.
  - _BlockedBy: 1_
  - _Type: backend_
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_
  - _Tests: mvp_

- [ ] 3. The deterministic fallback
  - Files: `src/commands/next.js`, `src/commands/transition.js`, `test/commands/next.test.js`, `test/commands/transition.test.js`
  - Outputs: `src/commands/next.js`, `src/commands/transition.js`, `test/commands/next.test.js`, `test/commands/transition.test.js`
  - Inputs: `src/markers.js`, `src/checker/brief.js`, `src/commands/plan.js`
  - A status without a state prints one line per specification with its lane, its status and the count of its done tasks; a status with a slug prints that one line, and a status with a state keeps the base transition, in the command module that already owns it.
  - The step command prints the task the plan would give the executor, with its wave and its open blockers, and both commands answer from the files alone with no model and no network.
  - _BlockedBy: 1_
  - _Type: backend_
  - _Requirements: 6.1, 6.2, 6.3_
  - _Tests: mvp_

- [ ] 4. The entry skill
  - Files: `assets/skills/entry/SKILL.md`, `test/skills.test.js`
  - Outputs: `assets/skills/entry/SKILL.md`, `test/skills.test.js`
  - Inputs: `specs/verb-surface/contracts/cli.md`, `src/commands/resolve.js`
  - The entry is the only user-facing skill and the only one carrying the user invocation flag: it accepts free text, calls the resolution instead of classifying the text itself, prints the resolved line and then behaves as the typed command would.
  - Its one question carries the resolved command and the offer to name another verb, and it creates nothing until it is answered; a typed command is run immediately with no question.
  - The test reads the entry for the resolved-line rule, the one-question rule and the typed-command rule, and names no other skill's file.
  - _BlockedBy: 2_
  - _Type: docs_
  - _Requirements: 3.2, 3.3, 3.4_
  - _Tests: mvp_

- [ ] 5. The internal references: format, execution, review and the invocation axis
  - Files: `assets/skills/internal/speclevel-format/SKILL.md`, `assets/skills/internal/speclevel-execute/SKILL.md`, `assets/skills/internal/speclevel-review/SKILL.md`, `assets/skills/execute-spec.md`, `assets/skills/review-spec.md`, `assets/agents/review.md`, `test/skills-internal.test.js`
  - Outputs: `assets/skills/internal/speclevel-format/SKILL.md`, `assets/skills/internal/speclevel-execute/SKILL.md`, `assets/skills/internal/speclevel-review/SKILL.md`, `assets/agents/review.md`, `test/skills-internal.test.js`
  - Inputs: `assets/skills/execute-spec.md`, `assets/skills/review-spec.md`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/entry/SKILL.md`
  - The format text the convention copies hold becomes an internal reference: it states that it is a reference, that it is reached only through a verb, and that it is never an entry.
  - The execution and the review skills move into the namespace and carry the internal flag; the two bare-named files they replace are removed in this commit, so no second copy survives.
  - The reviewing instruction of the base format carries the same internal rule: reached through a verb, edits nothing, keeps its four clauses.
  - The test walks every skill the library installs and fails on a second user-invocable skill, an internal skill named like the entry, and an internal skill that does not say it is internal; it owns the one-invocation-axis assertion, so the entry's test does not read these files.
  - _BlockedBy: none_
  - _Type: docs_
  - _Requirements: 3.1, 5.4_
  - _Tests: mvp_

- [ ] 6. The authoring skill, lane-aware
  - Files: `assets/skills/internal/speclevel-author/SKILL.md`, `assets/skills/author-spec.md`, `test/skill-author.test.js`
  - Outputs: `assets/skills/internal/speclevel-author/SKILL.md`, `test/skill-author.test.js`
  - Inputs: `specs/verb-surface/contracts/cli.md`, `specs/light-lane/contracts/brief.md`
  - One procedure with two modes: called by `spec` it writes the heavy suite, called by `task` or `fix` it writes the brief, and it runs each block's subset before the next block.
  - It never drafts a whole artifact and validates afterwards, and it leaves every path to the file and output lines.
  - The bare-named author skill is removed in this commit; the test reads the text for the two modes, the loop and the prose rule.
  - _BlockedBy: 1_
  - _Type: docs_
  - _Requirements: 7.1, 7.2, 7.3, 7.4_
  - _Tests: mvp_

- [ ] 7. The grill skill
  - Files: `assets/skills/internal/speclevel-grill/SKILL.md`, `test/skill-grill.test.js`
  - Outputs: `assets/skills/internal/speclevel-grill/SKILL.md`, `test/skill-grill.test.js`
  - Inputs: `specs/light-lane/contracts/brief.md`, `specs/verb-surface/contracts/skills.md`
  - The skill reads the specification's own answers and its brief before its first question, asks a bounded set of questions each with a recommended answer, and writes the round: `grill.md` in the heavy lane, changed brief lines in the light lane.
  - It reports `G_UNBOUNDED_ROUND` when a round exceeds the bound and `G_ANSWER_NO_EFFECT` when an answer changes nothing, naming the question in both cases; the register step arrives with the unit that owns the register.
  - The test reads the text for the round file, the bound, the two refusals and the answer-to-change rule.
  - _BlockedBy: 2_
  - _Type: docs_
  - _Requirements: 8.1, 8.2_
  - _Tests: mvp_

- [ ] 8. The installer: the block, the skills and the collisions
  - Files: `src/commands/init.js`, `src/agents/conventions.js`, `test/commands/init.test.js`
  - Outputs: `src/commands/init.js`, `src/agents/conventions.js`, `test/commands/init.test.js`
  - Inputs: `assets/skills/entry/SKILL.md`, `assets/skills/internal/speclevel-format/SKILL.md`, `assets/skills/internal/speclevel-author/SKILL.md`, `assets/skills/internal/speclevel-grill/SKILL.md`, `assets/skills/internal/speclevel-execute/SKILL.md`, `assets/skills/internal/speclevel-review/SKILL.md`
  - The entry is installed under the product name and the five internal skills at their namespaced paths; the format text is installed as one of the five, not as a second entry.
  - The entry block is written into both instruction files in every project — `AGENTS.md` and `CLAUDE.md` — and a second run replaces only the text between its markers; the convention row carries the two file names.
  - A skill directory or a binary entry of the same name that the tool did not write is a collision: the command refuses with its own code and exit one, the force flag replaces the skill and never the binary, and the block assertion lives in this test rather than in a wave of its own.
  - The dry run lists every planned action including the block and the collision, and writes nothing.
  - _BlockedBy: 4, 5, 6, 7_
  - _Type: backend_
  - _Requirements: 5.1, 5.2, 5.3_
  - _Tests: mvp_

- [ ] 9. End to end of the surface
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `src/cli.js`, `src/commands/resolve.js`, `src/commands/init.js`
  - In a temporary repository: a typed verb and a free-text request reach the same verb and print the same line, and the free-text path asks its one question before it writes anything.
  - The three refusals exit one and write nothing, and the message names the verb that fixes the case; a bare call prints the usage and the summary and exits zero.
  - _BlockedBy: 8_
  - _Type: backend_
  - _Requirements: 2.3, 4.4_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane"],
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3", "4", "5", "6", "7"], "dependsOn": [0] },
    { "id": 2, "tasks": ["8", "9"], "dependsOn": [1] }
  ],
  "after": { "5": ["4"], "8": ["4", "5", "6", "7"], "9": ["8"] }
}
```

## Notes

**Spec-level dependency.** `dependsOn` names `speclevel-mvp`, whose format and commands this unit wraps, and
`light-lane`, whose brief and lane verdict the door and the skills read. Both are total, so this unit starts
only after both are merged. The specification-level dependency is a launch order; a task-level blocker is a
different field and is declared where it applies.

**Order in the split.** Second of six, because the third specification (schema as data, command profiles)
depends on this surface by name and would otherwise wait for every mechanism.

**Shared files and single owners.** The table (1) is the only list of verbs; the dispatch imports it and no
command module keeps its own. The phrase table (2) is read by the resolution only. `test/skills.test.js` belongs to the entry task (4) and reads only the entry's text; `test/skills-internal.test.js`
belongs to the reference task (5) and owns the one-invocation-axis assertion, which cannot be proved without
looking at the entry's file: it is the one skill that must be user-invocable. Task 5 therefore takes that file as
an Input, and the graph declares `"5": ["4"]`, so the entry is written before its status is asserted. The installer (8) reads all five skill tasks and carries the
`after` edges it needs.

**Test policy.** The plan declares the policy twice and both lines say the same thing: `Mode: stabilize` on the
first line, and `_Tests: mvp` beside it as the unit-level value every task repeats. The base grammar defines no
top-level `_Tests:` field, so the line declares the policy for a reader and for the gate rather than being a
field the checker parses; every task still carries its own `_Tests:` and none excepts itself.

**Why `src/commands/transition.js` is in task 3.** The base `status` verb lives there, and the report form is a
new form of the same verb; a separate command module would be a second owner of one verb.

**Deferred.** The repository README is updated once, by the last unit of the split. `retro` and `amend apply`
are rows the register unit appends. The frontier, the seams and the review mode are other units' work and are
named as non-goals here.

**Verification.** Every backend task runs the repository test command and the check over both specification
trees; a documentation task runs its own text test and the check. The test concurrency stays at four.

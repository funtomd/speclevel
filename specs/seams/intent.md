---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-08
---

# Intent: seams

## What it is

A test suite answers a question nobody asked: what does it actually prove? A green run over a boundary that
nobody described is the most expensive kind of comfort, because it is the kind that survives a review. This
unit makes the boundary a first-class artifact.

The heavy lane's architecture carries a `## Seams` section. Each seam names the interface it sits on, what its
tests catch and what they miss. The execution skill refuses to write a test for a behaviour whose seam is
unconfirmed, and the review judges the misses line, because a seam without a blind spot is an advertisement.
The light lane has no architecture and therefore no seams: its single verification block carries the test
decision.

This is the fourth of the six units the second specification was split into. It is its own unit because it
touches one section of one artifact and two rules of two skills, and nothing else.

## Why

Two paid-for lessons meet here. A task that installed skills whose payload a later wave created is the defect of
a suite written before the boundary was known, and a review that accepted a misses line naming nothing is the
defect of a rubric that never asked. Both are cheap to prevent and expensive to discover: one is a red test that
cannot exist, the other is a blocker that was written as a formality.

## Scope

- `## Seams` as a required section of an architecture whose specification declares `kind: heavy`;
- the seam block: a numbered heading with interface, catches, misses and status, and the `none` form;
- `SEAM_INCOMPLETE` for a block that lacks a field, a heading that does not match the shape, a repeated number,
  or a status outside the pair;
- the `seams` subset of the check, with its own exit code for an unknown specification;
- the executor's refusal to write a test on an unconfirmed seam, and the seam list it reports;
- the review's judgement of the misses line and of a `none` section that contradicts the tasks.

## Non-Goals

The base non-goals stand unchanged: no model call inside the CLI, no code generation, no orchestration, no
adapter for a foreign format, no web interface, no project tracker, no harness binding. In addition:

- **A seam for every test.** A unit test over a pure function needs no seam; the section names boundaries
  between components, not each assertion.
- **Automatic confirmation.** A status is written by the author and judged by the review; no command computes
  it.
- **A coverage measure.** A seam says what a test class catches and misses; it is not a percentage and it never
  gates on a number.
- **Seams in the light lane.** A brief has no architecture, so it has no seam section.
- **The five units around this one.** `light-lane`, `verb-surface`, `blocked-frontier`, `retro-register` and
  `review-light` are separate specifications; this unit is the fourth of the six the split produced and touches
  none of their scope.
- **A new principle.** The base contract fixes the principle band and the closed registry; the misses judgement
  is a review rubric question, not a `principles.md` rule.

## Out of Scope

- Test generation, mutation testing and coverage tooling.
- A schema for seam ids across specifications.
- Any change to the light lane's brief or to the heavy lane's other architecture sections.

## Decisions from grilling

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 1 | Six units, not five; the seams separate from the retro and the register | this unit exists on its own, with one section, one checker and two skill rules |
| 7 | Each unit owns the fixtures for the codes it introduces | the seam code is closed here, inside the task that produces it |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it |
| 11 | The gate's non-scope blockers are debt, closed by the owning unit | the conditional section rule and the stale catalogue sentence are settled here, in the unit that owns the file |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R5 `architecture` | the required section set gains `Seams` for a specification that declares its lane; the frozen list of five stays as it is and the extension is declared here | 1.1 |
| R23 `execute-spec` | stops a task whose seam is unconfirmed, and reports the seams its tests rely on | 2.1, 2.2 |
| R26 review | the merge pass judges each misses line and cites it in a blocker | 3.1, 3.2 |
| R32 `--only` | the subset vocabulary gains `seams`, and a specification name that does not exist is `E_SPEC_NOT_FOUND` | 1.4 |

## Requirements

### Requirement 1: The seam section and its blocks

**User Story:** As an author of a feature, I want each seam to state what its tests catch and what they miss,
so that a green suite is never mistaken for a covered one.

#### Acceptance Criteria

1. WHEN a specification declares `kind: heavy` in its primary artifact ITS ARCHITECTURE SHALL carry a `## Seams` section, and its absence SHALL be `ARCH_MISSING_SECTION` at `warn`; a specification whose frontmatter declares no `kind`, and one that declares `kind: light`, SHALL be exempt (check: `test/checker/architecture.test.js`).
2. WHEN a seam block is read IT SHALL be a heading `### Seam <N>: <name>` with `N` a positive integer followed by four fields — interface, catches, misses and status — and a missing field, a heading that does not match that shape, a second block with the same number, or a status outside `confirmed` and `unconfirmed` SHALL be `SEAM_INCOMPLETE` at `warn`, reported at the offending block's heading line (check: `test/checker/seams.test.js`).
3. WHEN a section writes no seam ITS BODY SHALL be the single line `none — <reason>`, and a body that is neither a set of seam blocks nor that line — empty, prose, a bare `none`, a `none` with an empty reason, or blocks beside a `none` line — SHALL be `SEAM_INCOMPLETE` at `warn`, at the section heading line or at the offending line when the body has more than one (check: `test/checker/seams.test.js`).
4. WHEN `check --only=seams` runs IT SHALL validate only this section and print its findings, and a specification name that resolves to no directory SHALL be `E_SPEC_NOT_FOUND` and exit 2 (check: `test/commands/check-subset.test.js`).

### Requirement 2: No test on an unconfirmed seam

**User Story:** As a coordinator, I want a test written only where the boundary is agreed, so that a suite
never grows around a seam nobody described.

#### Acceptance Criteria

1. WHEN the executor is about to write a test for a behaviour whose seam is `unconfirmed` IT SHALL stop the task with `D_SEAM_UNCONFIRMED`, name the seam, and release the task; the task is never marked done and the refusal claims no exit code, because the executor is an agent asset and not a command (check: `test/skill-execute.test.js`).
2. WHEN the executor reports a task of a specification that declares its lane IT SHALL add a `seams` array to that task's report row, holding `<n> <status>` for each seam its tests rely on; a specification with no seam section, including every light specification, SHALL add no such field (check: `test/skill-execute.test.js`).

### Requirement 3: The review judges the misses line

**User Story:** As a reviewer, I want a seam whose blindness is a formality to be a blocker at its line, so
that the section cannot be filled with words.

#### Acceptance Criteria

1. WHEN the merge pass runs IT SHALL judge whether each misses line names a blind spot the seam can produce, and a formality SHALL be reported as a blocker citing the block's heading line; the judgement is a review rubric question recorded in the round, not a `principles.md` rule, because the base contract fixes the principle band and this unit adds none (check: `test/skill-review.test.js`).
2. WHEN a section says `none` while a task of the same specification declares owning tests (`_Tests: yes` or `_Tests: mvp`) THE REVIEW SHALL report a blocker citing the `none` line (check: `test/skill-review.test.js`).

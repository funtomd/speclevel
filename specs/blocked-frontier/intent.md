---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
---

# Intent: declared blockers and the frontier

## What it is

A wave groups work; it does not gate it. The base format computes a task's readiness from the wave order and
the `after` edges, and an executor takes the next task from the plan. That is wrong in one direction: a wave of
five tasks where four finished sits idle behind the fifth.

This unit adds a declared blocker to a task block and to a brief, makes the plan report the frontier — every
task that is ready now — and makes the executor refuse a task whose declared blocker is open. It also gives
cross-specification order a place in the graph that the checker can validate: the top-level `dependsOn` of the
same graph the plan reads.

This is the third of the six units the second specification was split into, and it follows the verb surface
because a refusal that names a verb needs the surface to exist.

## Why

Readiness stated as a level loses the one fact a coordinator needs: which tasks are waiting on which. A declared
blocker restores it, and it makes an idle wave impossible: after every finished task the plan is asked again
and whatever is ready is dispatched. The rule also gives the split its own ordering: five units that touch one
catalogue cannot run together, and the fact that they cannot belongs in the graph, not in a person's memory.

## Scope

- `_BlockedBy:` on a task block and on a brief, with its four validations;
- the plan's `blockedBy` as the union of the derived and the declared set, plus `blockedByOpen`, `frontier` and
  `next`;
- the claim's refusal of a specification that was never started, and the executor's refusal of a task whose
  declared blocker is open;
- a top-level `dependsOn` in the task-graph JSON, validated for unknown names and cycles — the same graph the
  plan reads, which is why it ships here rather than as a unit of its own; the round fixed six units and this
  is a reader of one graph, not a second one.

## Non-Goals

The base non-goals stand unchanged. In addition:

- **A file lock.** Readiness is a task dependency; two ready tasks with overlapping file sets are a
  conductor's problem, not a checker's.
- **A scheduler.** This unit makes readiness decidable; who runs the frontier is the harness, and the tool still
  ships no runner.
- **A second plan.** `next` stays a key of the plan object; this unit adds no `next` command, which is the verb
  surface's row and is named in `dependsOn`.
- **The lane rule, the surface, the seams, the retro, the register and the review mode.** Each is another unit;
  this one changes no verb row except by the plan's own shape.
- **Auto-filling the blocker.** A declaration is the author's, and a derived set that guesses would be the
  second source of truth this field exists to avoid.
- **The five units around this one.** `light-lane`, `verb-surface`, `seams`, `retro-register` and
  `review-light` are separate specifications; this is the third of the six.

## Out of Scope

- Parallel execution guarantees and conflict detection between worktrees.
- Notifications when a blocked task becomes ready.
- Rewriting an existing task plan to add blockers by hand beyond the field itself.

## Decisions from grilling

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 6 | Units run one at a time | the cross-specification order becomes a validated fact rather than a note |
| 7 | Each unit owns the fixtures for the codes it introduces | the four blocker codes and the two dependency codes are closed here, by a fixture task |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it |
| 12 | Cross-specification order lives in a top-level `dependsOn` | the field is read, validated and reported here |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R7 tasks | a task block gains `_BlockedBy:` next to its files and IO | 1.1 |
| R29 `plan` | `blockedBy` widens from derived to union; per task it gains `blockedByOpen`, the plan gains `frontier`, and `next` keeps its base meaning as the first entry of the frontier | 2.1, 2.4 |
| R22 `claim` | refuses a specification whose status is earlier than in progress | 3.1 |
| R23 `execute-spec` | refuses a task whose declared blocker is open; the base `D_NOT_READY` condition is extended, not replaced | 3.2 |
| R8 graph | the graph JSON gains a top-level `dependsOn` of specification names, validated | 4.1, 4.2, 4.3 |
| the brief of `light-lane` | gains one line: a declared blocker shaped `<spec>#<task>` in `brief.md` | 1.4 |

## Requirements

### Requirement 1: A declared blocker

**User Story:** As a coordinator, I want each task to name what must land before it, so that readiness is a set
and not a level.

#### Acceptance Criteria

1. WHEN a task block or the light lane's `brief.md` declares `_BlockedBy:` THE PARSER SHALL read a comma-separated list of ids or the word `none`, and SHALL expose it sorted numerically as task numbers (check: `test/markers.test.js`).
2. IF a declared blocker names no task THEN THE CHECKER SHALL report `TASK_BLOCKED_BY_UNKNOWN` at `critical`; IF it names its own task THEN `TASK_BLOCKED_BY_SELF`; IF the declared and derived edges close a cycle THEN `TASK_BLOCKED_BY_CYCLE` (check: `test/checker/blockedby.test.js`).
3. IF a declared blocker points at a task in a later wave THEN THE CHECKER SHALL report `TASK_BLOCKED_BY_FORWARD` at `critical` (check: `test/checker/blockedby.test.js`).
4. WHEN `brief.md` declares `_BlockedBy:` EACH ID SHALL be shaped `<spec>#<task>` and SHALL name an existing specification and an existing task in it (check: `test/checker/blockedby.test.js`).

### Requirement 2: The frontier

**User Story:** As an executor, I want every task that is ready now, so that a finished task never waits for its
wave.

#### Acceptance Criteria

1. WHEN `plan --json` runs THE OBJECT SHALL carry `waves`, `tasks`, `frontier` and `next`; each task SHALL carry `number`, `title`, `wave`, `state`, `blockedBy` as the union of the derived and the declared sets, and `blockedByOpen`; and `next` SHALL be the first entry of `frontier` (check: `test/commands/plan.test.js`).
2. WHEN a task is manual IT SHALL never be a frontier member, and a code task blocked by an open manual task SHALL be reported with that dependency (check: `test/commands/plan.test.js`).
3. WHEN the specification is light THE PLAN SHALL carry its single task in the same shape, with the brief's `_BlockedBy:` as its declared set (check: `test/commands/plan.test.js`).
4. WHEN the plan is printed twice over the same tree THE TWO OBJECTS SHALL be identical: every list of task numbers is sorted numerically, so `2` precedes `10`, and `frontier` follows wave order and then task number (check: `test/commands/plan.test.js`).

### Requirement 3: Readiness at execution

**User Story:** As a coordinator, I want work to start only on a started specification and only when its
declared blockers are done, so that nothing is claimed speculatively.

#### Acceptance Criteria

1. IF the specification status is `draft`, `grilled` or `approved` — that is, earlier than in progress — THEN `claim` SHALL refuse with `E_NOT_STARTED` and exit 1, changing nothing, in both lanes (check: `test/commands/claim.test.js`).
2. IF a task's declared blocker is open THEN THE EXECUTOR SHALL refuse it with `D_NOT_READY`, name the open ids and release it; the base condition of that code (wave predecessors not all done) is extended by this unit to declared blockers, the extension is stated in the contract, and the refusal claims no exit code because the executor is an agent asset (check: `test/skill-execute.test.js`).

### Requirement 4: Cross-specification order

**User Story:** As a coordinator, I want the graph to say which specifications must land first, so that a
misspelled dependency is a finding and not a silence.

#### Acceptance Criteria

1. WHEN a task graph carries a top-level `dependsOn` EACH NAME SHALL resolve to a specification under the specification root, and an unknown name SHALL be `SPEC_DEP_UNKNOWN` at `critical` (check: `test/checker/deps.test.js`).
2. IF the specification dependencies form a cycle THEN THE CHECKER SHALL report `SPEC_DEP_CYCLE` at `critical` (check: `test/checker/deps.test.js`).
3. WHEN a graph carries no top-level `dependsOn` THE CHECKER SHALL report nothing, so a specification written before this field keeps its meaning (check: `test/checker/deps.test.js`).

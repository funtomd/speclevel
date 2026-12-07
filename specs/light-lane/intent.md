---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
---

# Intent: the light lane

## What it is

The base format gives every change one weight: an intent, an architecture, at least one contract
file, a task plan and a question log. That weight is right for a feature and wrong for a fix. A
one-line correction in a twenty-line file, a redirect that dropped a query parameter, a typo in an
error message each deserves an acceptance criterion and a check, and none of them deserves a contract
directory.

This specification adds the second lane. The heavy lane is what the base format already defines. The
light lane is one brief: what the product does now, what it must do instead, how a reviewer knows,
what it does not cover, the commands that prove it, and, for a defect, the command that fails today.
The two lanes share the tree, the lifecycle, the plan, the claim family and the checker; they differ
in what must exist and in which checks run.

This is the first of the six units the second specification was split into. It is one unit because a
lane without an artifact is a checker that can never fire: an understated lane is observable only
once a light specification exists, so the rule and the brief land together.

## Why

A format that demands the full triad for every change trains its users to lie. A small change is
written as a heavy specification with an architecture section that repeats the intent and a contract
file with one endpoint, or it is not written down at all and the tool is bypassed. The first outcome
costs an hour of writing for a ten-minute fix; the second costs the acceptance criterion, which is
the only part that ever caught anything.

The lane rule answers the obvious objection, that a second lane is a way to skip the gate. The lane
is not chosen by preference: the tool reads a table of triggers and applies it, a person may always
move a change up, and moving it down is possible only by changing the facts that raised it. A
specification that declares the light lane while it touches a trigger is refused by the same command
that validates everything else, before any work starts.

## Scope

- a `kind` field with two values, read from the frontmatter of the lane's primary artifact;
- the light artifact `brief.md`, its grammar, its state line and its diagnostic block;
- a trigger table held as data, the `lane` report, and the `KIND_UNDERSTATED` refusal;
- the prose rule: a task block and a brief describe behaviour while the paths live in the evidence;
- lane-aware discovery, lifecycle and dispatch of the checker, so the light lane is never asked for a
  heavy artifact;
- a template and a block skeleton for every new kind, and the creation command's lane flag.

## Non-Goals

The base non-goals stand unchanged: no model call inside the CLI, no code generation, no
orchestration, no adapter for a foreign format, no web interface, no tracker, no harness binding. In
addition:

- **A third lane.** A defect is a light task with a diagnostic block, not a lane of its own.
- **A lane chosen by preference.** The declared lane is a claim; the trigger table is the judge.
- **The verb surface.** This unit adds no verb table and no entry skill: it adds one command form,
  `speclevel lane <slug>`, which extends the base command table and `--help`, and it is declared as
  such in the change table below. The surface specification follows this one.
- **Declared blockers and the frontier.** A brief carries no `_BlockedBy:` line in this unit, because
  the field has one owner and that owner is `blocked-frontier`: that unit adds the line to a task
  block and to a brief, and its graph declares this unit in `dependsOn`. The brief grammar here is
  therefore complete except for that one line, by contract rather than by omission.
- **Seams, the retro, the rejected register and the lightweight review.** Each is its own unit.
- **Rewriting an existing specification from one lane into the other**, and changing `principles.md`:
  the base contract fixes the band and the registry.

## Out of Scope

- Creating, switching or removing git branches and worktrees.
- Notification of a reviewer or a worker when a lane changes.
- Any change to the lifecycle states, their order or their names.
- A machine-readable export of the trigger table beyond the shipped data file.
- The repository README, updated once by the last unit of the split.

## Decisions from grilling

The round of 2026-12-07 is the record; each row names the question's number in that round and what it
moved here.

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 1 | Six units, not five; the seams separate from the retro and the register | this unit is the first of six, and the mechanisms it does not own are named as non-goals |
| 2 | The lane rule and the brief are one unit, "light lane" | one specification, one contract pair, one end-to-end run of both lanes |
| 5 | Delete `specs/task-lanes/` in the first split commit | the old text is gone; this unit is its first successor |
| 6 | Units run one at a time | the trigger table, the checker dispatch and the templates are all owned here in one pass |
| 7 | Each unit owns the fixtures for the codes it introduces | a fixture task closes against the catalogue, not against a later pass |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it and cites the rest by number |
| 11 | The gate's non-scope blockers are debt, closed by the owning unit | the debt of the old text is closed inside the tasks that own those lines |
| 12 | Cross-specification order lives in a top-level `dependsOn` | the graph of this unit carries it, and the frontier unit validates it |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R1 command table and `--help` | one command form is appended: `speclevel lane <slug>` | 2.4 |
| R2 `init` | the template set gains the brief and the block skeletons | 8.1 |
| R3 `new` | `--kind` writes the lane's skeleton | 8.3 |
| R4, R6 intent and contracts | checked for the heavy lane only; the light lane is never asked | 1.3, 1.4, 7.4 |
| R7 tasks | a light specification has no task plan; its single task is the brief | 4.6, 7.4 |
| R9 grill | the light lane records its answers as changed brief lines, not as a question log | 1.4 |
| R10 spec root | the brief is a specification artifact for discovery and the outside-root scan | 7.1, 7.2 |
| R17 lifecycle | the frontmatter block sits at the top of the lane's primary artifact | 7.5 |
| R18, R19 transitions and archive | act on the lane's primary artifact | 7.6 |
| R22 claim | refuses a specification that was never started, and a bug without a diagnosis | 5.2 |
| R23 `execute-spec` | stops before a claim without a failing command | 5.3 |
| R30 evidence | the light lane records its single task the same way: the state line is committed with `evidence/1.json` | 4.7 |
| R32 `--only` | the subset vocabulary gains `brief`, `kind` and `prose` | 7.3 |
| R33 derived counts | a specification's finding-code count is the codes its own contract tables declare | 2.1 |
| the brief grammar of this unit | `blocked-frontier` adds the `_BlockedBy:` line to `brief.md`; this unit ships the grammar without it, and that unit's graph declares this one | 4.1 |

## Requirements

### Requirement 1: Two lanes, and what each one must carry

**User Story:** As an author, I want the weight of the artifacts to match the size of the change, so
that a fix is written in ten minutes and a feature keeps its contracts.

#### Acceptance Criteria

1. WHEN a specification is read ITS LANE SHALL come from a `kind` field of the frontmatter of its primary artifact, one of `heavy` or `light`; an absent field reads `heavy` and is reported as `KIND_ABSENT` at `info` (check: `test/checker/kind.test.js`).
2. IF `kind` is present and is neither `heavy` nor `light` THEN THE CHECKER SHALL report `KIND_UNKNOWN` at `critical` (check: `test/checker/kind.test.js`).
3. WHEN the lane is `heavy` THE CHECKER SHALL require the base artifact suite and SHALL keep each missing-artifact finding under its own base code (check: `test/checker/kind.test.js`).
4. WHEN the lane is `light` THE CHECKER SHALL require `brief.md` and SHALL NOT report a missing intent, architecture, contract file, plan or question log (check: `test/checker/index.test.js`).
5. WHEN a specification is checked THE REPORT SHALL name the lane it judged (check: `test/checker/index.test.js`).

### Requirement 2: The lane is decided by a table the tool applies

**User Story:** As the owner of a repository, I want the lane to be a fact and not an opinion, so
that nobody can call a payment change small.

#### Acceptance Criteria

1. WHEN the lane is decided THE TOOL SHALL read the triggers from one data table with one row per class and one pattern list per row, and the shipped data file SHALL equal that table row for row (check: `test/lanes.test.js`).
2. WHEN the facts are collected EACH FACT SHALL name the source it was measured from, so an unmeasured source is absent rather than zero (check: `test/lanes.test.js`).
3. IF a specification declares `light` and a trigger fires THEN THE CHECKER SHALL report `KIND_UNDERSTATED` at `critical` (check: `test/checker/kind.test.js`).
4. WHEN `speclevel lane <spec>` runs THE CLI SHALL print the declared lane, every fact with its source and the triggers that fired, and SHALL exit 0 whatever the verdict (check: `test/commands/lane.test.js`).
5. WHEN `check --gate` judges a specification THE FACTS SHALL include the paths the diff touches and the paths it deletes (check: `test/commands/gate.test.js`).

### Requirement 3: Upward is free, downward needs the facts changed

**User Story:** As an author, I want to raise a change to the heavy lane at any moment and to be
stopped only by a fact, so that the lane is never a matter of who is asking.

#### Acceptance Criteria

1. WHEN a specification declares `heavy` and no trigger fires THE CHECKER SHALL report nothing about its lane (check: `test/checker/kind.test.js`).
2. WHEN a specification is escalated to `heavy` THE NEXT CHECK SHALL accept the declaration and demand the heavy artifacts (check: `test/checker/kind.test.js`).
3. IF a specification is declared `light` while a trigger fires THEN EVERY CHECK SHALL report `KIND_UNDERSTATED` until the facts change (check: `test/checker/kind.test.js`).
4. WHEN the contract directory is removed and the touched paths fall back under the breadth limit THE SAME DECLARATION SHALL pass with no lane finding (check: `test/checker/kind.test.js`).

### Requirement 4: The brief

**User Story:** As an author of a small change, I want one page that states the behaviour, the
acceptance, the boundary and the proof, so that a worker needs nothing else.

#### Acceptance Criteria

1. WHEN a brief is read IT SHALL carry a title heading, a state line, a behaviour section, a numbered acceptance section, an out-of-scope section and a verification section; a missing section SHALL be `BRIEF_MISSING_SECTION` at `critical` (check: `test/checker/brief.test.js`).
2. IF the state line is absent or names a value outside `open`, `claimed` and `done` THEN THE CHECKER SHALL report `BRIEF_NO_STATE` at `critical` (check: `test/checker/brief.test.js`).
3. IF an acceptance item names no check THEN THE CHECKER SHALL report `BRIEF_AC_UNTESTABLE` at `critical`; IF the section holds no numbered item THEN `BRIEF_NO_AC` at `critical` (check: `test/checker/brief.test.js`).
4. IF the declared type is absent or outside `change` and `bug` THEN THE CHECKER SHALL report `BRIEF_TYPE_UNKNOWN` at `critical` (check: `test/checker/brief.test.js`).
5. WHEN the state is `claimed` and the specification is not in progress, or the state is `done` and the specification is not shipped THE CHECKER SHALL report `BRIEF_STATE_MISMATCH` at `warn` (check: `test/checker/brief.test.js`).
6. WHEN `plan` runs on a light specification IT SHALL return one task with `number` `1`, the brief's title, `wave` `0`, the state line as its `state`, an empty `blockedBy`, and the plan SHALL report it as `next` while it is open; the frontier unit later adds `blockedByOpen` and `frontier` for it (check: `test/commands/plan.test.js`).
7. WHEN the state line is moved THE CLAIM FAMILY SHALL rewrite that one line, record the owner and commit it with `evidence/1.json`, exactly as the base claim family commits a marker line with its evidence record (check: `test/commands/claim.test.js`).

### Requirement 5: A defect proves itself before the work starts

**User Story:** As a reviewer of a fix, I want the failing command in the brief, so that I can tell a
diagnosed defect from a guess.

#### Acceptance Criteria

1. IF the type is `bug` and the brief carries no diagnosis block with a command THEN THE CHECKER SHALL report `BRIEF_DIAGNOSIS_MISSING` at `critical`; IF the recorded exit is zero THEN `BRIEF_DIAGNOSIS_PASSES` at `critical`; IF no observed output is recorded THEN `BRIEF_DIAGNOSIS_NO_OUTPUT` at `warn` (check: `test/checker/brief.test.js`).
2. IF a bug brief records no failing command or records a passing one THEN `claim` SHALL refuse with `E_DIAGNOSIS_MISSING` and exit 1 (check: `test/commands/claim.test.js`).
3. WHEN the execution skill receives a bug task without a recorded failing command IT SHALL stop before claiming it and name the missing block (check: `test/skill-execute.test.js`).

### Requirement 6: Behaviour in the prose, paths in the evidence

**User Story:** As a worker, I want a task that says what to achieve rather than which file to open,
so that a moved file does not invalidate the work and the real scope comes from evidence.

#### Acceptance Criteria

1. WHEN a task block is checked THE CHECKER SHALL report `PROSE_PATH` at `critical` for a path-shaped token, as `contracts/brief.md` defines one, outside the file, output and input lines (check: `test/checker/prose.test.js`).
2. WHEN a brief is checked THE CHECKER SHALL report `PROSE_PATH` for a path-shaped token outside the verification and diagnosis blocks and the `(check: ...)` reference of an acceptance item, and SHALL report nothing for the four negative cases that contract lists (check: `test/checker/prose.test.js`).
3. WHEN a task block or a brief prose section holds a fenced block THE CHECKER SHALL report `PROSE_CODE` at `critical`, except inside the verification and diagnosis blocks (check: `test/checker/prose.test.js`).

### Requirement 7: One checker, aware of the lane

**User Story:** As a maintainer, I want the lane to change which checks run and not which tool runs,
so that discovery, the report and the subsets stay one code path.

#### Acceptance Criteria

1. WHEN the specification set is discovered A DIRECTORY HOLDING ONLY A BRIEF SHALL be a specification (check: `test/checker/discover.test.js`).
2. WHEN the outside-root scan runs A BRIEF SHALL count as a specification artifact (check: `test/checker/location.test.js`).
3. WHEN `check --only` runs THE VOCABULARY SHALL include `brief`, `kind` and `prose` beside the base names, and an unknown name SHALL stay `E_USAGE` (check: `test/commands/check-subset.test.js`).
4. WHEN a specification is checked THE CHECKER SHALL run the checker set of its lane and no other, where both sets are the closed lists of `contracts/lanes.md`: the shared set every lane runs, the one checker only the light lane runs (`brief`), and the seven only the heavy lane runs (`intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`, `seams`); a checker added by a later unit SHALL declare its lane in that table before it ships (check: `test/checker/index.test.js`).
5. WHEN a heavy specification is read ITS FRONTMATTER SHALL come from the intent, and WHEN a light specification is read ITS FRONTMATTER SHALL come from the brief (check: `test/checker/lifecycle.test.js`).
6. WHEN `status`, `start`, `ship` or the archive transition acts on a light specification IT SHALL rewrite the brief and leave every other byte of that file unchanged (check: `test/commands/transition.test.js`).
7. WHEN the fixture corpus is checked EVERY CATALOGUE CODE SHALL be reachable by at least one fixture (check: `test/fixtures.test.js`).
8. WHEN the end-to-end suite runs A LIGHT SPECIFICATION SHALL be created, claimed, checked and shipped in a temporary repository (check: `test/e2e.test.js`).

### Requirement 8: A template and a skeleton for every new kind

**User Story:** As an author, I want the new artifacts to arrive as a skeleton with the fields marked,
so that the grammar is never learned from a checker message.

#### Acceptance Criteria

1. WHEN a new artifact or block kind is introduced ITS TEMPLATE OR SKELETON SHALL exist under its own name in the template or block set (check: `test/templates.test.js`).
2. WHEN a template or a skeleton is read IT SHALL name what to fill and SHALL carry a placeholder marker from the base format's fixed list where the author must decide, and a brief created from the brief template SHALL be reported as `BRIEF_NO_STATE` and `BRIEF_AC_UNTESTABLE` at `critical`, so a fresh skeleton is red by a named finding and not by an impression; the marker itself is named in `contracts/brief.md` (check: `test/templates.test.js`).
3. WHEN `new <name> --kind light` runs THE CLI SHALL write the brief from the template and no other artifact; `--kind heavy` keeps the base skeleton and writes the lane field into it (check: `test/commands/new.test.js`).

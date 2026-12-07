---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-08
---

# Intent: the lightweight review

## What it is

The base review is an agent session driven by a skill: it runs the mechanical check, fans one read-only
pass per artifact, merges the links, appends a round and returns one line. For a specification with one
file that ceremony costs more than the change.

The light mode is one pass. It keeps everything that makes a review a gate rather than a conversation: it
edits nothing, it cites every blocker by line, it ranks, and it ends with one verdict. It drops the fan-out,
because there is one artifact, and it refuses a delta round, because the mode exists to make one pass
sufficient.

This is the sixth and last unit the second specification was split into, and it also lands the repository
documentation the earlier units deferred. Data impact: none — the unit writes markdown and one frontmatter
field set, and keeps no store.

## Why

A review that costs more than the change is a review people skip. The light lane exists so that a ten-minute
change keeps its acceptance criterion; a five-round review would put the cost straight back and the fix would
be written without one. One pass is enough when there is one artifact and one diff, and the four questions
the pass asks are the ones that have ever caught anything: a criterion whose check cannot fail, a behaviour
stated as an implementation, a verification block that proves something else, a diff outside the boundary.

The mode is not a weaker gate. It records which mode judged the round, it narrows the verdict vocabulary to
what one pass can honestly return, and it cites and ranks exactly as the base review does; the shared rules
stay where the base contract states them.

## Scope

- the light mode of the reviewing skill: one read-only pass over the brief, the diff, the register and the
  rounds;
- the mode recorded on the round, so a reader can tell a one-pass review from a fan-out one;
- the refusal of a delta round, and the heavy lane's fan-out kept unchanged;
- the repository documentation the split deferred: the README and the lane page;
- the worked light example that proves the mode on a real tree.

## Non-Goals

The base review rules are the base specification's work, not this unit's: one verdict line, blockers ranked
first and cited by line, the three frontmatter fields, the appended round and the status transitions all
stay as the base contract states them, and this unit adds only the mode. The base non-goals stand unchanged.
In addition:

- **A second verdict vocabulary.** The light mode returns `APPROVED`, `CHANGES REQUESTED` or `BLOCKED`, the
  base three.
- **A lighter citation rule.** A blocker without a line number is dropped, in both lanes.
- **A staged or delta review.** A second round is the whole pass again.
- **A model call in the command line.** The review stays a skill; `review` dispatches to it.
- **The five units before this one.** `light-lane`, `verb-surface`, `blocked-frontier`, `seams` and
  `retro-register` are separate specifications, and this unit is the sixth of the six the split produced:
  it documents them, exercises them and does not rewrite them.

## Out of Scope

- A review dashboard, a comment stream or a notification on a verdict.
- Reviewing more than one specification in a single pass.
- Any change to the heavy lane's fan-out, its merge pass or its round grammar.

## Decisions from grilling

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 3 | The lightweight review is its own unit | this unit exists on its own and carries no lane rule |
| 7 | Each unit owns the fixtures for the codes it introduces | this unit adds a refusal, not a finding, so it owes no fixture; the round shape is proved by the reviewer's test |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it |
| 11 | The gate's non-scope blockers are debt, closed by the owning unit | the documentation deferred by five units is closed here, in the unit that finishes the split |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R26 review | a light mode with one pass and no deltas; the one-line return, the ranking and the citation rule stay the base ones | 1.1, 2.2, 2.3, 3.1, 4.1 |
| R27 machine verdict | unchanged in shape; the light round writes the same three fields and adds the mode | 2.1, 2.3 |
| R14 worked example | the example gains a light specification beside the heavy one | 5.2 |
| R15 README | documents the two lanes, the verbs and the fallbacks, with a command per claim | 5.1, 5.3 |

## Requirements

### Requirement 1: One pass for the light lane

**User Story:** As an author of a small change, I want one review pass and one verdict, so that a
ten-minute change is not reviewed in five rounds.

#### Acceptance Criteria

1. WHEN the lane is `light` THE REVIEW SHALL run one read-only pass over the brief, the diff, the register and the previous rounds, and no per-artifact pass (check: `test/skill-review.test.js`).
2. WHEN the pass runs IT SHALL open with the mechanical line `check: <n> tasks, <c> critical`, read from the report rather than counted by hand (check: `test/skill-review.test.js`).
3. WHEN the pass judges IT SHALL ask the four questions the mode exists for: a criterion whose check can fail, a behaviour stated as an implementation, a verification block that proves what the acceptance claims, and a diff inside the stated boundary (check: `test/skill-review.test.js`).

### Requirement 2: The round records its mode

**User Story:** As a reader, I want to know which kind of review judged a round, so that a one-pass verdict
is never mistaken for a fan-out one.

#### Acceptance Criteria

1. WHEN a round is written IT SHALL record the mode, `light` or `heavy`, beside its number, date, agent, model, verdict and duration (check: `test/checker/review.test.js`).
2. WHEN the mode is `light` THE VERDICT VOCABULARY SHALL be `APPROVED` and `CHANGES REQUESTED`, with `BLOCKED` reserved for a brief that cannot be read at all (check: `test/skill-review.test.js`).
3. WHEN the round and its three frontmatter fields are written THEY SHALL be written in one step, and the shared rules of R26 and R27 SHALL apply unchanged: one verdict line, blockers ranked first and cited by line, an earlier round never edited, the status moved or restored by the same rule (check: `test/checker/review.test.js`).

### Requirement 3: No delta round

**User Story:** As the owner, I want a second round to be the whole pass, so that the light mode cannot grow
into the five-step review under a shorter name.

#### Acceptance Criteria

1. IF a light specification is asked for a delta on its previous blockers THEN THE SKILL SHALL refuse with `LIGHT_REVIEW_STAGED` and run the whole pass again (check: `test/skill-review.test.js`).
2. WHEN the refusal is reported IT SHALL NOT replace the verdict line and SHALL NOT close a round (check: `test/skill-review.test.js`).

### Requirement 4: The heavy lane keeps its review

**User Story:** As a maintainer, I want the heavy review untouched, so that a new mode never weakens an old
gate.

#### Acceptance Criteria

1. WHEN the lane is `heavy` THE REVIEW SHALL keep the per-artifact pass and the merge pass of the base format, and the lane SHALL select the mode and never the verdict (check: `test/skill-review.test.js`).

### Requirement 5: The documentation of the split

**User Story:** As a reader, I want the README to explain the two lanes and the verbs, so that I can judge the
tool before installing it.

#### Acceptance Criteria

1. WHEN the README is read IT SHALL state the two lanes, name the table that decides between them, show the verb surface with its resolved line, and give the state report and the step command as the deterministic fallback (check: `test/readme.test.js`).
2. WHEN the lane page is read IT SHALL carry the lane rules, the brief grammar, the diagnostic gate, the frontier, the seams and the register, each with the command that demonstrates it, and SHALL link the worked example (check: `test/readme.test.js`).
3. WHEN the README or the lane page is read IT SHALL carry no word from the fixed vague-term list of the base format where a number or a command belongs, and the test SHALL carry that list verbatim rather than judging the prose by taste (check: `test/readme.test.js`).

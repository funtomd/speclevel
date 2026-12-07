---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
---

# Intent: the retro and the rejected register

## What it is

Two records, one purpose: what the work taught is written where the next round reads it, and a decision that was
refused does not have to be argued again.

The retro is an artifact of a specification. It holds findings, and every finding states its kind, its evidence
and where it should go: a mechanical lesson proposes a checker rule, a judgement lesson proposes a reviewer
standard. A mechanical finding without a rule id is invalid, because a lesson nobody can apply is a wish with a
date.

The rejected-changes register holds one file per refusal, with what was asked, who refused it and why, and the
condition that would reopen it. The grill skill and the review skill read it before they propose anything, so the
same rejected change does not come back as a fresh idea in the next session.

This is the fifth of the six units the second specification was split into. Data impact: none — the unit writes
two families of markdown and one stamp line inside one of them.

## Glossary

| Term | Meaning |
| --- | --- |
| specification | A directory under the specification root, in either lane; `brief.md` is a light one's only artifact |
| retro | `retro.md`, the findings of one specification, written after a wave or a session |
| finding | One numbered retro block: a kind, an evidence citation, a proposal, and an `Applied.` line once applied |
| proposal | A finding's destination: `checker rule <ID>` for a mechanical one, `reviewer standard <question>` for a judgement one |
| rejected register | `amendments/rejected/*.md`, one file per refused change |
| phrase table | The verb surface's closed map of phrasings to verbs, which grows only through a retro proposal |

## Why

Both records exist because of one measured failure: a round that proposes the same change twice pays for it
twice, and a lesson that stays in a session's memory is gone by the next session. The split between mechanical
and judgement is the load-bearing part. A mechanical lesson becomes a rule the checker runs and is worth nothing
until the rule exists; a judgement lesson becomes a question the reviewer answers, because no checker can decide
it. Writing the wrong one into the wrong slot is how a retro turns into decoration.

## Scope

- the retro grammar, its two kinds and its two destinations, with the findings that guard it;
- the `retro <slug>` verb, which prints a specification's findings and the edits a proposal needs;
- the rule that a proposal is applied by a person, and the `amend apply` verb that stamps one;
- the rejected register's record grammar and its three findings;
- the two readers: the grill skill before its first question, the review skill before its pass;
- the phrase table's growth path: a misrouted phrasing becomes a retro finding, never a quiet edit.

## Non-Goals

The base non-goals stand unchanged: no model call inside the CLI, no code generation, no orchestration, no
adapter for a foreign format, no web interface, no project tracker, no harness binding. In addition:

- **A retro accumulator across specifications.** A retro belongs to one specification at a time.
- **An applied proposal writing code.** The tool prints the rule row and the fixture path a mechanical proposal
  needs and writes neither: code generation stays a base non-goal.
- **A register of accepted changes.** It holds refusals; an accepted amendment is an ordinary commit.
- **A retro per task.** A retro is written after a wave or a session, not after every task.
- **Automatic application.** No command applies a proposal, and `amend apply` records an application that a
  person performed.
- **A tenth principle.** A judgement proposal names a `Check: review` rule as its destination; whether the band
  has room for it is the owner's call when the proposal is applied, and this unit neither adds nor removes one.
- **The five units around this one.** `light-lane`, `verb-surface`, `blocked-frontier`, `seams` and
  `review-light` are separate specifications; this is the fifth of the six.

## Out of Scope

- A dashboard over retros and refusals.
- Notifications when a register entry is cited again.
- Any change to the finding catalogue beyond the codes this unit introduces.

## Decisions from grilling

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 1 | The seams separate from the retro and the register | this unit holds the two records and none of the seams |
| 7 | Each unit owns the fixtures for the codes it introduces | eight codes are closed here, by one fixture task |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it |
| 10 | The phrase table is closed except through a retro proposal | a misroute becomes a mechanical finding with a rule id, not an edit |
| 11 | The gate's non-scope blockers are debt, closed by the owning unit | the register's grammar is closed here rather than re-litigated |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R9 `grill` | the skill reads the register before its first question and refuses a repeated refusal | 4.1 |
| R26 review | the pass reads the register and reports a repeated refusal as a blocker | 4.2 |
| the verb surface of `verb-surface` | gains two rows: `retro <slug>` and `amend apply <slug> <n>`, each with its own command module | 2.4, 2.5 |
| R27 machine verdict | unchanged; a register blocker is an ordinary blocker in the round | 4.2 |
| R22 `claim` family and its git rules | `amend apply` reuses the same "commit one file alone" rule and the same two git refusals | 2.3 |

## Requirements

### Requirement 1: The retro

**User Story:** As the owner of a repository, I want the lessons of a wave written as proposals that name their
destination, so that a mechanical lesson becomes a rule and a judgement lesson becomes a standard, and neither is
applied silently.

#### Acceptance Criteria

1. WHEN a retro is read EACH FINDING SHALL be a numbered block whose fields are a kind, an evidence citation, a proposal and — once applied — an `Applied.` line, and no other field SHALL belong to the block (check: `test/checker/retro.test.js`).
2. IF a mechanical finding proposes no checker rule id THEN THE CHECKER SHALL report `RETRO_NO_RULE_ID` at `critical`; IF a judgement finding proposes no reviewer standard THEN `RETRO_NO_STANDARD`; IF the kind is outside the two THEN `RETRO_BAD_KIND` (check: `test/checker/retro.test.js`).
3. IF a finding carries no `file:line` citation THEN THE CHECKER SHALL report `RETRO_NO_EVIDENCE` at `warn`, and IF the file holds no finding THEN `RETRO_NO_FINDINGS` at `warn`; a block is well formed without them, which is why they are advice and not a malformed block (check: `test/checker/retro.test.js`).
4. WHEN a specification carries no retro THE CHECKER SHALL produce nothing, and the checker SHALL write no file (check: `test/checker/retro.test.js`).

### Requirement 2: A proposal is applied by a person

**User Story:** As an author, I want a proposal to stay a proposal, with its application recorded, so that the
tool never marks its own homework.

#### Acceptance Criteria

1. WHEN `amend apply <slug> <n>` runs IT SHALL write `- **Applied.** <date>` into finding `n`, rewrite that one line and commit exactly one path, the retro file, in one commit (check: `test/commands/amend.test.js`).
2. WHEN the finding is mechanical THE CLI SHALL print the catalogue row and the fixture path a new rule needs, and SHALL write neither (check: `test/commands/amend.test.js`).
3. IF the index names no finding or names one already applied THEN THE CLI SHALL refuse with `E_USAGE` and exit 2; IF the working tree carries a change other than the retro file THEN `E_DIRTY` and exit 1; IF git is unavailable or the commit fails THEN `E_GIT` and exit 2 (check: `test/commands/amend.test.js`).
4. WHEN the two verbs land THEY SHALL be rows of the verb table with their preconditions, their artifact and their exit codes (check: `test/verbs.test.js`).
5. WHEN `retro <slug>` runs IT SHALL print, for each finding, its number, kind, proposal and whether it is applied, and for a mechanical proposal the two edits a rule needs; a specification with no retro SHALL print nothing and exit 0, and an unknown slug SHALL be `E_SPEC_NOT_FOUND` and exit 2 (check: `test/commands/retro.test.js`).

### Requirement 3: The rejected register

**User Story:** As a reviewer, I want every refused change written down with its reason, so that the next session
does not spend a round proposing it again.

#### Acceptance Criteria

1. WHEN a refusal is recorded IT SHALL be one file under the specification's rejected directory, with a heading naming the change, what was requested, who refused it and on what date, and the reason; the condition that would reopen it SHALL be written whenever one is known, and R3.4 governs its absence (check: `test/checker/amendments.test.js`).
2. IF a record states no reason, carries no date, or names no author — any one of the three missing — THEN THE CHECKER SHALL report `AMENDMENT_NO_REASON` at `critical` (check: `test/checker/amendments.test.js`).
3. IF a record carries no rejected heading with a slug THEN THE CHECKER SHALL report `AMENDMENT_NO_TITLE` at `critical` (check: `test/checker/amendments.test.js`).
4. IF a record names no condition that would reopen it THEN THE CHECKER SHALL report `AMENDMENT_NO_REOPEN` at `warn` (check: `test/checker/amendments.test.js`).
5. WHEN a specification carries no rejected directory THE CHECKER SHALL produce nothing (check: `test/checker/amendments.test.js`).

### Requirement 4: The two readers

**User Story:** As the owner, I want the register read before anything is proposed, so that a refusal holds.

#### Acceptance Criteria

1. WHEN the grill skill starts IT SHALL read every record of the specification before its first question, and SHALL refuse a change already refused without new evidence, reporting `G_REJECTED_REPROPOSED` and naming the record (check: `test/skill-grill.test.js`).
2. WHEN the review skill runs ITS PASS SHALL read the register and SHALL report a blocker that repeats a refused change without new evidence, naming the record it repeats (check: `test/skill-review.test.js`).

### Requirement 5: How the phrase table grows

**User Story:** As the owner, I want a misrouted phrasing to leave a rule behind, so that the table grows by
decision and not by a quiet edit.

#### Acceptance Criteria

1. WHEN a phrasing misroutes THE GRILL SHALL record it as a mechanical retro finding whose rule id is `RESOLVE_TO_<VERB>`, verb upper-cased, and SHALL NOT edit the phrase table itself (check: `test/skill-grill.test.js`).

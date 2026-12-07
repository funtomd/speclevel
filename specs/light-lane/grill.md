# Grill: the light lane

Every question below was asked in the round of 2026-12-07 and answered by the owner; the canonical round file is
`q-spec2.md` and the answers are `answers-spec2.md`, both outside the repository. The number in each heading is
the question's number in that round, so a decision that shapes several units is cited by number rather than
repeated. A choice the round did not settle is recorded as an assumption, with its reason, in the closing block.

### Q1. Should the split refine the gate's five units to six by separating the seams from the retro and the register?

asked: owner, round 2026-12-07 - question 1

**Answer.** Six units, not five; separate the seams from the retro and the rejected register.

**Change.** This unit is the first of six and names the other five as non-goals, so nothing of theirs is written
here and nothing of this is written there.

### Q2. Should the lane rule and the brief artifact be one unit or two?

asked: owner, round 2026-12-07 - question 2

**Answer.** The lane rule and the brief are ONE unit, "light lane". A lane-only unit could not pass its own
end-to-end check.

**Change.** One specification with one contract pair, one trigger table and one brief grammar, and one end-to-end
run that creates, claims, checks and ships a light specification.

### Q5. What happens to the old `specs/task-lanes/` text?

asked: owner, round 2026-12-07 - question 5

**Answer.** Delete `specs/task-lanes/` in the first split commit; keep the branch and this round as the record,
because `superseded_by` names one successor and there are six.

**Change.** The deletion is already executed, not pending: commit `322fb7a`, the first commit of this unit, is the
one that removes `specs/task-lanes/` and adds `specs/light-lane/` in the same change. No task carries it because
no task can: a deletion that precedes every task of the unit is history, and the branch it lives on is the record
the answer asks for.

### Q7. Does each unit own the fixtures for the codes it introduces?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces, because the completeness test walks the
catalogue and a code without a fixture is exactly the defect it reports.

**Change.** Task 13 closes this unit's codes with fixtures instead of deferring them to a later pass.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task in this unit declares `_Tests: mvp`, and the testing strategy enumerates its boundaries
instead of generating them.

### Q9. May the single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit: each unit's `grill.md` carries the decisions that shaped it, the shared
ones cited by number.

**Change.** This file holds six of the round's twelve decisions, each with its round number, and the intent's
decision table repeats them in one line each.

### Assumed

asked: assumed - the unit's slug `light-lane`, the names of its two contract files and the requirement numbering are the author's choice; the round fixed the unit's boundary, its internal scope and its place as the first of the six. Risk if reworked: the lane rule and the brief would have to be split again, and the end-to-end run of a light specification would then have no unit to live in.

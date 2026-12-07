# Grill: the lightweight review

The round of 2026-12-07 is the record. Every question below carries its number in that round on a plain
marker line, and the owner answered each of them; the closing block records the choices the round did not
settle, and those are marked as assumptions rather than presented as answers.

### Q3. Does the lightweight review get its own unit?

asked: owner, round 2026-12-07 - question 3

**Answer.** Its own unit — it rewrites the reviewing skill and adds a mode to the review contract, and it is
the change that puts the frozen review at most risk.

**Change.** This unit exists on its own, holds no lane rule and no mechanism, and is the last of the six.

### Q7. Does each unit own its fixtures?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces.

**Change.** This unit adds a refusal rather than a catalogue code, so it owes no fixture; the round's shape
is proved by the reviewer's test instead, and that reasoning is written into the intent rather than left as
an omission.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task declares `_Tests: mvp`, and no task carries an exception.

### Q9. May this single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit; the shared decisions are cited by number.

**Change.** This file holds five of the round's twelve decisions.

### Q11. Do the gate's non-scope blockers become debt?

asked: owner, round 2026-12-07 - question 11

**Answer.** The gate's non-scope blockers are debt, closed by the unit that owns the file they live in.

**Change.** The documentation that five units deferred is closed here, in the unit that finishes the split,
and the README is edited once.

### Assumed

asked: assumed - the slug `review-light`, the contract's name, the requirement numbering and the decision to put the worked example and the documentation in this last unit are the author's choice; the round fixed the mode as its own unit and the debt rule, not this internal layout. Risk if reworked: the example and the documentation would move to a separate unit and this one would shrink to the skill and the round.

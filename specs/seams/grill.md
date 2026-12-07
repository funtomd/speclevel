# Grill: seams

The round of 2026-12-07 is the record. Every question below carries its number in that round on a plain marker
line, and the owner answered each of them; the closing block records the choices the round did not settle, and
those are marked as assumptions rather than presented as answers.

### Q1. Should the seams be separated from the retro and the register?

asked: owner, round 2026-12-07 - question 1

**Answer.** Six units, not five; separate the seams from the retro and the rejected register.

**Change.** This unit exists on its own: one section, one checker, two skill rules and one template, with nothing
of the register in it.

### Q7. Does each unit own its fixtures?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces.

**Change.** The seam code is closed here, inside the task that produces it, so the catalogue completeness test
needs no later pass.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task declares `_Tests: mvp`.

### Q9. May this single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit; the shared decisions are cited by number.

**Change.** This file holds five of the round's twelve decisions.

### Q11. Do the gate's non-scope blockers become debt?

asked: owner, round 2026-12-07 - question 11

**Answer.** The gate's non-scope blockers are debt, closed by the unit that owns the file they live in.

**Change.** The conflict between a required seam section and a frozen specification that cannot carry one is
closed here rather than deferred: the section is demanded only of a specification that declares its lane, and
the stale catalogue sentence is recorded as debt for the owner of that file.

### Assumed

asked: assumed - the slug `seams`, the requirement numbering and the decision to make the section conditional on a declared lane are the author's choice, recorded because the round fixed the separation and the debt rule, not this unit's internal shape. Risk if reworked: the two skill rules could move into the units that own those skills, and this unit would shrink to the section and its checker.

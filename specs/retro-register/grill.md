# Grill: the retro and the rejected register

The round of 2026-12-07 is the record. Every question below carries its number in that round on a plain marker
line, and the owner answered each of them; the closing block records the choices the round did not settle, and
those are marked as assumptions rather than presented as answers. That closing block is not a question: it
carries the `asked: assumed - <reason>` line the round's normalisation requires, and a reader must not count it
as one of the answers.

### Q1. Should the seams be separated from the retro and the register?

asked: owner, round 2026-12-07 - question 1

**Answer.** Six units, not five; separate the seams from the retro and the rejected register.

**Change.** This unit holds the two records and none of the seams, so the grammar of a proposal and the grammar of
a refusal are judged together and the seam section is judged elsewhere.

### Q7. Does each unit own its fixtures?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces.

**Change.** Eight codes are closed here by one fixture task, one directory per family.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task declares `_Tests: mvp`, with no exception.

### Q9. May this single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit; the shared decisions are cited by number.

**Change.** This file holds six of the round's twelve decisions, and the intent's table repeats them with the same
numbers.

### Q10. Is the phrase table closed to growth except through a retro proposal?

asked: owner, round 2026-12-07 - question 10

**Answer.** Closed except by a retro proposal, so a misrouted phrasing leaves a rule behind instead of a quiet
edit.

**Change.** The retro is the only path that grows the phrase table: a misroute is a mechanical finding whose rule
id is `RESOLVE_TO_<VERB>`, and the grill skill may not edit the table.

### Q11. Do the gate's non-scope blockers become debt?

asked: owner, round 2026-12-07 - question 11

**Answer.** The gate's non-scope blockers are debt, closed by the unit that owns the file they live in.

**Change.** The register's grammar, including the reopen line as a warning rather than a blocker, and the git
refusals of `amend apply` are settled here instead of being carried into a later unit.

### Assumed

asked: assumed - the slug `retro-register`, the contract's name, the requirement numbering and the decision that `amend apply` stamps a finding instead of writing a rule are the author's choice; the round fixed the two records, their readers and the phrase rule, not this internal shape. Risk if reworked: the two verbs could move into the verb surface unit and this one would keep the two grammars and the two readers.

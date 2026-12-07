# Grill: the verb surface

The round of 2026-12-07 is the record. Every question below carries its number in that round on a plain marker
line, and the owner answered each of them; the closing block records the choices the round did not settle, and
those are marked as assumptions rather than presented as answers.

### Q3. Does the lightweight review get its own unit?

asked: owner, round 2026-12-07 - question 3

**Answer.** Its own unit — it rewrites the reviewing skill and adds a mode to the review contract.

**Change.** This unit moves the reviewing skill into the namespace and adds `review` as a row; the mode itself
is another unit's work and is named as a non-goal.

### Q4. Where does the verb surface land?

asked: owner, round 2026-12-07 - question 4

**Answer.** The verb surface goes second, right after the light lane, because the third specification (schema
as data, command profiles) depends on it by name.

**Change.** This unit is second of six, its slug is fixed by the third specification's dependency, and it
declares `dependsOn: ["speclevel-mvp", "light-lane"]` in its graph.

### Q6. Do the units run one at a time?

asked: owner, round 2026-12-07 - question 6

**Answer.** Units run one at a time; splitting the shared catalogue or `init` is a separate refactor with its
own specification.

**Change.** The table, the phrases, the five skills and the installer land in one pass here, and the installer
is one task rather than a per-unit edit.

### Q7. Does each unit own its fixtures?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces.

**Change.** This unit adds no catalogue code, so it owes no fixture; its refusal codes are proved by the verb
test and the end-to-end run, and that is stated in the architecture rather than left implicit.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task declares `_Tests: mvp`, and the one task that lacked a test in an earlier draft now owns
`test/skills-internal.test.js`.

### Q9. May this single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit; the shared decisions are cited by number.

**Change.** This file holds eight of the round's twelve decisions, and the intent's table repeats each in one
line with the same number.

### Q10. Is the phrase table closed to growth except through a retro proposal?

asked: owner, round 2026-12-07 - question 10

**Answer.** Closed except by a retro proposal, so a misrouted phrasing leaves a rule behind instead of a quiet
edit.

**Change.** The resolution refuses a text outside the table with one question, the contract states that the
table grows only through a retro finding, and no command can append a row.

### Q12. Where does cross-specification order live?

asked: owner, round 2026-12-07 - question 12

**Answer.** A top-level `dependsOn` in the task-graph JSON, documented in the format contract and validated, so
a misspelled dependency is a finding.

**Change.** The graph of this unit carries both names; the validation lands with the frontier unit, which reads
the graph for readiness.

### Assumed

asked: assumed - the unit's slug is `verb-surface` because the third specification declares that name, and beyond it the names of its two contract files, its task numbering and the split of its five skills across four tasks are the author's choice; the round fixed its position and its scope, not its internal layout. Risk if reworked: the skills and the installer are separable from the table and the phrases, and a later unit could take them without touching either of the two data files.

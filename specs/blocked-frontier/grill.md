# Grill: declared blockers and the frontier

The round of 2026-12-07 is the record. Every question below carries its number in that round on a plain marker
line, and the owner answered each of them; the closing block records the choices the round did not settle, and
those are marked as assumptions rather than presented as answers. That closing block is not a question: it
carries the `asked: assumed - <reason>` line the round's normalisation requires, and a reader must not count it
as one of the answers.

### Q6. Do the units run one at a time?

asked: owner, round 2026-12-07 - question 6

**Answer.** Units run one at a time, because every unit adds rows to the shared catalogue and to `init`.

**Change.** The order of the split becomes a validated fact here rather than a note in a document: the units
that cannot run together now say so in their graphs.

### Q7. Does each unit own its fixtures?

asked: owner, round 2026-12-07 - question 7

**Answer.** Each unit owns the fixtures for the codes it introduces.

**Change.** Six codes are introduced here and closed by one fixture task, which is also what makes `Mode:
stabilize` true for this unit.

### Q8. What test scope does each unit carry?

asked: owner, round 2026-12-07 - question 8

**Answer.** `mvp` throughout — one owning test per behaviour, no fuzz and no golden files.

**Change.** Every task declares `_Tests: mvp`.

### Q9. May this single round's answers be recorded per unit?

asked: owner, round 2026-12-07 - question 9

**Answer.** One round, sliced per unit; the shared decisions are cited by number.

**Change.** This file holds five of the round's twelve decisions, and the intent's table repeats them with the
same numbers.

### Q12. Where does cross-specification order live?

asked: owner, round 2026-12-07 - question 12

**Answer.** A top-level `dependsOn` in the task-graph JSON, documented in the format contract and validated, so a
misspelled dependency is a finding.

**Change.** Requirement 4 and its two codes; the graph of this unit carries three names and is validated by the
same check that reads every other specification's graph.

### Assumed

asked: assumed - the slug `blocked-frontier`, the contract's name and the split of the work into seven tasks are the author's choice, and so is the placement of the specification order inside this unit: the round fixed six units, and requirement 4 ships here because it validates the same graph the plan reads and reuses the same tree port and cycle machinery, which a seventh unit would duplicate. Risk if reworked: the order check would become a seventh unit and this one would keep the field, the plan and the two refusals.

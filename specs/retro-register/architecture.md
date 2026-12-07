# Architecture: the retro and the rejected register

## Overview

One choice decides this unit: **the record states its destination, and the tool never applies it.** A finding
carries a proposal shaped for the place it belongs, so applying it is a mechanical edit a person can make; the
tool stamps the application and prints what a new rule needs, and writes no code.

The second choice: **the register is read before a proposal, not after.** Both readers open it first, so a
refusal is a fact the round starts from instead of a blocker it discovers at the end.

## Components

```
src/
├── checker/
│   ├── retro.js                # the retro grammar
│   ├── amendments.js           # the rejected register
│   └── index.js                # + the two checkers and their subsets
├── commands/
│   ├── retro.js                # prints the findings and the edits a proposal needs
│   └── amend.js                # one finding stamped applied
└── verbs/table.json            # + `retro`, + `amend apply`
assets/
├── templates/{retro.md,amendments/rejected.md}
└── blocks/{retro-finding.md,amendment.md}
assets/skills/internal/
├── speclevel-grill/SKILL.md    # + the register read, + G_REJECTED_REPROPOSED, + the phrase rule
└── speclevel-review/SKILL.md   # + the register read, + the repeated-refusal blocker
```

## Data Model

```js
// RetroModel — one finding, one block
{ findings: [ { id: "1", kind: "mechanical", evidence: "tasks.md:41", applied: "2026-12-09" | null,
                proposal: { kind: "rule", id: "TASK_DUPLICATE_OUTPUT_ACROSS_WAVES" } },
              { id: "2", kind: "judgement", evidence: "review.md:12", applied: null,
                proposal: { kind: "standard", question: "..." } } ] }

// Refusal — one record of the register
{ file: "amendments/rejected/three-lanes.md", slug: "three-lanes",
  requested: "...", date: "2026-12-07", by: "the owner", reason: "...", reopen: "..." }
```

Invariants:

- A finding's block is the four bold-prefixed lines `Kind.`, `Evidence.`, `Proposal.` and, once applied,
  `Applied.`; nothing else belongs to it, and the stamp writes the same `- **Applied.** <date>` line the
  grammar reads, so a written finding is never invalid by construction.
- A finding's kind decides its proposal shape; the other shape is the finding, not a warning.
- `applied` is written by `amend apply` and by nothing else; a finding without it is open.
- A record's reason carries the date and the author, because a refusal without a date is an opinion.

## Error Model

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `RETRO_BAD_KIND` | critical | A finding's kind is neither `mechanical` nor `judgement` |
| `RETRO_NO_RULE_ID` | critical | A mechanical finding proposes no checker rule id |
| `RETRO_NO_STANDARD` | critical | A judgement finding proposes no reviewer standard |
| `RETRO_NO_EVIDENCE` | warn | A finding carries no `file:line` citation |
| `RETRO_NO_FINDINGS` | warn | The retro holds no finding block |
| `AMENDMENT_NO_TITLE` | critical | A rejected record carries no rejected heading with a slug |
| `AMENDMENT_NO_REASON` | critical | A record states no reason, or neither a date nor an author |
| `AMENDMENT_NO_REOPEN` | warn | A record names no condition that would reopen it |
| `E_USAGE` | exit 2 | `amend apply` named an index that does not exist or is already applied, or a flag its row does not accept |
| `E_DIRTY` | exit 1 | `amend apply` found a working-tree change other than the retro file it rewrites |
| `E_GIT` | exit 2 | `amend apply` ran where git is absent, the directory is not a repository, or the commit failed |
| `E_SPEC_NOT_FOUND` | exit 2 | `retro` or `amend apply` named a specification that does not exist |

`G_REJECTED_REPROPOSED` is **not** in this table: it is a refusal of the grill skill, which is an agent asset and
has no process exit status. It is listed with its condition in `contracts/amendments.md` beside the two other
grill refusals of the verb surface, and no catalogue entry claims it, because `makeFinding` takes severity from
the catalogue and this code is never a finding.

`E_DIRTY` and `E_GIT` are the base claim family's own codes, reused with the same meaning: a write that commits
one path refuses when the tree carries another change, and fails when git cannot commit. `amend apply` follows
that precedent rather than inventing a second vocabulary for the same situation.

## CLI Surface

| Verb | Change in this unit |
| --- | --- |
| `retro <slug>` | new: prints each finding with its kind, its proposal and whether it is applied, plus the two edits a mechanical proposal needs; silent and exit 0 for a specification without a retro |
| `amend apply <slug> <n>` | new: writes `- **Applied.** <date>` into one finding, commits that one path, and prints the rule row and the fixture path for a mechanical proposal |

Both rows are asserted by the verb table's row-for-row test, and both are appended to the surface the light lane
and the verb surface established.

## Seams

### Seam 1: the retro, the catalogue and the two verbs

- **Interface.** `retro.md`, `src/checker/retro.js`, `src/commands/retro.js`, `src/commands/amend.js`, the finding
  catalogue.
- **Catches.** A mechanical finding with no rule id, a judgement finding disguised as a rule, an application
  stamped twice, and a stamp that a dirty tree or a broken repository would half-write.
- **Misses.** A proposal for a class the checker already covers under another code; the retro cannot know the
  catalogue's scope, so the person who applies the proposal is the one who notices.
- **Status.** confirmed

### Seam 2: the register and its two readers

- **Interface.** `amendments/rejected/*.md`, the grill skill, the review skill.
- **Catches.** A record without a reason, and a proposal that repeats a record with no new evidence.
- **Misses.** A refusal whose wording differs enough that a reader does not connect it to the new proposal; the
  register matches meaning, and the reader is a model with a question it must answer in the round.
- **Status.** confirmed

## Contracts

- `contracts/amendments.md` — the finding block with its four fields, the `retro` verb, the register record, the
  application stamp with its git rules, the two readers, the phrase-table growth (`RESOLVE_TO_<VERB>`), and the
  grill refusal that has no exit status.

## Testing

| Level | Files | Proves |
| --- | --- | --- |
| Checkers | `test/checker/retro.test.js`, `test/checker/amendments.test.js` | Each finding at its line, the two proposal shapes, the record fields, an absent artifact producing nothing, and the subset running alone (`test/commands/check-subset.test.js`) |
| Commands | `test/commands/amend.test.js`, `test/commands/retro.test.js`, `test/verbs.test.js` | The stamp in one line and one path, the two printed edits, the three refusals, the printed findings of `retro`, and the two new rows |
| Assets | `test/skill-grill.test.js`, `test/skill-review.test.js`, `test/templates.test.js` | The register read before the first question and before the pass, the two refusal classes, the phrase rule, and the two templates with their block skeletons |
| Fixtures | `test/fixtures/retro-invalid/`, `test/fixtures/amendment-invalid/`, `test/fixtures.test.js` | One fixture per new code, so the catalogue completeness test keeps passing |
| End to end | `test/e2e.test.js` | A finding is stamped applied in one changed line and one commit, and a mechanical finding without a rule id fails the check |

`mvp` throughout: one owning test per behaviour, boundaries enumerated, no fuzz and no golden files.

## Data Impact

`data impact: none` for every external store: the unit owns no database, no queue and no remote service. What it
writes, and how a wrong write is undone:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| `retro.md` | one finding block per lesson | a wrong stamp is one line in one block | `amend apply` rewrites one line and commits one path; a revert removes the stamp |
| `amendments/rejected/*.md` | append-only prose | none | a record is written by the skill or by a person, never by a command |
| the verb table | two appended rows | a row for a verb with no module would dead-end | the row-for-row test and the end-to-end run cover both rows |
| the grill and review skill texts | two files | a worker who skips the register repeats a refusal | the refusal is stated in both texts and asserted by their tests |

Rollback is the git revert of the one commit `amend apply` created; the checker writes nothing, and the two
readers write nothing.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js check specs/retro-register --only=retro
node bin/speclevel.js check specs/retro-register --only=amendments
node bin/speclevel.js retro retro-register
```

Expected: `npm test` exits 0; the whole-tree check reports zero `critical` findings; each subset exits 0, because
this specification carries neither artifact yet and an absent artifact produces no finding; `retro` prints
nothing and exits 0 for the same reason. `amend apply` is exercised by its own test against a temporary
specification, because a stamp on a file that does not exist would be a false example.

# Architecture: seams

## Overview

One choice decides this unit: **the seam is a claim, and the claim is judged, not computed.** A command can
verify that a block carries four fields; only a reader can say whether a misses line names a real blind spot.
So the checker enforces the shape and reports it at `warn`, the review judges the content, and the executor
refuses to build a test on a seam the author has left `unconfirmed`.

The second choice: **the requirement is conditional on the declaration.** The section is demanded of a
specification that declares `kind: heavy`; a specification that declares no lane keeps the base section set,
because a frozen file cannot be edited by this unit's rules and a permanent warning on it would be a defect with
no owner.

## Components

```
src/checker/
├── seams.js                    # seam blocks of a heavy architecture
├── architecture.js             # + `Seams` in the required section set of a declared lane
├── index.js                    # + the checker and the `seams` subset
└── ../findings.js              # + the SEAM_INCOMPLETE catalogue row
src/commands/check.js           # + the `seams` subset name and E_SPEC_NOT_FOUND
assets/
├── templates/architecture.md   # + the seam section skeleton and the `none` form
└── blocks/seam.md              # one skeleton per seam block
assets/skills/internal/
├── speclevel-execute/SKILL.md  # + the unconfirmed-seam refusal and the `seams` report field
└── speclevel-review/SKILL.md   # + the misses-line judgement and the none-versus-tests rule
```

## Data Model

```js
// Seam — one block of the heavy architecture
{ id: "6", name: "the verb door and the trigger table", interface: "speclevel task",
  catches: "...", misses: "...", status: "confirmed" | "unconfirmed", line: 214 }
```

Invariants:

- `line` is the block's heading line, which is also the line a finding and a review blocker cite; a malformed
  block that has no readable heading is reported at the nearest heading above it.
- A seam is identified by its number inside its specification, and the number is what a blocker cites; a
  repeated number is reported at the second block, because two seams with one identity cannot both be cited.
- `status` has two values; anything else is the same finding as a missing field, because a status outside the
  pair cannot be judged.
- `confirmed` is the author's written claim. The review may turn a claim it finds hollow into a blocker and the
  author then corrects the line; the executor reads the field as written, because an agent asset cannot observe
  a review.

## Error Model

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `SEAM_INCOMPLETE` | warn | A seam block lacks its interface, its catches, its misses or its status; its heading does not match the shape; a number repeats; or its status is outside `confirmed` and `unconfirmed` |
| `ARCH_MISSING_SECTION` | warn | A specification that declares `kind: heavy` carries no `## Seams` section |
| `E_SPEC_NOT_FOUND` | exit 2 | `check --only=seams` named a specification that does not exist |
| `D_SEAM_UNCONFIRMED` | refusal, no exit code | The executor was about to write a test for a behaviour whose seam is `unconfirmed`; it stops the task and releases it |

The severity is `warn` on purpose. The base contract reserves `critical` for a broken machine-readable
contract and gives `warn` to metadata that is readable but incomplete, with `TASK_NO_TYPE` and `TASK_NO_TESTS`
as the precedent; a seam block is metadata, so this unit adds no exception to that rule and changes no catalogue
severity.

## Seams

### Seam 1: the seam itself

- **Interface.** `## Seams` in a heavy architecture, `src/checker/seams.js`, the executor's test decision.
- **Catches.** A block with no misses line, a heading without a number or a repeated number, a status outside
  the pair, an empty section, and a test written on a seam marked unconfirmed.
- **Misses.** A confirmed seam whose catches line overstates what its tests prove, because the confirmation is a
  claim and only the review reads it against the diff.
- **Status.** confirmed

### Seam 2: the section set and the lane declaration

- **Interface.** `src/checker/architecture.js`, the `kind` field of the primary artifact.
- **Catches.** A specification that declares `kind: heavy` and skips the section.
- **Misses.** A specification that declares no `kind` at all: it keeps the base section set by design, so a
  heavy specification written before the lane format is never asked for a section it cannot gain from this
  unit. The lane unit reports the missing declaration as advice, which is where that gap is visible.
- **Status.** confirmed

## Contracts

- `contracts/seams.md` — the section and its condition, the block grammar with the `none` form, the status
  pair, the executor's refusal and report field, and the review's two judgements.

## Testing

| Level | Files | Proves |
| --- | --- | --- |
| Checkers | `test/checker/seams.test.js`, `test/checker/architecture.test.js` | The four fields, the heading shape, a repeated number, the `none` form, an empty section, and the section demanded only of a declared lane |
| Command | `test/commands/check-subset.test.js` | The `seams` subset runs alone, and an unknown specification is exit 2 |
| Assets | `test/skill-execute.test.js`, `test/skill-review.test.js` | The stop, the seam named, the `seams` report field, the misses judgement and the none-versus-tests blocker |
| Fixtures | `test/fixtures/seam-incomplete/`, `test/fixtures.test.js` | One fixture for the seam code, so the catalogue completeness test keeps passing |

`mvp` throughout: one owning test per behaviour, boundaries enumerated, no fuzz and no golden files.

## Data Impact

`data impact: none` for every external store: the unit writes findings and no other data. The one effect it
has on existing specifications is bounded and worth stating:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| the `## Seams` section of an existing architecture | one section | a specification that declares a lane and has no section gains one warning | every specification in this repository that declares a lane already carries the section, so no warning is added by this unit; the frozen base specification declares no `kind` and is exempt |
| the seam blocks of those architectures | headings with four fields | a malformed block is a warning, never a failure | the section is written by hand and checked at `warn`, so a half-written block cannot block a merge |
| the report of an execution run | one extra array on a task row | a consumer that parses the row strictly sees a new key | the key is added only for a specification that declares its lane, and the base contract's row is otherwise unchanged |

The frozen catalogue's `ARCH_MISSING_SECTION` sentence still names the five base sections. This unit extends the
required set for a declared lane in `contracts/seams.md` and records the stale sentence as debt: the base
specification is frozen, so the correction belongs to whoever next owns that file, and no task here may edit it.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js check specs/seams --only=seams
```

Expected: `npm test` exits 0; the whole-tree check reports zero `critical` findings and exits 0; the subset
runs alone, prints this specification's two seam blocks with no finding and exits 0, and an unknown
specification name is the only outcome that exits 2, as `contracts/seams.md` states. A red code is a reason not
to hand the task back, never a reason to rewrite the test.

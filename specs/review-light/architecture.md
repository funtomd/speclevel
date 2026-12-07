# Architecture: the lightweight review

## Overview

One choice decides this unit: **the mode selects the pass, never the verdict.** The light mode drops the
fan-out and keeps the citation rule, the ranking and the one-line return, so a green light verdict means
exactly what a green heavy verdict means. The second choice: **the round is the artifact**, so the mode, the
round and the three frontmatter fields are written in one step and the caller reads either.

## Components

```
assets/skills/internal/
└── speclevel-review/SKILL.md   # + the light mode, + LIGHT_REVIEW_STAGED
src/checker/
└── review.js                   # + the mode and the duration on a round
README.md                       # + the two lanes, the verbs, the fallbacks
docs/lanes.md                   # the lane page
```

## Data Model

```js
// ReviewRound — one round, in either lane
{ number: 2, date: "2026-12-09", agent: "speclevel-review", model: "<id>",
  mode: "light" | "heavy", durationMin: 1.8,
  verdict: "CHANGES REQUESTED", blockers: 2, nonBlockers: 0,
  items: [ { file: "brief.md", line: 34, text: "..." } ] }
```

Invariants:

- `mode` is written with the round, not derived later: a reader of the artifact must not have to open the
  skill to know which pass judged it.
- The verdict vocabulary is the base three; the light mode narrows what it can honestly return, not what the
  round may record.
- A blocker carries `file` and `line`; an item without a line is dropped before the round is written.
- Round numbers increase strictly in one artifact, and an earlier round is never edited.

## Error Model

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `LIGHT_REVIEW_STAGED` | refusal, exit 1 | A light specification was asked for a delta round instead of the whole pass |
| `EDIT_REFUSED` | refusal, exit 1 | The skill was asked to edit a specification file; the refusal never replaces the verdict line |
| `REVIEW_ROUND_OUT_OF_ORDER` | critical | A round's number is not greater than the previous one |
| `REVIEW_ROUND_NO_VERDICT` | critical | A round carries no verdict line |
| `REVIEW_ROUND_INCOMPLETE` | warn | A round heading carries no date, or the round names no agent |

The three round codes are the base codes, unchanged; this unit adds no catalogue code and therefore owes no
fixture, which is why the testing strategy below names no fixture level.

## Seams

### Seam 1: the mode and the verdict

- **Interface.** the reviewing skill, the lane field, the round in the review artifact.
- **Catches.** A per-artifact pass run for a light specification, a delta round, and a round whose mode or
  verdict vocabulary drifted from the contract.
- **Misses.** A light pass that reads the brief carefully and still misses a link to another specification,
  because the mode has no merge pass; the register read and the four questions are the defence, and the heavy
  lane remains available for anything that needs the links judged.
- **Status.** confirmed

### Seam 2: the round writer and the frontmatter

- **Interface.** `src/checker/review.js`, the frontmatter writer, the round.
- **Catches.** A round appended without its three fields or without its mode, a round out of order, and an
  edited earlier round.
- **Misses.** A verdict written in the fields and a different one in prose, because two writers cannot be
  compared by a checker; the skill writes both in one step and the round is the authority.
- **Status.** confirmed

## Contracts

- `contracts/review-light.md` — the one pass, its four questions, the one-line return, the round with its mode
  and duration, the three fields, the delta refusal and the heavy lane it must not weaken.

## Testing

| Level | Files | Proves |
| --- | --- | --- |
| Assets | `test/skill-review.test.js` | The one pass, the four questions, the ranking, the citation rule, the delta refusal, and the heavy fan-out kept |
| Checker | `test/checker/review.test.js` | The round with its mode and duration, its order, its verdict and its three fields |
| Documentation | `test/readme.test.js` | The two lanes, the verbs, the fallbacks and the lane page, with a command per claim |
| End to end | `test/e2e.test.js` | A light specification reviewed in one round and shipped; a heavy one still reviewed in its own shape |

`mvp` throughout: one owning test per behaviour, boundaries enumerated, no fuzz and no golden files.

## Data Impact

`data impact: none` for every external store: no database, no queue, no remote service. What the unit writes
is the review artifact and three frontmatter fields, both inside the specification:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| `review.md` (heavy) or the light review artifact | append-only rounds | none | a round is appended, never edited; an earlier round stays valid as the format grows |
| `verdict`, `reviewed`, `blockers` | three flat frontmatter fields | a wrong write is read by `check --gate` | the frontmatter writer rewrites only those keys and preserves every other byte, as the base contract defines |
| the example's brief and code | the worked light specification | none | it is an example, replaced by `--force` and restored by a revert of its commit |

Rollback is the git revert of the round's commit; no command writes more than one file plus one commit, and
the checker writes nothing.

## Verification

These commands are all available when this unit starts, because every one of them is delivered by a unit this
one depends on: `check` and `check specs` come from the base format, `next` comes from `verb-surface`, and the
example comes from the base format with its light sibling added by task 3.

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical
node bin/speclevel.js next light-lane
```

Expected: `npm test` exits 0; both checks print a summary with zero `critical` findings and exit 0; `next`
exits 0 and prints one task line with its wave and its open blockers (`next` is the `verb-surface` verb, and
its exit codes are 0 and 2, so a specification that is not found is exit 2 rather than a failure of this
unit). A red line is a reason not to hand the task back, never a reason to rewrite the test.

# Contract: the lightweight review

## Interface

The base review is an agent session driven by a skill: the mechanical check, one read-only pass per
artifact, a merge pass over the links, a round and a one-line return. The light mode keeps the gate and drops
the ceremony. It is one pass over one brief and its diff, and it is selected by the lane, never by the caller.

### The pass

1. **Mechanical first.** Run the check on the specification and print `check: <n> tasks, <c> critical`, the
   opening line the base review prints. The numbers come from the report, never from a count of its own.
2. **One read.** The brief, the diff against the stated base, the rejected register and the round history,
   in one pass. There is no per-artifact fan-out, because there is one artifact.
3. **Four questions.** Does every acceptance criterion name a check that can fail? Does the behaviour section
   state an observable effect rather than an implementation? Does the verification block run what the
   acceptance claims? Does the diff stay inside the boundary the brief states?
4. **Append the round.** One round in the review artifact with its number, date, agent, model, verdict and
   items, and the three frontmatter fields in the same step. An earlier round is never edited.
5. **Return one line.** `<VERDICT> · <n> blockers · <path of the review artifact>`.

Blockers come first, each cited as `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker with no
line number is dropped, exactly as in the base contract. The verdict vocabulary is the base one, narrowed to
what one pass can honestly return: `APPROVED` and `CHANGES REQUESTED`. `BLOCKED` stays available for a brief
that cannot be read at all, because a file that does not parse is not a specification with defects.

### No deltas

A second round is the whole pass again. A light specification asked for a delta on its previous blockers is
refused with `LIGHT_REVIEW_STAGED`, because the mode exists to make one pass sufficient and a delta review is
the first step of the five-step review wearing a shorter name. The refusal is a refusal: it does not replace
the verdict line and it does not close a round.

### What the mode keeps from the base

- Read-only: the skill edits no specification file. It may append the round and write the three frontmatter
  fields, and it writes nothing else.
- The register: a blocker that repeats a change the register refused, with no new evidence, is reported as a
  blocker, and the round names the record it repeats.
- The rationalization table and the unclear-task rule: an item that names only files, or says "make it work",
  is a blocker rather than a task.
- The heavy lane keeps the per-artifact fan-out and the merge pass. The lane selects the mode; it never
  weakens the verdict.

### The one line

```
CHANGES REQUESTED · 2 blockers · specs/review-light/review.md
```

The line is the whole return value. A caller that needs the blockers reads the round, which names each by
line; a caller that needs the state reads the frontmatter.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| the specification | directory | One brief and, when present, the review artifact |
| `--base` | git ref | The base of the diff; when absent the pass judges the working tree of the recorded branch |
| the mechanical report | JSON | Read first, for the opening line and the finding count |
| the rejected register | text | Read before the pass, so a refused change is not re-proposed |
| previous rounds | text | Read for what was already raised and answered |

## Outputs

A round appended to the review artifact:

```markdown
## Round 1 — 2026-12-09 ~09:14 — `speclevel-review` on `<model id>`

**Verdict: CHANGES REQUESTED** · mode light · 2 blockers · 0 non-blockers · 1.8 min

1. `brief.md:34` — the acceptance names the redirect helper instead of the redirect — state the visible
   effect.
2. `brief.md:41` — the verification runs the whole suite while the acceptance names one file — run what the
   criterion names.
```

The verdict line carries the mode, the blocker count, the non-blocker count and the duration, which is the
base shape plus one field; `mode` and `durationMin` are the two fields this unit adds to the round, and they
are the only ones. Three frontmatter fields in the brief are written in the same round: `verdict`, `reviewed`,
`blockers`. On `APPROVED` the status moves to `approved`; on `CHANGES REQUESTED` the status the round found is
restored; in both cases `reviewed` is the round date and `blockers` is its blocker count — the base rules of
R26 and R27, unchanged.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `LIGHT_REVIEW_STAGED` | exit 1 | A light specification was asked for a delta round instead of the whole pass |
| `REVIEW_ROUND_OUT_OF_ORDER` | critical | A round's number is not greater than the previous one |
| `REVIEW_ROUND_NO_VERDICT` | critical | A round carries no verdict line |
| `REVIEW_ROUND_INCOMPLETE` | warn | A round heading carries no date, or the round names no agent |
| `EDIT_REFUSED` | exit 1 | The skill was asked to edit a specification file and refuses; the refusal never replaces the verdict line |

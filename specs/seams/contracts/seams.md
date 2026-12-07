# Contract: seams

## Interface

A seam is a boundary where a test can sit, and the section that holds the seams is where a suite states its own
limits. The section lives in `architecture.md` of a specification that declares `kind: heavy`. The light lane
has no architecture, so it has no seams: its verification block is the whole test decision.

### When the section is required

| Primary artifact declares | The section |
| --- | --- |
| `kind: heavy` | required; its absence is `ARCH_MISSING_SECTION` at `warn` |
| `kind: light` | not required, and never reported |
| no `kind` | not required, and never reported — a specification written before the lane format keeps the base section set, which is the base format's own five-section list |

A specification that declares no lane is reported by the lane unit as `KIND_ABSENT` at `info`; the seam rule
does not duplicate that advice, it simply does not demand a section of a file that predates the format.

### The section

```markdown
## Seams

### Seam 1: the verb door and the trigger table

- **Interface.** `speclevel task`, `speclevel raise`, `speclevel lane` and the trigger data table.
- **Catches.** A task-shaped request whose words name a payment, auth, migration or deletion class, because the
  door and the check read one table.
- **Misses.** A heavy domain whose paths and words match no row, and a trigger reachable only through a
  dependency of the touched files rather than through them.
- **Status.** confirmed
```

- A seam block is a heading `### Seam <N>: <name>` with `N` a positive integer and a non-empty name, followed by
  exactly four bold-prefixed fields:

| Field | Holds |
| --- | --- |
| `Interface` | The interface the seam sits on, named as a command, a module or a contract |
| `Catches` | What the tests at this seam prove, stated as a condition |
| `Misses` | What those tests cannot prove, stated as a blind spot the same seam can produce |
| `Status` | `confirmed` or `unconfirmed` |

- A missing field, a heading that does not match the shape, a second block with the same number, or a status
  outside the pair is `SEAM_INCOMPLETE` at `warn`, reported at the offending block's heading line. The first
  block with a given number is not reported; the second is, because two seams with one identity cannot both be
  cited.
- The severity is `warn` because a seam block is metadata: the base contract reserves `critical` for a broken
  machine-readable contract, and `TASK_NO_TYPE` and `TASK_NO_TESTS` set the precedent for a missing field.

### The `none` form

A specification that writes no tests states the section with one line and one reason:

```markdown
## Seams

none — every behaviour of this specification is a unit test over a pure function, and no boundary is involved.
```

- The body of the section is either one or more seam blocks or the single line `none — <reason>`.
- Any body that is neither is `SEAM_INCOMPLETE` at `warn`: an empty body is reported at the section heading
  line, and a body that has more than one line of the wrong kind — prose with no block, a bare `none` with no
  reason, a `none` whose reason is empty, or a `none` line beside blocks — is reported at the offending line.
  Without that sentence a section that stated nothing would satisfy the grammar and both judges would accept
  it, which is exactly what this section exists to prevent.
- A `none` line produces no finding. Whether the claim is true is not a check question: the review answers it,
  and the next section says how.

### What the executor does with a seam

`Status` is the author's written claim; the executor reads it as written, because an agent asset cannot observe
a review.

- `confirmed` means the author has stated the boundary, and a test may be written against it.
- `unconfirmed` means a test may not be written yet. The executor stops the task with `D_SEAM_UNCONFIRMED`,
  names the seam, and releases the task; the refusal claims no exit code, because the executor is not a command
  and the base contract gives its `D_` codes no process exit status.
- When the executor reports a task of a specification that declares its lane, it adds a `seams` array to that
  task's report row, holding `<n> <status>` for each seam the tests rely on. A specification with no seam
  section, including every light specification, adds no such field, so the base report row is unchanged where
  there is nothing to say.

The rule exists because a test written before the boundary is agreed tests the implementation the author
happened to write, and it passes forever.

### What the review does with a seam

The **merge pass** owns both judgements, because it is the only pass that reads `architecture.md` and
`tasks.md` together. Neither is a `principles.md` rule: the base contract fixes the principle band and the
closed registry, and this unit adds no rule, so the answers are recorded in the round as rubric questions.

1. **The misses line.** Does it name a blind spot the seam can actually produce? A line that says "integration
   issues" or repeats the catches line is a formality, and a formality is a blocker that cites the block's
   heading line.
2. **The `none` claim.** Does the specification really write no tests? If a task declares `_Tests: yes` or
   `_Tests: mvp`, the `none` line contradicts it, and that is a blocker citing the `none` line.

Both answers are recorded whether they pass or fail, the blocker is ranked with the others as the base
contract requires, and the verdict line is the base one.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `architecture.md` | text | The seam section of a declared heavy lane |
| `tasks.md` | text | Which tasks declare owning tests, read by the review |
| the task's behaviour | text | What the executor is about to test, matched to a seam by the skill |
| the `--only` value | string | `seams` selects this checker alone |

## Outputs

```js
// Seam — one block
{ id: "1", name: "the verb door and the trigger table", interface: "speclevel task",
  catches: "...", misses: "...", status: "confirmed", line: 214 }
```

Findings only; the checker writes nothing. The subset prints the findings it produced and no finding of another
artifact, and its exit code is 0 for a clean section and 2 for a specification name that does not exist.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `SEAM_INCOMPLETE` | warn | A seam block lacks a field, its heading does not match the shape, its number repeats, or its status is outside the pair |
| `ARCH_MISSING_SECTION` | warn | A specification that declares `kind: heavy` carries no `## Seams` section |
| `E_SPEC_NOT_FOUND` | exit 2 | `check` named a specification that does not exist |
| `D_SEAM_UNCONFIRMED` | refusal, no exit code | The executor was about to write a test for a behaviour whose seam is `unconfirmed`; it stops the task and releases it |

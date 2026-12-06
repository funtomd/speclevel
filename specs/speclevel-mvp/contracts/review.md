# Contract: read-only review

## Interface

The semantic layer is a reviewing agent, never a command. The repository ships its instruction as
`assets/agents/review.md`; `init` installs it into the chosen convention's agent directory as
`speclevel-review.md`. The instruction is a file a user can read before running it, and a reviewer
can diff it when the rules change.

The instruction defines one role with four hard clauses:

1. **Read-only.** The agent reads the specification and the repository, and edits nothing. It does
   not run a writing tool, does not apply a patch and does not create a file. If a caller asks it to
   fix a finding, it refuses and keeps its verdict.
2. **Cited.** Every blocker is reported as `<file>:<line> — <what is wrong> — <what to do instead>`.
   A blocker without a line number is not a blocker and must be dropped.
3. **Ordered.** Blockers come first, then non-blockers, then an optional note about missing context.
4. **One verdict.** The answer ends with exactly one line, and that line is one of `APPROVED`,
   `CHANGES REQUESTED` or `BLOCKED`. Nothing follows it.

The agent judges meaning, not structure: the deterministic `check` already owns numbering, coverage,
the wave graph, the artifact links and the lifecycle invariants. The review asks whether the design
is the right one, whether a requirement states observable behaviour, and whether a contract is
complete enough that a worker will not have to guess.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| spec directory | path | `specs/<name>/` under review |
| the repository | code and docs | Context the specification refers to |
| `check` output | text or JSON | Optional; it removes structural noise from the review |

## Outputs

A review answer with this exact shape:

```
BLOCKERS
specs/store-admin/contracts/cli.md:41 — the error table has no condition for `E_IO` — state when the write can fail.

NON-BLOCKERS
specs/store-admin/intent.md:88 — requirement 6.2 names a test file that does not exist yet — expected before the wave runs.

VERDICT: CHANGES REQUESTED
```

The shipped instruction carries the same skeleton, so the format is set by example as well as by
rule. The verdict vocabulary is closed: `APPROVED`, `CHANGES REQUESTED`, `BLOCKED`.

## Errors

| Code | Condition |
| --- | --- |
| `APPROVED` | No blocker was found; the verdict line is `APPROVED` |
| `CHANGES REQUESTED` | At least one blocker was found and cited as `file:line` |
| `BLOCKED` | The specification cannot be judged: a required artifact is missing or unreadable, so no verdict on meaning is possible |
| `REVIEW_EDIT_DENIED` | The agent was asked to modify the specification and refuses; the refusal never replaces the verdict line |
| `REVIEW_UNCITED_BLOCKER` | A blocker was stated without a line number; the agent drops it instead of reporting it |

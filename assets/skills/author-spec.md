---
name: speclevel-author
description: Write a speclevel specification block by block, running the matching check after every block and never drafting the whole specification first.
---

# Author a specification

The authoring skill: it turns a wish into a specification one block at a time, against the checker,
so that the whole-spec gate only ever judges meaning. It is an agent asset — a file the agent loads —
not a CLI command. It takes the template set, writes one block, runs one checker, fixes what the
checker reports, and only then writes the next block.

## The rule that outranks the rest

**Write a block, run its `check --only`, fix, then the next block.** The skill never drafts a whole
specification and validates afterwards. A block is a unit the checker can judge on its own: the
requirements, a contract file, the task list, the wave graph, the grilled log. The block is
finished when its own subset is green, not when the author runs out of things to say.

## The block-to-subset table

| The block being written | The command that judges it |
| --- | --- |
| The requirements in `intent.md` | `speclevel check specs/<name> --only=intent` |
| The contract files under `contracts/` | `speclevel check specs/<name> --only=contracts` |
| The task blocks in `tasks.md` | `speclevel check specs/<name> --only=tasks` |
| The wave graph in `tasks.md` | `speclevel check specs/<name> --only=graph` |
| The grilled log in `grill.md` | `speclevel check specs/<name> --only=grill` |
| A single file of any kind | `speclevel check specs/<name> --file <path>` |

The architecture block uses the same form with `--only=architecture`. Each subset runs one checker,
prints only its findings and returns in under a second with no model and no network. `--file` infers
the artifact from the path; `--only` names it. A subset report carries `"subset": "<artifact>"`, so
a caller cannot mistake it for the whole-spec verdict.

## A red subset stops the next block

**A block may not start while the previous subset is red.** A finding is fixed in the block that
owns it and the same subset is run again; only a green subset opens the next block. Writing ahead
means the next block is written against a wrong base, and the fix then rewrites work instead of one
line.

The whole-spec gate is not a second chance at the mechanical pass. **A mechanical finding at the
whole-spec gate means the loop was skipped — not that the specification is unlucky.** The gate
judges meaning; every structural defect it meets is a block that was never validated, and the
answer is to return to that block, not to patch the text at the gate.

## Where a block starts

Start from the package's template set — the files the library holds and `speclevel new` reads — or
from a project's own copy in `specs/_template/`, which `speclevel init --templates` writes for a
project that wants to customise it. `speclevel new <name>` creates `specs/<name>/` from that set. The
set holds the skeleton of every artifact the specification needs: `intent.md`,
`architecture.md`, `contracts/example.md`, `tasks.md` and `grill.md`.

Every field the author must decide carries a placeholder marker, and the fresh skeleton is
deliberately red. The markers are `NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME` and `???`. A block
is green only when every marker inside it has been replaced with a real answer; a marker left as a
reminder is a critical finding, not a note.

## While the specification is a draft

A fresh specification is `draft`, and `check` skips a draft unless `--all` is given: it is not
validated and it produces no finding, so a red skeleton would look green. Every command in the loop
therefore carries `--all` while the status is `draft`. The flag only widens what is validated; it
never weakens a checker, and it is dropped once the specification leaves `draft`.

## Derived counts are counted, never typed

A number that describes a list is never typed by hand. Write a reference instead — "see the
catalogue", "the waves below" — or the plain form `<n> tasks`, `<n> waves`, `<n> principles`,
`<n> contracts`, `<n> finding codes`, which the checker recounts from the artifacts themselves. A
stated total that disagrees with the counted one is `DERIVED_MISMATCH` at critical, naming the file,
the line, the stated number and the counted number. A subset that has no single source of truth —
the `GRAPH_*` family, the mechanical principles — is always referenced and never counted.

## A worked loop: `store-admin`

```text
speclevel new store-admin                              # the skeleton from the template set
speclevel check specs/store-admin --only=intent --all      # after the requirements
speclevel check specs/store-admin --only=contracts --all   # after each contract file
speclevel check specs/store-admin --only=tasks --all       # after the task blocks
speclevel check specs/store-admin --only=graph --all       # after the wave graph
speclevel check specs/store-admin --only=grill --all       # after the grilled log
speclevel check specs/store-admin --all                    # the loop is done; prove it whole
```

Each line runs only after its block is written and the previous line is green. The last run finds
no mechanical finding, because no block was left red behind the author.

## Rationalization table

| The excuse | Why it is wrong | Do this instead |
| --- | --- | --- |
| "One run at the end is cheaper than a check per block." | A defect in the first block sits under every later one, and the end run reports all of them at once. | Run the subset after the block, before the next block. |
| "The subset is red, but the fault is in an earlier block, so I can keep writing." | The next block is written against a broken one, and a red subset stops the loop whichever block owns the fault. | Fix the block the finding names, then rerun the subset. |
| "The count is small enough to count by eye." | A typed count drifts the moment the list grows, and the checker recounts it anyway. | Write "see the catalogue" or "the waves below". |
| "The placeholder is a useful reminder to come back to." | A placeholder is a critical finding, and no block is green while one stands inside it. | Replace the marker with the real answer or delete the line. |
| "The gate is the real review; the mechanical pass is a formality." | The gate judges meaning, and every mechanical finding it meets means the loop was skipped. | Treat a mechanical finding at the gate as a loop defect. |

## When the block is unclear

**An unclear task is not a task.** A task that only names files, or says "make it work", is
unfinished: write the behaviour and the files it produces, or leave the task out, and never invent
the missing step to fill the block. The same rule binds the execution skill: a worker may not be
handed a task the specification never finished.

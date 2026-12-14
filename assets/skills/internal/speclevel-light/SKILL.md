---
name: speclevel-light
description: The compact light-lane procedure - one brief, its work file and the short loop from task or fix to close, reached only through a verb and never an entry.
invocation: internal
---

# The light brief

The light-lane author and executor: it writes one brief and its work file, then runs the short
loop to close. It is an internal reference, reached only through `task` or `fix` and never an
entry: a person never loads it by name, and it resolves no request of its own.

Target: the light loop fits in at most ten model turns from `task` or `fix` to `close`.

## The loop, in order

```text
speclevel task <slug>                 # or: speclevel fix <slug> for a bug
# write one block file: @@brief, @@tasks, optional @@grill
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all    # one pass; only a critical reopens an edit round
speclevel review <slug>               # one round, APPROVED by the reviewing agent
speclevel stage <slug> requirements --human --note "<why>"
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next         # then work, then:
speclevel done <slug> <task>
speclevel close <slug>                # no trailing check: close runs it
```

`fix` opens the same brief with `type: bug`: add the `## Diagnosis` block naming the command that
already fails, its exit code and the observed line. `check` is one pass: fix every critical in the
block that owns it and run it once more only while a critical remains. `review` is one round. The
human signs `requirements` in a single `stage ... --human` call, and `start` opens the work. Run
`claim --next` per task, do the work, then `done`. `close` runs the check itself.

Nothing in this loop is heavy: there is no suite, no separate architecture or contract stage, and
no stage walk beyond the single human `requirements` signature.

## Brief format

Frontmatter: `kind: light`, `type: change` or `bug`, `source:` with the request verbatim, and the
tool-owned lifecycle fields (`branch`, `started`, `shipped`, `updated`, `verdict`, `reviewed`,
`blockers`). Body:

- `State: open` (then `claimed`, `done`), followed immediately by the question record: `Questions:
  none — <reason>.` or `grill.md`.
- `## Behaviour`: one paragraph of what a caller observes.
- `## Acceptance`: numbered criteria, each with a proof - `(check: <file> > <test name fragment>)`
  or `(observable: <text>)`. A user-visible string that depends on a value is named once.
- `## Boundaries`: one four-column table for every input that may be refused:
  `| input | normalize | refusals (in order) | after |`.
- `## Out of Scope`: what the change does not do.
- `## Verification`: the fenced commands that prove the work.
- `## Diagnosis`: a bug only; the failing command, exit and observed output.

## Source clauses

Paste the request verbatim into `source:`. Every clause of it is answered by an acceptance
criterion, or named in `## Out of Scope`, or settled by a grill question; leave no clause
unanswered.

## Criteria and proof

A criterion states what a caller observes, never a file and never a code sample. Its proof sits on
the criterion: `(check: <file> > <fragment>)` names a test, `(check: cmd: <command>)` a command, and
`(observable: <text>)` an observed effect. Missing proof is `BRIEF_AC_UNTESTABLE`.

## Boundaries table

One row per accepted or refused input, under `## Boundaries` (an older brief may keep the same
table under `## Acceptance`; both pass). `normalize` is `exact: <values>`, `trim`, `trim+lower`,
`number` or `none`. `refusals (in order)` names `E_` codes from the owning contract's error table
in its order, or `none`. `after` is `resets`, `keeps`, `navigates` or `unchanged`, optionally with
its target. A criterion that names an `E_` code with no table is `BOUNDARY_UNSTATED`.

## Task grammar

`tasks.md` holds numbered blocks (`- [ ] N. <imperative title>`) and ends with `## Task Dependency
Graph` carrying one JSON object `{"waves":[...]}` with optional `dependsOn` and `after` edges.

Each block carries:

- `Files:` the paths it writes
- `Outputs:` the new paths it produces
- `Inputs:` every path it reads beyond its outputs, or `none`
- `Modifies:` optional, an existing `Outputs:` path it changes
- `_Type:` `backend`, `ui` or `docs`
- `_Requirements:` comma-separated acceptance ids (for example `1, 2`)
- `_Tests:` `yes`, `no` or `mvp`

A block states one observable result, at most five paths, and never splits one file across two
blocks' `Outputs:`.

## Authoring the blocks

One block file carries `@@brief`, `@@tasks` and optional `@@grill`; `author <slug> --file <path>`
writes them (use `--file -` for stdin) and preserves the frontmatter the tool owns. A missing
marker or an empty body is refused and nothing is written. Start from `speclevel new <slug> --kind
light`, or rely on `task`/`fix` to open the directory. Every placeholder marker (`NEEDS
CLARIFICATION`, `TBD`, `TODO`, `FIXME`, `???`) must be replaced.

## What it never does

- It never adds a heavy artifact or a stage walk to a light brief.
- It never runs a subset check as a step of the loop; a subset only isolates one finding.
- It never runs a second `check` after `close`.
- It never edits an artifact outside the light lane.

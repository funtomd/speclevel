---
name: speclevel-author
description: The one authoring procedure of the library - `spec` opens it for the heavy suite and `task` or `fix` opens it for the light brief - writing one block at a time and running that block's own subset before the next block opens.
invocation: internal
---

# Author a specification or a brief

The author: one procedure behind three verbs. `spec` opens it for the heavy lane and its suite;
`task` and `fix` open it for the light lane and its brief, and `fix` adds the diagnosis a defect must
carry. The mode decides where a block lands and which subset judges it; the loop below is the same in
both modes.

It is an internal reference, reached only through a verb - `spec`, `task` or `fix` - and it is never
an entry: a person never loads it by name, it resolves no request and it asks no question. The round
of questions is the grill's, which is this procedure's first step.

## Before the first block

Two reads come before the first block, and neither of them is a block of its own.

The first is the exploration, while the wish is still a wish: run `explore-spec` with the wish and the
slug. That skill weighs the options in one file under `.speclevel/explore/` and returns one line; read
the file, and let the questions open from what it decided. The step is optional to the process - it
never substitutes for the round or for the specification, and a specification without an exploration
file is valid.

The second is the lane, read before the first artifact is written: `workflow:` in the `intent.md`
frontmatter, then `defaultWorkflow` in `.speclevel/config.json`, then `heavy`. The lane names the
artifacts, their order and which of them are required, so it says what the whole is before a piece of
it exists; `speclevel schema <lane>` prints those records. Reading the lane changes no step of the
loop below; it decides what the loop writes.

A task that changes a closed set updates every place that enumerates it in the same diff, and a task
that names a count names the values. A diff that breaks either clause is refused by the project's own
binding suite, which compares the contract's enumeration with the array the code holds and rejects the
two when they disagree, and by `check`, which reports `SET_UNVALUED` when a count is named without its
values.

## The rule that outranks the rest

**Write a block, run that block's subset, fix what the subset reports, then open the next block.**
The procedure never drafts a whole artifact and validates it afterwards. A block is a unit the
checker judges on its own, and it is finished when its own subset is green, not when the author has
nothing left to say.

A block may not open while the previous subset is red. A finding belongs to the block that owns it:
fix it there and run that subset again. Writing ahead builds the next block on a broken base, and the
repair then rewrites finished work instead of one line.

The whole-specification run is not a second chance at the mechanical pass. A mechanical finding at
that run means the loop was skipped, so the answer is to return to the block that owns the finding
rather than to patch the text where the run met it.

## One procedure, two modes

| The door that opened it | The artifact a block lands in | The subset that judges the block |
| --- | --- | --- |
| `spec <slug>` | the heavy suite: the requirements, the architecture, one file per contract domain, the task plan and its graph, the grill log | `speclevel check specs/<slug> --only=intent --all`, then `--only=architecture`, `--only=contracts`, `--only=tasks`, `--only=graph` and `--only=grill` |
| `task <slug>` | the light brief: the behaviour, the acceptance items, the boundaries, the verification commands | `speclevel check specs/<slug> --only=brief --all`, then `--only=tasks` and `--only=graph` for the plan |
| `fix <slug>` | the same brief as `task`, with `type: bug` and a `## Diagnosis` block whose command already fails | the same subsets; the diagnosis is read by `--only=brief` |

The heavy suite is written in the order the table lists it, because each block leans on the one before
it: the requirements first, because a contract and a task resolve against them; the architecture next;
then the contracts, the tasks and their waves; and the grill log as the record of the round that
opened the work. The light lane writes the brief first and the plan second, and the brief names no
task of its own: the plan is `tasks.md`, written to the task grammar, and its acceptance items are the
requirement set every task resolves against.

`fix` differs from `task` by one block. It records the command that already fails, the exit code it
returned and the output line it printed. A diagnosis whose command passes has proved nothing, so it
is a critical finding and a claim refusal rather than a note.

## Where a block starts

Start from the template set the library holds and `speclevel new` reads, or from a project's own copy
in `specs/_template/`, which `speclevel init --templates` writes for a project that customises it.
`speclevel new <slug>` creates the directory from that set; `--kind light` creates the brief instead
of the suite.

Every field a block leaves to the author carries a placeholder marker - `NEEDS CLARIFICATION`, `TBD`,
`TODO`, `FIXME` or `???` - and the fresh skeleton is deliberately red. A block is green only when
every marker inside it holds a real answer; a marker kept as a reminder is a critical finding.

A fresh specification is `draft`, and `check` skips a draft unless `--all` is given. Every subset in
the loop therefore carries `--all` while the status is `draft`, and the flag is dropped once the
specification leaves it. The flag only widens what is validated; it never weakens a checker.

## A block and its line

A path the author writes belongs in one of the carriers the format allows and nowhere else: the
`Files:`, `Outputs:` and `Inputs:` lines of a task block, the `## Verification` and `## Diagnosis`
blocks of a brief, and the `(check: <file> > <test name fragment>)` of an acceptance item. A path copied into behaviour
prose is `PROSE_PATH` at critical, and a fenced block outside those two brief blocks is `PROSE_CODE`.
The rule is singular: the scope of the work is the diff the claim family records, and a second, copied
path in the prose goes stale the day the work moves.

A block in the heavy suite carries the same rule, so the behaviour a task describes names no file of
its own. A task that only lists files, or says "make it work", is unfinished: write the behaviour the
task produces, or leave the task out, and never invent the missing step to fill the block.

A task states one observable behaviour, is proved by one verification run with one expected result, and
names at most five paths across its `Files:` and `Outputs:` lines; six to eight is `TASK_TOO_WIDE` and nine
or more is `TASK_IS_A_WAVE`, and a block that wide is a wave of tasks rather than a task. A block stands
alone: its `Files:` line is what it writes, its `Inputs:` line names every path it must read beyond what it
writes, and its behaviour states the outcome, so no block needs another block's text to be executed. The
counted set is the distinct paths of the `Files:` line together with those of the `Outputs:` line, so a path
named on both lines counts once and the literal `none` contributes nothing. The mechanical half of standing
alone already fails without it: `TASK_NO_IO` reports a block that carries no `Outputs:` or no `Inputs:` line
at all, and `GRAPH_UNOWNED_INPUT` reports an input that no task outputs and no repository file provides.

## Derived counts are counted, never typed

A number that describes a list is never typed by hand. Write a reference instead - "see the
catalogue", "the waves below" - or the plain form `<n> tasks`, `<n> waves`, `<n> contracts`,
`<n> principles`, which the checker recounts from the artifacts themselves. A stated total that
disagrees with the counted one is `DERIVED_MISMATCH` at critical, naming the file, the line, the
stated number and the counted number. A subset with no single source of truth is referenced and never
counted.

## A worked loop

The heavy lane, one command per block, each line only after the one above it is green:

```text
speclevel new store-admin
speclevel spec store-admin
speclevel check specs/store-admin --only=intent --all
speclevel check specs/store-admin --only=architecture --all
speclevel check specs/store-admin --only=contracts --all
speclevel check specs/store-admin --only=tasks --all
speclevel check specs/store-admin --only=graph --all
speclevel check specs/store-admin --all
```

The light lane, the same loop at the weight of one brief and one plan:

```text
speclevel new fix-redirect --kind light
speclevel fix fix-redirect
speclevel check specs/fix-redirect --only=brief --all
speclevel check specs/fix-redirect --only=tasks --all
speclevel check specs/fix-redirect --all
```

Each line runs only after its block is written and the line above it is green. The last run finds no
mechanical finding, because no block was left red behind the author.

## What it never does

- It never drafts a whole artifact and validates it afterwards.
- It never opens a block while the previous subset is red.
- It never states a count of a list it could reference.
- It never leaves a placeholder marker inside a block it calls finished.
- It never leaves a block wider than the critical ceiling: at that width the block is a wave, not a task.
- It never writes a file the verb did not open, and it never loads itself: a verb names it.

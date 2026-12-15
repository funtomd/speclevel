---
name: speclevel-author
description: The heavy authoring procedure of the library - `spec` opens it for the heavy suite (light briefs are owned by `speclevel-light`, opened by `task`/`fix`) - writing each stage and its check, then one whole-specification check as the gate before review.
invocation: internal
---

# Author a specification or a brief

The author: the heavy lane's procedure behind a single verb, `spec`. The light lane - `task <slug>`
and `fix <slug>` - belongs to `speclevel-light`, which writes the brief and owns its short loop. The
mode decides where a block lands, and one whole-specification check judges it.

It is an internal reference, reached only through a verb - `spec` - and it is never
an entry: a person never loads it by name, it resolves no request and it asks no question. The round
of questions is the grill's, which is this procedure's first step.

## The loop, as commands

The procedure in this file is one step of the library's one loop, and the loop is short. The heavy
lane, in order:

```text
speclevel new <slug>
speclevel spec <slug>                        # the guide: the lane's artifact order and marker names
# write one block file with a marker line per block
speclevel author <slug> --file <path>        # write every artifact of the lane from that one file
speclevel check specs/<slug> --all           # repeat only if a critical remains
```

The block file carries one marker line per block, in the heavy lane's artifact order: `@@intent`,
`@@architecture`, `@@contracts/<name>`, `@@tasks`, `@@grill`. The light lane's `@@brief` and `@@tasks`
markers, with optional `@@grill`, are documented in `speclevel-light`. The body under a marker becomes
that artifact's body; the frontmatter the tool owns (status, source, stages, branch) is preserved. A
missing marker, an unknown marker or an empty body is a refusal naming the block, and nothing is written.

Three lines show the form:

```text
@@intent
The request, the goal and the non-goals.
@@tasks
```

`speclevel author <slug> --file <path>` writes the blocks, and `--file -` reads the block file from
stdin.

The stages are an authoring and gate order, not a model pass: author the blocks, run `check --all`,
and a `check --stage <name>` run that reports no critical records the stage at `agent` in the same
call. Wait for the human on `requirements` (or on every stage under `"stages": "walk"`), signed with
`stage <slug> requirements --human --note "<why>"`, before the next stage opens. **The human signs
`requirements` and that approval opens the next step.** The agent's semantic review is one walk over
the complete specification before `start`, never one per stage: a stage round (`kind: stage:<name>`)
is still accepted when a project writes one, but a stage needs no round of its own. The light lane's
single `requirements` stage is defined in `speclevel-light`.

`review <slug>` opens the text gate itself when the specification is still a `draft`, under the same
grill lock, so a loop that runs `review` first reaches `grilled` without a second call and changes no
status by hand; a specification already at `grilled` or later answers `<slug>: already grilled` and
writes nothing. The status changes only when a verb makes itself: `review` moves a draft to
`grilled`, `review --scope` records the round, and `start` moves to `in-progress`.

Only a critical reopens an edit round; a warn is recorded and read, not chased, unless `--strict`
says otherwise.

The light lane - `task <slug>` and `fix <slug>` open `speclevel-light` - keeps its own short loop
there, from `new --kind light` through the closing round `review <slug> --close --owner <name>` to
`close <slug>`; this skill and its loop are the heavy lane's.

Three verbs stand outside the loop. `plan` is read once at the start of execution for the wave
picture. `record` is for a round written by hand. On the heavy lane the per-stage check is the inner
loop while a stage is written and records the stage itself when it reports no critical; the whole-specification
`check --all` is the gate before review, and a second `--all` with nothing changed is the only redundant one
(`RUN_REDUNDANT_CHECK`).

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

**Write a stage, run its stage check, and fix what that check reports in the block that owns it; when
the stage is written, one whole-specification `check --all` is the gate before review.**
A finding a single block owns is fixed in that block, and the same check runs again. The whole check
is the gate, not a second chance after it: a mechanical finding means a block was left unfinished, so
the answer is to fix the block that owns it and run the same check again, never to patch the text
where the run met it.

When one finding needs isolating, a subset re-runs just that check and nothing else:
`speclevel check specs/<slug> --only=<artifact>` narrows the run to one artifact. It is a tool for
reading a single finding, never a step of the loop.

## One procedure, two modes

| The door that opened it | The artifact a block lands in | The check that judges it |
| --- | --- | --- |
| `spec <slug>` | the heavy suite: the requirements, the architecture, one file per contract domain, the task plan and its graph, the grill log | `speclevel check specs/<slug> --all`, once, after the last block |

The other mode is the light brief: `task <slug>` and `fix <slug>` open `speclevel-light`, which owns
the brief and its one check. The brief names no task of its own: the plan is `tasks.md`, written to
the task grammar, and its acceptance items are the requirement set every task resolves against. A
`fix` adds `type: bug` and a `## Diagnosis` block whose command already fails.

The subsets are a narrowing tool, not the loop: `--only=intent`, `--only=architecture`,
`--only=contracts`, `--only=tasks`, `--only=graph`, `--only=grill`, `--only=brief` and
`--only=principles` each re-run just that one check, for when a single finding needs isolating.

The heavy suite is written in the order the table lists it, because each block leans on the one before
it: the requirements first, because a contract and a task resolve against them; the architecture next;
then the contracts, the tasks and their waves; and the grill log as the record of the round that
opened the work. In the one block file that order is the marker order: `@@intent`, `@@architecture`,
`@@contracts/<name>` (one per domain), `@@tasks`, `@@grill`.

`new` writes no example contract: the `contracts/` directory it creates is empty, and a specification
whose work touches no interface leaves it that way. When the work does touch an interface, one file per
domain carries the shape the checker reads:

```markdown
# Contract: <domain>

## Interface
...
## Inputs
...
## Outputs
...
## Errors

| Code | Condition | Exit |
| --- | --- | --- |
```

A contract with no error condition keeps the `## Errors` table with one `none` row,
`| none | no error condition; always succeeds | 0 |`.

In `architecture.md` the `## Contracts` section names each file as `contracts/<domain>.md` relative
to the specification directory, not `specs/<slug>/contracts/<domain>.md`; a `(bound: <path>)`
elsewhere is a repository-root path (`specs/<slug>/contracts/<domain>.md`).

Every `E_` code a criterion names must appear in a contract's `## Errors` table with its order and
exit, including an existing code named by a preservation criterion (add that existing row to the
contract). A criterion that names any `E_` code - including an existing code named by a preservation
requirement - requires a boundaries table on that requirement (`| input | normalize | refusals (in order) | after |`),
or `BOUNDARY_UNSTATED` is reported.

A plan answers every rule of `principles.md` in `## Constitution Check` with `pass` or
`waived: <reason>` per rule; the shipped six start as `pass` in the template, and a custom register
requires all its own rule ids.

In the light lane, `speclevel-light` defines the `## Diagnosis` block `fix` adds to the brief.

## Where a block starts

Start from the template set the library holds and `speclevel new` reads, or from a project's own copy
in `specs/_template/`, which `speclevel init --templates` writes for a project that customises it.
`speclevel new <slug>` creates the directory from that set; `--kind light` creates the brief instead
of the suite. `new` writes the artifact set without `review.md`: the review ledger is produced by the
review step, and `check` reports it as absent only from `approved` onward, so the fresh skeleton's
report names the files `new` wrote and no finding points at one nobody was told to create.

The first thing written is the request itself: paste it verbatim into `source:` in the primary
artifact's frontmatter, before a single requirement, because that line is the ground truth a later
reader - and the reviewer - compares a criterion against.
`speclevel new <slug> --source "<the request>"` fills it in the same call, and `check` reports an
empty `source:` as `SOURCE_MISSING`. When the request carries quotes, commas or parentheses a shell
would split, or is JSON, `--source-file <path>` reads it from a file and `--source -` reads it from
stdin.

Every field a block leaves to the author carries a placeholder marker - `NEEDS CLARIFICATION`, `TBD`,
`TODO`, `FIXME` or `???` - and the fresh skeleton is deliberately red. A block is green only when
every marker inside it holds a real answer; a marker kept as a reminder is a critical finding.

Write the `## Source Clauses` table before the first criterion: one row per verbatim clause of
`source:`, and every clause ends as a criterion id (`1.1`), an `out of scope: "<quote>"` whose words
appear in the clause and are mirrored in `## Out of Scope`, or a `grill: Q<n>` from `grill.md`. In
the heavy lane that answer is a criterion id (`1.1`, `2.1`, `2.2`), never a bare requirement number
(`1`, `2`); the out of scope and grill answers keep their forms. A
sentence of `source:` no row answers is `SOURCE_CLAUSE_UNCOVERED` at warn. The table answers every
clause with the criteria that cover it, never with a silent default. The intent template ships
both tables live - `## Source Clauses` and each requirement's edge matrix - so an author fills their
rows instead of inventing the headers.

Under `#### Acceptance Criteria`, each criterion is a markdown numbered list item (`1. WHEN ...`,
`2. ...`): the checker derives its id (`1.1`, `1.2`) from the requirement number and list position,
so a criterion line never carries its id (`1.1`) as a prefix, and `## Source Clauses` answers use
those derived ids.

Write one edge matrix for every requirement whose acceptance criteria contain a mutating verb from the
checker's list - `add`, `remove`, `delete`, `update`, `change`, `set`, `toggle`, `undo`, `redo`,
`restore`, `move`, `reset`, `clear`, `filter`, `sort`, `create`, `write`, `save`, `select` and their
forms - including a requirement about preserved existing behaviour whose criteria mention one of them;
check every requirement before running `author`. Every requirement whose criteria change state or a
control carries its edge matrix: a UI requirement that shows, opens or closes a confirmation or
changes a control is not exempt, and neither is preserved behaviour. The header is
`| operation | empty | exhausted | position | repeat | interleave | failure |`: one row per
`operation`, and every edge cell either `n/a`, `-` or an em dash, or a 2-4 word behaviour with a short
proof reference `(check: <criterion id>)` or `(observable: <text>)`. An edge-matrix cell cites the
criterion whose test actually exercises that cell; a command proof is `(check: cmd: <command>)`. The
full test citation is written once, on the criterion, never repeated in the cell. A mutating
requirement without a complete matrix is `EDGE_MATRIX_UNSTATED` at warn. Every error code a
contract's `## Errors` table declares must be
named by a criterion, or `CONTRACT_ERROR_NO_CRITERION` reports it.

Derived state has one owning pure function or selector named in the contract: one `count(items, done)`
used by the view and by `remaining()`, never a per-value special case and never a value computed
twice.

A fresh specification is `draft`, and `check` skips a draft unless `--all` is given, so the gate's
`check --all` carries the flag while the status is `draft` and the flag is dropped once the
specification leaves it. The flag only widens what is validated; it never weakens a checker.

## One fact, one artifact

A criterion and its proof live in `intent.md` only, the proof written once on the criterion;
`architecture.md` refers to requirement numbers and never restates a criterion. A contract carries
the signature, the errors table and only what the caller may rely on. `grill.md` answers in four
short lines: Q, Recommended, Answer, Change. Templates keep headings, placeholders and at most
one-line hints; the grammar of `kind`, `evidence`, sources, edges, boundaries and error tables lives
in speclevel-format and is never copied into an artifact. A `## Non-Goals` section with nothing to
exclude is one line, `- none`. A `**Change.**` line names the requirement, criterion or contract line
it changed, otherwise `GRILL_CHANGE_UNLINKED`.

## Lean spec

Target roughly 1800-2200 words for a heavy specification and at most 550 for a light brief. Cut
duplication, never facts: the sentence said twice, the proof repeated in a matrix cell, the
architecture restating a criterion. Never cut `## Source Clauses`, the edge matrix, boundaries
tables, criteria with their proofs, error tables or the grill Decisions and Answers.

## A block and its line

A path the author writes belongs in one of the carriers the format allows and nowhere else: the
`Files:`, `Outputs:` and `Inputs:` lines of a task block, the `## Verification` and `## Diagnosis`
blocks of a brief, and the `(check: <file> > <test name fragment>)` of an acceptance item. A path copied into behaviour
prose is `PROSE_PATH` at critical, and a fenced block outside those two brief blocks is `PROSE_CODE`.
The rule is singular: the scope of the work is the diff the claim family records, and a second, copied
path in the prose goes stale the day the work moves. Task prose writes `enabled or disabled`, never
`enabled/disabled`: a slash token reads as a path and fires `PROSE_PATH`.

The criterion names the value, never its spellings: a user-visible string that depends on a value is
written once, as that value's name; it is never written out once per value. `names the active filter`
is a relation a test can assert with `toContain`, while three literals are three chances to be wrong.
An enumeration or closed-set paragraph names the values in backticks or carries `(bound: <path>)` or
`(check: ...)` beside it, otherwise `CLAIM_UNBOUND`. A bound path is relative to the repository root
(for a contract, `specs/<slug>/contracts/<file>.md`), not relative to the spec directory.

A block in the heavy suite carries the same rule, so the behaviour a task describes names no file of
its own. A task that only lists files, or says "make it work", is unfinished: write the behaviour the
task produces, or leave the task out, and never invent the missing step to fill the block. A task that
changes an existing file names it on `Modifies:` beside `Outputs:`.

## No API beyond the task

A symbol, a return value or a parameter the task does not ask for is either justified in the
architecture by the task sentence that needs it, or listed under `Out of scope`; it is never added
"for later". Every grill answer that changes behaviour is copied into the contract's error table or
the acceptance criterion as well: `grill.md` records the decision and is never its only carrier.

## Additive changes and user-visible controls

New behaviour is additive: an existing exported signal, method, function or field keeps its semantics,
order and return shape unless the source sentence explicitly asks to change it; prefer a new field,
method or computed (for example `orderedItems`) over redefining the existing collection. For each
existing exported symbol the change touches, state it in the contract or architecture and carry one
preservation criterion: existing callers keep working unchanged — cite the existing test that
already guards it; add one regression assertion only where none exists; never a duplicate copy test.

The `control | label | states | placement | default` table is required only when the source names a
user-visible control, not for every UI line or cosmetic detail. Refusal precedence is stated in the
acceptance criterion text (and/or the contract's Order column), not only in a boundary matrix or
grill log.

A task states one observable behaviour, is proved by one verification run with one expected result, and
names at most five paths across its `Files:` and `Outputs:` lines; six to eight is `TASK_TOO_WIDE` and nine
or more is `TASK_IS_A_WAVE`, and a block that wide is a wave of tasks rather than a task. A block stands
alone: its `Files:` line is what it writes, its `Inputs:` line names every path it must read beyond what it
writes, and its behaviour states the outcome, so no block needs another block's text to be executed. The
counted set is the distinct paths of the `Files:` line together with those of the `Outputs:` line, so a path
named on both lines counts once and the literal `none` contributes nothing. The mechanical half of standing
alone already fails without it: `TASK_NO_IO` reports a block that carries no `Outputs:` or no `Inputs:` line
at all, and `GRAPH_UNOWNED_INPUT` reports an input that no task outputs and no repository file provides.

Each file has one writing block. The plan is sliced by file, not by behaviour: a block may satisfy several
requirements, so two behaviours that touch one file become one block, or they are sequenced with `after`;
the same path never appears on the `Outputs:` lines of two blocks, and a plan that splits it that way is
reshaped before the one check runs. The checker is right to refuse it - there is one diff, one evidence
record and one commit per task, so two blocks writing one file cannot both be verified alone - and the
answer is to move the shape of the plan, never the demand that each behaviour has a block.

## Derived counts are counted, never typed

A number that describes a list is never typed by hand. Write a reference instead - "see the
catalogue", "the waves below" - or the plain form `<n> tasks`, `<n> waves`, `<n> contracts`,
`<n> principles`, which the checker recounts from the artifacts themselves. A stated total that
disagrees with the counted one is `DERIVED_MISMATCH` at critical, naming the file, the line, the
stated number and the counted number. A subset with no single source of truth is referenced and never
counted.

## Facts, no invention and the closure audit

Facts and targeted codebase context come from a codebase indexing tool when such a tool or index is
available; when no index or tool is present, use the fallback of direct file:line reads, tests or CLI
help, and cite the source.

Every claim is a checked fact with a citation, and nothing is invented: new behaviour comes from the
grilling decisions, and anything unverifiable is asked of the owner or marked unknown with a reason,
never guessed. A new heavy specification carries a `## Fact Register` section in `intent.md`: a
two-column table with header `| fact | source |`, where every row carries one source form -
`path:line`, `cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`.

After every block and before `review`, run a pre-review closure audit that answers the review
rubric's defect classes: closed-set cross references between contracts and code (`guards`,
`check ids`, `events`, `statuses`), a no-op promise against a side-effecting statement, task
ownership of every new parser, field or entity, code-fact citations, and stale references after
edits. A second closure audit asks six further questions before review is called: read each Fact
Register `path:line` citation and verify the cited line says what the fact claims; check every JSON
key set names all keys and binds to its owning object or array; check every input placeholder
states its resolution rule; check every CLI behaviour claim cites the deciding code or test line;
check every new verb-table row names its neighbour position and every row field; and check task
requirement references and acceptance criteria cover each other both ways. An open finding is
fixed in the block that owns it, and `check --all` is run again. A grill
decision lives in the criterion or contract it changes as well as in `grill.md`, never only in the
log; an audit finding that a decision is missing from the normative artifact is fixed in its owning
block.

`review` remains an independent read-only protective gate: the author never self-approves, never
waives a finding, and adds no second review step or review loop.

## A worked loop

The library's one loop is `new`, author every block, `check --all`, `review` (the agent writes the
round), `start`, then per task `claim` (prints the bundle), work and `done`. `start` prints the task
list, the wave and the next command; `claim` prints the bundle once. This skill writes every block
and runs the one check; the review and execution skills take it from there.

The heavy lane: one command to open the skeleton, one to open the author, then one whole-specification
check, run once, when all blocks are written:

```text
speclevel new store-admin
speclevel spec store-admin
# write one block file with @@intent, @@architecture, @@contracts/<name>, @@tasks and @@grill
speclevel author store-admin --file blocks.txt
speclevel check specs/store-admin --all
```

The light lane's authoring steps, defined in `speclevel-light`, open and check the same one block file:

```text
speclevel new fix-redirect --kind light
speclevel fix fix-redirect
# write one block file with @@brief, @@tasks and optional @@grill
speclevel author fix-redirect --file blocks.txt
speclevel check specs/fix-redirect --all
```

The one check finds no mechanical finding, because every block was written before it ran. A finding it
does report belongs to a block: fix it there and run the same check again. When the project wants the
guarantees every checker describes, the same one call carries `--strict` at the end:
`speclevel check specs/<slug> --all --strict`.

## What it never does

- It never runs a subset as a step of the loop; a subset only isolates one finding.
- It never writes a block on top of a finding it has not fixed in the block that owns it.
- It never states a count of a list it could reference.
- It never leaves a placeholder marker inside a block it calls finished.
- It never leaves a block wider than the critical ceiling: at that width the block is a wave, not a task.
- It never writes a file the verb did not open, and it never loads itself: a verb names it.

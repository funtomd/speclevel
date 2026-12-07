# speclevel

## What it is

`speclevel` is a specification format, a deterministic checker and the commands that carry a
specification from draft to shipped. The format fixes what a specification contains and how its
requirements, contracts, tasks and waves are written; the checker reads those files and reports every
structural defect as `<file>:<line> <CODE> <message>`; the commands move a specification through its
lifecycle and hand one task at a time to a worker with the context that task needs. The scope is
deliberately narrow: no model call, no network access and no dependency — the deterministic half of a
review, and only that half.

## Quick start

Run the binary from a checkout with `node bin/speclevel.js`; a global install is out of scope for this
first release. The setup is three commands:

```sh
node bin/speclevel.js init
node bin/speclevel.js new demo
node bin/speclevel.js check specs
```

`init` writes the workspace, the templates and the agent integration, and prints one
`<status> <path>` line per planned file; the first is `created .speclevel/config.json`. `new demo`
prints `created specs/demo/intent.md` and one line for each of the other four artifacts. `check specs`
prints one block per specification and closes with the summary line
`<n> specs, <c> critical, <w> warn, <i> info`; a fresh `demo` is `draft`, so `check` skips it until
`status demo grilled` moves it forward, and the process exits 0 when no finding is critical.

## The specification

A specification is an artifact set. `intent.md` states the problem, the scope and the numbered
requirements. `architecture.md` holds the components, the data model, the error model, the CLI surface
and the testing strategy. `contracts/*.md` fix the interfaces and every error code with the condition
that raises it. `tasks.md` is the plan: one numbered block per task with its files, inputs, outputs and
wave. `grill.md` records the questions that changed the scope. `review.md` logs each semantic round.
`amendments/` and `deviations.md` record a change to a specification that is already approved.

A specification moves forward through seven states — `draft`, `grilled`, `approved`, `in-progress`,
`shipped`, `archived` and `superseded` — and its frontmatter is written by `status`, `start` and
`ship` for the forward transitions, and by `raise --kind scope-change` when a specification is
superseded; `status` does not take `superseded`, because that state needs `superseded_by`, which only
that lane supplies.

```sh
node bin/speclevel.js status <name> <state>
node bin/speclevel.js start <name> --branch <branch>
node bin/speclevel.js ship <name> --commit <sha>
node bin/speclevel.js baseline <name>
```

`status <name> <state>` moves a specification to one of the six forward states and stamps the date;
`start <name> --branch <branch>` moves it to `in-progress` and records the branch; `ship <name>
--commit <sha>` (or `--branch <branch>`) moves it to `shipped` and records the commit. `baseline
<name>` scaffolds `specs/<name>/` from the code that already exists, so the components inventory of
the generated `architecture.md` is the project's real tree, followed by its exported symbols and
schema files.

Five commands carry a single task from free to done:

```sh
node bin/speclevel.js plan <spec>
node bin/speclevel.js context <spec> <task>
node bin/speclevel.js claim <spec> <task> --owner <id>
node bin/speclevel.js done <spec> <task>
node bin/speclevel.js release <spec> <task>
```

`plan` returns the waves, every task's `blockedBy` set and the single `next` task. `context` prints the
bundle a worker needs: the governing requirements, the architecture sections that touch its files, the
contracts it names, its task block and its verification commands. `claim` writes `evidence/<task>.json`
and moves the marker to `~`; `done` fills the evidence from the git diff and moves the marker to `x`;
`release` returns the marker to `[ ]`.

A change to a specification that is already approved goes through one of three lanes:

```sh
node bin/speclevel.js raise <spec> --kind deviation
node bin/speclevel.js raise <spec> --kind amendment
node bin/speclevel.js raise <spec> --kind scope-change --as <new-name>
node bin/speclevel.js add <spec> <kind>
node bin/speclevel.js amend apply <spec> <n>
```

`raise --kind deviation` appends a numbered entry to `deviations.md` and gates nothing; `--kind
amendment` opens `amendments/NNN-<slug>.md` for review; `--kind scope-change` creates a new
specification and marks the old one `superseded`. `add` appends a block skeleton — a task,
requirement, contract, error code, question, round, deviation or fragment — and owns its number.
`amend apply` lands an approved amendment in one commit, bumps the revision and reopens the tasks it
names.

## Checking

The whole run reads every specification under `specs/`:

```sh
node bin/speclevel.js check specs
```

The incremental mode runs one checker over one artifact and finishes in under a second, with no model
call and no network:

```sh
node bin/speclevel.js check --only=tasks
node bin/speclevel.js check --file specs/demo/tasks.md
```

`--only` names an artifact — `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`,
`principles`, `amendments` or `deviations` — and `--file` infers the same checker from the path. For a
pull request, the merge gate judges the specifications the diff touched:

```sh
node bin/speclevel.js check --gate --base <ref>
```

`--gate` reads `git diff --name-only <ref>` and refuses a specification whose review is not `APPROVED`
or that still carries blockers.

## Exit codes

The exit code is part of the command contract:

| Exit | Meaning |
| --- | --- |
| 0 | The command did what was asked; for `check`, no finding at or above `--fail-on` |
| 1 | `check` found a finding at or above `--fail-on`, or a refusal that is not a fault (`E_SPEC_EXISTS`, `E_RUN_ACTIVE`, `E_TRANSITION`, `E_ARCHIVE_BLOCKED`, `E_TASK_CLAIMED`, `E_TASK_STATE`, `E_TASK_FOREIGN`, `E_TASK_MANUAL`, `E_DIRTY`) |
| 2 | An execution error, such as a usage error, a missing path or an unwritable file |

## The worked example

[`examples/todo-cli/`](examples/todo-cli/) is a finished specification and the code that implements it:
one command-line task list, written in Russian as the owner decided, with its requirements, its single
public contract, its plan, its question log and its review. It shows the whole loop on one project,
from the questions that set the scope to the checker's `0 critical` on a finished specification.

## Enabling the hook

The repository ships a pre-commit hook in `.githooks/` that runs
`node bin/speclevel.js check specs --fail-on=critical` and refuses the commit on a non-zero exit; when
`bin/speclevel.js` is absent it prints a note and lets the commit through, so a fresh checkout is never
blocked. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

## Measured

Two measurements, each with the source that produced it, recorded on 2026-12-07.

| Measurement | Source | Result |
| --- | --- | --- |
| Deterministic checker | `node bin/speclevel.js check specs` | summary line `1 specs, 0 critical, 48 warn, 1 info`, wall-clock 0.35 s |
| One semantic round | `examples/todo-cli/specs/todo-cli/review.md` | Round 1, verdict `CHANGES REQUESTED`, 1 blocker |

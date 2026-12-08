<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/lockup-dark.svg">
    <img src="assets/logo/lockup-light.svg" alt="speclevel" height="56">
  </picture>
</h1>

## What it is

`speclevel` is a specification format, a deterministic checker and the commands that carry a
specification from draft to shipped. The format fixes what a specification contains and how its
requirements, contracts, tasks and waves are written; the checker reads those files and reports every
structural defect as `<file>:<line> <CODE> <message>`; the commands move a specification through its
lifecycle and hand one task at a time to a worker with the context that task needs. The scope is
deliberately narrow: no model call, no network access and no dependency — the deterministic half of a
review, and only that half.

## Quick start

The package declares its `speclevel` bin, so once it is published every command below runs as
`npx speclevel <command>`; until 0.1.0 reaches npm the same commands run from a checkout as
`npx . <command>`, and `npm link` once gives the binary as `speclevel <command>`. A global install —
`npm i -g speclevel` — does the same after publication. Calling the script by its path is never
necessary. The setup is three commands:

```sh
npx speclevel init
npx speclevel new demo
npx speclevel check specs
```

`init` writes the workspace, the templates and the agent integration, and prints one
`<status> <path>` line per planned file; the first is `created .speclevel/config.json`. `new demo`
prints `created specs/demo/intent.md` and one line for each of the other four artifacts. `check specs`
prints one block per specification and closes with the summary line
`<n> specs, <c> critical, <w> warn, <i> info`; a fresh `demo` is `draft`, so `check` skips it until
`status demo grilled` moves it forward, and the process exits 0 when no finding is critical.

The two entry points stay distinct. `npx speclevel init` writes the agent integration — the managed
block, three skills per agent (`speclevel`, `execute-spec` and `speclevel-review`) and the
`speclevel-review` subagent. After that an agent drives the same workflow through the `speclevel`
skill, which calls `plan`, `context`, `claim`, `done` and `release`; a human drives it from the
shell. The skill is the agent's way in, the command line is the human's.

The skills and the managed block name the binary as `speclevel <command>`, never as `npx speclevel`,
so an agent can run a command only when `speclevel` is on its PATH. `npx speclevel init` alone writes
the files; run `npm i -g speclevel` once as well, or the skills have no command to call. The binary
never starts an agent and never calls a model: outside an agent session `speclevel` only validates
files and moves markers.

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
npx speclevel status <name> <state>
npx speclevel start <name> --branch <branch>
npx speclevel ship <name> --commit <sha>
npx speclevel baseline <name>
```

`status <name> <state>` moves a specification to one of the six forward states and stamps the date;
`start <name> --branch <branch>` moves it to `in-progress` and records the branch; `ship <name>
--commit <sha>` (or `--branch <branch>`) moves it to `shipped` and records the commit. `baseline
<name>` scaffolds `specs/<name>/` from the code that already exists, so the components inventory of
the generated `architecture.md` is the project's real tree, followed by its exported symbols and
schema files.

Five commands carry a single task from free to done:

```sh
npx speclevel plan <spec>
npx speclevel context <spec> <task>
npx speclevel claim <spec> <task> --owner <id>
npx speclevel done <spec> <task>
npx speclevel release <spec> <task>
```

`plan` returns the waves, every task's `blockedBy` set and the single `next` task. `context` prints the
bundle a worker needs: the governing requirements, the architecture sections that touch its files, the
contracts it names, its task block and its verification commands. `claim` writes `evidence/<task>.json`
and moves the marker to `~`; `done` fills the evidence from the git diff and moves the marker to `x`;
`release` returns the marker to `[ ]`.

A change to a specification that is already approved goes through one of three lanes:

```sh
npx speclevel raise <spec> --kind deviation
npx speclevel raise <spec> --kind amendment
npx speclevel raise <spec> --kind scope-change --as <new-name>
npx speclevel add <spec> <kind>
npx speclevel amend apply <spec> <n>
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
npx speclevel check specs
```

The incremental mode runs one checker over one artifact and finishes in under a second, with no model
call and no network:

```sh
npx speclevel check --only=tasks
npx speclevel check --file specs/demo/tasks.md
```

`--only` names an artifact — `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`,
`principles`, `amendments` or `deviations` — and `--file` infers the same checker from the path. For a
pull request, the merge gate judges the specifications the diff touched:

```sh
npx speclevel check --gate --base <ref>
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

The repository ships a pre-commit hook in `.githooks/` that runs the checkout's own
`bin/speclevel.js` with `check specs --fail-on=critical` and refuses the commit on a non-zero exit;
when that script is absent it prints a note and lets the commit through, so a fresh checkout is never
blocked. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

## Measured

Two measurements, each with the source that produced it, recorded on 2026-12-07.

| Measurement | Source | Result |
| --- | --- | --- |
| Deterministic checker | `npx . check specs` | summary line `1 specs, 0 critical, 49 warn, 1 info`, wall-clock 0.8 s |
| One semantic round | `examples/todo-cli/specs/todo-cli/review.md` | Round 1, verdict `CHANGES REQUESTED`, 1 blocker |

The first row's command is the checkout form, which is what a repository reader can run today; the
published form of the same command is `npx speclevel check specs`.

---
name: speclevel-execute
description: Execute a specification's tasks.md as verified work, reading the specification, calling the CLI and never keeping a plan of its own - reached only through the `go` verb and never an entry.
invocation: internal
---

# Execute a specification

The execution skill: it turns a specification's `tasks.md` into verified work. It takes one
argument, the specification name, and it is an agent asset - a file the agent loads - not a CLI
command. It reads the specification, calls the CLI, and never keeps a plan of its own.

It is an internal reference, reached only through the `go` verb and never an entry: a person never
loads it by name, and the verb is the only door. A run that was not named by a verb has no task to
execute, because the plan the verb read is the run's whole premise.

Argument: `<spec>` - the directory name under `specs/`.

The library's one loop is `new`, author every block, `check --all`, `review` (the agent writes the
round), `start`, then per task `claim` (prints the bundle), work and `done`. This skill runs the
stretch from `claim` to `done`; the authoring and reviewing skills run the steps before it.

## The loop, as commands

The heavy lane, in order:

```text
speclevel new <slug>
speclevel spec <slug>                        # the author's guide
# write one block file, then author every artifact from it
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all           # one whole-specification check
speclevel review <slug>                      # the reviewing agent writes the round
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next --owner <id>   # per task: claim, work, done
speclevel done <slug> <task>
speclevel review <slug> --close --owner <name>  # optional closing round, once every task is done
speclevel close <slug>                       # the last step; writes the closing round if absent
```

The light lane runs the same loop at its own weight: one brief, one plan, one review round, and
`close` as the last step there too. `close` runs the check itself, so no separate trailing `check`
follows it.

Three verbs stand outside the loop. `plan` is read once at the start for the wave picture. `check`
runs only as `check --all`, never per block and never as a substitute for reading a finding. `record`
is for a round written by hand. `status` is not called in the loop: the only status changes are the
ones a verb makes itself (`review` moves a draft to `grilled`, `review --scope` records the round,
`start` moves to `in-progress`). A re-check after a fix is expected and is the loop working; only a
re-check of a specification no file changed since the last one is waste, and `check` reports that as
`RUN_REDUNDANT_CHECK`.

## The rule that outranks the rest

The plan chooses the task. The skill never chooses a task itself: not by number, not by the one
that looks smallest, not by the one that was mentioned last. The plan's `next`, claimed by
`claim --next`, is the only source of work. When the plan returns `next: null` the run stops and
says so.

## 1. Ask the plan, once

```
speclevel plan <spec> --json
```

The plan carries `waves`, with every task's number, state and `blockedBy`, and one `next`. Read it
once at the start, for the wave picture. It is never asked again after a `done`, and no separate
step command is called: `claim <spec> --next --owner <id>` takes the task the plan names with its
wave and its open blockers, and refuses `D_NOT_READY` with the open ids when nothing is ready.

A task whose `blockedBy` holds an open manual task is reported with that
dependency and is never claimed: report the blocking task number and stop.

A light specification is planned the same way: its brief is the description and its `tasks.md` is
the work, so the skill walks that plan one task at a time. It claims one open task, names that
task's number in its report, and stops when the plan holds none. The brief is never treated as a
single task.

## 2. Preflight, before the first claim

Preflight runs once per run, before any claim, and prints one line per condition it checked - the
path and its result, the date and its age, so the reader can tell that the check happened.

- every read input of the selected task exists: the paths on its `Inputs:` line and any `Files:`
  path it modifies. A path a task will create, listed on `Outputs:` and not yet on disk, is
  expected not to exist yet; only read inputs must exist. A missing file stops the run and is
  reported as `D_PREFLIGHT_MISSING_FILE`; nothing is claimed on a task whose inputs are absent.
- a source file a task will touch has not changed since the specification's `reviewed` date. A
  changed file is a warning, `D_PREFLIGHT_STALE_SOURCE`: the review is stale, the run continues.
- the `reviewed` date is recent. A specification older than 14 days warns,
  `D_PREFLIGHT_STALE_SPEC`; the run continues. Fourteen days is the default threshold, not a
  number to pick per project.
- the approval is bound to the content: when the primary artifact carries `spec_digest`, a digest
  mismatch means the specification changed after approval and requires
  `speclevel stage <spec> <stage> --reopen --note "<why>"` first (returning status to `grilled` and
  clearing the approval fields); the latest ordinary `APPROVED` text round must be non-mechanical
  (a mechanical `- mechanical: true` round cannot be recorded as approval). Proof files and `cmd:`
  scripts must exist before approval.

Preflight stops only on a missing file, with one exception: a bug task adds the diagnosis stop
described next. Every other condition is a warning the run carries forward and repeats in its
report.

Before the first claim of a bug task, read the `## Diagnosis` block of its brief. No command, or a
recorded `Exit: 0`, stops the run before any claim: the stop names the block (`## Diagnosis`) and
says `claim` refuses it as `E_DIAGNOSIS_MISSING`. Nothing is claimed and nothing is edited until
the brief records a command that already fails.

## 3. Claim before reading code

```
speclevel claim <spec> <task> --owner <id>
```

When the plan already named the task - every task after the first - the same claim takes it without
repeating the number:

```
speclevel claim <spec> --next --owner <id>
```

`--next` claims the task the plan reported, prints the same bundle, and refuses `D_NOT_READY` with the
open ids when nothing is ready. It takes no number: a `--next` and a `<task>` together are a usage
error, because one fact decides which task a run takes.

A claim prints the attempts a previous run left on the task before the bundle, one line each -
`attempt 2: released 2026-12-13 by bench-worker - <reason>` - so a second run starts from why the
first one stopped. A first claim prints nothing extra.

The claim moves the task to `[~]`, records the owner, opens the evidence file
`specs/<spec>/evidence/<task>.json` and, in the same call, prints the bundle `context` prints for the
task — the requirement blocks it names, the architecture sections that mention its files, the contract
files it names, its task block and its verification commands. The owner is the agent id of this run -
the exact identity the report will print, not an alias. Code is read after the claim, never before:
the claim is what tells every other agent that the task is taken, and it hands over the working set in
one step.

A task whose declared blocker is open is never worked. `blockedBy` in the plan is the union of
the wave order, the `after` edges and the block's own `_BlockedBy:` line, and its open subset is
the part that is not finished yet: when that subset is not empty, stop the run with
`D_NOT_READY`, name the open ids, and release the task so no claim of this run stays behind.
When one of the open ids is a manual task, `D_MANUAL_BLOCKED` is the code that wins and
`D_NOT_READY` names the rest.

## 4. Build the bundle

The bundle is the working set the claim printed: the requirement blocks the task names, the architecture
sections that mention its files, the contract files it names, the task block and the verification
commands. Work from it. Open a file outside it only when the bundle points at that file. When evidence
exists for the task, the bundle lists the files recorded there instead of the task's `Files:` line,
because evidence is what the task really touched.

To read the bundle again later — after the claim, in a later session, or when re-reading the task — the
same bundle is one command:

```
speclevel context <spec> <task>
```

### Tests in the implementation task

Inspect existing tests and helpers first and reuse an existing render/TestBed/DOM harness helper;
never duplicate an equivalent. Append focused tests at the end of the existing test file or add a
new file only when clearly needed; never edit baseline test lines, the guard stays strict. Keep the
test diff compact and roughly proportional to the behaviour change (cut setup duplication, keep
assertions; no arbitrary hard line cap that cuts coverage). Assert normalized/trimmed text or DOM
structure where markup may pad whitespace, matching the stated text-format invariant. Bugfix tests
cover the repro that fails pre-fix, duplicate/independent items (removing one duplicate leaves the
other), blank or rejected input leaving state unchanged, id preserved, and repeated toggles or
counters; when the bug is a UI-flow bug, tick or remove the duplicate through the rendered DOM, not
only store calls.

## 5. Delegate, or work in place

The delegation interface is optional and the skill is neutral about it: three operations -
`spawn`, `wait`, `collect` - and a binding that a caller injects. With a binding, the skill sends
the task envelope (spec, task, bundle, files, owner, working directory) through `spawn`, waits for
the result and normalises it with `collect`. With no binding the skill does the work itself, in
the current session, and records `D_NO_BINDING` as a note - not as a failure. A plain agent loses
only parallelism, nothing else. The skill names no runtime, imports no binding and requires none.

### The seam a behaviour sits on

Before writing a test, read the seam the behaviour sits on: the `## Seams` section of the
specification's `architecture.md`, matched to the behaviour the test is about, with its `Status` read
as written, because the skill cannot observe a review. A `confirmed` seam is a boundary the author
has stated, and a test may be written against it. An `unconfirmed` seam is not agreed yet, so a test
written now would pin the implementation the author happened to write and pass forever: the run stops
with `D_SEAM_UNCONFIRMED`, names the seam (`### Seam <N>: <name>`, with its status), and releases
the task rather than marking it done. The refusal claims no exit code, because the skill is not a
command. A specification with no `## Seams` section - every `kind: light` specification and every one
that declares no `kind` - has no seam to read, and this step adds nothing.

## 6. Verify, then close or release

Run the verification commands of the bundle in order, from the repository root, and keep their
output. A task closes only when every command exited zero:

```
speclevel done <spec> <task>
```

`done` records the files the task touched; the next task comes from the next
`speclevel claim <spec> --next --owner <id>`, never from a bare `next` or a fresh `plan`.

When a verification command fails, do not close the task:

```
speclevel release <spec> <task> --reason "<why>"
```

The reason is what the next claim prints, so it says which command failed and how; without `--reason`
the release still works and records `no reason given`.

Report the failing command verbatim - the command line, its exit code and its output. A claim is
not evidence, a worker's word is not evidence, and "it should work" is not evidence: only a green
verification closes a task, and a red one releases it.

When every task is done, `close <spec>` closes from the last APPROVED text round plus the
mechanical facts and writes the closing round itself; `review <spec> --close --owner <name>` remains
the optional path when a project wants the closing read. When no second reviewer exists,
`close <spec> --self-review --reason "<why>"` closes the specification and records the reason, and
stamps the closing round itself; `check --strict` fails on that record by design, so a solo run
reaches `done` and never strict-green.

### The report a task returns

Every task ends with one report to the orchestrator. The four lines below are the base, and the one
addition a specification that declares `kind: heavy` may make is the `seams` paragraph after the
example; there is no other shape.

```text
task: 4
changed: src/store/admin.js, test/store/admin.test.js
verification: npm test -- test/store/admin.test.js · exit 0
review: conforms — the diff touches only the files the block declares
```

Four lines, one fact each, is the base every report carries; the `seams` paragraph after them is the
one addition a specification that declares `kind: heavy` may make.

1. the first line is the task number, and nothing else on it;
2. the second is what changed, as the files the diff touched;
3. the third is the verification command the run executed and that command's exit code;
4. the fourth is one review line, answered by reading the task's own diff against the block's
   `Files:` and `Outputs:`: it says either that it conforms or the gaps it found.

The review line is written after the verification passes and before `done`: the third line says the
commands pass, and only the fourth says the change is the change the block asked for. A task whose
review line names a gap is reported as a gap; the skill does not close it with `done` and does not
rewrite the task to fit the diff.

For a bug task the report also carries the diagnosis it started from, on its own line:
`Diagnosis: <command> (exit <code>)`. A run that claimed without one cannot produce the line, so
the omission is visible after the fact.

### The `seams` line of a heavy report

A task of a specification that declares `kind: heavy` adds one line after the four base lines:

```text
seams: 1 confirmed, 3 unconfirmed
```

The line holds one `<n> <status>` pair per seam its tests rely on, where `<n>` is the seam's number
and `<status>` its `Status` word, and the pairs come in the order the seams appear in the section. It
is the paragraph after the four-line report, never a fifth line inside it. A specification with no
seam section carries no such line, so a `kind: light` task's report and one that declares no `kind`
are the same four lines as before.

## 7. Manual tasks

A task whose title begins with `[M]` is manual work: a person does it. The skill never claims a
`[M]` task, never marks it done and never releases it. When the next code task is blocked by an
open `[M]` task the skill stops the run and reports the blocking task number; it does not do the
manual work to unblock itself and does not pick a different task instead.

## 8. When the task is unclear

A task block is unclear when it contradicts itself, names a file or an object that does not
exist, or says only "make it work" while listing files. The skill releases the claim and reports
the finding as `path/to/file.md:line`, with the contradiction quoted. The specification is fixed
first; code is written against a clear task and never against a guess.

## Rationalization table

| The excuse | Why it is wrong | Do this instead |
| --- | --- | --- |
| "It is one file, the claim can wait." | The claim is what stops a second agent from taking the same task; an unclaimed edit is work that may be thrown away. | `speclevel claim` before the first read. |
| "The plan already said 7, so 7 is confirmed." | The plan was true when it was read; `done` changes it, and a stale number can already be claimed. | Claim the current task with `claim --next`, not `plan`. |
| "Preflight passed yesterday." | Files move, branches merge, and yesterday's tree is not today's. | Run preflight and print its lines. |
| "I know what the code looks like, the bundle can wait." | The bundle is the specification's own reading of the task; memory of the code is not a requirement. | Build the bundle before reading code. |
| "I will just start the next task I can see." | A task picked by hand ignores `blockedBy`, the waves, and the manual marker. | Use only `claim --next` in the loop. |

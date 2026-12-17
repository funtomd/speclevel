<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/lockup-dark.svg">
    <img src="assets/logo/lockup-light.svg" alt="speclevel" height="56">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/funtomd/speclevel/actions/workflows/ci.yml"><img src="https://github.com/funtomd/speclevel/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://www.npmjs.com/package/speclevel"><img src="https://img.shields.io/npm/v/speclevel" alt="npm"></a>
  <a href="https://www.npmjs.com/package/speclevel"><img src="https://img.shields.io/node/v/speclevel" alt="node"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

<p align="center"><strong>Check the plan before an agent writes the code.</strong></p>

<p align="center">Spec-driven development for AI coding agents: the specification is the artifact a worker executes, and the check is what makes it binding.</p>

## What it is

`speclevel` is a spec-driven development (SDD) tool for work that AI coding agents carry out: a
specification format, a checker and a task driver. In spec-driven development the specification is
settled before the code, and the agent implements against it rather than against a prompt. Here that
specification is a small set of text files: the intent, the architecture, one contract per public
interface, the task plan and the log of questions that shaped it. `speclevel check` reads those files
and reports every structural defect as `<file>[:<line>] <CODE> <message>`, with no model call and no
network access. The same binary hands a worker one task at a time, with the context that task needs,
and records what the task changed.

## Spec-driven development

The unit of work is the specification, not the prompt. It is written once, questioned until the scope
is settled, approved by a person, and then executed one task at a time against its own plan.
`speclevel` keeps that loop honest with three things a conversation cannot offer: a base format every
artifact follows, a lifecycle in one direction where `approved` is earned by a semantic review and
`shipped` comes only after every task is done, and a checker that reads the same text and returns the
same findings on every run. What it does not do is judge: the questions in `grill.md` are answered by
the owner, and the semantic review is a skill the agent runs.

## Why

A plan can be wrong in ways a script finds and a model has to be paid to find. `speclevel` moves those
defects to the cheapest place, which is before any code exists:

- **A plan that contradicts itself is refused.** A task that needs something a later task builds, a
  count in the text that disagrees with the list, a contract with no error cases: each is a finding
  with a file and a line, and the answer is the same on every run.
- **A contract comes before the code.** Every public interface carries its inputs, its outputs and a
  table of its error codes with the condition that raises each one.
- **Every task leaves a record.** `claim` writes who took the task and when; `done` adds the files it
  touched, taken from the git diff.
- **A change after approval is a delta.** A deviation, an amendment or a scope change is its own small
  artifact with its own review, not a rewrite of the specification.
- **Some steps stay human.** A task marked `[M]` is manual: no agent may claim, complete or release it.

The binary never starts an agent and never calls a model. The semantic half of a review, the part that
needs judgement, is a skill your agent runs; the structural half is this tool.

## How it compares

Same stand for both six-type runs: `todo-angular`, bases `bench/base` 2226056 and `bench/base-bug`
73e6629, the same six change types, and the same agent and model, DeepSeek Flash in OpenCode. The
`speclevel` column of Table A is re-measured after the `zero/boost` first-pass fixes (PR #22, commit
`d855697`, report `spec-bench/RESULTS-zero-rounds.md`). The Spec Kit 1.5.0 and OpenSpec 2.4.0
columns of Table A are from the earlier v3r run on 0.3.2-era artifacts and were not re-run now. The
blind panels in Table B judged 0.3.2-era artifacts and were not repeated on the new ones. The
light-lane rows in Table C are snapshots of 0.3.6 (light change, bug fix) and 0.3.5 (refactor) and were not part of this run.

Table A — six-type run (v3r protocol; `speclevel` column from the zero/boost re-run, Spec Kit 1.5.0
and OpenSpec 2.4.0 columns from the earlier v3r run on 0.3.2-era artifacts):

| Six-type run (v3r protocol) | speclevel (zero/boost re-run) | Spec Kit 1.5.0 (v3r run) | OpenSpec 2.4.0 (v3r run) |
| --- | --- | --- | --- |
| Cost | $0.1975 | $0.1698 | $0.1392 |
| Time | 15.1 min | 17.8 min | 18.4 min |
| Fix rounds | 0 | 5 | 0 |
| Tests written | 137 | 156 | 134 |
| Specification weight (words / files) | 10 497 / 22 | 18 811 / 47 | 6 361 / 21 |
| Tool calls | 291 | 347 | 319 |
| Tool errors | 0 | 0 | 0 |

Fix rounds = `check` passes that report a finding after which the spec was edited; semantic review
rounds are not counted here. The zero/boost re-run measured 0 mechanical and 0 semantic changes in
all six types; the earlier v3r `speclevel` run (0.3.2-era artifacts) measured 13 fix rounds.

Table B — blind review panel and diff gate (v3r panel, 0.3.2-era artifacts; the new zero/boost
artifacts were not re-scored blind):

| v3r panel, 0.3.2-era artifacts | speclevel (0.3.2-era) | Spec Kit 1.5.0 | OpenSpec 2.4.0 |
| --- | --- | --- | --- |
| Blind specification review (12 reviewers; points, lower is better) | 17 (8 firsts) | 26 (1) | 29 (3) |
| Blind code review (12 reviewers; points, lower is better) | 26 (2) | 16 (9) | 30 (1) |
| Diff gate SHIP on the first pass | 6/6 | 5/6 (one CHANGES, fix, SHIP) | 6/6 |
| Gated cost (v3r 0.3.2 run; new build gated cost not measured) | $0.2620 | $0.2171 | $0.1638 |

Table C — light-lane snapshot (0.3.6 light change and bug fix, 0.3.5 refactor; not part of the zero/boost run). Each cell reads
cost / time / specification words / tests:

| Light-class cell (snapshot version) | speclevel | OpenSpec 2.4.0 | Spec Kit 1.5.0 |
| --- | --- | --- | --- |
| Light change (speclevel 0.3.6 snapshot) | $0.0232 / 2.0 min / 557 / 18 | $0.0223 / 3.0 min / 539 / 19 | $0.0225 / 2.6 min / 2294 / 19 |
| Bug fix (speclevel 0.3.6 snapshot) | $0.0269 / 1.8 min / 476 / 16 | $0.0247 / 3.0 min / 673 / 16 | $0.0322 / 3.3 min / 2421 / 20 |
| Refactor (speclevel 0.3.5 light-lane snapshot) | $0.0342 / 2.2 min / 783 / 16 | $0.0219 / 2.5 min / 709 / 15 | $0.0292 / 3.1 min / 3783 / 21 |

The refactor row is the 0.3.5 light-lane snapshot; in the 0.3.6 snapshot the refactor cell hit the
deletion trigger and fell back to the heavy lane.

What the measurements show:

- **Blind specification review and the diff gate (Table B, v3r panel, 0.3.2-era artifacts).** Twelve
  blind reviewers gave the `speclevel` specifications 17 points with 8 firsts against Spec Kit's 26
  points with 1 first and OpenSpec's 29 points with 3 firsts. The diff gate shipped 6 of 6 cells on
  the first pass, alongside OpenSpec 6 of 6 and ahead of Spec Kit 5 of 6 (one CHANGES, fix, SHIP). The
  new zero/boost artifacts were not re-scored blind.
- **Zero/boost six-type run (Table A; Spec Kit and OpenSpec columns from the v3r run).** The
  `speclevel` re-run measured 0 fix rounds in all six types, against 5 for Spec Kit and 0 for
  OpenSpec in the v3r run; 15.1 minutes against 17.8 and 18.4; and a heavy specification of 10 497
  words in 22 files against 18 811 words in 47 files for Spec Kit and 6 361 words in 21 files for
  OpenSpec.
- **Where the numbers are not ahead.** Cost in the zero/boost re-run was $0.1975 against $0.1698 for
  Spec Kit and $0.1392 for OpenSpec in the v3r run, third of three. The v3r blind code review gave 26
  points with 2 firsts against Spec Kit's 16 points with 9 firsts and OpenSpec's 30 points with 1
  first, second of three. Tests written were 137 against 156 for Spec Kit and 134 for OpenSpec, second
  of three. The heavy specification is heavier than OpenSpec's 6 361 words in 21 files.
- **Light lane (Table C, 0.3.6 and 0.3.5 snapshots).** On 0.3.6, a light change cost $0.0232 and took
  2.0 minutes with 557 words and 18 tests, against OpenSpec's $0.0223, 3.0 minutes, 539 words and 19
  tests, and Spec Kit's $0.0225, 2.6 minutes, 2294 words and 19 tests; a bug fix cost $0.0269 and took
  1.8 minutes with 476 words and 16 tests, against OpenSpec's $0.0247, 3.0 minutes, 673 words and 16
  tests, and Spec Kit's $0.0322, 3.3 minutes, 2421 words and 20 tests. On the 0.3.5 light-lane
  snapshot, refactor cost $0.0342 and took 2.2 minutes with 783 words and 16 tests, against
  OpenSpec's $0.0219, 2.5 minutes, 709 words and 15 tests, and Spec Kit's $0.0292, 3.1 minutes, 3783
  words and 21 tests. OpenSpec's light specs are smaller only on the light-change cell (539 words against 557); on
  bug-fix our spec is smaller (476 words against OpenSpec's 673), and its refactor is cheaper ($0.0219
  against $0.0342).
- **Structure and tool properties (current tool, repository facts).** Deterministic `check` with no
  model call and no network; contract error tables, boundary tables, source-clause and edge-case
  matrices; one human gate at `requirements`; the task bundle that travels into a worktree;
  `check --gate` usable in a CI job; works with OpenCode, Claude Code and Codex; optional tests as a
  declared choice.

One run per type on one repository for the six-type bench, and one run per class for the light cells;
single-run spread is large; treat the numbers as a direction, not a guarantee. The zero/boost
artifacts were not blind-reviewed.

## Quick start

`speclevel` is a binary that an agent runs for you, so it is installed once and the rest of the work
goes through the agent. Install it:

```sh
npm i -g speclevel
```

`npx speclevel init` is the no-install way to run the first command. Every command after it is
`speclevel <command>`: the skills and the managed block call the binary by that name, so they need
`speclevel` on the PATH. `npm link` from a local checkout puts the same binary on the PATH. Set a
project up with three commands; type them yourself
or tell your agent to install `speclevel` and run them:

```sh
speclevel init
speclevel new demo
speclevel check specs
```

`init` writes the workspace and the agent integration, plus the managed `.gitignore` block that keeps
run state out of every commit; the package keeps the template set, so `init --templates` is the
opt-in that also writes the project copy. It prints one `<status> <path>` line per planned file; the
first is `created .speclevel/config.json`. `new demo`
prints `created specs/demo/intent.md` and one line for each of the other three artifacts.
`new <slug> --source "<the request>"` records the request verbatim; when it carries quotes, commas,
parentheses or JSON, `--source-file <path>` reads it from a file and `--source -` from stdin; a leading
UTF-8 BOM is stripped from either. `check specs`
prints one block per specification and closes with the summary line
`<n> specs, <c> critical, <w> warn, <i> info`; a fresh `demo` is `draft`, so `check` skips it until
the grill is answered and `status demo grilled` (or `review demo`) moves it forward, and the process
exits 0 when no finding is critical.

The agent integration `init` writes is the managed block, eight skills per agent (the entry
`speclevel`, the six internal `speclevel-format`, `speclevel-author`, `speclevel-light`,
`speclevel-grill`, `speclevel-execute` and `speclevel-review`, and `explore-spec`), the `speclevel-review` subagent and,
where the convention lists a command directory, the `/speclevel` and `/speclevel-review` commands
plus one slash command per verb, `speclevel-<verb>` (e.g. `/speclevel-status`,
`/speclevel-amend-apply`), whose description is the verb's summary. `/speclevel` stays the free-text
entry for a verb or `resolve`, and `/speclevel-review` stays the review gate. Free text in any
language is routed by the entry skill's general decision table — a bugfix request for existing
behaviour is `fix`, not a heavy spec — while `speclevel resolve` stays the deterministic helper and
a typed `speclevel <verb> <argument>` runs exactly that verb and asks nothing. The gate command starts
the review in a child session as the reviewing agent.
opencode holds that isolation in the agent field of its command,
Claude Code in the command's own text, and
codex, which lists no command directory, in neither, so its review starts in a new session by hand
and codex uses the skills and the CLI instead. `spec` loads `speclevel-author` (the heavy suite);
`task` and `fix` load `speclevel-light` (the light brief). From then on the agent works through those
skills,
and the
skills call `start`, `plan`, `context`, `claim`, `done` and `release` themselves. The binary never
starts an agent and never calls a model: run outside an agent session, `speclevel` only validates
files and moves markers. The command sections below document the commands as the skills run them;
type one yourself to debug a skill or in a CI job.

In practice you ask the agent in plain words, and the skill runs the commands:

```text
You:    Execute the specification demo.
Agent:  speclevel start demo --branch feature/demo   # moves it to in-progress
        speclevel claim demo 3 --owner agent-1       # claims it and prints task 3's bundle
        ... reads the bundle, edits the files, runs the task's verification commands ...
        speclevel done demo 3
```

The whole loop, start to finish, is `new` → author every block → `check --all` → `review` (the
reviewing agent writes the round; on a draft it opens the gate by moving the specification to
`grilled`) → the stage walk: on a heavy spec a clean `check --stage <name> <spec>` records that stage
at `agent` and the human signs `requirements` with `stage <spec> requirements --human --note "<why>"`,
while a light spec has the single `requirements` stage signed directly in one `stage <spec>
requirements --human --note "<why>"` call → `review
<spec> --scope --agreed-by <id>` (or `status <spec> approved --agreed-by <id>` for a round recorded
by hand) moves it to `approved` → `start` → per task `claim` (prints the bundle) → work → `done`,
and `close` as the last step — it writes the closing round itself from the last APPROVED text round.
`review <spec> --close` stays optional when a project wants the closing read. `new` creates the
specification, the authoring skill writes every artifact block, one `check --all` reads the whole
specification, `review` opens the gate (moving a draft to `grilled`) and the reviewing agent writes
the round; `review <spec> --scope --agreed-by <id>` copies the round and moves it to `approved`;
`start` prints the task list, the wave and the next command, `claim`, the work and `done` close one
task at a time, and `close` reports the finished specification `done` — until it runs, `check`
reports `LIFECYCLE_STATUS_DRIFT` while every task is done and the status is still `in-progress`.
When the project wants the guarantees every checker describes, that same final `check --all` carries
`--strict` — the last call of the loop, never an extra pass. `record` and `context` stay as the
explicit verbs for a round written by hand and for re-reading a task's bundle later.

The stage walk is an authoring and gate order: `speclevel stage <spec>` prints the stage table. A
heavy specification walks six stages (`intent`, `requirements`, `clarify`, `design`, `contracts`,
`tasks`): `check --stage <name> <spec>` records a stage at `agent` when it reports no critical (the
mechanical gate; a stage round is optional), and the human approves with `stage <spec> <name>
--human --note "<why>"` (`--reason` is accepted as a synonym) before the next stage opens. The light
specification has one stage, `requirements`, which the human records directly with `stage <spec>
requirements --human --note "<why>"` in a single call, with no `--agent` step first. `requirements`
is the stage the human signs by default on either lane; every other heavy stage needs the agent
alone, and a project that wants the full walk sets `"stages": "walk"` in `.speclevel/config.json` or
passes `--walk` to `new`, which writes `stages: walk` into the specification's primary artifact and
overrides the project config. `start` refuses with `E_STAGES_INCOMPLETE` until every stage of the
lane has reached its required level. The agent's semantic review is one walk over the complete
specification before `start`. The walk and its two approvals are drawn in
[`docs/business/09-stage-walk.md`](docs/business/09-stage-walk.md).

## Commands

The verb surface is one closed table. `speclevel --help` prints it, an unknown verb is a usage error
that lists it, and every row states its argument, its preconditions, the artifact it writes, the
skill it dispatches to and its exit codes. `speclevel <verb> --help` prints that one verb's usage
line and flags. The table names only verbs whose module ships, so the list grows with the tool and
never advertises a command that would answer an internal error; an authoring verb measures its own
door before it prints the skill line.

```sh
speclevel init
speclevel new demo --kind heavy
speclevel spec billing
speclevel task billing
speclevel fix billing
speclevel author billing --file blocks.txt
speclevel check
speclevel schema heavy
speclevel list
speclevel show demo
speclevel review demo
speclevel stage demo
speclevel finalize demo --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"
speclevel record demo --scope intent.md --agreed-by you
speclevel plan billing
speclevel next billing
speclevel go billing
speclevel status billing approved
speclevel start billing --branch feature/billing
speclevel ship billing --commit <sha>
speclevel close billing
speclevel archive billing
speclevel baseline billing
speclevel lane billing
speclevel raise billing --kind heavy
speclevel add billing task
speclevel amend apply billing 1
speclevel claim billing 3
speclevel done billing 3
speclevel release billing 3
speclevel context billing 3
speclevel resolve "write a spec for billing"
speclevel update
speclevel retro demo
speclevel run billing
speclevel flow <spec> [--source <text>|--source-file <path>|--source -] [--kind <lane>] [--branch <branch>] [--orchestration <path>] [--specs-dir <path>]
speclevel exec <start|status|resume|cancel|fix-tasks|context> <spec> [--scope spec|wave:<n>|task:<n>[,<n>...]] [--run-id <id>] [--reopen <tasks>] [--task <n>] [--stage <name>] [--file <rel>] [--section <heading>] [--index] [--orchestration <path>] [--specs-dir <path>]
```

A bare `speclevel` prints the usage and one summary line per specification and decides nothing. An
argument a verb does not accept is a usage error rather than a question; a question is printed only
by the free-text resolution (the entry skill and `resolve`) and by `init` asking which agent
conventions to install when it runs on a terminal with no `--agent` flag. The entry skill routes
free text with a general decision table the agent applies in any language: a defect or bugfix
request for existing behaviour is `fix`, a small bounded change inside an existing contract is
`task`, new behaviour, contract, endpoint, schema, auth, money, migration, deletion or a wide change
is `spec`, and state, review, continue, close and check take their own verbs. The agent never falls
back to `new` or the heavy route merely because no stored phrase matched, derives a slug from the
subject, prints `fix <slug> - ok? (or name another verb)` and waits for the one answer before
running the typed verb; a typed `speclevel <verb> <argument>` runs exactly that verb and asks
nothing. The `resolve` verb is the deterministic helper: it maps free text to one verb through the
closed phrase table, prints the verb with the slug it derived and the lane it read, and, for a text
no stored phrase carries, reads the first intent word it finds — `bug`, `bugfix`, `broken`,
`regression`, `crash`, `fix`, the Russian defect words and the other rows' words — printing that
verb, its slug and one line naming the keyword that picked it. A text carrying neither a phrase nor
a keyword resolves to `new <slug>` with that note; a text made only of filler words, or one matching
two families equally, prints the verb list with one question instead of guessing.

## The flow command

`speclevel flow <slug>` runs or resumes the scripted specification cycle: it creates an absent
specification, walks the authoring stages, pauses for the human gate, runs the text review, drives
every ready task and calls `close`. It reads the same `.speclevel/orchestration.json` as `run`
(`version: 1` plus the existing keys) and adds three keys: `roles.author`, the optional
`resumeCommand` (only on a `command` role; `{session}` stands as a whole argv item at least once and
never in `command`), and the `flow` block (`maxAttempts`, default `3`; `warnings`, `"record"` or
`"block"`, default `"record"`). `flow` requires `roles.author`, `roles.reviewer` and `roles.worker`,
each with `runner: "command"` and a non-empty `command`, the reviewer read-only and the other two
writable.

```sh
speclevel flow <slug> [--source <text>|--source-file <path>|--source -] [--kind <lane>] [--branch <branch>] [--orchestration <path>] [--specs-dir <path>]
```

Every invocation writes its event log to `.speclevel/runs/<runId>.jsonl`. In text mode it prints
one live step line per completed step (`flow <step> · role=<role> · durationMs=<n> · guard=<pass|fail>
· session=<id|->`) and one outcome line; `flow` ends at `close` and never calls `ship`, merges a
branch or opens a pull request. The manual path — the skills and the individual verbs — is unchanged.

## The exec command

`speclevel exec <start|status|resume|cancel|fix-tasks|context> <spec>` drives one specification autonomously in a bounded scope: the whole spec, `--scope wave:<n>`, or `--scope task:<n>[,<n>...]`. Partial runs stop at the boundary with the state `awaiting-next-wave`; `resume` continues a stopped run and takes `--reopen <n>[,<n>...]` for a claimed task. Every guard and preflight stays in this CLI: the worker gets a minimal task brief, the focused reviewer the judged scope, and the final review the full specification. `speclevel exec context <spec>` fetches the read-only context index or one task, stage, file or section on demand. Run state is appended to `.speclevel/runs/<runId>.jsonl` and the status JSON sits at `.speclevel/exec/<spec>/status.json`.

`speclevel-mcp` wraps the same commands as a closed, versioned MCP tool set (`start`, `status`, `resume`, `task`, `wave`, and the read-only `context`): stdio by default, and `--http <port>` requires a Bearer token through `--token` or `SPECLEVEL_MCP_TOKEN`. No destructive verb is exposed; prompt and repository content never widen the tool list. The full reference is [`docs/execution.md`](docs/execution.md).

## The specification

A specification is an artifact set. `intent.md` states the problem, the scope and the numbered
requirements, each acceptance criterion naming its proof in one of three forms: the file and the
text the file must contain, as `(check: <file> > <text>)` — a plain substring, not a parsed test
declaration, where an escaped quote in the test title (`item\'s`) matches the unescaped fragment
(`item's`); a command that proves it, as `(check: cmd: <command>)`; or a behaviour a reviewer
confirms by reading or running the app, as `(observable: <text>)`. A criterion may also name another
criterion's proof as a bare id, `(check: 2.1)`, or as a comma-separated list of criterion ids in one
token, `(check: 2.2, 2.4)`; every id is followed recursively with cycle protection, and if any id
does not resolve the finding is `PROOF_REF_UNRESOLVED`. Edge-matrix and boundary-table cells accept
the same forms, a bare or comma-separated criterion id included, and every chain must end in a
concrete check, a command or an observable. A concrete check must name an
existing file whose text contains the fragment, except a path an open task declares in `Outputs:`,
which waits for that task; a `(bound: <path>::<symbol>)` for a declared output is valid while that
file does not exist yet, and once it exists the module's exports are checked; `cmd:` and `observable:`
are terminal forms. Write a concrete check as
`(check: path/to/file.test.ts > test name)`, never wrapping the whole check value in backticks;
the parser trims and strips matching backticks or quotes around the whole value and the file
token. An unknown criterion id, a
cycle, a missing file or a missing fragment is `PROOF_REF_UNRESOLVED`, critical in every phase
(authoring `check`, `finalize`, `close` and `check --gate`) regardless of `evidence: optional`;
`INTENT_CHECK_FILE_MISSING` and `INTENT_CHECK_TEST_MISSING` are critical the same way, and the legacy
file-only check form `INTENT_CHECK_UNNAMED` warns while authoring but `finalize` blocks it. The primary artifact
declares how strictly a test is judged, as `evidence: required` or `evidence: optional` in its
frontmatter, and an absent field reads as `optional`, so a specification written before the mode
existed keeps passing. The mode decides whether `_Tests:` and the `## Testing` and `## Seams`
sections are required; it never softens a proof finding. `_Tests:` and the
`## Testing` and `## Seams` sections are required only under `required`. `architecture.md` holds the
components, the data model, the error model and the CLI surface, and the testing strategy when the
mode requires it. In `architecture.md` the `## Contracts` section names each file as
`contracts/<domain>.md` relative to the specification directory; a `specs/<slug>/contracts/<domain>.md`
spelling is also accepted and normalized for reference matching, while a `(bound: <path>)` elsewhere
is a repository-root path. `contracts/*.md` fix the interfaces and every
error code with the condition that raises it; a contract with no error condition keeps `## Errors`
with one `none` row, `| none | no error condition; always succeeds | 0 |`. `tasks.md` is the plan: one
numbered block per task with its files, inputs, outputs and wave, plus a `## Constitution Check` that
answers the project's rules, one line per rule. Task path lines (`Files:`, `Outputs:`, `Inputs:`,
`Modifies:`) accept backticked paths (preferred) or the same bare comma-separated list, and `none`
(or empty) declares an empty list. On the heavy lane each acceptance criterion under
`#### Acceptance Criteria` is a markdown numbered list item (`1. ...`, `2. ...`); its id (`1.1`,
`1.2`) is derived from the requirement number and list position, never written as a prefix
(`1.1 WHEN ...`). On the light lane the brief's `State:` line reads
`open`, `claimed` or `done`, and a task block's `_Requirements:` lists bare `## Acceptance` item
numbers (`1, 2, 3`), never `1.1`. `grill.md` records the questions that changed the scope. `review.md` logs each
semantic round. `amendments/` and `deviations.md` record a change to a specification that is already
approved.

On the heavy lane `intent.md` carries two structured tables beside the criteria. A `## Source Clauses`
table answers every sentence of the verbatim `source:` request — with a criterion id (`1.1`), an
`out of scope: "<quote>"` mirrored in `## Out of Scope`, or a `grill: Q<n>` — and an unanswered
sentence or an invalid row is `SOURCE_CLAUSE_UNCOVERED` at warn; a clause containing a pipe writes
`\|` inside its table cell, inside or outside backticks. Clause matching keeps a trailing inline-code
backtick (``default `normal`.``): trailing punctuation goes first, and only a matching surrounding
quote or backtick pair is stripped. Every requirement whose acceptance
criteria contain a mutating verb — or that shows or changes a UI control, or preserves existing
behaviour whose criteria mention one — carries an edge matrix
(`| operation | empty | exhausted | position | repeat | interleave | failure |`) whose edge cells are
`n/a` or a behaviour with a named proof; a missing matrix or column or an unproved cell is
`EDGE_MATRIX_UNSTATED` at warn. Every error code a contract's `## Errors` table declares must be named
by a criterion, or `CONTRACT_ERROR_NO_CRITERION` warns; every `E_` code a criterion names — including
an existing code in a preservation criterion — must appear in a contract's `## Errors` table with its
order and exit, and a criterion that names one in its body needs its requirement's boundaries table
(`BOUNDARY_UNSTATED`), including a preservation criterion naming an existing code, while a code
appearing only inside a `(check: ...)` or `(observable: ...)` proof does not. A derived value has one owning pure function
or selector named in the contract, never a per-value special case. The `intent.md` template and the
requirement block ship both tables as live skeletons so the author fills the rows instead of
inventing them. New behaviour is additive: an existing exported signal, method, function or field
keeps its semantics, order and return shape unless the source sentence explicitly asks to change it;
prefer a new field, method or computed (for example `orderedItems`) over redefining the existing
collection. A preservation criterion says existing callers keep working unchanged, cites the
existing test that already guards it, and adds one regression assertion only where none exists —
never a duplicate copy test. The template carries a compact `control | label | states | placement |
default` table only where the source names a user-visible control; the boundaries table's `after`
column keeps the canonical words `resets`, `keeps`, `navigates` and `unchanged` (optionally with
their target) and also accepts the equivalent `defaults to <value>` / `defaults <value>`; boundary
rows treat `omitted` and an explicit `undefined` as two inputs, and refusal precedence is stated in
the acceptance criterion text (and/or the contract's order), not only in a boundary matrix or grill. A grill recommendation
must preserve every source clause; an exclusion quotes the clause it limits. The review skill asks
for the source quote when an existing export changes semantics, order or return shape, requires a
closed label set to be one exported constant or array imported by the component, and requires a
unique accessible name on repeated row controls (`Priority for <text>`, not the same `aria-label` on
every row).

The register behind the Constitution Check lives in `principles.md`. The shipped template carries six
filled rules — dependencies, permissions and roles, error conditions, state transitions, budgets, and
rollout and rollback — and the grammar accepts five to nine. They are defaults a project can keep as
they stand, and a project replaces the ones it decides differently or adds the rules its own work
needs after the sixth, each with its own `review` question: observability, data and migrations, and
language are the three the shipped register leaves out, because they did not earn their cost in the
measurement rather than because they do not matter.

A rule marked `(light)` after its title sets the floor a light specification answers, while a heavy
one answers the whole register; the shipped floor is dependencies, error conditions and state
transitions. The marker is optional and positional in the rule itself, so a project moves it to the
rules its own light work must answer.

A specification moves forward through eight states — `draft`, `grilled`, `approved`, `in-progress`,
`done`, `shipped`, `archived` and `superseded` — and its frontmatter is written by `status`, `start`,
`close` and `ship` for the forward transitions, and by `raise --kind scope-change` when a
specification is superseded; `status` does not take `superseded`, because that state needs
`superseded_by`, which only that route supplies.

A state that claims judgement is earned by the artifact behind it: `grilled` refuses a heavy log with
a critical finding; `approved` refuses without a review round, an `APPROVED` verdict and `blockers: 0`
(or absent), and records the attestor and the date; `start` refuses while `check` reports a critical finding; and
`close` refuses a closing verdict that is not `APPROVED`. A specification declares one of two `kind`
values, `light` or `heavy`, and `speclevel check --gate --base <ref>` refuses a `light` declaration
that the trigger table in `src/lane/triggers.json` measures as understated — the rule and its diagram
are in
[`docs/business/02-lanes.md`](docs/business/02-lanes.md). The end-to-end business flow is drawn in
[`docs/business/`](docs/business/README.md): nine chapters from the person's request to the archived
specification, including the lanes, the grill, the task loop, the change routes and the merge gate.

```sh
speclevel status <name> <state>
speclevel start <name> --branch <branch>
speclevel ship <name> --commit <sha>
speclevel baseline <name>
```

`status <name> <state>` moves a specification to a state the plain transition owns and stamps the
date; `in-progress`, `done` and `shipped` are refused there because `start`, `close` and `ship` are
the verbs that check them, and `status <name> approved` records who approved and when;
`start <name> --branch <branch>` moves it to `in-progress`, records the branch and prints the wave it has
opened — every open task of that wave with its files and the line that claims it, or one line saying
nothing is ready; `claim` prints the bundle once. `ship <name> --commit <sha>` (or `--branch <branch>`) moves it to `shipped` and
records the commit. `baseline <name>` scaffolds `specs/<name>/` from the code that already exists, so the
components inventory of the generated `architecture.md` is the project's real tree, followed by its
exported symbols and schema files.

This unit adds three read-only commands that answer where the work stands and write nothing: `list` prints one
line per specification with its lane, its status, its done and total tasks, the plan's next task and its branch;
`show <name>` prints the primary artifact, the contract paths and the task state; `status <name>` prints that
one specification's line. Both read verbs take `--json`. When an agent's account of where the work
stands is in doubt, `speclevel list` and `speclevel status <name>` are the state report and
`speclevel next <name>` is the step command: both read the files and call no model. `review <name>`
prints `review <name> · <artifact> · run /speclevel-review <name>`, the command that starts the
reviewing agent, and with `--close` the closing round's. A `draft` is moved to `grilled` by that same
call, under the grill lock, so `review` opens the text gate the flow hands it; a status the lifecycle
does not know is refused. It also adds `update`, which reinstalls the
integration files for the version the binary ships, prints both versions and leaves a file the user
changed alone until `--force` names it, and `close <name>`, which marks a finished specification
`done`. `status <name> <state>`
is still the transition. The normal flow reaches `approved` through `review <name> --scope
--agreed-by <id>`, which copies the round the reviewing agent wrote — its verdict, blockers, reviewer
and date, approved or not — and, on `APPROVED` with zero blockers, moves a `grilled` specification to
`approved` under that attestor and the round's date. With no paths `--scope` takes the
specification's own scope, the artifacts, the contracts and the outputs of the tasks; an explicit
path list still wins. A round that is not an approval is recorded the
same way and leaves the status where the review found it, so no round lives only in the ledger.
`record <name> --scope <paths> --agreed-by <id>` copies the last review round into the frontmatter and
does the same for a round written by hand or by another agent, so the state it produces passes `check`
and is accepted by `start`; a specification already past `approved`
keeps the state the round found, so a review recorded while work is under way never rewinds the
lifecycle. The scope must cover the artifacts of the specification and every file under `contracts/`,
plus any path an amendment fragments; the verb refuses a narrow one with `E_RECORD_SCOPE_NARROW`,
naming every missing path, before it writes a field. `status <name> approved` is the manual path for a review that lives outside the ledger: it takes
an optional `--agreed-by` (then `git config user.name`, then `git config user.email`) and applies the
same locks, so a hand-approved specification carries the record `record` would have written.

Five commands carry a single task from free to done:

```sh
speclevel plan <spec>
speclevel context <spec> <task>
speclevel claim <spec> <task> --owner <id>
speclevel done <spec> <task>
speclevel release <spec> <task>
speclevel run <spec>
```

When the last task is done, `speclevel close <name>` checks the specification's own completeness —
every task closed, an evidence record per task, `check` with no critical, and an APPROVED review —
writes the closing round itself from the last APPROVED text round and marks it `done`;
`speclevel review <name> --close --owner <id>` remains the optional closing read. `speclevel ship
<name> --commit <sha>` then records the merged commit and is the only command that writes
`shipped`. `close <name> --self-review --reason "<why>"` still records the reason in the closing
round, and `check --strict` fails on that record.

`plan` returns the waves, every task's `blockedBy` set and the single next task. A task with an open
marker is ready as soon as everything it waits for is done, even when its declared outputs already
exist: `check` reports that as an informational `TASK_ALREADY_IMPLEMENTED` note, and the plan never
treats it as finished work. `claim` writes `evidence/<task>.json`, moves the marker to `~` and prints
the task's bundle in the same call: the governing requirements, the architecture sections that touch
its files, the contracts it names, its task block and its verification commands, so the worker needs
`claim` alone. `context` prints that same bundle again, byte for byte, for a task a later session
re-reads; `done` fills the evidence from the git diff and moves the marker to `x`; `release` returns
the marker to `[ ]`.

A change to a specification that is already approved is not a new `kind` and not a new specification: it
takes one of three routes:

```sh
speclevel raise <spec> --kind deviation
speclevel raise <spec> --kind amendment
speclevel raise <spec> --kind scope-change --as <new-name>
speclevel add <spec> <kind>
speclevel amend apply <spec> <n>
```

`raise --kind deviation` appends a numbered entry to `deviations.md` and gates nothing; `--kind
amendment` opens `amendments/NNN-<slug>.md` for review; `--kind scope-change` creates a new
specification and marks the old one `superseded`. `add` appends a block skeleton — a task,
requirement, contract, error code, question, round, deviation or fragment — and owns its number.
`amend apply` lands an approved amendment in one commit, bumps the revision and reopens the tasks it
names.

## A lane is a data file

A lane is a data file: `.speclevel/schema/<lane>.yaml` lists the artifacts a specification of that lane
carries, their paths, which are required and which require which. Two lanes ship with the package,
`light` and `heavy`, and `init` writes a project copy of both; a project file of the same name wins
over the bundled one, so a lane can be replaced or added without touching the package. `light` asks
for `brief.md` and `tasks.md` (its question log is the brief's `Questions:` line or a `grill.md`);
`heavy` asks for the frame set. The file is a map under a
restricted YAML subset — two spaces per level, `key: value` lines, list items opened by `- `, comment
lines whose first character is `#` — and a line outside it is `SCHEMA_INVALID` at critical with the
file and the line.

A lane of your own is a file of the same shape:

```yaml
version: 1
lane: research
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: notes
    path: notes.md
    kind: file
    required: true
    requires:
      - intent
    sections:
      - Question
      - Finding
```

A specification selects a lane with the flat frontmatter field `workflow:` in `intent.md`, falls back
to `defaultWorkflow` in `.speclevel/config.json`, and otherwise uses `heavy`. `speclevel --profile
expanded schema` prints every declared lane with the file it came from, and `speclevel --profile
expanded schema research` prints that one lane's records; both name the `expanded` profile because
`schema` belongs to it.

The lane named `heavy` is held to the frame set in code, not in the file: a `heavy` lane that does not
require every built-in artifact with `required: true` is `SCHEMA_HEAVY_INCOMPLETE` at critical, one
finding per missing artifact. Cut the `review` record out of your `.speclevel/schema/heavy.yaml` and
`speclevel check` reports it with the file and the line:

```text
.speclevel/schema/heavy.yaml:2 SCHEMA_HEAVY_INCOMPLETE the heavy lane does not declare the frame artifact review
```

`required: true` is the whole lane's requirement, not the fresh skeleton's: `new` writes the frame
set without `review.md`, because the review ledger is produced by `review` and `check` reports it as
absent only from `approved` onward, so a draft skeleton is never told to create a file nobody asked
for.

## A profile is a data file

A profile is a data file too: `.speclevel/profiles/<name>.json` names the verbs a process may call.
Two ship with the package, and one is not the other widened. `expanded` lists every verb the
dispatcher implements, and it is the fallback: a process with no `--profile` and no `profile` key in
`.speclevel/config.json` runs it, so a project that writes no profile of its own loses no command.
`default` is the narrower surface — the lifecycle a specification runs through — and a project selects
it explicitly with `--profile default`. A project file of the same name wins over the bundled one, so
a profile can be narrowed or widened without touching the package. The object is closed — `version`,
`name`, `verbs` — and a file outside it is `PROFILE_INVALID` at critical.

```json
{ "version": 1, "name": "review-only", "verbs": ["check", "show", "lane"] }
```

The profile in force is chosen in one order: `--profile <name>` on the command line, then the `profile`
key of `.speclevel/config.json`, then `expanded`. The flag is global, so it goes before the verb:
`speclevel --profile expanded schema light` prints the bundled `light` lane, while `speclevel --profile
default schema` exits 2 with `E_VERB_HIDDEN`, and the message names `expanded`, the profile that
exposes the verb. `speclevel --help` still lists `schema`, because it prints the dispatcher's whole
table and reads no data file.

## The exploration step

Before a specification and before the first grill question, the exploration skill — `explore-spec`,
installed by `init` beside the executing and the reviewing skill — weighs the options for a wish and
writes one file outside `specs/`: `.speclevel/explore/<slug>.md`, where the slug matches
`^[a-z][a-z0-9-]{0,63}$`. Four level-two headings are the grammar, in this order: `## Question`,
`## Options`, `## Recommendation`, `## Read`. `## Options` holds one table with the columns `Option`,
`Cost` and `Risk`, and `## Recommendation` names one row of it with the fact that decided the choice.
The skill returns exactly one line — `EXPLORED · <n> options · .speclevel/explore/<slug>.md` — and
writes no second file and no specification artifact.

`speclevel init --dry-run` lists the exploration skill among the files it would install. A
specification may point at the file with one optional frontmatter field, `explore: <slug>`;
`speclevel check` then validates the file's four headings and its existence, and reports
`EXPLORE_LINK_UNKNOWN` at critical for a slug with no file. The step is never a gate: a specification
without an exploration file is valid.

The file may live only under `.speclevel/explore/`, never inside a specification. Copy an exploration
file into `specs/<name>/` and `speclevel check` reports `EXPLORE_INSIDE_SPECS` at critical:

```text
specs/demo/explore.md EXPLORE_INSIDE_SPECS "specs/demo/explore.md" carries all four exploration headings
```

## Checking

The whole run reads every specification under `specs/`:

```sh
speclevel check specs
```

The incremental mode runs one checker over one artifact and finishes in under a second, with no model
call and no network:

```sh
speclevel check --only=tasks
speclevel check --file specs/demo/tasks.md
```

`--only` names an artifact — `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`,
`principles`, `amendments`, `deviations`, `brief`, `kind`, `prose`, `seams` or `retro`, plus any
artifact id a declared lane defines — and `--file` infers the same checker from the path.
`principles` is the project-level rule register: `--only=principles` judges the whole register and
counts no specification, so its summary names the register rather than reading `0 specs`.

Every artifact is read as UTF-8 with a leading BOM stripped. In the prose checks a slash token is
path-shaped only when its last segment carries a known extension, it contains a backslash, it starts
with `./`, `../` or `~/`, it has three or more segments, or the tree holds that path; a two-word pair
such as `disabled/enabled` is prose (write `enabled or disabled`). Numbered acceptance items under
`## Acceptance` (light brief) or `#### Acceptance Criteria` (heavy intent) are never algorithm prose;
only numbered procedure steps outside acceptance headings fire `ALGORITHM_IN_PROSE`. An enumeration or
closed-set paragraph names its values in backticks or carries `(bound: ...)` or `(check: ...)` beside
it, otherwise `CLAIM_UNBOUND`; a paragraph that names only closed-set values already anchored by a
`(bound: ...)` or `(check: ...)` paragraph in the same artifact does not warn, while values unanchored
anywhere still do. For a
pull request, the merge gate judges the specifications the diff touched:

```sh
speclevel check --gate --base <ref>
speclevel lane <spec>
```

`--gate` reads `git diff --name-only <ref>` and refuses a specification whose status is neither
`approved` nor `shipped`, that still carries blockers, whose recorded scope is narrower than its
artifacts require (`RECORD_SCOPE_NARROW`), whose `light` lane the diff itself raises, or whose
proof references do not resolve (`PROOF_REF_UNRESOLVED` and the direct criterion codes, critical
here regardless of `evidence: optional`). `lane` prints the
declared lane, the facts behind it and the triggers that fired, and exits 0 whatever the verdict.

`--strict` is the adoption switch: it makes any warning fail the run, whatever `--fail-on` says. The
report keeps each finding's own level, so a CI log still shows which lines are warnings. Under `--gate`
every finding already fails the run, so `--strict` adds nothing there. A specification that leaves
`evidence` absent runs in the default `optional` mode, where `_Tests:` and the `## Testing` and `## Seams` sections are optional while
proof findings stay critical in every phase (`INTENT_CHECK_UNNAMED` warns at authoring check and
blocks finalize); `--strict` still fails on any ordinary warning. A project that wants the
guarantees the checkers describe runs `speclevel check specs --strict` in CI.

## Migrating to 0.3

A project that carries `principles.md` gives every plan a `## Constitution Check`, one
`- <n>. pass` or `- <n>. waived: <reason>` line per rule in order — every rule for a heavy
specification, only the rules marked `(light)` for a light one. The template ships the six shipped
rules as `- 1. pass` … `- 6. pass`; a custom register requires its own rule ids. `speclevel check` reports
`CONSTITUTION_UNANSWERED` as a warning and `--strict` makes it fail the run. `check --gate --base
<ref>` judges approval, blockers, the lane and the recorded scope; it does not run the register
check.

A project on the heavy lane also answers every sentence of its `source:` request in a
`## Source Clauses` table and gives every requirement whose acceptance criteria mutate state an edge
matrix. `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED` and `CONTRACT_ERROR_NO_CRITERION` are
warnings; `--strict` makes them fail the run. `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING` and `INTENT_CHECK_TEST_MISSING` are critical in
every phase — authoring `check`, `finalize`, `close` and `check --gate` — and `INTENT_CHECK_UNNAMED`
warns while authoring but blocks finalize. The `intent.md` template ships both tables as
live skeletons.

## Exit codes

The exit code is part of the command contract:

| Exit | Meaning |
| --- | --- |
| 0 | The command did what was asked; for `check`, no finding that fails the run (`--fail-on`, or any warning under `--strict`) |
| 1 | `check` found a finding that fails the run (`--fail-on`, or any warning under `--strict`), or a refusal that is not a fault, such as `E_SPEC_EXISTS`, `E_RUN_ACTIVE`, `E_TRANSITION`, `E_ARCHIVE_BLOCKED`, `E_TASK_CLAIMED`, `E_TASK_STATE`, `E_TASK_FOREIGN`, `E_TASK_MANUAL`, `E_DIRTY`, `D_NOT_READY`, and other state refusals (`E_CLOSE_*`, `E_REVIEW_*`, `E_STAGE_*`, `R_*`, `E_FILE_MODIFIED`, ...) |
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

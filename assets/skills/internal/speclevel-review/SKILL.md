---
name: speclevel-review
description: Review a speclevel specification read-only, append one round to review.md and return the verdict in one line - reached only through the `review` verb and never an entry.
invocation: internal
---

# Review a specification

This skill turns `specs/<name>/` into a verdict. The CLI stays deterministic; this skill is the
semantic layer and the only part that reads with a model. It takes one argument — the spec name —
and runs five steps in the order written here.

It is an internal reference, reached only through the `review` verb and never an entry: a person never
loads it by name, and the verb is the only door. A review a person did not ask for through the verb is
a review of nothing the lifecycle records. Where the harness carries no command directory, the review
still starts in a new session as the reviewing agent, and the `/speclevel-review` command name is given
for a person who has one. The heavy lane's `## Fact Register` is opt-in and absent by default: a
specification without that heading is normal and expects no fact finding, and when it is present each
fact is anchored by file and symbol or token rather than by line number.

**A review that edits what it reviews is not a review.** The skill may not edit any artifact:
`intent.md`, `architecture.md`, `tasks.md`, `grill.md`, every file under `contracts/`, and every
earlier round of `review.md`. The only write is one appended round in `specs/<name>/review.md`; the
fields the merge gate reads are written by `speclevel review --scope` (or `speclevel record` for a
round written by hand or by another agent), never by hand. A request to change
a specification file is refused with `EDIT_REFUSED`, and the refusal never replaces the verdict line.

**Nothing runs silently.** Every step prints a line with its start time before it blocks, and a line
with its outcome and elapsed time when it returns. A run that shows no line for more than a minute is
a defect of the skill, not of the tool.

The mode is chosen by the `kind` field of the primary artifact's frontmatter, never by the caller:
both kinds run the five steps below as written, and the specification is read in one read-only pass —
every artifact and every contract in one read, judged together — so no round starts one pass per
artifact, and no separate pass judges the links between them. A light specification is read in one
pass — `brief.md` and `tasks.md`, the diff against the `branch` the specification records (the working
tree when it records none) and the previous rounds — and both
artifacts are read in that single pass, never one pass per artifact. The pass opens with the mechanical
line `check: <n> tasks, <c> critical`, read from the report rather than counted by hand, and asks the
four questions the mode exists for, each phrased as the defect it looks for: an acceptance criterion
whose check cannot fail; a behaviour stated as an implementation rather than an observable effect; a
verification block that proves something other than what its acceptance claims; a diff that leaves the
boundary the brief states. Blockers are ranked first and cited as `<file>:<line> — <what is wrong> —
<what to do instead>`, an uncited blocker is dropped, and the answer ends with the one verdict line.

In a light round the verdict is `APPROVED` or `CHANGES REQUESTED`, and `BLOCKED` stays for a brief that
cannot be read at all. A delta round is refused with `LIGHT_REVIEW_STAGED`; the refusal never replaces
the verdict line and never closes a round, and the whole pass runs instead, because one pass is enough.

The round carries its mode after the verdict line, as `mode light` or `mode heavy`, in a text round and
in a closing round alike, and the field is optional on a round — every round written before it carries
none — and always written by this skill. The mode is what the `kind` field declares, and a frontmatter
that declares no `kind`, or one that is neither value, is read as `heavy` (`KIND_ABSENT` or
`KIND_UNKNOWN`), so the round is written as `mode heavy`. A heavy specification is read in the same
single pass as a light one — every artifact and every contract in one read, with no per-artifact
fan-out and no separate merge pass — and `kind` selects the mode, never the verdict.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| spec name | string | Directory under `specs/` |
| spec directory | path | `specs/<name>/`, read-only |
| `check` output | JSON lines | The mechanical layer's report, read first |
| previous rounds | `review.md` | Context for what was already raised and answered |
| rejected register | `amendments/rejected/*.md` | One record per refused change, read before the pass judges |

A previous round is context, not a proof: a finding it raised may be fixed, and a finding it missed
stays open until this run cites it.

## Step 1 — The mechanical check, first

Before you read anything else, run it — but only when the specification changed since the last check:

```
speclevel check --json <spec>
```

A re-check of a specification no file changed since the last one is `RUN_REDUNDANT_CHECK`: the finding
says the report you already have still describes this text, so the second run is waste rather than
evidence, and an unchanged specification reads the report the last run printed.

Read the report's own counters and print one line:

```
check: <n> tasks, <c> critical
```

`<n>` is the number of tasks the checker counted and `<c>` is the number of critical findings. The
critical count decides nothing here — it only frames the review. Never recount tasks by hand and
never trust a number the specification states about itself.

## Step 2 — One read-only pass over the whole specification

Read the specification once: every artifact — `intent.md`, `architecture.md`, `tasks.md`, `grill.md` —
and every file in `contracts/`, in one read, with the previous rounds as context. One pass judges each
file and the links between the files together, because a fact one artifact states is judged against
the others in the same breath: a requirement no task cites, a contract no architecture section names,
a grill answer the intent contradicts. There is no pass per artifact and no separate merge pass; a
light specification adds its brief, its plan and the diff to this same pass.

Print one line when the pass starts and one when it ends:

```
pass start 20:31:07
pass ok 3 findings 41s
```

A pass that cannot read an artifact prints `pass fail <reason>`, and the run ends with `BLOCKED`: a
specification that cannot be read cannot be judged.

## Step 3 — The rejected register, before the verdict

Before the pass judges, it reads the specification's rejected register: every record under
`amendments/rejected/`, each one with the reason it was refused. A blocker that repeats a refused
change, with no new evidence, names the record it repeats — the file it lives in — so the repeat is
not argued again. The register lifts no finding by itself: new evidence is the only thing that lifts
the ban, and it is written in the specification with its own citation, beside the change it supports.

## Step 4 — Write the round

Append a new round to `specs/<name>/review.md`. Never rewrite an earlier round: a round is an
immutable record of what this run found.

The heading is one line, and the verdict line follows it:

```markdown
## Round <n> — <date> — <agent> on <model>

**Verdict: <V>** · mode light · <b> blockers · <nb> non-blockers · <min> min
```

`<n>` is the previous round number plus one; round numbers increase strictly. `<date>` is today as
`YYYY-MM-DD` and may carry the time as `~HH:MM`, as the earlier rounds do. `<agent>` is this
skill's own name and `<model>` is the model it ran on, for example:

```markdown
## Round 3 — 2026-12-07 ~09:12 — `speclevel-review` on `<model id>`
```

`<V>` is exactly one of `APPROVED`, `CHANGES REQUESTED` or `BLOCKED`. `<b>` and `<nb>` are counts
and `<min>` is the wall-clock length of the run.

A round that repeats the previous agent and model may say so in its tail instead of naming them
again — `## Round <n> — <date> — same agent and model`, as round 2 of this specification does. The
heading still carries the number and the date, which is what the checker reads.

Everything under the verdict line, in this order:

1. blockers, citing `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker without a
   line number is dropped with `UNCITED_BLOCKER_DROPPED` instead of reported;
2. non-blockers, in the same shape;
3. an optional note about missing context — a file that could not be read, an input the review
   needed and did not have.

Everything after the verdict line is free prose, but the heading and the verdict line are not: the
checker reads them and refuses a round without a date, an agent or a verdict from the closed list.

The round records the register it read — the records under `amendments/rejected/` the specification
was judged against, or `none` when it has no register — so the next round knows which refusals were
in view.

A whole round, as it lands in the file:

```markdown
## Round 3 — 2026-12-07 ~09:12 — `speclevel-review` on `<model id>`

**Verdict: CHANGES REQUESTED** · mode light · 2 blockers · 3 non-blockers · 4.1 min

1. `intent.md:92` — requirement 1.4 contradicts the CLI error table — pick one rule.
2. `tasks.md:41` — task 7 names a file no wave creates — create it in wave 1.

Non-blockers: `grill.md:18` repeats an answer already given at line 9.

Missing context: `contracts/review.md` cites a table that does not exist in the file.
```

### A stage round

A stage round is optional: `speclevel check --stage <stage> <name>` records the stage at `agent`
itself when it reports no critical, the mechanical gate, and needs no `stage:<name>`
round. A project that writes one anyway still has it accepted. A round reviewing one stage of the
walk carries `- kind: stage:<name>` under its heading (for example `- kind: stage:requirements`)
and a verdict line with `0 blockers` when it approves. Every blocker is cited with `file:line`, and
the human approves with `--human --note "<why>"` before the next stage opens. The light lane has one
stage, `requirements`, and the human records it in one `stage <slug> requirements --human --note
"<why>"` call with no `--agent` call first.

### The closing round

The closing kind is reached through `review <name> --close`, and that command has already opened
the round before it printed this line: it appended the heading with its date, `- kind: close` and
the `- reviewer` identifier the claim family uses. The verdict is yours, so for this kind append
the verdict line and its findings under that heading — one round, never a second one, and no
frontmatter field of the specification: the state a closing round enables is written by `close`,
not by a review. A round without a verdict is a closing review nobody judged, and `close` refuses
it.

A closing round is optional: `close <name>` closes from the last APPROVED text round plus the
mechanical facts and writes the closing round itself. When no second reviewer exists,
`close <name> --self-review --reason "<why>"` closes and records the reason in the closing round and
writes the stamp, and `check --strict` fails on that record.

```markdown
## Round 3 — 2026-12-09 — speclevel-review

- kind: close
- reviewer: agent-3

**Verdict: APPROVED** · mode light · 0 blockers · 4.0 min
```

## Step 5 — Record the round and return one line

Before the line, run the one verb that writes the verdict where the merge gate reads it:

```
speclevel review <name> --scope --agreed-by <identity>
```

The round is already in the ledger, so the same `review` verb you opened the gate with now copies it,
whatever its verdict: the frontmatter takes the round's verdict, its blockers, its reviewer and its
date, and an `APPROVED` round with zero blockers also moves a `grilled` specification to `approved`.
A `CHANGES REQUESTED` or `BLOCKED` round is recorded the same way and leaves the status exactly as the
review found it, so no round is ever left only in the ledger. `speclevel record <name> --scope <paths>`
remains the explicit verb for a round written by hand or by another agent; the normal flow needs
`review` alone.

With no paths, `--scope` takes the specification's own scope: each artifact of the specification,
every file under `contracts/`, every path an amendment fragment supersedes and the outputs of the
tasks the round read — the checker computes it, so no path is retyped. An explicit path list still
wins when given.
The verb copies the verdict, the date and the blocker count out
of the last round; it takes none of them from a flag and refuses a round it cannot copy. Recording
stores the content-bound `spec_digest` in the primary frontmatter; a mechanical round
(`- mechanical: true`) is refused (`E_RECORD_MECHANICAL_ROUND`), and proof files and `cmd:` scripts
must already exist at approval. Editing an approved specification requires
`speclevel stage <name> <stage> --reopen --note "<why>"` first: the status returns to `grilled` and
the approval fields (verdict, reviewed, reviewer, blockers, scope, agreed_by, agreed_at,
spec_digest) are cleared before re-authoring and re-approving. It checks
the scope before it writes: one that leaves out a required path is `E_RECORD_SCOPE_NARROW`, naming
every missing path. A refused round is a round to fix, never a record to force.

`--agreed-by` is the one value the round cannot supply, and it is the identity `status <name>
approved --agreed-by` takes. On an `APPROVED` round with zero blockers a `grilled` specification moves
to `approved` with that attestor and the round's date, so the state it writes is the one the lifecycle
accepts; a missing value on that path is refused rather than guessed. `status <name> approved
--agreed-by <who>` remains the manual path for a review that lives outside this ledger; `review` is the
path a normal flow uses.

Return exactly one line and nothing else. The calling agent needs no file hunt:

```
<VERDICT> · <n> blockers · specs/<name>/review.md
```

## Proof quality

For every behaviour acceptance criterion, open the check or test file and the command named in its
proof. Verify the proof can fail; each of these is a blocker:

- a proof that only greps or regexes source text, or re-reads data, for a runtime behaviour
  criterion (a false-green);
- a check or test produced by the same task that implements the behaviour, unless it is an
  executable test or runtime probe that can fail before the implementation;
- a `(check: cmd: ...)` proof whose script does not exist yet at approval, runs 0 tests, or only
  runs `speclevel check`, for a behaviour criterion;
- a behaviour criterion with `_Tests: no` that relies only on `(observable: ...)` or "a live walk
  confirms", with no concrete executable runtime or headless check and no explicit human-approved
  waiver recorded in the specification.

Every non-optional task needs `_Verify:`, and its command must exercise the behaviour (not
`node --test` with zero tests and not only static data reads). `owner semantic review still pending`
can never be an approval note: a round carrying it is `CHANGES REQUESTED`.

## An amendment is reviewed as a delta

An amendment is judged on its own, never through the specification it changes. The pass reads three
things and nothing else: the amendment file, the fragments it names in `## Fragments`, and its
`evidence`. The whole-specification review is never re-run for an amendment — a re-run would re-judge
text nobody changed and would hide the one thing worth judging, whether the change is sound against
the text it names.

The budget is two rounds per revision of the specification, not per session. Round three for the same
revision is refused rather than paid for, and the residual findings become debt recorded in the
amendment, the way a specification's second round closes. A round appends its verdict to the
amendment file under `## Review`, so the history stays with the artifact.

Appending to the amendment is the one write a delta makes outside `review.md`, and it is an append,
never a rewrite: the amendment's `## Fragments` and its earlier rounds stay byte for byte. The delta
prints its own start and outcome lines like every other pass, and its answer ends with the same
single verdict line.

## The frontmatter of intent.md

The merge gate never reads this ledger; it reads the frontmatter of `intent.md`. `speclevel record`
writes it, and the normal flow writes the same fields by `speclevel review --scope`: the verb copies
`verdict`, `reviewed`, `reviewer` and `blockers` out of the last round and records the
`scope` it was given, so no field is typed by hand and no verdict is asserted over a round that says
otherwise. On `APPROVED` with zero blockers the verb moves a `grilled` specification's `status` to
`approved`, records the `--agreed-by` attestor and the round's date as `agreed_at`, and leaves the state
of one already past `approved` exactly where the work left it; it refuses an approval with no attestor
and a specification still in `draft`, so a recorded approval is one
`check` finds no critical in and `start` accepts.
On `CHANGES REQUESTED` and `BLOCKED` it leaves the status exactly as the review found it, and
`blockers` stays above zero. The fields sit beside the lifecycle ones, as in this specification:

```yaml
status: grilled
updated: 2026-12-07
verdict: CHANGES REQUESTED
reviewed: 2026-12-07
reviewer: speclevel-review
blockers: 2
```

A specification that contradicts a principle cannot reach `approved`.

## The four read-only clauses

1. The skill edits no specification file; it may only append to `review.md`. The fields the merge gate
   reads — `verdict`, `reviewed`, `blockers` and `scope` — are written by `speclevel review` (the
   normal flow) or `speclevel record` (a hand round), never by the skill and never by hand.
2. Every blocker is cited as `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker
   without a line number is dropped.
3. Blockers come first, then non-blockers, then an optional note about missing context.
4. The answer ends with exactly one verdict line.

## Verdicts and refusals

| Verdict | Condition |
| --- | --- |
| `APPROVED` | No blocker was found |
| `CHANGES REQUESTED` | At least one blocker was cited as `file:line` |
| `BLOCKED` | The specification cannot be judged: an artifact is missing or unreadable |
| `EDIT_REFUSED` | The skill was asked to change a specification file and refuses; this is not a verdict |
| `UNCITED_BLOCKER_DROPPED` | A blocker was stated without a line number and is dropped instead of reported |
| `TASK_UNCLEAR` | A task names only files or says "make it work"; the skill reports it and stops |

## Rationalization table

Each row names an excuse made just before a guess, and the action that replaces it.

| Excuse | The action |
| --- | --- |
| "The requirement is clear enough in context" | Quote the criterion; if it cannot be quoted, report a blocker |
| "The contract will be obvious from the code" | Name the file and line that states it, or report a blocker |
| "The gap is small, the worker will fill it" | The worker is not the author; report a blocker |
| "The test does not exist yet, so I cannot be wrong" | A criterion names its check; a missing check is a blocker |
| "Two readings are both defensible" | That is the blocker: state both readings and ask for one |

## An unclear task is not a task

A task that only names files, or says "make it work", is unfinished: report it as `TASK_UNCLEAR`,
stop the run, and fix the specification before any work starts. The same rule binds the execution
skill.

## The review rubric

A task that changes a closed set updates every place that enumerates it in the same diff, and a task
that names a count names the values. A diff that breaks either clause is refused by the project's own
binding suite, which compares the contract's enumeration with the array the code holds and rejects the
two when they disagree, and by `check`, which reports `SET_UNVALUED` when a count is named without its
values.

Every rule of the project's `principles.md` whose `Check:` line is `review` is a question the pass
must answer, and the answer is recorded in the round whether it passes or fails. The shipped
template gives every one of its six rules a `review` question, so the table names all six, keeping
each number only as a pointer so a renumbered register never sends a blocker at the wrong rule.

| Rule | The question | A failing answer |
| --- | --- | --- |
| 1 — Dependencies | Does the change add a dependency this project has not agreed to keep? | becomes a blocker citing `violates principle 1` |
| 2 — Permissions and roles | Does the change let a caller do what its role does not allow? | becomes a blocker citing `violates principle 2` |
| 3 — Error conditions | Does every error state the condition that raises it, and its exit? | becomes a blocker citing `violates principle 3` |
| 4 — State transitions | Does the change reach a state without naming the event that moves it there? | becomes a blocker citing `violates principle 4` |
| 5 — Budgets | Does the change stay inside the project's measured performance, contrast and translation budgets? | becomes a blocker citing `violates principle 5` |
| 6 — Rollout and rollback | Can this change be rolled back without losing data or time? | becomes a blocker citing `violates principle 6` |

A finding that touches a repository rule cites it as `violates principle <n>`, so the blocker is
anchored to a rule instead of a taste.

The pass answers two further rubric questions about a seam section and records both answers in the
round whether they pass or fail, the way it records every principle answer. Neither question is a
principle: the principle register is closed and this skill adds no rule to it, so an answer here
never cites `violates principle <n>`.

- **The misses line.** Does each `Misses` line of each seam block name a blind spot the seam can
  actually produce? A line that says "integration issues", or one that only repeats the `Catches`
  line, states no blind spot; a formality is a blocker citing the block's heading line.
- **The `none` claim.** Does a section whose body is the single `none — <reason>` line really stand
  beside no owning tests? When any task of the same specification declares `_Tests: yes` or
  `_Tests: mvp`, the `none` line contradicts it, and that is a blocker citing the `none` line.

A failing answer is a blocker ranked with the others and cited as
`<file>:<line> — <what is wrong> — <what to do instead>`, like every other blocker, and the round
still ends with exactly one verdict line.

## The six-class checklist

Every round answers these six questions in the round block, one line each as `N. yes — <one line>` or
`N. no — <what is wrong>`; a `no` is a finding, cited and ranked like every other blocker.

1. Do all acceptance criteria agree with one another, with no criterion that contradicts another?
2. Is every value, order and boundary fixed, not left to the implementer?
3. Is every user-visible string fixed exactly?
4. Does every decision live in the specification, not only in `grill.md`?
5. Does the contract add no method, a return value or a parameter the task does not need — asked in
   the defect's words: "does the contract add a method, a return value or a parameter the task does
   not need?"
6. Does every contract symbol appear in call syntax (`name(`) in a file some closed task touched?
   This is a call-syntax scan only, and the contract's own declaration lines do not count. Known
   false negatives: a name mentioned only in a test string masks an unused symbol, a name that
   collides with a DOM or array word (`add`, `filter`, `count`) is masked by any other file that
   calls that word, and a dead method inside its own declaring file is not caught.

Tied to the verbatim `source:` line of the primary artifact, a further checklist question asks:
does any `## Non-Goals` section or grill answer exclude an observable that the source sentence asks
for? Quote the source clause and the non-goal together and report it as a spec gap.

The same one pass also checks the structured tables on the heavy lane:

- **Source clauses.** Every sentence of `source:` has a row whose answer is real - a criterion, a
  quoted exclusion mirrored in `## Out of Scope`, or a grill question - and the verbatim source clause
  agrees with the criterion. A non-goal that excludes an observable the source names is a blocker on
  the spec.
- **Edge matrices.** Every cell of every edge matrix names a test that asserts that cell's behaviour,
  not a weaker one.
- **Derived state.** Derived state is derived from its source, declared once, with no per-value
  special case.
- **Error codes and public symbols.** Every error code in a contract is named by a criterion, and no
  public symbol exists beyond the task.

### API and UI questions

Three questions the pass answers in the round, each a blocker when its answer fails:

- **Additive API.** Does the diff change the semantics, order or return shape of an existing export?
  If yes, quote the source sentence that asks for it; otherwise it is a blocker.
- **Closed label set.** A closed label set (`Low`, `Normal`, `High`) is declared once as one exported
  constant or array and imported by the component, not repeated in the template or component; a
  repeated literal is a blocker.
- **Repeated row controls.** A repeated row control needs a unique accessible name (`Priority for
  <text>`), not the same `aria-label` on every row; a duplicated `aria-label` is a blocker.

### Test hygiene and proportionality

The pass answers these test questions in the round as findings, citing `file:line`:
flag duplicate render/TestBed/DOM harness or helper setup when an existing equivalent exists;
flag tests that miss exercising the UI at the layer where the bug or feature manifests, and
UI-flow bug tests that never tick or remove the duplicate through the rendered DOM while asserting
only store calls; flag raw exact-text assertions where markup may pad whitespace instead of
normalized/trimmed text or DOM structure consistent with the stated text-format invariant. The diff
should reuse existing helpers, append focused tests at the end of an existing test file (a new file
only when clearly needed), never edit baseline test lines, and keep the test diff compact and
roughly proportional to the behaviour change (cut setup duplication, keep assertions; no arbitrary
hard line cap that cuts coverage). Bugfix tests cover the repro failing pre-fix, duplicate or
independent items (removing one duplicate leaves the other), blank or rejected input leaving state
unchanged, id preserved, and repeated toggles or counters.

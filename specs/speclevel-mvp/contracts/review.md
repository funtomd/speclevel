# Contract: review skill

## Interface

The semantic layer is an agent session driven by a skill, never a command. The CLI stays
deterministic; the skill is the only thing that may call a model, and it is a file a user can read
before running it and a reviewer can diff when the rules change.

The skill takes one argument — the spec name — and runs five steps in order.

1. **Mechanical first.** Run `speclevel check --json <spec>` and print `check: <n> tasks, <c> critical`
   before anything else. The number of tasks comes from the checker's own counters; the count of
   critical findings decides nothing here, it only frames the review.
2. **Fan out.** Start one read-only pass per artifact — `intent.md`, `architecture.md`, `tasks.md`,
   `grill.md` and each file in `contracts/` — concurrently. A pass sees its own file plus only the
   contract files that file references. It prints one line when it starts and one when it ends:
   `pass contracts/cli.md start 20:31:07`, `pass contracts/cli.md ok 3 findings 41s`.
3. **Merge.** After every pass returns, run one pass over the links between artifacts — a requirement
   no task cites, a contract no architecture section names, a grill answer the intent contradicts.
   Only this pass judges the links; a per-artifact pass that finds nothing has not proved the
   specification consistent.
4. **Write the round.** Append a round to `review.md`; never rewrite an earlier round.
5. **Report.** Return exactly one line and nothing else.

The four read-only clauses are unchanged and bind every pass:

- the skill edits no specification file; it may only append to `review.md` and update the frontmatter
  fields `verdict`, `reviewed` and `blockers`;
- every blocker is cited as `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker
  without a line number is dropped;
- blockers come first, then non-blockers, then an optional note about missing context;
- the answer ends with exactly one verdict line.

**Nothing runs silently.** Every step prints a line with its start time before it blocks, and a line
with its outcome and elapsed time when it returns. A run that produces no line for more than a minute
is a defect of the skill, not of the tool.

**A rationalization table is part of the skill**, not advice beside it. Each row names an excuse an
agent makes just before it guesses, and the action that replaces the excuse:

| Excuse | The action |
| --- | --- |
| "The requirement is clear enough in context" | Quote the criterion; if it cannot be quoted, report a blocker |
| "The contract will be obvious from the code" | Name the file and line that states it, or report a blocker |
| "The gap is small, the executor will fill it" | The executor is not the author; report a blocker |
| "The test does not exist yet, so I cannot be wrong" | A criterion names its check; a missing check is a blocker |
| "Two readings are both defensible" | That is the blocker: state both readings and ask for one |

**An unclear task is not a task.** A task that only names files, or says "make it work", is
unfinished: the skill reports it and stops, and the specification is fixed before work starts. The
same rule binds the execution skill.

### An amendment review is a delta

An amendment is reviewed on its own. The pass reads three things and nothing else: the amendment, the
fragments it names in `## Fragments`, and its `evidence`. The whole-spec review is never re-run for an
amendment — a re-run would re-judge text nobody changed and would hide the one thing worth judging.

The budget is two rounds per revision of the specification, not per session. Round three for the same
revision is refused rather than paid for, and the residual findings become debt recorded in the
amendment, the same way a specification's second round closes. A round appends its verdict to the
amendment file under `## Review`, so the history stays with the artifact.

## Review rubric

Every `review` principle is a question the merge pass must answer, and the answer is recorded in the
round whether it passes or fails. A failing answer becomes a blocker that names the principle, so the
finding is anchored to a repository rule instead of a taste. Principles 1, 2, 3, 6, 7 and 9 are
mechanical: the validator runs them and the review does not repeat the work.

| Principle | The question | A blocker cites |
| --- | --- | --- |
| 4 | Does any acceptance criterion name an implementation detail instead of an observable effect? | violates principle 4 |
| 5 | Does every step that can take more than a second announce itself before it blocks? | violates principle 5 |
| 8 | Does the grilled log record every decision that fixed a scope boundary, an interface, a data shape or a non-goal - or does it only list questions that changed nothing? | violates principle 8 |

A log that answers three trivia questions passes principle 3 and fails principle 8: the mechanical
check proves the log exists and is answered, the review proves it carries the decisions that fixed the
specification. Both must hold before the status can become `approved`.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| spec name | string | Directory under `specs/` |
| spec directory | path | `specs/<name>/`, read-only |
| `check` output | JSON lines | The mechanical layer's report, read first |
| previous rounds | `review.md` | Context for what was already raised and answered |

## Outputs

A round appended to `specs/<name>/review.md`:

```markdown
## Round 2 — 2026-12-06

- agent: spec-review
- model: <model id>
- date: 2026-12-06
- verdict: CHANGES REQUESTED

### Blockers

1. `intent.md:92` — requirement 1.4 contradicts the CLI error table — pick one rule.
```

The frontmatter of `intent.md` receives `verdict`, `reviewed` and `blockers` — the machine-readable
half of the same verdict, so a CI gate never has to parse prose. On `APPROVED` the status moves to
`approved`; on `CHANGES REQUESTED` the status it found is restored; in both cases `reviewed` is today
and `blockers` is the count.

The return value is exactly one line:

```
CHANGES REQUESTED · 14 blockers · specs/speclevel-mvp/review.md
```

## Errors

| Code | Kind | Condition |
| --- | --- | --- |
| `APPROVED` | verdict | No blocker was found |
| `CHANGES REQUESTED` | verdict | At least one blocker was cited as `file:line` |
| `BLOCKED` | verdict | The specification cannot be judged: an artifact is missing or unreadable |
| `EDIT_REFUSED` | refusal | The skill was asked to change a specification file and refuses; the refusal never replaces the verdict line |
| `UNCITED_BLOCKER_DROPPED` | refusal | A blocker was stated without a line number and is dropped instead of reported |
| `TASK_UNCLEAR` | refusal | A task names only files or says "make it work"; the skill reports it and stops |

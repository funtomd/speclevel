---
name: speclevel-light
description: Compact light-lane checklist behind `task` and `fix` - one brief, its task plan and one `check --all`, with the stage walk kept as CLI bookkeeping and the Fact Register opt-in only for high-risk briefs.
invocation: internal
---

# The light brief

The light-lane authoring skill, opened by `task <slug>` or `fix <slug>`. It is an internal reference,
reached only through a verb, never an entry: it resolves no request of its own. The detailed artifact
grammar lives in `speclevel-format`; load that reference only when a `check` finding names a rule or
a grammar detail is unknown.

Target: the whole loop fits in at most ten model turns from `task` or `fix` to `close`.

## The loop, in order

```text
speclevel new <slug> --kind light --source-file <req>
# write one block file: @@brief, @@tasks, optional @@grill
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all    # one pass; only a critical reopens an edit round
speclevel review <slug>               # one read-only round, APPROVED by the reviewing agent
speclevel stage <slug> requirements --human --note "<why>"
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next         # then work, then:
speclevel done <slug> <task>
speclevel close <slug>                # no trailing check: close runs it
```

`speclevel task <slug>` (a light change) or `speclevel fix <slug>` (a defect) opens this skill only
and creates no directory: create the pair first with
`speclevel new <slug> --kind light --source-file <req>` (or `--source "<text>"`). For a bug, change
the brief frontmatter `type: change` to `type: bug` before `check` and add the `## Diagnosis` block
naming the failing command, its exit code and the observed line. `author` writes all blocks once;
`check` runs once, and you fix only the critical findings it reports in the block that owns each
one, re-running only while a critical remains. `review` is one round. The human signs
`requirements` in a single `stage ... --human` call; the stage walk is CLI bookkeeping, not a model
turn per stage. Run `claim --next` per task, do the work, then `done`; `close` runs the check itself.

## Brief format

Frontmatter: `kind: light`, `type: change` or `bug`, `source:` with the request verbatim, and the
tool-owned lifecycle fields. Body, in order: `State: open` (or `claimed` / `done`) then the question
record (`Questions: none — <reason>.` or the `grill.md` link); `## Behaviour`; `## Acceptance` with
numbered criteria, each proving itself `(check: <file> > <test fragment>)`,
`(check: cmd: <command>)` or `(observable: <text>)` (missing proof is `BRIEF_AC_UNTESTABLE`);
`## Boundaries` with the table `| input | normalize | refusals (in order) | after |` and `E_` codes
from the owning contract's `## Errors` table (`BOUNDARY_UNSTATED`); `## Out of Scope`;
`## Verification` with the fenced proof commands; and for a bug `## Diagnosis`.

A criterion states what a caller observes, never a file or a code sample. In prose write `enabled or
disabled`, never `enabled/disabled`: a slash token reads as a path and fires `PROSE_PATH`. Every
clause of `source:` is answered by a criterion, named in `## Out of Scope`, or settled by a grill
question.

## Task grammar

`tasks.md` holds numbered blocks (`- [ ] N. <imperative title>`), then `## Task Dependency Graph`
with one JSON object `{"waves":[...]}` and optional `dependsOn` and `after` edges, then
`## Constitution Check` answering the light rules 1, 3 and 4 as bare lines (`- 1. pass`, `- 3. pass`,
`- 4. pass`; a rule that truly does not apply is `waived: <reason>`). Each block carries `Files:`,
`Outputs:`, `Inputs:` (or `none`), optional `Modifies:`, `_Type:` (`backend`, `ui` or `docs`),
`_Requirements:` bare `## Acceptance` item numbers from the brief (`1, 2, 3`), never `1.1` (for
example `- _Requirements: 1, 2_`; list every item the block implements, or
`COVERAGE_UNCOVERED_REQUIREMENT`), and `_Tests:` (`yes`, `no` or `mvp`). A block states one
observable result, names at most five paths, and never splits one file across two blocks' `Outputs:`.
Supported normalize and after values are listed in `speclevel-format`.

## Facts, no invention and closure

Look facts up before writing: use a codebase indexing tool when one is available, otherwise direct
`file:line` reads, tests or CLI help, and cite the source. Every claim is a checked fact with a
citation and nothing is invented — ask the owner or write an inline `unknown` note in the brief,
never guess. The `## Fact Register` section is opt-in and off by default for light briefs: add one
only for a high-risk or contract-heavy change (public API/DTO/events, database schema or migrations,
money, auth, concurrency, deletion), anchoring each fact by file and symbol or token (for example
`src/cli.js#parseArgs`), never by line number. A light brief carries no heavy artifact or new
required section.

Before `review`, re-read the brief against the change once: closed-set references and citations say
what they claim, no promise contradicts a side effect, and stale references are fixed in the owning
block before the one `check --all`. `review` stays an independent read-only protective gate.

## What it never does

- It never adds a heavy artifact or a stage walk to a light brief.
- It never runs a subset check as a step of the loop; a subset only isolates one finding.
- It never runs a second `check` after `close`.
- It never edits an artifact outside the light lane.

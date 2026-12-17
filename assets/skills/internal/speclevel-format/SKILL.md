---
name: speclevel-format
description: The internal reference for the speclevel artifact set - the six artifact kinds, the task markers, the wave graph, the verification section and the command forms - reached only through a verb and never an entry.
invocation: internal
---

# The speclevel format

The authoring skills carry the compact checklist; load this format reference only when a `check`
finding names one of its rules or an authoring question needs a grammar detail the checklist leaves
out. It is an internal reference, reached only through a verb - `spec`, `task`, `fix`, `new` or
`check` - and it is never an entry: a person never loads it by name, it resolves no request, and it
asks no question. The text is the same for every lane.

`speclevel` is one binary with no runtime dependencies: it validates a specification against its own
contracts and drives task execution from the command line. It never calls a model; the semantic review
is a separate session driven by the reviewing instruction.

## The artifact set

A specification is a directory `specs/<name>/` holding six artifact kinds:

| File | Holds |
| --- | --- |
| `intent.md` | Frontmatter with the lifecycle state, what the product is and why, the wish, `## Scope`, `## Non-Goals`, then numbered `### Requirement <N>:` blocks, each with `#### Acceptance Criteria` and a `(check: <file> > <test name fragment>)` on every criterion |
| `architecture.md` | Components, data model, error model, CLI surface, data impact and testing strategy |
| `contracts/<domain>.md` | One public interface per file, with `## Interface`, `## Inputs`, `## Outputs` and an error table under `## Errors` |
| `tasks.md` | Numbered tasks with file lists and metadata, plus the wave graph |
| `grill.md` | Every question asked before the specification, the owner's answer and what it changed |
| `review.md` | One section per review round: number, date, agent, model, blockers as `file:line`, verdict |

Specification artifacts live in `specs/` and nowhere else. The package keeps the template set and
`speclevel new` reads it from there; a project copy in `specs/_template/`, written only by
`speclevel init --templates`, is read first and never validated. `evidence/<task>.json` records what a
task actually did - owner, claim commit, done time and touched files - and is written only by `claim`,
`done` and `release`.

## Artifact grammar

`new` scaffolds each artifact with exact headings, tables and TODO markers, and writes a
`specs/<name>/blocks.txt` holding every `@@` block in lane order; the author edits TODO markers there
and runs one `author --file`. The authoring skills carry the block grammar and worked examples; this
grammar lives here once and is loaded only when a `check` finding names a rule.

- **Frontmatter.** `kind` is `heavy` (the suite led by `intent.md`) or `light` (the brief in `brief.md`, which carries no intent). `status` moves forward only: `draft`, `grilled`, `approved`, `in-progress`, `shipped`, `archived`; `verdict`, `reviewed` and `blockers` are written by a review round and `updated` changes on every transition.
- **Evidence mode.** `evidence: optional` (also the absent default) still requires a proof on every criterion but lets a named test be written by a later task. `evidence: required` makes a missing test, every task's `_Tests:` line and the `## Testing` and `## Seams` sections hard requirements.
- **Source.** `source:` carries the request verbatim. Every clause of it is answered in `## Source Clauses` by a criterion id (`1.1`), an `out of scope: "<quote>"` whose words appear in the clause and in `## Out of Scope`, or `grill: Q<n>`.
- **Criteria.** One fact, one artifact: a criterion and its proof `(check: <file> > <test name fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)` live only in `intent.md` (or the brief's `## Acceptance`); architecture refers to requirement numbers and never restates a criterion. Write a concrete check as `(check: path/to/file.test.ts > test name)`, never wrapping the whole check value in backticks; the parser trims whitespace and strips matching surrounding backticks or quotes around the whole value and around the file token. A user-visible string that depends on a value is named once, as the value's name.
- **Edge matrix.** Every requirement whose criteria mutate state carries `| operation | empty | exhausted | position | repeat | interleave | failure |`, one row per operation. A cell is `n/a`, `-`, an em dash, or a 2-4 word behaviour with a short proof reference `(check: <criterion id>)` or `(observable: <text>)`; every non-N/A cell carries `(observable: ...)` or `(check: ...)`; `n/a` allowed; the full path and test citation lives once, on the criterion.
- **Acceptance matrix.** One `## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) appears ONCE in a contract or brief behaviour, referenced from the task, never duplicated. Each row names one concrete observable assertion/test; keep applicable categories: validation precedence, invalid inputs (empty, blank, whitespace, case, padding, wrong type), failed operation (state unchanged), ordering (stable across add, toggle, becomes empty / returns to zero / after the last item, all-done, remaining), and UI flow only when UI is touched (never a UI row in a non-UI spec). Deletion triggers (`delete`/`remove`/`purge`/`truncate`/`destroy`/`unlink`/`wipe` + object) fire `KIND_UNDERSTATED` in the light lane even for UI transitions: describe a UI transition as becomes empty / returns to zero / after the last item; deleting persisted data belongs to the heavy lane.
- **Boundaries.** Every requirement that consumes or refuses an input carries `| input | normalize | refusals (in order) | after |`. Rows are real behavioral rows (normalize, refusal, after-state), never filler none/none. `normalize` is `exact: <values>`, `trim`, `trim+lower`, `number` or `none`; `after` is exactly `unchanged`, `unchanged <target>`, `resets <target>`, `keeps <target>`, `navigates <target>` or `defaults to <value>` with NO colon after the keyword (e.g. `| blank submit | none | none | unchanged p.empty |`); refusals name codes from the owning contract's `## Errors` table in that table's order. A light brief carries the same table under `## Boundaries` (an older brief keeping it under `## Acceptance` is still accepted). Never write a source path or `file:line` in `## Behaviour` or `## Acceptance` prose (`PROSE_PATH` critical): cite source facts only in `## Verification`, `## Diagnosis`, `(check: ...)` declarations or task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines, and name files or elements in prose.
- **Contracts.** A contract carries the interface signature, an errors table (`| Code | Condition | Order | Exit | Criterion |`; exit `0` success, `1` a check found a problem, `2` input or environment wrong; every error row names the criterion id that covers it) and only what the caller may rely on; it repeats no criterion.
- **Architecture.** `## Components`, `## Data Model`, `## Error Model`, `## Verification` (command, what it proves, when), `## Seams` (one `none — <reason>` line when the work writes no tests), `## Data Impact` and `## Testing`; `## CLI Surface` is optional and deleted when the project has no command line.
- **Grill.** One block per question: `### Q<N>. <text>`, then `**Recommended.**`, `**Answer.**` and `**Change.**`, one short line each; a heavy log holds at least three answered questions.
- **Non-Goals.** The heading stays because the checker requires it; write one line `- none` when nothing is deliberately excluded instead of inventing a non-goal.
- **Constitution Check.** Each answered principle carries one-line evidence after `pass:` (or `waived: <reason>` / N/A with reason), never a bare number or bare `pass`; the scaffold demonstrates evidence lines.

## Task markers

A task line starts in column 0 and matches `- [ ] N. Imperative title`. The marker column holds only
`[ ]`, `[~]` and `[x]`; any other character between the brackets is a malformed checkbox. The marker
is the task state:

| Marker | State |
| --- | --- |
| `[ ]` | unchecked and available |
| `[~]` | claimed; the line ends with `<!-- owner: <id> -->` |
| `[x]` | done |

A manual task is written `- [ ] 7. [M] Title`: `[M]` starts the title, never the checkbox. Its
marker stays `[ ]`, and it marks an external account, a human signature or a production switch - no
agent may claim, complete or release it, and every task blocked by it waits.

`claim`, `done` and `release` are the only writers of the marker line. A task block also carries
`Files:`, `Outputs:`, `Inputs:`, `_Type:` (`backend`, `ui` or `docs`), `_Tests:` (`yes`, `no` or `mvp`)
and `_Requirements:` - a comma-separated list shaped `N.M`.

## The wave graph

`tasks.md` ends with a `## Task Dependency Graph` section holding one JSON object:

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3"], "dependsOn": [0] }
  ],
  "after": { "3": ["2"] }
}
```

A task belongs to exactly one wave, a wave starts only after the waves listed in its `dependsOn`
(and after every earlier wave when `dependsOn` is absent), and an `after` edge adds order inside a
wave. `speclevel plan <spec>` prints the waves, every task's `blockedBy` set and the next task that is
open and unblocked; take the task from the plan instead of choosing one yourself.

## Verification

`tasks.md` carries a `## Verification` section holding the fenced commands that prove the work. Run
them before closing a task and quote the failing lines when one fails. `speclevel context <spec>
<task>` prints the execution bundle for one task: the intent requirements it names, the architecture
sections that mention its files, the contracts it names by path, the task block and the verification
commands. It is assembled from the specification alone.

## Command forms

| Command | Purpose |
| --- | --- |
| `speclevel --version` | Print the package semver |
| `speclevel --help` | List the commands and the global flags |
| `speclevel init` | Write the workspace and the agent integration |
| `speclevel new <name>` | Create `specs/<name>/` from the templates |
| `speclevel check [<path>]` | Validate one specification or all of them |
| `speclevel status <name> <state>` | Report the state, or move a specification to a forward state |
| `speclevel start <name> --branch <branch>` | Move a specification to `in-progress` and print the wave it opens |
| `speclevel ship <name> --commit <sha>` | Record the commit of a specification that was closed |
| `speclevel context <spec> <task>` | Print the execution bundle for one task |
| `speclevel plan <spec>` | Print the waves, each task's blocked-by set, and the next task |
| `speclevel baseline <name>` | Scaffold a specification from the code that already exists |
| `speclevel claim <spec> <task>` | Claim a task and commit the marker line plus its evidence file |
| `speclevel done <spec> <task>` | Mark a claimed task done and commit the marker line plus its evidence file |
| `speclevel release <spec> <task>` | Return a claimed task to unchecked and commit the marker line plus its evidence file |

Every command accepts `--dir <path>` for the project root and `--json` for newline-delimited JSON:
stage events first, one payload object last. `check` exits 0 when no finding reaches `--fail-on`
(`critical` by default), 1 when one does, and 2 on an execution error.

A typical loop:

```
speclevel init
speclevel new store-admin
speclevel check specs/store-admin
speclevel plan store-admin
speclevel claim store-admin 3
speclevel context store-admin 3
speclevel done store-admin 3
```

A manual `[M]` task is never claimed: wait for the human step, or report the task as blocked.

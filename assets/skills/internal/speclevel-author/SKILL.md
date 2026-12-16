---
name: speclevel-author
description: Heavy-lane authoring cheat-sheet for `spec` - fill the scaffold TODOs once, one `author --file`, one `check --all`, one `finalize`, Fact Register opt-in.
invocation: internal
---

# Author a specification or a brief

Heavy skill (`spec`): an internal reference, reached only through a verb, never an entry, never
loads itself; light: `speclevel-light`. Optional `explore-spec` (.speclevel/explore/).

**Never read speclevel source or templates.** Edit only TODO markers in the scaffolded block file
once; never rename or add `@@` markers (`@@intent`, `@@architecture`, `@@contracts/<name>`, `@@tasks`,
`@@grill`; light: `@@brief`, `@@tasks`).

## One authoring pass

```text
speclevel new <slug> --source-file <req>
speclevel spec <slug>
# fill every TODO placeholder in specs/<slug>/blocks.txt once (one response)
speclevel author <slug> --file <path>   # <path> = specs/<slug>/blocks.txt
speclevel check specs/<slug> --all
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
```

`new` writes a fill-ready skeleton: exact headings, tables, graph JSON and TODO placeholders,
prefixed by source text, lane and verify command; `--source-file` records the request. Fill it once
in one response: no open-ended redesign, no repository tour, no second pass over the structure.
`author <slug> --file <path>` writes every artifact in one call (`--file -`
reads stdin). Run `check specs/<slug> --all` once (run one whole-specification check). Fix only the
critical findings it reports, each in the block that owns it, and re-run only while a critical
remains; a finding names `file:line CODE message`; a second `--all` with nothing changed is the only redundant one.
`speclevel-format` is loaded only when a `check` finding names a rule;
`--only=<artifact>` isolates one finding and is never a loop step.

`finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"` is the one approval call: after
a green check it appends one real APPROVED text round to `review.md` (heading, date, reviewer,
verdict, check line), writes the `stage-<name>` bookkeeping and records `verdict`, `reviewed`,
`blockers`, `reviewer`, `scope`, `status: approved`, `agreed_by` and `agreed_at`; it refuses a red
tree and any status already approved. After status approved, STOP; never run
author/check/finalize/stage again. The stage walk is CLI bookkeeping only: `check --stage <name>` /
`stage <slug> <name> --agent`, the human signs `stage <slug> requirements --human --note "<why>"`;
no model turn per stage. `review <slug>` opens the read-only text gate for an independent review
(a non-clean or disputed spec); the author never self-approves and adds no second review loop.
`review <slug> --close --owner <name>` opens the closing round before `close <slug>`.

Keep reasoning and output concise: one check pass, one finalize, no repeated loops; cite existing
code as `file:line` for every diagnosis and fact.

## Tests live in the implementation task

A small coherent feature (at most five files across two modules) is ONE task: its `Files:` and
`Outputs:` list both the app files and the test files, with `_Tests: yes` in that same task. Write a
separate test-only task only when the tests cover an independently delivered behaviour.

## Block and task grammar

Frontmatter is `new`'s; criteria carry a proof
`(check: <file> > <test name fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`. A
mutating requirement carries `| operation | empty | exhausted | position | repeat | interleave |
failure |`; an input-consuming one carries `| input | normalize | refusals (in order) | after |`. A
task is `- [ ] N. <imperative title>` with `Files:`, `Outputs:`, `Inputs:`, optional `Modifies:`,
`_Type:` (`backend`, `ui`, `docs`), `_Requirements:` (`1.1`), `_Tests:` (`yes`, `no`, `mvp`),
`_Verify: \`<command>\``. `tasks.md` ends with `## Task Dependency Graph` holding
`{"waves":[{"id":0,"tasks":["1"],"dependsOn":[]}],"after":{}}` and `## Constitution Check`.
`grill.md` has three `### Q<N>.` blocks with `**Recommended.**`, `**Answer.**`, `**Change.**`.

## Worked example (heavy lane)

````text
@@intent
# Intent: keep the query string

## Source Clauses

| clause | answer |
| --- | --- |
| Keep the query string across a redirect. | 1.1 |

## Scope

A page keeps its query string.

## Non-Goals

- Redirects between hosts.

### Requirement 1: A moved page keeps its query string

As a visitor, I want a redirect to keep it, so that lists stay filtered.

#### Acceptance Criteria

1. WHEN a request carries a query string THEN THE REDIRECT SHALL keep it (check: `test/link.test.js` > keeps query).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| n/a | n/a | n/a | n/a | n/a | n/a | n/a |

@@architecture
# Architecture: keep the query string

## Components

| Component | Path | Responsibility |
| --- | --- | --- |
| redirect | `src/link.js` | carries the query string |

## Data Model

None.

## Error Model

| Code | Condition | Exit |
| --- | --- | --- |
| none | no error condition | 0 |

## Verification

| Command | Proves | When |
| --- | --- | --- |
| `npm test` | keeps the query string | before merge |

## Contracts

`contracts/core.md` defines the redirect.

@@contracts/core
# Contract: core

## Interface

`redirectUrl(target, requestUrl)` keeps the query string.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `requestUrl` | string | yes | incoming request URL |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `url` | string | target URL with the query string |

## Errors

| Code | Condition | Order | Exit |
| --- | --- | --- | --- |
| none | always succeeds | 0 | 0 |

@@tasks
# Tasks: keep the query string

- [ ] 1. Carry the query string through the redirect
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - The redirect keeps the query string.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
  - _Verify: `node --test test/link.test.js`_

## Task Dependency Graph

```json
{ "waves": [ { "id": 0, "tasks": ["1"], "dependsOn": [] } ], "after": {} }
```

## Constitution Check

- 1. pass
- 2. pass
- 3. pass
- 4. pass
- 5. pass
- 6. pass

@@grill
# Grill: keep the query string

### Q1. Should a repeated parameter be kept once or twice?

**Recommended.** Keep it once.
**Answer.** Keep it once, the request value wins.
**Change.** Narrows Requirement 1 criterion 1.1.

### Q2. Which hosts are out of scope?

**Recommended.** Redirects between hosts stay out.
**Answer.** Redirects between hosts stay out of scope.
**Change.** Adds Requirement 1 criterion 1.1 boundary.

### Q3. Which module owns the helper?

**Recommended.** One redirect module owns it.
**Answer.** The redirect module owns it.
**Change.** Names the redirect component and contracts/core.md.
````

## Lean artifact budget

Keep heavy artifacts at or below 2200 words (target 1500-2200): never duplicate a requirement,
criterion, contract or architecture sentence across files; use the scaffold and compact examples,
and stop when `check --all` passes.

## Compact checklist

- No placeholder (`NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME`, `???`) survives a finished block.
- Paths belong only in task fields, verification and criterion proofs; prose writes `enabled or
  disabled`, never `enabled/disabled` (`PROSE_PATH`). Each file has one writing block; a block names
  one observable result and at most five paths.
- A task that changes a closed set updates every place that enumerates it in the same diff, and a
  task that names a count names the values. The project's own binding suite checks it and `check`
  reports `SET_UNVALUED` when a count omits them.

## Facts and the Fact Register

Look facts up before writing: a codebase indexing tool when one is available, otherwise direct
`file:line` reads, tests or CLI help, citing the source. Every claim is a checked fact with a
citation; nothing is invented — ask the owner or mark it `unknown` with a reason, never guess. A
grill decision lives in the criterion or contract it changes, never only in `grill.md`.

The `## Fact Register` is opt-in, off by default for ordinary feature specs; keep one in `intent.md`
only for a high-risk or contract-heavy spec (public API/DTO/events, database schema or migrations,
money, auth/permissions, concurrency, data deletion). Anchor each fact by file and symbol or token,
not by line number: header `| fact | source |`; source `path#<symbol>` (`src/cli.js#parseArgs`),
`cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`. A legacy `path:line` still resolves.

## What it never does

- Never reads speclevel source or templates. Never runs a subset as a loop step; a subset only
  isolates one finding.
- Never redesigns the scaffold, repeats check/edit/finalize loops, adds a test-only task for a small
  feature, writes a file the verb did not open, invents a fact/path/number/threshold or self-approves.
- Never leaves a block wider than the critical ceiling: at that width it is a wave, not a task.

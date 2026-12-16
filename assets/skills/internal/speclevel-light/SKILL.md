---
name: speclevel-light
description: Compact light-lane cheat-sheet behind `task` and `fix` - fill the scaffold TODOs once, one `author --file`, one `check --all`, one `finalize`, Fact Register opt-in.
invocation: internal
---

# The light brief

Light-lane skill opened by `speclevel task <slug>` or `speclevel fix <slug>`; an internal reference, reached only through a verb, never an entry. It opens this skill only and creates no directory; create the pair first with `new`. Target: at most ten model turns to `close`.

**Never read speclevel source or templates.** Edit only TODO markers in the scaffolded `specs/<slug>/blocks.txt`; keep the `@@brief`, `@@tasks`, optional `@@grill` markers.

## The loop, in order

```text
speclevel new <slug> --kind light --source-file <req>
# fill every TODO placeholder in specs/<slug>/blocks.txt once
speclevel author <slug> --file <path>   # <path> = specs/<slug>/blocks.txt
speclevel check specs/<slug> --all    # one pass; only a critical reopens an edit round
speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next
speclevel done <slug> <task>
speclevel close <slug>                # no trailing check: close runs it
```

`new` writes a fill-ready skeleton (headings, tables, graph JSON, TODO placeholders prefixed by the source text, lane and verify command); fill the scaffolded block file once in one response, no redesign, no repository tour. `author` writes all blocks once; `check` runs once, and you fix only the critical findings it reports in the block that owns each one, re-running only while a critical remains. `finalize` appends one real APPROVED text round and records the stage and approval fields in one call; it refuses a red tree. After status approved, STOP; never run author/check/finalize/stage again. The stage walk is CLI bookkeeping, not a model turn per stage; `close` runs the check. Load `speclevel-format` (load that reference only when a `check` finding names a rule). Keep reasoning concise: one check pass, one finalize, no repeated loops. A disputed spec uses `review <slug>` (independent read-only gate).

## Bug flow (one pass)

`speclevel new <slug> --kind bug --source-file <req>` scaffolds `brief.md` already typed `type: bug`; the `@@brief` block carries `## Diagnosis` (`- Command:`, `- Exit: 1`, `- Observed:`). Fill the failing command, the observed output and the existing source citation as `file:line` — never guess a path or a line; read the file once, answer directly, no reasoning loop. Brief body: the light worked example plus this block:

```text
## Diagnosis

- Command: `node --test test/link.test.js`
- Exit: 1
- Observed: `not ok 1 - keeps query` at `src/link.js:12`
```

Run `author --file <path>` once, `check --all` once, `finalize` once, then stop.

## Lean artifact budget

Keep the light brief <=550 words: no repeated criteria in tasks or verification; stop once `check --all` passes.

## Brief and task grammar

Frontmatter is owned by `new`; `author` preserves it. Body order: `State: open`, then `Questions: none — <reason>.` or the `grill.md` link; `## Behaviour`; `## Acceptance` with numbered criteria each proving itself `(check: <file> > <test fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)` (`BRIEF_AC_UNTESTABLE` when missing); `## Boundaries` with `| input | normalize | refusals (in order) | after |` and `E_` codes (`BOUNDARY_UNSTATED`); `## Out of Scope`; `## Verification` with fenced commands; for a bug `## Diagnosis`. A criterion states what a caller observes, never a file. Every clause of `source:` is answered by a criterion, named in `## Out of Scope`, or settled by a grill question. Write `enabled or disabled`, never `enabled/disabled`: a slash token reads as a path and fires `PROSE_PATH`.

`tasks.md` holds `- [ ] N. <imperative title>` blocks with `Files:`, `Outputs:`, `Inputs:`, optional `Modifies:`, `_Type:` (`backend`, `ui`, `docs`), `_Requirements:` bare `## Acceptance` item numbers from the brief (`1, 2, 3`), never `1.1` (e.g. `- _Requirements: 1, 2_`; list every item or `COVERAGE_UNCOVERED_REQUIREMENT`), `_Tests:` (`yes`, `no`, `mvp`) and `_Verify: \`<command>\``. Tests live in the implementation task: a small coherent feature (at most five files across two modules) is one task whose `Files:` and `Outputs:` list the app and test files with `_Tests: yes`; add a test-only task only when tests cover an independently delivered behaviour. Then `## Task Dependency Graph` with one JSON object `{"waves":[{"id":0,"tasks":["1"],"dependsOn":[]}],"after":{}}`, then `## Constitution Check` answering the light rules 1, 3 and 4: `- 1. pass`, `- 3. pass`, `- 4. pass` (or `waived: <reason>`). One block names one observable result and at most five paths.

## Worked example (light lane)

````text
@@brief
# Brief: keep the query string

State: open
Questions: none — the change is one line and the files settle every boundary.

## Behaviour

A moved page keeps the query string.

## Acceptance

1. WHEN a request carries a query string THEN THE REDIRECT SHALL keep it (check: `test/link.test.js` > keeps query).

## Boundaries

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| query | trim | none | unchanged |

## Out of Scope

- Redirects to other hosts.

## Verification

```bash
npm test
```

@@tasks
# Tasks: keep the query string

- [ ] 1. Carry the query string through the redirect
  - Files: `src/link.js`, `test/link.test.js`
  - Outputs: `src/link.js`, `test/link.test.js`
  - Inputs: none
  - The redirect keeps the query string.
  - _Type: backend_
  - _Requirements: 1_
  - _Tests: yes_
  - _Verify: `node --test test/link.test.js`_

## Task Dependency Graph

```json
{ "waves": [ { "id": 0, "tasks": ["1"], "dependsOn": [] } ], "after": {} }
```

## Constitution Check

- 1. pass
- 3. pass
- 4. pass
````

## Facts, no invention and closure

Look facts up before writing: a codebase indexing tool when one is available, otherwise direct `file:line` reads, tests or CLI help, citing the source. Every claim is a checked fact with a citation and nothing is invented — ask the owner or write an inline `unknown` note in the brief, never guess. The `## Fact Register` section is opt-in and off by default for light briefs: add one only for a high-risk or contract-heavy change (public API/DTO/events, database schema or migrations, money, auth/permissions, concurrency, deletion), anchoring each fact by file and symbol or token (for example `src/cli.js#parseArgs`), never by line number. A light brief carries no heavy artifact or new required section. Re-read the brief once before `review`; `review` stays an independent read-only protective gate.

## What it never does

- It never adds a heavy artifact or a stage walk to a light brief; never redesigns the scaffold or repeats check/edit/finalize loops; never adds a test-only task for a small feature.
- It never runs a subset check as a step of the loop; a subset only isolates one finding.
- It never runs a second `check` after `close`; it never edits outside the light lane; it never self-approves.

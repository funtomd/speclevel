---
name: speclevel-author
description: Compact authoring checklist for the heavy lane behind `spec` - write every artifact from one block file, run one `check --all`, fix only the findings it names, and keep the Fact Register opt-in for high-risk specs.
invocation: internal
---

# Author a specification or a brief

Heavy-lane authoring skill opened by `spec`. It is an internal reference, reached only through a
verb, never an entry; it never loads itself. The light lane opens `speclevel-light`; the detailed
grammar lives in `speclevel-format`, loaded only when a `check` finding names a rule or a detail is
unknown.

## Normal path: one authoring pass

Write every artifact of the lane in one session, then run one whole-specification check:

```text
speclevel new <slug> --source-file <req>
speclevel spec <slug>
speclevel author <slug> --file <path>
speclevel check specs/<slug> --all
```

Three lines show the block-file form:

```text
@@intent
The request, the goal and the non-goals.
@@tasks
```

1. `new --source-file <path>` records the request verbatim (`--source "<text>"` or `--source -`);
   `spec <slug>` opens the heavy suite. Exploration is optional: `explore-spec` weighs the options
   in `.speclevel/explore/` before the first block.
2. In one response write one block file, one marker line per block in lane order: `@@intent`,
   `@@architecture`, `@@contracts/<name>` (one per domain), `@@tasks`, `@@grill`. The light lane's
   blocks are `@@brief`, `@@tasks` and optional `@@grill`, documented in `speclevel-light`.
3. Run `author <slug> --file <path>` once (`--file -` reads stdin), then `check specs/<slug> --all`
   once. Fix only the critical findings it reports, each in the block that owns it, and re-run only
   while a critical remains. Do not rewrite the spec, chase warnings, or re-read the format guide
   unless a finding names it. `--only=<artifact>` isolates one finding and is never a loop step; a second `--all` with nothing changed is the only redundant one (`RUN_REDUNDANT_CHECK`).
4. `review <slug>` opens the read-only text gate for a separate reviewing agent; the author never
   self-approves and adds no second review loop.

After approval, `start <slug> --branch <branch>` opens the work; per task `claim`, work, `done`.
After the last task, `review <slug> --close --owner <name>` is optional before `close <slug>` (close
writes the closing round itself from the last APPROVED round). The stage walk is CLI bookkeeping
only: `check --stage <name>` and `stage <slug> <name> --agent` record a clean stage, and the human
signs `requirements` with `stage <slug> requirements --human --note "<why>"`; no model turn per
stage.

## Compact checklist

- One language: behaviour, acceptance criteria with proofs, contracts. Each criterion carries
  `(check: <file> > <test name fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`.
- One fact, one artifact: criteria and proofs live in `intent.md`; `architecture.md` refers to
  requirements and never restates a criterion; a contract carries its interface, errors table and
  only what a caller may rely on.
- Tool-owned lines stay tool-owned: lifecycle frontmatter, task markers, brief `State:`.
- No placeholder (`NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME`, `???`) survives in a finished block.
- Paths belong only in the format's carriers: task `Files:`, `Outputs:`, `Inputs:`, `Modifies:`,
  brief `## Verification` / `## Diagnosis`, and criterion proofs. Prose writes `enabled or disabled`,
  never `enabled/disabled` (`PROSE_PATH`).
- Each file has one writing block; a block names one observable result and at most five paths.
- A number describing a list is referenced, never typed (`check` recounts it). A task that changes a
  closed set updates every place that enumerates it in the same diff, and a task that names a count
  names the values. The project's own binding suite checks it and `check` reports `SET_UNVALUED`
  when a count omits them.

## Facts and the Fact Register

Look facts up before writing: a codebase indexing tool when one is available, otherwise direct
`file:line` reads, tests or CLI help, with the source cited. Every claim is a checked fact with a
citation; nothing is invented — ask the owner or mark it `unknown` with a reason, never guess. A
grill decision lives in the criterion or contract it changes, never only in `grill.md`.

The `## Fact Register` is opt-in, off by default for ordinary feature specs. Keep one in
`intent.md` only for a high-risk or contract-heavy spec (public API/DTO/events, database schema or
migrations, money, auth/permissions, concurrency, data deletion). Where kept, anchor each fact by
file and symbol or token, not by line number: header `| fact | source |`; source `path#<symbol>`
(for example `src/cli.js#parseArgs`), `cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`. A legacy
`path:line` still resolves, but a symbol anchor survives edits that move the line.

## What it never does

- Never runs a subset as a loop step; a subset only isolates one finding.
- Never writes a file the verb did not open, and never loads itself.
- Never invents a fact, path, number or threshold; never self-approves.
- Never leaves a block wider than the critical ceiling: at that width it is a wave, not a task.

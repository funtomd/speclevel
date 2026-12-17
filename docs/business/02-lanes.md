# 2. The lane: light or heavy

Sources: `src/lanes.js`, `src/lane/triggers.json`, `src/checker/kind.js`, `src/checker/gate.js`,
`src/checker/review.js`, `src/commands/new.js`, `src/commands/raise.js`, `src/commands/lane.js`,
`src/commands/review.js`, `src/verbs.js`,
`assets/skills/internal/speclevel-review/SKILL.md`.

A specification declares its lane in the frontmatter of its primary artifact: `kind: light` on
`brief.md`, `kind: heavy` on `intent.md` (written by the template). The lane is not a taste; it is
measured against the specification's own facts and against the diff at merge time.

## 2.1 The two artifact sets

```mermaid
flowchart TD
  N["new spec"] --> K{"--kind"}
  K -->|"heavy, the default"| H["intent.md, architecture.md, contracts/, tasks.md, grill.md"]
  K -->|"light"| L["brief.md, tasks.md"]
  H --> HD["Requirements, architecture, one contract per interface, the plan, the decision log"]
  L --> LD["Behaviour, acceptance, out of scope, verification, and a plan of its own"]
  L --> LM["No architecture and no contract file: a light change edits code inside an existing contract"]
```

The lane decides where the lifecycle frontmatter lives: `intent.md` for heavy, a `brief.md` whose
`kind` is `light` for light. Every reader resolves that one rule through
`primaryArtifact()` in `src/checker/discover.js`, so `list`, `show`, `review`, `check`, `start`,
`close` and `ship` cannot disagree about which file carries the status. `new` also writes a
fill-ready `blocks.txt` scaffold for the lane; the author fills that one file in one write and
`author --file` writes every artifact from it.

## 2.2 A light declaration is checked against measured facts

```mermaid
flowchart TD
  F["Facts: contracts count, words, touched paths, deletions"] --> TR["Trigger table"]
  TR -->|"contracts/ holds at least one file"| T1["contract"]
  TR -->|"billing, payment, invoice, price, pricing, checkout, refund, currency, ledger, wallet, coupon, discount, subscription, amount, balance, charge"| T2["money"]
  TR -->|"login, logout, signin, sign-in, signup, password, credential, permission, session, token, oauth, jwt, roles, secret, access"| T3["auth"]
  TR -->|"migration, migrate, schema, backfill, seed, database, sql"| T4["migration"]
  TR -->|"a deleted path in the diff, or a deletion verb: delete, purge, truncate, destroy, unlink, wipe, or remove with a data object"| T5["deletion"]
  TR -->|"more than 5 touched paths"| T6["breadth"]
  T1 --> ANY{"Any trigger fired?"}
  T2 --> ANY
  T3 --> ANY
  T4 --> ANY
  T5 --> ANY
  T6 --> ANY
  ANY --> D{"Declared kind and the measured facts"}
  D -->|"light, no trigger"| LIGHT["light stands"]
  D -->|"light, any trigger fired"| UNDER["KIND_UNDERSTATED: critical under check and a refused merge gate"]
  D -->|"heavy"| HEAVY["heavy stands: the wider lane is never widened further"]
  D -->|"absent or unknown"| KIND["KIND_ABSENT or KIND_UNKNOWN: the heavy lane is applied, the field is a defect"]
```

A word trigger matches a word of the brief's behaviour and acceptance text (never `## Out of Scope`,
where a boundary is the opposite of a trigger) or a path segment. The deletion row is stricter than
the others: every deletion word is skipped when it is used as a noun or a name — an article `a`,
`an`, `the` or `any` before it, or a name word `action`, `method`, `function`, `handler`, `case`,
`operation` or `of` after it — the strong verbs (`delete`, `purge`, `truncate`, `destroy`, `unlink`,
`wipe`) fire as verbs otherwise, `remove` fires only as a verb followed by a direct data object
(`task`, `item`, `record`, `row`, `data`, `file`, `entry`, or a plural or variable-shaped form such
as `taskIds`), and a path deleted in the diff always fires the deletion row. `breadthLimit` is 5. A
heavy declaration is never widened by triggers: it is already the wider lane.

## 2.3 The doors of the request verbs

A request that arrives as free text or as a typed verb meets a door before any file is written. A
refusal prints one line: reason, then the verb that fixes it.

```mermaid
flowchart TD
  S["spec SLUG"] --> SE{"An approved or shipped spec already covers the slug?"}
  SE -->|"yes"| R1["R_SPEC_EXISTS: raise SLUG --kind scope-change --as NEW"]
  SE -->|"no"| A1["Open speclevel-author for the heavy suite"]

  T["task SLUG"] --> HT{"The request's own words fire a heavy trigger?"}
  FX["fix SLUG"] --> HT
  HT -->|"yes"| R2["R_HEAVY_TRIGGER: spec SLUG"]
  HT -->|"no"| A2["Open speclevel-light: author the light brief (fix opens the bug route with type: bug and Diagnosis; a fresh slug opens)"]

  R["raise SLUG --kind light"] --> RB{"brief.md exists?"}
  RB -->|"no"| R5["E_BRIEF_MISSING: write the brief first"]
  RB -->|"yes"| RH{"The spec's facts fire a trigger?"}
  RH -->|"yes"| R4["R_HEAVY_TRIGGER: raise SLUG --kind heavy"]
  RH -->|"no"| A4["Write kind: light"]

  H["raise SLUG --kind heavy"] --> A5["Write kind: heavy and scaffold the full heavy artifact set"]
```

`task` and `fix` share the heavy-trigger door and open `speclevel-light`: a fresh slug opens the
skill, which creates no directory (the pair is created first with `new <slug> --kind light`, or
`new <slug> --kind bug` for a defect). `new --kind bug` is the light-lane scaffold already typed
`type: bug` with the `## Diagnosis` block (`- Command:`, `- Exit:`, `- Observed:`), so no
post-scaffold frontmatter edit is needed. `check` holds a bug brief to its `## Diagnosis`
(`BRIEF_DIAGNOSIS_MISSING`) and `claim` refuses it (`E_DIAGNOSIS_MISSING`). `raise --kind heavy` is
always allowed and scaffolds the full heavy artifact set from the shared lane table (`intent.md`,
`architecture.md`, `tasks.md`, `grill.md` and `contracts/`), preserving files that already exist.
`raise --kind light` requires `brief.md` and is refused while the specification's facts fire a heavy
trigger. `new --kind light` writes a brief whose template already carries `kind: light`, so the
scaffold itself is the declaration; the trigger table judges it like any other light unit.
`new --kind heavy` is the default and its intent template carries `kind: heavy`.

## 2.4 Reading the lane

`lane <spec>` prints the declared lane, the measured facts, the triggers that fired and the verdict,
and exits 0 whatever the verdict: it is a report, not a gate. `check --gate` is the gate; it refuses
an `approved` or `shipped` specification whose diff raises a light declaration it no longer supports.

## 2.5 Baseline: a suite written from the code that exists

```mermaid
flowchart LR
  B["baseline spec"] --> SC["Scan the project tree"]
  SC --> AR["architecture.md: components from the real tree, then exported symbols and schema files"]
  AR --> N1["The rest of the heavy skeleton, red under check"]
  N1 --> G["Grill, fill the blocks, check, review"]
```

`baseline` is the way in for a codebase that has no specification: the inventory is measured from the
code instead of being invented, and the target directory must be free.

## 2.6 The review of each kind

The same reviewing skill serves both kinds, and the `kind` selects what its one pass reads: a
`kind: light` specification is reviewed by one read-only pass over four inputs — its brief, its plan,
the diff against the `branch` the specification records (the working tree when it records none) and the
previous rounds — and a `kind: heavy` one reads every artifact and every contract of the specification
in that same single pass, never one pass per artifact and never a separate merge pass.
`speclevel review <slug>` prints the same one line whatever the kind, `review <slug> · <artifact> ·
run /speclevel-review <slug>`, and the skill picks the mode from the `kind` field: the command never
does.

The light pass returns `APPROVED` or `CHANGES REQUESTED`, with `BLOCKED` reserved for a brief it cannot
read, and it refuses a delta round with `LIGHT_REVIEW_STAGED`; the heavy pass keeps the full verdict
vocabulary.

The verdict line carries the mode it was written in, after the verdict, as `mode light` or `mode heavy`,
with the round's counters and its duration: `**Verdict: APPROVED** · mode light · 0 blockers · 2
non-blockers · 4 min`. The field is optional on a round, so a round written before the
modes existed stays valid: `speclevel check` reads it as part of the round through `parseRounds()` and
reports no finding for its absence, nor for a value that is neither mode.

## 2.7 The brief, in the grammar the checker reads

`speclevel check` judges a light unit's `brief.md` itself, and `speclevel check --only=brief` runs that
one checker. It reads:

- the state line, `State: open`, `State: claimed` or `State: done`, which `new --kind light` writes
  `open` and `claim`, `done` and `release` rewrite; the authoring block never changes it;
- the question log, in the one form the checker enforces: a `grill.md`, or one line immediately after
  the `State:` line that reads exactly `Questions: none — <reason>.`; the absence of both is
  `GRILL_MISSING` (`src/checker/brief.js`);
- the headings `## Behaviour`, `## Acceptance`, `## Out of Scope`, `## Verification` and `## Diagnosis`,
  named verbatim: the first four are non-empty in every brief, and a `## Diagnosis`, when the brief
  carries one, holds its own `Command:`, `Exit:` and `Observed:` lines.

Every numbered acceptance item names a proof in one of three forms: `(check: <file> > <text>)`,
`(check: cmd: <command>)` or `(observable: <text>)`; an item naming none is `BRIEF_AC_UNTESTABLE` at
critical. The `evidence` field is absent by default, which reads as `optional`; a brief never
resolves a path, so a `(check: <file>)` is judged by its grammar alone in either mode.

The light lane skips the heavy-only normal-form structural rules (`ALGORITHM_IN_PROSE`, term and
binding rules) and the edge-matrix check; it keeps the claims rules (`SET_UNVALUED`, `CLAIM_UNBOUND`)
and the criterion error-code check that protect facts, plus the boundaries table.

A brief of `type: bug` also carries the diagnostic gate: `## Diagnosis` records the command that
fails and its non-zero exit, and `speclevel check` reports a brief with no failing command
(`BRIEF_DIAGNOSIS_MISSING`). The rule reads any `## Diagnosis` block, not only a bug brief's: an
`Exit:` of 0 is `BRIEF_DIAGNOSIS_PASSES`, and a block with no `Observed:` line is
`BRIEF_DIAGNOSIS_NO_OUTPUT`. The first two are critical and fail the run; `speclevel check` fails on
critical findings by default (`--fail-on critical`), so the missing observed output is reported as a
warning and the command still exits 0.

The plan's `_BlockedBy:` line is part of the task-block grammar, introduced with `blocked-frontier`: `plan` reads it into `blockedBy` and `check` reports `BLOCK_MALFORMED` and the `TASK_BLOCKED_BY_*` findings on a bad value.

A light brief that touches UI states an explicit UI/DOM + data-model contract in `## Behaviour`
(element, placement, classes and attributes such as `aria-live`, state-to-view mapping, a
count/remaining text format invariant, empty vs all-done vs zero items, blank submit, the
last-item transition and unchanged existing behaviour). Tests live in the implementation task
and reuse existing helpers; bugfix tests are proportionate and helper-based, and a UI-flow bug is
exercised through the rendered DOM. The full rules are in
[03-authoring.md](03-authoring.md) §3.2a.

A brief, its plan and its closing round are worked end to end in
[`examples/todo-cli/specs/fix-order/`](../../examples/todo-cli/specs/fix-order/).

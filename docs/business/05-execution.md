# 5. Execution: the plan, the batch, the task loop, the evidence

Sources: `src/commands/plan.js`, `src/commands/next.js`, `src/commands/transition.js` (the start
batch), `src/context.js`, `src/commands/claim.js`, `src/evidence.js`, `src/markers.js`,
`assets/skills/internal/speclevel-execute/SKILL.md`.

## 5.1 The plan is derived, never kept by hand

`plan` reads `tasks.md` and its graph only: the markers, each task's `Outputs:`, the waves and the
`after` edges. The one tree fact it asks is whether every output a task declares already exists.

```mermaid
flowchart TD
  T["tasks.md: blocks, markers, graph"] --> W["Waves in order"]
  T --> B["blockedBy per task: every task of every earlier wave, plus every after edge"]
  T --> O["Outputs of each task"]
  O --> EX{"All outputs already exist?"}
  EX -->|"yes, and the task is open and not manual"| DR["drifted: an informational TASK_ALREADY_IMPLEMENTED note"]
  W --> R{"Every blockedBy task is done?"}
  R -->|"yes"| RD["ready"]
  R -->|"no"| BL["blocked"]
  DR --> R
  RD --> NX["next: the first ready, open, non-manual task in wave order"]
```

A light specification is planned the same way from its own plan: its brief is the description and its
`tasks.md` is the work. The light row's state comes from the marker (`open`, `claimed`, `done`); the
heavy row's from the dependency reading above. A task with an open marker stays `ready` while
everything it waits for is done, even when its outputs already exist: that difference is `drifted`,
an informational note, and the marker alone says a task is finished. In both lanes `next` is gated by
`blockedBy`, so a payload can never carry `blockedBy: [1]` beside `next: 2`. A task the graph assigns
to no wave keeps `wave: null` and is listed under `wave none`; `--json` refuses such a specification
because the schema does not declare a null wave.

A `[M]` task is manual. No verb claims, completes or releases it, and a task blocked by an open
manual task is never handed out. When the next code task is blocked by one, the run stops and names
the manual task instead of doing it.

## 5.2 `start` opens the work and answers with the batch

```mermaid
flowchart TD
  S["start spec --branch B"] --> CFG["Read config and resolve specs/"]
  CFG --> P{"tasks.md holds a task block?"}
  P -->|"no"| E1["E_NO_PLAN: spec spec"]
  P -->|"yes"| ST{"Status approved, in-progress, or grandfathered?"}
  ST -->|"no"| E2["R_APPROVED: review, then status approved"]
  ST -->|"yes"| TR{"Already in-progress?"}
  TR -->|"yes"| BR{"Same recorded branch?"}
  BR -->|"no"| E4["E_TRANSITION"]
  BR -->|"yes"| NOP["No-op, then the batch is printed again"]
  TR -->|"no: approved"| STC{"Every stage at its required level?"}
  STC -->|"no"| E5["E_STAGES_INCOMPLETE: the command that signs the stage"]
  STC -->|"yes"| CK{"check reports a critical?"}
  CK -->|"yes"| E3["R_CHECK: run speclevel check spec and fix the finding"]
  CK -->|"no"| WR["Write status in-progress, branch and started"]
  WR --> BATCH["Batch: the wave of the next task"]
  NOP --> BATCH
  BATCH --> ROW["One row per ready task: Files, Outputs, Inputs, the claim line"]
  BATCH -->|"nothing ready"| EMPTY["no task is ready to claim"]
```

`--json` replaces the text batch with the contracted object (`spec`, `status`, `branch`, `wave`,
`tasks[]`, `next`). The batch is not a suggestion: the entry skill prints it unchanged and the
execution skill claims the first row it names. Before the transition writes, an `approved`
specification must have every stage at its required level (`E_STAGES_INCOMPLETE`) and is checked in
process, where a critical finding refuses the start (`R_CHECK`), so the batch is never printed for a
red specification.

`go <spec>` (alias `implement`) is the dispatch door: it refuses with `R_APPROVED` unless the status
is `approved`, and with `R_NO_READY_TASK` unless the plan hands out a task, then prints
`go <spec> · load speclevel-execute`. It moves nothing itself; the skill it loads runs the `plan`,
`claim`, verification and `done` steps below, and `claim` prints the bundle the work reads. `start`
is the state door, and after it the status is `in-progress`, so `go` is not re-entered for a started
specification — the batch is claimed directly.

## 5.3 The task loop

```mermaid
flowchart TD
  PL["plan spec --json"] --> N{"next is null?"}
  N -->|"yes"| END["Stop the run and report it"]
  N -->|"no"| PRE["Preflight: every read input exists; stale source and old reviewed date warn"]
  PRE -->|"an input is missing"| D1["D_PREFLIGHT_MISSING_FILE: nothing is claimed"]
  PRE -->|"a bug brief has no failing command in its Diagnosis block"| D2["E_DIAGNOSIS_MISSING: nothing is claimed"]
  PRE --> OK["claim spec TASK --owner ID"]
  OK --> M{"The task is [M]?"}
  M -->|"yes"| D3["E_TASK_MANUAL: a person does it"]
  M -->|"no"| C1{"Marker"}
  C1 -->|"x"| D4["E_TASK_STATE: already done"]
  C1 -->|"claimed by another"| D5["E_TASK_CLAIMED"]
  C1 -->|"open"| WR["Marker [ ], write [~] with the owner and evidence/TASK.json"]
  WR --> CTX["The bundle the claim printed"]
  CTX --> WORK["Work, or delegate through the optional binding"]
  WORK --> VER["Run the bundle's verification commands in order"]
  VER -->|"every command exits 0"| RVD["Review the diff against Files and Outputs"]
  RVD -->|"conforms"| DN["done spec TASK"]
  RVD -->|"a gap"| REL["release spec TASK, report the gap"]
  VER -->|"any command fails"| REL2["release spec TASK, report the command verbatim"]
  DN --> PL
```

`done` is the only closer: it re-checks the ownership, refuses while an amendment or a deviation names
the task and is still open, fills the evidence from `git diff --name-only <claimCommit>` plus untracked files, rewrites the
marker to `[x]`, and commits `tasks.md` with the evidence file. `release` returns `[~]` to `[ ]` and
keeps the evidence record as it stands. A claim is not evidence, a worker's word is not evidence, and
only a green verification closes a task. When the plan hands out no further task and every block is
`[x]`, `review <spec> --close --owner <name>` remains the optional closing read; `close <spec>`
closes from the last APPROVED text round plus the mechanical facts and writes the closing round
itself. Until `close` runs, `check` reports `LIFECYCLE_STATUS_DRIFT` while every task is done and the
status is still `in-progress`, and `close` is what clears that finding.
`close <spec> --self-review --reason "<why>"` records the reason when no second reviewer exists. A
claim refuses a specification whose status is `draft`,
`grilled` or `approved` — earlier than `in-progress` (`E_NOT_STARTED`): a task cannot be claimed before
a branch is recorded, in both lanes. Preflight stops only on a missing read input: every path on the
task's `Inputs:` and every existing `Files:` path it modifies must exist before claim, while a path
the task will create on `Outputs:` is expected not to exist yet. A source that changed
since the review (`D_PREFLIGHT_STALE_SOURCE`) and a specification older than fourteen days
(`D_PREFLIGHT_STALE_SPEC`) are warnings the run carries forward and repeats in its report.

## 5.4 The evidence timeline

```mermaid
sequenceDiagram
  participant A as Agent
  participant G as git
  participant E as evidence/TASK.json
  participant T as tasks.md
  A->>G: claim resolves HEAD
  A->>T: [ ] to [~] with the owner comment
  A->>E: open task, owner, claimedAt, claimCommit, doneAt null, files []
  A->>A: work, then run the verification commands
  A->>G: done diffs the claim commit against the working tree
  G-->>A: the paths the task changed
  A->>T: [~] to [x], owner comment dropped
  A->>E: complete doneAt and files
  A->>G: commit tasks.md and evidence/TASK.json only
```

Two properties make the record trustworthy: the diff runs from the claim commit to the working tree, so the
work a task delivered is recorded whether it was committed or not, and the specification's own directory is
left out of it — the marker, the state line and the evidence file are bookkeeping, not changed paths, so a
unit whose tasks touched one file each never trips the lane's breadth trigger. The marker commit is scoped
to `tasks.md` (and, on the light lane, the brief) and the one evidence file; every other path in the tree is
left exactly as it was, committed by nobody, and the only uncommitted thing a committing claim refuses is
another claim's pending marker, which that commit would carry along (`E_DIRTY`).

## 5.5 Tests in the implementation task

Tests live in the implementation task, not in a second task of their own: a small coherent feature
(at most five files across two modules) is one task whose `Files:` and `Outputs:` list the app and
test files with `_Tests: yes`; a separate test-only task appears only when tests cover an
independently delivered behaviour. The worker inspects existing tests first and reuses an existing
render/TestBed/DOM or harness helper, never duplicating an equivalent; it appends focused tests at
the end of the existing test file (a new file only when clearly needed), leaves baseline test
lines untouched, keeps the diff compact and proportional to the change (cut setup duplication,
keep assertions), and asserts normalized/trimmed text or DOM structure where markup may pad
whitespace. Bugfix tests are proportionate and helper-based: the repro that fails pre-fix,
boundary variants, duplicate/independent items (removing one duplicate leaves the other), blank or
rejected input leaving state unchanged, id preserved and repeated toggles or counters; a UI-flow
bug ticks or removes the duplicate through the rendered DOM, not only store calls.

## 5.6 The light lane's differences

- `claim`, `done` and `release` may omit the task number: `claim` takes the first open, eligible,
  non-manual block in wave order, and `done` or `release` the first block this owner claimed.
  A plan with no such block answers `E_NO_SUBJECT_TASK`.
- A `type: bug` brief must carry a failing command in `## Diagnosis`
  (`E_DIAGNOSIS_MISSING`).
- Every move also rewrites the brief's `State:` line to the plan's derived state (`open`, `claimed`,
  `done`), in the same commit as the marker. The state line is never written on its own.
- The evidence record, the scoping of the commit and the three markers are exactly the heavy lane's.

## 5.7 From the manual path to the autonomous modes

This chapter describes the manual agent path: an agent session follows the `speclevel-execute`
skill and calls `plan`, `claim`, `context`, `done` and `release` itself. The other execution modes
reuse the same verbs and guards without changing the manual path: `speclevel run` drives ready
tasks through configured runner adapters ([10-orchestration.md](10-orchestration.md)),
`speclevel exec` runs a bounded scope with deterministic guards, test-integrity baselines, worker
criteria mapping, a focused reviewer for risky tasks and one fresh final review
([../execution.md](../execution.md)), and `speclevel flow` scripts the cycle on guard receipts
([11-flow.md](11-flow.md)). In both `exec` and `flow` every task starts with a fresh specialised
implementer session carrying the full approved specification guide and the task's implementation
slice; no authoring session is handed over to a worker. Close is the same five-check `close` in
every mode, including proof parity, and `flow` never calls `ship`.

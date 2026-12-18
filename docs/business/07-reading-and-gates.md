# 7. Reading the state, checking, and the merge gate

Sources: `src/commands/list.js`, `src/commands/show.js`, `src/commands/transition.js` (the report
forms), `src/commands/plan.js`, `src/commands/next.js`, `src/commands/lane.js`,
`src/commands/context.js`, `src/commands/check.js`, `src/checker/gate.js`, `src/runstate.js`,
`src/render/text.js`, `src/render/json.js`.

## 7.1 The reading surface

Every verb below writes nothing, takes `--specs-dir` where it needs a root, and takes `--json` where
the schema has a payload. The JSON payload is validated against `src/schema.js` before a byte is
printed.

| Verb | What it answers |
| --- | --- |
| `list` | one line per specification: the directory, the lane, the status, `done/total`, the plan's `next`, the branch |
| `show spec` | the primary artifact path and its text unchanged, the contract paths, the marker counts (`done`, `claimed`, `open`, `total`), `next` |
| `status` | one line per specification, or for one: the directory, the lane, the status, the progress (`3/7 done`, or the brief's state when a light unit has no plan) |
| `plan spec` | the waves, every task's `blockedBy` and state, the single `next` |
| `next spec` | the one task the plan would hand out, with its wave and open blockers |
| `lane spec` | the declared lane, the measured facts, the fired triggers and the verdict; exit 0 whatever it says |
| `context spec task` | the bundle: the requirements the task names, the architecture sections touching its files, the contracts it names, the task block, the verification commands |
| `resolve text` | one resolved line, or one question |

```mermaid
flowchart LR
  Q["Where does the work stand?"] --> L["list: every spec at once"]
  Q --> S["status: a short report, all or one"]
  S --> ONE["status spec: one row"]
  Q --> SH["show spec: the artifact and the task counts"]
  Q --> P["plan spec: waves, blockers, next"]
  P --> NX["next spec: the one task"]
  Q --> LN["lane spec: why this lane"]
  Q --> CX["context spec task: what one task needs"]
```

A missing specification is `E_SPEC_NOT_FOUND` with no partial output. A tree with no specification
prints nothing and exits 0: a repository without a specification is not an error. A directory that
holds no artifact is a finding, not a specification, so `list` skips it while `show` and `review`
refuse it.

The dash the text form prints for an absent value is an em dash, and the columns never run into each
other: a value at least as wide as its column gets two spaces.

## 7.2 `check`: three modes, one report shape

```mermaid
flowchart TD
  C["check"] --> MODE{"Which mode"}
  MODE -->|"no path, or a path"| FULL["Whole run"]
  MODE -->|"--all"| FULL
  MODE -->|"--only=ARTIFACT or --file PATH"| SUB["One checker over one artifact"]
  MODE -->|"--stage NAME"| STG["One stage material; records the stage agent when clean on heavy"]
  MODE -->|"--gate --base REF"| GT["Merge gate over the diff"]
  FULL --> DISC["Discover every specification under specs/"]
  DISC --> SKIP{"Status draft or archived?"}
  SKIP -->|"yes, and no --all"| OMIT["Skipped, not counted"]
  SKIP -->|"no, or --all"| RUN["Every checker, then the summary line"]
  SUB --> ONE["Findings for that artifact only"]
  STG --> ONE
  GT --> TOUCH["Only the specifications the diff touched"]
  RUN --> OUT["One block per specification, then: N specs, C critical, W warn, I info"]
  ONE --> OUT
  TOUCH --> OUT
  OUT --> FAIL{"A finding at or above --fail-on?"}
  FAIL -->|"yes"| E1["Exit 1"]
  FAIL -->|"no"| E0["Exit 0"]
```

`--only` accepts `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`, `principles`,
`amendments`, `deviations`, `brief`, `kind`, `prose`, `seams` and `retro`, plus any artifact id a
declared lane defines. `--file` infers the same checker from the path. `check --stage <name> <spec>`
narrows the check to that stage's material through the `--only` machinery and, on the heavy lane,
records the stage at `agent` when clean; on the light lane the single `requirements` stage is signed
directly by the human with `stage ... --human` (see `09-stage-walk.md`). `principles` is project-level: `--only=principles` judges the whole
register and counts no specification, so its summary names the register rather than reading
`0 specs`. A subset run is milliseconds, with no model call and no network: it narrows a single
finding, never a step of the loop. The author writes every block and then runs one whole-specification
`check --all`, the loop `03-authoring.md` states.

Warnings are advisory: an exit-0 check with warnings or info is a successful authoring pass and
goes straight to `finalize`, which records the warn count. The three quality-critical warnings
(`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED`) stay ordinary
warnings and never become closing-critical; in authoring they allow ONE targeted fix pass on the
owning cells, then finalize even if they remain. Proof parity holds across check, finalize, close
and the merge gate: `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING` and
`INTENT_CHECK_TEST_MISSING` are critical in the authoring check; `INTENT_CHECK_UNNAMED` warns
there; all four block `finalize` and are critical at `close` and `check --gate` regardless of
`evidence: optional`. A `(check: cmd: ...)` proof whose local script file does not exist is
`INTENT_CHECK_CMD_FILE_MISSING` at critical; proof files and `cmd:` scripts must exist at approval
(`finalize`, `close`, `check --gate`, `record`), while the plain authoring check still defers a
proof file an open task declares in `Outputs:`. Approval also stores a content-bound `spec_digest`:
a stale digest is the critical `APPROVAL_STALE` (with its reopen fix line) and an approved legacy
specification without one is the non-blocking `APPROVAL_NOT_BOUND` warning. `--strict` turns every ordinary warning into a failure; `--gate` already
fails on every finding of a touched specification.

A whole-specification run (one target) takes that specification's `.run.json` lock and announces each
stage before it blocks; a subset run, a gate and a project-wide run take no lock and write nothing.
Every artifact is read as UTF-8 with a leading BOM stripped, so a BOM-led file is judged like a clean
one. In the `prose` check a slash token is path-shaped only when its last segment carries a known
extension, it contains a backslash, it starts with `./`, `../` or `~/`, it has three or more segments,
or the tree holds that path; a two-word pair such as `disabled/enabled` is prose (write
`enabled or disabled`). Numbered acceptance items under `## Acceptance` or `#### Acceptance Criteria`
are never algorithm prose; only numbered procedure steps outside acceptance headings fire
`ALGORITHM_IN_PROSE`. A `(bound: <path>::<symbol>)` for a path declared in the plan's `Outputs:` is
valid while the file does not exist yet; once it exists the module's exports are checked. A contract
with no error condition keeps `## Errors` with one `none` row, `| none | no error condition; always
succeeds | 0 |`. A test-title fragment matches an escaped quote (`item\'s` matches `item's`). An `E_`
code appearing only inside a `(check: ...)` or `(observable: ...)` proof does not require a boundaries
table, while one in the criterion body does (`BOUNDARY_UNSTATED`), and every `E_` code a criterion
names must appear in a contract's `## Errors` table with its order and exit. In `architecture.md`
the `## Contracts` section names `contracts/<domain>.md` relative to the specification directory; the
`specs/<slug>/contracts/<domain>.md` spelling is accepted and normalized, while `(bound: <path>)`
paths are repository-root paths. A pipe in a source-clause table cell is written `\|`, inside or
outside backticks; clause matching removes trailing punctuation before quotes and strips only a
matching surrounding quote/backtick pair, so a sentence ending in inline code (``default `normal`.``)
keeps its closing backtick. Heavy acceptance criteria under `#### Acceptance Criteria` are numbered
list items (`1. ...`, `2. ...`); their ids (`1.1`, `1.2`) are derived, never written as a prefix, and
source-clause answers use them. Task path lines (`Files:`, `Outputs:`, `Inputs:`, `Modifies:`) accept
backticked paths (preferred) or a bare comma-separated list, with `none` meaning an empty list.

## 7.3 The merge gate

```mermaid
flowchart TD
  D["git diff --name-only BASE"] --> KEEP["Keep the paths under specs/"]
  KEEP --> DIRS["One specification directory per touched name"]
  DIRS --> EACH["For each specification"]
  EACH --> ST{"Status approved or shipped?"}
  ST -->|"no"| F1["GATE_NOT_APPROVED: critical"]
  ST -->|"yes"| BL{"blockers is 0 or absent?"}
  BL -->|"no"| F2["GATE_OPEN_BLOCKERS: critical"]
  BL -->|"yes"| SC{"Recorded scope covers what the artifacts require?"}
  SC -->|"no"| F4["RECORD_SCOPE_NARROW: critical"]
  SC -->|"yes"| LN{"Declared light while the diff raises a trigger?"}
  LN -->|"yes"| F3["KIND_UNDERSTATED: critical"]
  LN -->|"no"| DR{"spec_digest matches the content?"}
  DR -->|"no"| F6["APPROVAL_STALE: critical"]
  DR -->|"yes"| PR{"Every proof reference resolves?"}
  PR -->|"no"| F5["PROOF_REF_UNRESOLVED / INTENT_CHECK_FILE_MISSING / INTENT_CHECK_TEST_MISSING / INTENT_CHECK_CMD_FILE_MISSING / INTENT_CHECK_UNNAMED: critical"]
  PR -->|"yes"| PASS["The specification may merge"]
  F1 --> EXIT["Exit 1"]
  F2 --> EXIT
  F3 --> EXIT
  F4 --> EXIT
  F5 --> EXIT
  F6 --> EXIT
```

The gate does not validate the tree; it judges the specifications the diff touched. A path the diff
reports but the working tree no longer holds is a deletion, and a deletion is one of the triggers a
light declaration cannot survive. Unresolved proof references — `PROOF_REF_UNRESOLVED` and the direct criterion codes
`INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`, `INTENT_CHECK_CMD_FILE_MISSING` and `INTENT_CHECK_UNNAMED` — are closing-critical:
`PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING` and
`INTENT_CHECK_CMD_FILE_MISSING` are critical in every
phase (authoring `check`, `finalize`, `close` and `check --gate`) regardless of `evidence`, while
`INTENT_CHECK_UNNAMED` warns at authoring check and `finalize` blocks it as a blocking proof finding. Proof files and `cmd:` scripts must exist at approval: `finalize`, `close`, `check --gate` and `record` do not defer an open task's `Outputs:` proof. A specification carrying `spec_digest` whose normative content changed reports `APPROVAL_STALE` critically here and in `check`; an approved legacy specification with no digest reports only the `APPROVAL_NOT_BOUND` warning in `check` (the gate judges stale approvals, not the unbound warning). The `evidence` mode only decides whether `_Tests:` and the `## Testing` and
`## Seams` sections of `architecture.md` are required; `--strict` still fails on any ordinary
warning.
Under `--gate` every finding already fails the run, so
`--strict` adds nothing there. The code is part of the command contract: a script can tell a refusal
from a fault without reading the message.

## 7.5 Run state: a lock, an event log, a watcher

```mermaid
sequenceDiagram
  participant C as check
  participant L as .run.json
  participant J as .run.jsonl
  participant W as --watch
  C->>L: publish the header atomically
  C->>J: truncate, the new run owns its log
  C->>J: stage NAME TARGET started
  C->>C: run the checker
  C->>J: stage NAME TARGET finished, ok and findings
  C->>J: run finished, exitCode
  C->>L: remove the lock
  W->>J: forward every new line as stage NAME TARGET ok N findings S s
  W->>L: stop when the lock disappears, resolve with the recorded exitCode
```

A live lock also reaches the person: `status spec state` prints `reviewing since HH:MM` when a whole
run holds the specification. A stale lock (a dead pid, or a broken file older than thirty seconds) is
reclaimed instead of blocking the directory forever; a broken lock younger than that is treated as
live. Run state is kept out of every commit by the `.gitignore` block `init` owns.

## 7.6 The artifacts and who writes them

| Artifact | Written by |
| --- | --- |
| `intent.md`, `architecture.md`, `contracts/*.md`, `tasks.md`, `grill.md` | the authoring skill, through `new`, `add` and the checker loop |
| `brief.md` | the authoring skill on the light lane; its tool-owned `State:` line starts `open` from `new --kind light`, is preserved by `author`, and is rewritten by `claim`, `done`, `release` |
| `review.md` | the reviewing skill, one appended round at a time |
| `deviations.md` | `raise --kind deviation` |
| `amendments/*.md` | `raise --kind amendment`, then `amend apply` |
| `evidence/TASK.json` | `claim` (opens) and `done` (completes) |
| the lifecycle frontmatter | `new`, `status`, `start`, `close`, `ship`, `archive`, `review` (the `draft` → `grilled` move, and the round's fields with `--scope`), `record` (`record --scope --agreed-by` writes verdict/reviewed/blockers/scope, `spec_digest` and approved), `finalize` (the mechanical text round marked `- mechanical: true`, `agent` `stage-<name>` lines, verdict, scope, `spec_digest`, status and approval fields in one call), `stage` (writes `stage-<name>` lines; `--reopen` clears approval fields and returns an approved/in-progress specification to `grilled`), `raise --kind scope-change`, and the review skill's five recorded fields |
| `blocks.txt` | `new` (the fill-ready scaffold); the author fills it once and `author --file` writes every artifact from it |
| `.speclevel/exec/<spec>/status.json`, `.speclevel/runs/<runId>.jsonl` | `exec` and `flow` (run status and event/guard log) |
| `.run.json`, `.run.jsonl` | a whole `check` run only |

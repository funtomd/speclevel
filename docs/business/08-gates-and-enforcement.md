# 8. Gates and enforcement: the locks, their codes, and how the neighbours do it

Sources: `src/lifecycle.js`, `src/commands/transition.js`, `src/commands/close.js`,
`src/commands/claim.js`, `src/checker/gate.js`, `src/verbs.js`, plus the probe at the end of this
file (run 2026-12-10 on a fresh `new demo`) and the lock tests under `test/commands/`
(`approve-locks`, `start-refusals`, `close-verdict`).

The pre-work part of the pipeline is now as mechanical as the end of it. Before this change an agent
could record `approved` with no review and start a red specification; both moves are refused now, and
the refusal names the command that fixes the case.

## 8.1 The four locks

```mermaid
flowchart LR
  D["draft"] --> G{"status ... grilled"}
  G -->|"heavy: grill.md has a critical finding"| RG["R_GRILL: answer the log or add a question"]
  G -->|"green, heavy lane"| GR["grilled"]
  G -->|"green, light lane (no grill.md)"| GR
  GR --> AP{"review --scope, record, finalize or status approved"}
  AP -->|"no attestor"| RA["R_NO_ATTESTATION"]
  AP -->|"status is not grilled"| RN1["R_NOT_GRILLED"]
  AP -->|"no round in review.md"| RN2["R_NOT_REVIEWED"]
  AP -->|"verdict is not APPROVED"| RN2
  AP -->|"blockers is not zero"| RB["R_BLOCKERS"]
  AP -->|"all green"| A["approved"]
  A --> ST{"start --branch"}
  ST -->|"a stage is below its level"| RS["E_STAGES_INCOMPLETE"]
  ST -->|"check reports a critical"| RC["R_CHECK: speclevel check spec"]
  ST -->|"check green"| IP["in-progress and the batch"]
  IP --> CL{"close"}
  CL -->|"closing verdict is not APPROVED"| CV["E_CLOSE_VERDICT"]
  CL -->|"five checks and APPROVED"| DN["done"]
```

Each lock reads a file the flow already writes, never a model:

| Lock | Reads | Refuses with |
| --- | --- | --- |
| `grilled` | `grill.md` through the grill checker (heavy lane; the light lane has no `grill.md`) | `R_GRILL` (`GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`) |
| `approved` | the attestor (`--agreed-by`, or the git identity), the current status, `review.md` round headings, frontmatter `verdict` and `blockers`; `finalize` also runs the full `check --all` with proof parity | `R_NO_ATTESTATION`, `R_NOT_GRILLED`, `R_NOT_REVIEWED`, `R_BLOCKERS`; `finalize` `E_FINALIZE_CHECK` |
| `start` | the stage walk of the specification, then the in-process `check` (the same pass `archive` runs) | `E_STAGES_INCOMPLETE`, `R_CHECK` |
| `close` | the closing round's `verdict` field or its bold `**Verdict: ...**` line | `E_CLOSE_VERDICT` |

A same-state no-op never meets a lock: an approval repeated on an approved specification writes
nothing, and a repeated `start` on an `in-progress` specification is the no-op the guard already
defines. The light lane skips the grill lock because it has no `grill.md`; its round is the brief's
changed lines, and its approval and start are judged exactly as the heavy lane's.

## 8.2 Every move and what its command refuses

| Move | Command | Refused by the command itself |
| --- | --- | --- |
| create | `new spec --kind heavy\|light\|bug` | a directory already holding an artifact (`E_SPEC_EXISTS`) without `--force`; a bad slug (`E_BAD_NAME`) |
| `draft` → `grilled` | `review spec`, or `status spec grilled` | a heavy grill log with a critical finding (`R_GRILL`); a backward move (`E_TRANSITION`) |
| → `approved` | `review spec --scope --agreed-by X`, `record spec --scope --agreed-by X`, `finalize spec --agreed-by X --reviewer NAME --notes TEXT`, or the manual `status spec approved --agreed-by X` | wrong state, no round, wrong verdict, open blockers, no attestor (`R_NOT_GRILLED`, `R_NOT_REVIEWED`, `R_BLOCKERS`, `R_NO_ATTESTATION`); `finalize` also refuses a red tree or a closing-critical proof finding (`E_FINALIZE_CHECK`) |
| → `in-progress` | `start spec --branch B` | no plan (`E_NO_PLAN`); status neither `approved` nor `in-progress` (`R_APPROVED`); a critical check finding (`R_CHECK`); no branch (`E_NO_BRANCH`); a different branch on a repeat (`E_TRANSITION`) |
| → `done` | `close spec` | open task, missing evidence, critical check, a closing verdict that is not `APPROVED` (`E_CLOSE_OPEN_TASKS`, `E_CLOSE_NO_EVIDENCE`, `E_CLOSE_CHECK`, `E_CLOSE_VERDICT`); unresolved proof references are critical here regardless of `evidence: optional`; `close` writes the closing round itself when none exists |
| → `shipped` | `ship spec --commit SHA` or `--branch REF` | status not `done` (`E_TRANSITION`); a sha that does not resolve (`E_GIT`, `E_BAD_COMMIT`); an unsettled amendment (`E_AMEND_OPEN`) |
| → `archived` | `archive spec` or `status spec archived` | a task neither done nor manual, a critical finding, non-zero `blockers` (`E_ARCHIVE_BLOCKED`); an unsettled amendment (`E_AMEND_OPEN`) |
| → `superseded` | `raise spec --kind scope-change --as NEW` | the target already holds an artifact (`E_SPEC_EXISTS`); a bad name (`E_BAD_NAME`); no `intent.md` to supersede (`E_SPEC_NOT_FOUND`) |
| lane → light | `raise spec --kind light` | a fired trigger (`R_HEAVY_TRIGGER`); no `brief.md` (`E_BRIEF_MISSING`) |
| task `[ ]` → `[~]` | `claim spec TASK --owner ID` | a manual task (`E_TASK_MANUAL`); an already-done task (`E_TASK_STATE`); a foreign claim (`E_TASK_CLAIMED`); a dirty task line (`E_DIRTY`); a status earlier than `in-progress` (`E_NOT_STARTED`); in the light lane, a bug brief with no failing command in its `## Diagnosis` block (`E_DIAGNOSIS_MISSING`) |
| task `[~]` → `[x]` | `done spec TASK --owner ID` | not claimed (`E_TASK_STATE`); a foreign claim (`E_TASK_FOREIGN`); an open amendment or deviation naming the task (`E_AMEND_OPEN`, `E_DEVIATION_OPEN`) |
| task `[~]` → `[ ]` | `release spec TASK --owner ID` | a done task (`E_TASK_STATE`); a foreign claim (`E_TASK_FOREIGN`) |
| merge | `check --gate --base REF` | a touched specification not `approved`/`shipped` (`GATE_NOT_APPROVED`); non-zero `blockers` (`GATE_OPEN_BLOCKERS`); a light declaration the diff raises (`KIND_UNDERSTATED`); a recorded scope narrower than the artifacts require (`RECORD_SCOPE_NARROW`); unresolved proof references (`PROOF_REF_UNRESOLVED` — an unknown criterion id, a cycle, a missing file or a missing fragment, including a bare or comma-separated criterion id in a criterion or cell where any id's chain fails — and the direct criterion file, fragment and unnamed codes are critical at the gate regardless of `evidence: optional`; a resolvable bare or comma-separated criterion id follows each criterion's own proof). The same four closing-critical proof codes block `finalize` and are critical at `close`: proof parity holds across check, finalize, close and the gate |
| task run guards (exec and flow) | `exec start` / `flow` | deterministic guards in the receipt: declared write set (`write-set-subset`), a commit that advances the claim base, declared outputs present, spec directory untouched, verify green on base and after the task, test-integrity baseline unchanged, worker criteria mapping covers every referenced criterion, a fresh read-only reviewer distinct from the worker, and one final review; see [../execution.md](../execution.md) and [11-flow.md](11-flow.md) |

There is no command that moves a specification backwards. A correction after approval is an edit plus
a new round, an amendment, or a scope change; the ladder itself is one-way (`E_TRANSITION`).

## 8.3 What stays procedural

The locks stop an agent from *calling* a state it has not earned. They cannot stop a human with an
editor, and they do not judge quality. Every artifact read by a lock is UTF-8 with a leading BOM
stripped, so a BOM-led file is judged like a clean one, and `new --source-file <path>` / `--source -`
strip a leading BOM from the request as well; the checker accepts a
`(bound: <path>::<symbol>)` for an output the plan declares while the file does not exist yet, and
checks the module's exports once it exists. A contract with no error condition keeps `## Errors`
with one `none` row (`| none | no error condition; always succeeds | 0 |`). In `architecture.md` the
`## Contracts` section names `contracts/<domain>.md` relative to the specification directory (the
prefixed `specs/<slug>/contracts/<domain>.md` is accepted and normalized), while `(bound: <path>)`
is a repository-root path; a criterion that names any `E_` code in its body — including an existing
code named by a preservation criterion — needs its requirement's boundaries table
(`BOUNDARY_UNSTATED`), a code only inside a `(check: ...)` or `(observable: ...)` proof does not, and
every `E_` code a criterion names must appear in a contract's `## Errors` table with its order and
exit. The boundaries table's `after` column accepts `resets`, `keeps`, `navigates` and `unchanged`
(optionally with their target) or the equivalent `defaults to <value>` / `defaults <value>`. Task path lines (`Files:`, `Outputs:`, `Inputs:`, `Modifies:`) accept backticked paths
(preferred) or a bare comma-separated list (`none` is empty); preflight requires each read input —
paths on `Inputs:` and existing `Files:` the task modifies — to exist before claim, while paths a
task will create on `Outputs:` are expected not to exist yet.

| Still procedural | Why |
| --- | --- |
| whether the attestor is the human | the command records `--agreed-by`, or falls back to the git identity; only the person can confirm the identity is his |
| whether the verdict's judgement is right | `review` is a skill reading with a model; the gate makes its output load-bearing, it does not re-judge the text |
| an amendment's `approved`/`rejected` status | no command writes the two middle values; `raise` writes `draft` and `amend apply` writes `applied`, the rest is the delta review's edit |
| a manual `[M]` task's marker | no verb may move it, and `close` still requires `[x]`, so the marker is edited by hand |
| the archive of a unit that never ran | `archive` and `status ... archived` share the same gates; the choice to abandon rather than ship is the owner's |

A gate is checked against the files on disk. A person who edits `verdict: APPROVED` into the
frontmatter and writes a fake round bypasses the lock, exactly as a person who signs his own approval
form would; the locks are a guard against an agent inventing a step, and the attestation is the guard
against a machine inventing who approved.

## 8.4 What the neighbouring kits teach

Two widely used spec-driven kits were read for this design. Neither has lifecycle states: one drives a
change folder with a dependency-ordered artifact DAG, the other drives a feature through an ordered set
of agent commands. They are described here by shape, not by name, because this repository's second
principle forbids naming an external toolkit.

| | speclevel | artifact-DAG kit | command-sequence kit |
| --- | --- | --- | --- |
| unit | a specification directory with a status | a change folder plus a delta-spec DAG | a feature folder driven by ordered commands |
| structural gate | `check`, local, no model, `file:line CODE` findings | a validator over delta headings and scenarios, with a strict mode | a read-only cross-artifact analysis run by the agent |
| pre-work gate | `approved` needs a round, `APPROVED` verdict, `blockers: 0`, the human's words; `start` runs `check` | the change is validated before its deltas merge; plan quality is not a verdict | reads checklist checkboxes and **asks** before proceeding when any are unchecked; it cannot edit them |
| post-work gate | `close`: every task `[x]`, evidence each, `check` green, an `APPROVED` closing round (written by `close` when absent) | merges deltas; a later audit checks that every archived change has all tasks ticked | append-only convergence adds gap tasks until it reports converged |
| human confirmation | `agreed_by` / `agreed_at` from `--agreed-by` or the git identity | a confirmation prompt, or a non-interactive flag for an agent | the command asks before implementing on an unchecked checklist |
| state machine | eight states, forward only, one verb per locked state | none | none |

Two lessons are visible in the comparison and are implemented here:

1. **Audit after the work, not only before it.** Both kits re-read the finished work — one as an
   archived-tasks audit, one as an append-only convergence pass. Our `close` does the same, and the
   closing verdict is now part of that read.
2. **A gate must read an artifact, not a promise.** One kit's gate reads checkbox state, the other
   reads the delta grammar. Our gates read `grill.md`, `review.md`, the frontmatter and the check
   report, so a refusal and its fix are both concrete.

What neither kit does, and we now do, is make a semantic review's verdict a precondition for the
state that dispatches work. Their model is "the process asks"; ours is "the state refuses". The cost
is that a specification cannot be approved before it is reviewed, which is the point.

## 8.5 The probe

One fresh `new demo`, run 2026-12-10 against the shipped locks, five steps:

```text
$ speclevel new demo
created specs/demo/intent.md ... created specs/demo/contracts/example.md

$ speclevel status demo grilled
R_GRILL: status demo grilled: the grill reports a critical finding: GRILL_TOO_FEW: grill.md holds
0 answered question(s), fewer than the three required · run: speclevel add demo question

# the three questions are answered, then:
$ speclevel status demo grilled
demo: draft -> grilled

$ speclevel status demo approved --agreed-by alex
R_NOT_REVIEWED: status demo approved: review.md holds no round · run: speclevel review demo

# review.md gains a round and the frontmatter verdict: APPROVED, blockers: 0
$ speclevel status demo approved --agreed-by alex
demo: grilled -> approved

$ speclevel start demo --branch feature/demo
R_CHECK: start demo: check reports a critical finding: intent.md:55 INTENT_PLACEHOLDER:
unresolved placeholder marker "NEEDS CLARIFICATION" · run: speclevel check specs/demo

$ speclevel go demo
go demo · load speclevel-execute
```

The refusals are pinned by `test/commands/approve-locks.test.js`,
`test/commands/start-refusals.test.js` and `test/commands/close-verdict.test.js`; the happy path is
the end-to-end suite.

## 8.6 What is still worth adding

- A command for an amendment's `approved`/`rejected` status, so `amend apply`'s precondition is not
  written by hand.
- A command for closing a manual `[M]` task, so `close`'s `[x]` requirement does not need an editor.

## 8.7 Closure findings and the Fact Register opt-in

A high-risk or contract-heavy heavy specification may carry an opt-in `## Fact Register` table in
`intent.md`; it is off by default for ordinary features and light briefs. When kept, every row
anchors its fact by file and symbol or token rather than by line number: `path#<symbol>`,
`cmd: <command>`, `grill: Q<n>` or `unknown: <reason>` (a legacy `path:line` source still resolves).
The closure checks are opt-in: a specification whose `intent.md` has no `## Fact Register` heading
receives no closure finding, an older specification without the section stays silent, and the review
skill and its verdict grammar are unchanged. When the heading is present the mechanical closure
check reports
six findings: `FACT_CITATION_UNRESOLVED` at critical, `CLOSED_SET_BINDING_MISMATCH` at critical,
`CLOSED_SET_UNCHECKED` at warn, `STALE_CRITERION_REFERENCE` at critical, `CONTRACT_SYMBOL_UNOWNED`
at critical and `NOOP_SIDE_EFFECT_CONFLICT` at critical. The second-round closure check adds six
more findings, each at critical and opt-in through the same `## Fact Register` heading:
`FACT_CITATION_UNSUPPORTED`, `JSON_KEY_SET_MISMATCH`, `INPUT_RESOLUTION_UNSTATED`,
`VERB_ROW_UNDERSTATED`, `TASK_UNKNOWN_CRITERION` and `COVERAGE_UNCOVERED_CRITERION`. The close
scope rule is: `close` judges the named specification's checked-entry critical findings plus global
findings whose `file` equals or sits under the specification directory; unrelated project-level
global findings are ignored. A review blocker is authoring defect of the closure audit, recorded with its finding class in the next measurement; see [authoring-closure-bench.md](../authoring-closure-bench.md).

## 8.8 The execution modes and their guards

The manual agent path, `run`, `exec` and `flow` share one close gate and one set of verbs; they
differ only in who drives the task loop:

- **Manual agent path**: the skills call `plan`, `claim --next`, `context`, `done` and `release`;
  the pre-work locks above and the `close` checks are the only enforcement.
- **`speclevel run`**: sequential adapter dispatch over `.speclevel/orchestration.json`; `claim`
  and `done` still own markers and commits, the write set is checked against the task's declared
  paths (`E_SCOPE_VIOLATION`), and `concurrency` is fixed at 1.
- **`speclevel exec`**: a bounded scope (`spec`, `wave:<n>`, `task:<n>`), deterministic guards for
  claim base, write set, outputs, spec directory, base and after verify, a baseline
  test-integrity comparison, worker criteria mapping, a focused reviewer for risky tasks and one
  fresh final review. Every task starts a fresh specialised implementer session with the full
  approved specification guide and the task's implementation slice; no authoring session is handed
  to a worker. `APPROVED` closes the specification to `done`.
- **`speclevel flow`**: scripted author, reviewer and worker roles; every state transition in
  `.speclevel/runs/<runId>.jsonl` is preceded by a passing `guard` receipt (the closed guard step
  list is in [11-flow.md](11-flow.md)), a fresh reviewer per round and a fresh worker per task,
  and the run ends at `close` and never calls `ship`.

All four end at the same `close`: five checks, proof parity, `done`. The manual path is unchanged
by the autonomous modes.

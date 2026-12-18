# Changelog

Notable changes to speclevel, newest first. Versions follow `package.json`.

## Unreleased

### Approval honesty and proof quality
- `finalize` records a mechanical round only: its text round in `review.md` carries
  `- mechanical: true`, it appends no `human:<stage>` rounds, and every stage field is written as
  `agent`. The human must run `speclevel stage <spec> <stage> --human --note "<why>"` before `start`
  succeeds (`E_STAGES_INCOMPLETE`), and stdout/JSON list the pending human stages.
- `exec start` preflight refuses a specification whose latest `APPROVED` text round is mechanical:
  it blocks with reason `independent-review-required` and guard receipt `independent-review`
  (ok false), and starts no worker. A later non-mechanical `APPROVED` text round (from
  `speclevel review` / the flow reviewer) passes; specs without the marker pass.
- Approval is bound to the normative specification content by a SHA-256 `spec_digest` (over
  `intent.md` or `brief.md`, `architecture.md`, `tasks.md`, `grill.md` and `contracts/*.md`, with
  volatile lifecycle frontmatter, `review.md`, task markers and the brief `State:` line excluded),
  stamped by `record`, `review --scope`, `finalize` and the manual `status <spec> approved` path.
  `APPROVAL_STALE` is critical in `check` and `check --gate` when the content changed after
  approval; `APPROVAL_NOT_BOUND` warns for an approved legacy specification with no digest.
  `start` refuses `E_APPROVAL_STALE`, `exec start` blocks with reason `approval-stale` (guard check
  `approval-fresh`), and `start` now also requires a non-mechanical `APPROVED` text round whenever
  `spec_digest` is present (`E_INDEPENDENT_REVIEW`); legacy specifications without a digest keep
  their old acceptance.
- `record` and `review --scope` refuse to record fields from a `- mechanical: true` round
  (`E_RECORD_MECHANICAL_ROUND`); `finalize` keeps writing its own mechanical round through the
  internal `allowMechanical` option.
- `stage <spec> <stage> --reopen --note "<why>"` on an `approved` or `in-progress` specification
  sets `status: grilled` and clears `verdict`, `reviewed`, `reviewer`, `blockers`, `scope`,
  `agreed_by`, `agreed_at` and `spec_digest` in addition to resetting stages, giving one documented
  path to edit and re-approve an approved specification.
- Approval-time proof checks (`finalize`, `close`, `gate` and `record`) no longer defer a proof
  file an open task declares in `Outputs:`: the file and its fragment must exist before approval.
  A `(check: cmd: ...)` proof that names a local repo-relative script which does not exist is
  `INTENT_CHECK_CMD_FILE_MISSING` (critical, blocking approval); a command naming no local file
  such as `npm test` still passes. The plain authoring `check` keeps its open-task deferral.
- Semantic review and authoring guidance require proofs that can fail: behaviour criteria must open
  a real executable check or test; source-text grep/regex checks, worker-authored check scripts that
  cannot fail, missing or zero-test `(check: cmd: ...)` scripts, and `_Tests: no` with only
  `(observable: ...)` are blockers; every non-optional task needs `_Verify:` exercising the
  behaviour; `owner semantic review still pending` can never be an approval note.

## 0.5.0 - 2026-12-17

### Routing (V12)
- Free-text intent routing by the agent: the entry skill applies a general decision table in any
  language (defect/bugfix/repair -> `fix`, bounded change inside an existing contract -> `task`,
  new behaviour/contract/wide change -> `spec`, state/review/continue/close/check -> their verb),
  derives a slug, prints `verb slug - ok? (or name another verb)` and creates nothing before the
  one answer. A typed `speclevel <verb> <argument>` and its slash command stay exact and ask
  nothing.
- `speclevel resolve` remains the deterministic helper and explanation tool; the phrase table adds
  Russian defect words (`баг`, `ошибка`, `исправь`, `почини`, `фикс` and forms) to its keyword
  rows.

### Authoring and proof parity (V7–V11)
- `finalize <spec> --agreed-by <id> --reviewer <name> --notes <text>` records one clean
  autonomous round: the `APPROVED` text round with its warn count, the stage fields and the
  approval fields in one call, over a green tree; a closing-critical proof finding blocks it.
- Proof parity: `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING`,
  `INTENT_CHECK_TEST_MISSING` and `INTENT_CHECK_UNNAMED` are judged alike by the authoring check,
  `finalize`, `close` and `check --gate` (wrapped check values are unwrapped; a closing-critical
  warning is never accepted as a finalizable warning).
- Advisory warnings: an exit-0 check with ordinary warnings or info goes straight to `finalize`;
  the three quality-critical warnings (`CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`,
  `EDGE_MATRIX_UNSTATED`) allow exactly ONE targeted fix pass and one more check before
  finalizing even if warnings remain; a critical reopens one fix turn. The flow applies the same
  rule and exposes `flow.warnings` (`record` default, or `block`).
- Authoring quality: compact edge/acceptance matrix with general behaviour categories, real
  boundary rows, evidence-bearing Constitution Check, one row per source sentence, contract
  `Criterion` column hint; the light UI/DOM + data-model contract (state-to-view mapping, format
  invariant, empty vs all-done vs zero items, blank submit, last-item transition) and
  proportionate helper-based tests reusing existing render/TestBed/DOM helpers; bugfix DOM-flow
  guidance; one-write/no-trim advisory word guidance.
- `new` writes a fill-ready `blocks.txt` scaffold for the lane; `author --file` writes every
  artifact from it; `new --kind bug` scaffolds `type: bug` with `## Diagnosis`.

### Execution and flow (V7–V12)
- `speclevel flow <slug>` scripted cycle: author, reviewer and worker roles, stage walk, human
  gate pause, guard receipts before every transition, a fresh reviewer per round and a fresh
  worker per task, ending at `close` and never calling `ship`.
- `speclevel exec` autonomous bounded-scope execution: fresh specialised implementer per task
  with the full approved specification guide and implementation slice, deterministic guards,
  baseline test-integrity comparison, worker criteria mapping cross-check, focused reviewer for
  risky tasks and one fresh final review; `speclevel-mcp` wraps the same commands.
- Closing verify cache and concurrent closing verify/check with the final review, phase timings,
  trimmed final-review packet, implementation-only worker packet (the authoring-session handoff
  was dropped), and git ls-files based baseline and graph scans.

### Docs and tests
- README rewritten as a front door for the released tool: 5-minute start path, how-to flows per
  lane, guards, execution modes, the top-findings troubleshooting table, and a qualitative
  comparison with Spec Kit and OpenSpec that quotes no benchmark numbers and links the dated bench
  documents and reports instead.
- Business graphs and prose (docs/business/01–11 and the index), docs/execution.md, glossary and
  the flow/closure bench notes updated to the V12 state; historical bench notes carry a dated
  status note.
- `test/readme.test.js` rewritten for the new README and the V12 facts; `test/docs.test.js`
  extended with the released-state, qualitative comparison and no-stale-comparison checks.

### Upgrading from 0.4.0
- Entry behavior changed: plain-language requests are routed by the agent through a general
  decision table (defect -> `fix`, bounded change inside an existing contract -> `task`, new
  behaviour or contract -> `spec`, state/review/continue/close/check -> their verb), printing
  `verb slug - ok? (or name another verb)` and creating nothing before the answer. A typed
  `speclevel <verb> <argument>` or its slash command runs exactly that verb and asks nothing;
  `speclevel resolve` remains the deterministic helper.
- New verbs `finalize`, `exec` (`start`, `status`, `resume`, `cancel`, `fix-tasks`, `context`) and
  `flow`, the `speclevel-mcp` binary, and `new --kind bug`. `check --all` and the proof-parity rules
  apply in `check`, `finalize`, `close` and `check --gate`. Run `speclevel update` to refresh the
  installed skills and integration files in an existing project.

## 0.4.0 - 2026-12-15

The deterministic orchestration core, resolvable proof references and zero first-pass fix rounds.

### Orchestration (`speclevel run`)
- New `run` verb drives the ready tasks of one specification sequentially through a configured
  runner adapter; it never calls a model, never dispatches in parallel (`concurrency` is validated
  as `1`) and leaves task markers and bookkeeping to `claim` and `done`.
- Per-machine configuration in `.speclevel/orchestration.json` (`version: 1`, ignored by `init`
  together with `.speclevel/runs/`): `isolation` (`workspace`/`task`/`worktree`), `roles.worker`
  (`manual` or `command` argv without a shell, optional `model`/`agent`/`effort` variables, `env`,
  `timeoutSec`, `attempts`, `preflight`, `readOnly`), optional `roles.reviewer`, `verify` and
  `humanGate`; validation failures are `E_CONFIG` with exit 2.
- Runner contract: task spec, role, attempt, claim base, prompt file and result file travel through
  `SPECLEVEL_*` environment variables and temp files, never argv; result JSON is validated and
  `claim`/`done` own the commits; run events are written to `.speclevel/runs/*.jsonl`.
- Evidence is derived from the task's declared write set, with `E_SCOPE_VIOLATION` for a path outside
  it; claim/done/release take a bookkeeping lock; `plan --json` exposes `writeSet`, `conflictGroup`
  and `parallelSafe`, treating shared/generated paths as conflicts by default.
- Documentation in `docs/business/10-orchestration.md` and `assets/orchestration.example.json`.

### Checks
- Proof references resolve recursively: `(check: N.M)` in a criterion and in an edge-matrix or
  boundary-table cell is allowed and follows criterion N.M's own concrete `(check: <path> > <fragment>)`,
  `(check: cmd: ...)` or `(observable: ...)` with cycle protection; a concrete check must name an
  existing file containing the fragment (open-task `Outputs:` deferral still applies); `cmd:` and
  `observable:` are terminal.
- A proof token also accepts comma-separated criterion ids in one token: `(check: 2.2, 2.4)`; every
  id resolves recursively with cycle protection, and any unresolved id is `PROOF_REF_UNRESOLVED`;
  works in criteria and edge-matrix or boundary-table cells.
- Boundary-table `after` column keeps the canonical words `resets`, `keeps`, `navigates`,
  `unchanged` and also accepts the equivalent `defaults to <value>` / `defaults <value>`.
- `CLAIM_UNBOUND`: an unbound paragraph that names only closed-set values already anchored by a
  `(bound: ...)` or `(check: ...)` paragraph in the same artifact does not warn; values unanchored
  anywhere still warn.
- New `PROOF_REF_UNRESOLVED` for an unknown criterion id, a cycle, a missing file or a missing
  fragment (warn in authoring `check`, critical in `close` and `check --gate` regardless of `evidence:
  optional`); the direct criterion codes (`INTENT_CHECK_UNNAMED`, `INTENT_CHECK_FILE_MISSING`,
  `INTENT_CHECK_TEST_MISSING`) escalate the same way at `close` and `--gate`.
- `ALGORITHM_IN_PROSE` never fires on numbered acceptance items under `## Acceptance` (light brief)
  or `#### Acceptance Criteria` (heavy intent); only numbered procedure steps outside acceptance
  headings count.
- `BINDING_UNRESOLVED`: `(bound: <path>::<symbol>)` for a path declared in the plan's `Outputs:` is
  valid while the file does not exist yet; once the file exists its exports are checked as before.
- `PROSE_PATH`: a slash token is path-shaped only with an extension on the last segment, a backslash,
  a leading `./`, `../` or `~/`, three or more segments, or a path present in the tree; a two-word
  pair such as `disabled/enabled` is prose (guidance prefers `enabled or disabled`).
- A no-error contract keeps `## Errors` with one `none` row (`| none | ... | 0 |`); a `source:`
  clause containing a pipe uses escaped `\|` in its table cell — inside or outside backticks — and
  resolves; a leading UTF-8 BOM is stripped on read, and `new --source-file <path>` / `--source -`
  strip one from the request too.
- `ARCH_UNREFERENCED_CONTRACT`: the architecture `## Contracts` section names `contracts/<domain>.md`
  relative to the specification directory; the prefixed `specs/<slug>/contracts/<domain>.md` spelling
  is accepted and normalized for reference matching; `(bound: <path>)` paths are repository-root
  paths.
- `BOUNDARY_UNSTATED`: an `E_` code appearing only inside a `(check: ...)` / `(observable: ...)` proof
  does not trigger the boundaries-table requirement; one in the criterion body does. A criterion
  naming any `E_` code, including an existing code named by a preservation requirement, requires a
  boundaries table on that requirement (`BOUNDARY_UNSTATED`). Every `E_` code a criterion names,
  including an existing code in a preservation criterion, must appear in a contract's `## Errors`
  table with its order and exit.
- Test-title fragment matching accepts an escaped quote (`item\'s` matches `item's`).
- Task path lines (`Files:`, `Outputs:`, `Inputs:`, `Modifies:`) accept backticked paths (preferred)
  or the same bare comma-separated list; `none` (or empty) declares an empty list.
- `source-clauses` normalization removes trailing punctuation before quote stripping and strips only
  a matching surrounding quote/backtick pair, so a sentence ending in inline code keeps its closing
  backtick (``default `normal`.``); escaped `\|` resolves inside backticks too.

### Skills and templates
- Grill: a recommendation must preserve every source clause; an exclusion quotes the clause it limits.
- Grill template: `Change.` lines name the requirement, criterion or contract line they changed.
- Tasks template: Constitution default is `- 1. pass` through `- 6. pass` (the shipped six; a custom
  register requires its own rule ids; answer `pass` or `waived: <reason>`). A contract with no error
  condition keeps the `none` row. Intent and architecture templates carry the enumeration guidance
  (`(bound: ...)`/`(check: ...)`) and `(check: cmd: ...)`; the architecture template marks Contracts
  names as spec-relative (`contracts/<domain>.md`) with `(bound: ...)` repository-root, and the intent
  template notes criterion-id source answers, existing `E_` rows in Errors, and mutating-verb edge
  matrices for UI/control and preserved-behaviour requirements.
- Light skill: bare `## Acceptance` item numbers in `_Requirements:` (`1, 2, 3`, never `1.1`),
  `State: open | claimed | done`, the exact Constitution form, and the slash-word guidance (`enabled
  or disabled`).
- Author skill: carries these first-pass pitfalls plus `--source-file <path>` as the documented form
  for quoted or JSON requests; source-clause answers are criterion ids (`1.1`), never requirement
  numbers; mutating-verb edge matrices include UI/control and preserved-behaviour requirements.
- Heavy acceptance criteria under `#### Acceptance Criteria` are markdown numbered list items
  (`1. ...`, `2. ...`); ids (`1.1`, `1.2`) are derived and never written as a prefix, and
  source-clause answers use those derived ids.
- Execute skill preflight: only read inputs (`Inputs:` and modified existing `Files:`) must exist
  before claim; paths a task will create on `Outputs:` are expected not to exist yet.
- Author: the `## Source Clauses` table answers every clause with the criteria that cover it; new
  behaviour is additive — an existing exported signal, method, function or field keeps its semantics,
  order and return shape unless the source sentence explicitly asks to change it; prefer a new field,
  method or computed (e.g. `orderedItems`) over redefining the existing collection. A preservation
  criterion says existing callers keep working unchanged, cites the existing test that already
  guards it, and adds one regression assertion only where none exists — never a duplicate copy test.
  The intent template carries a compact `control | label | states | placement | default` table only
  where the source names a user-visible control, and boundary rows treating `omitted` and explicit
  `undefined` as two inputs; refusal precedence is stated in the acceptance criterion text (and/or
  the contract's order), not only in a boundary matrix or grill.
- Review: asks for the source quote when an existing export changes semantics, order or return shape,
  requires a closed label set to be one exported constant or array imported by the component (not
  repeated), and requires a unique accessible name on repeated row controls (`Priority for <text>`,
  not the same `aria-label` on every row).

The wider quality experiment (per-cell concrete test mandate, assertion-quote trace, universal-claim
rule) was measured and not merged: two independent blind panels did not rank it above 0.3.0.

### Docs and tests
- README `## How it compares` rebuilt from measured runs with per-table provenance (zero/boost
  six-type re-run, v3r blind panel and gate, light-lane snapshots) and neutral facts, no promises.
- `test/docs.test.js` audits fenced `speclevel` commands and flags against the shipped verb table and
  all Mermaid diagrams for known codes and commands; the execution preflight and gate-reading
  diagrams were corrected to match the code.

## 0.3.0 - 2026-12-15

The step-model and verification release: the flow closed the measured holes of 0.2.0 (round count,
weight, lost context in the bundle) and added one-pass review discipline and a human gate at
requirements. See also the `## Migrating to 0.3` section of the README. On top of it, the v3 fixes
and the light lane: seven sharp edges the v3 bench exposed are closed, and the light lane gets its
own compact skill, lean templates and the measured light path.

### v3 fixes
- Seven sharp edges from the v3 bench closed.
- `GRAPH_FORWARD_CONSUMPTION`: existing base paths are wave 0 and no longer read as a forward
  consumption.
- Word triggers strip code (backticked spans, calls, identifiers and paths) before matching, so
  refactoring a method is not read as deleting data.
- `new --source-file <path>` and `--source -` read the request verbatim from a file or stdin,
  including quotes, commas and parentheses.
- `review --close` opens and accepts a closing round on a `done` specification; `close` writes the
  closing round itself from the last APPROVED text round.
- The deletion trigger skips deletion words used as nouns or action names (`a delete`, `delete
  action`); the strong verbs fire as verbs, `remove` needs a data object, and a deleted path in the
  diff always fires.
- `raise --kind heavy` scaffolds the full heavy artifact set from the shared lane table, preserving
  files already present.
- `n/a` is a vocabulary value, not a path, in the prose path check.

### Light lane
- `speclevel-light`: the compact light-lane skill for the short loop from `task` or `fix` to `close`,
  with the single human `requirements` stage and the light Constitution Check (rules 1, 3 and 4).
- One lifecycle writer for the light lane: `claim`, `done` and `release` rewrite the brief's
  `State:` line and its lifecycle frontmatter in the same commit; the last `done` moves the status to
  `done`.
- Light-lane heavy-rule gating: the light lane runs only its shared and light checks, skipping the
  heavy-only structural rules while the trigger table still refuses an understated light declaration.
- Single `requirements --human` stage: the human records the one light stage directly with
  `speclevel stage <slug> requirements --human --note "<why>"` in one call, with no `--agent` step
  first.
- Lean templates: headings and placeholders only, with the grammar living in the skills; `## Boundaries`
  is a first-class light-brief section.
- `_Tests` and task blocks keep their grammar in the skills; the shipped templates no longer carry a
  second copy.

### Checks, review and record
- `record --scope` compares against the checker's own scope requirement and refuses before writing
  (`E_RECORD_SCOPE_NARROW`); every honest spelling of `--scope` is accepted.
- `review` opens the text gate by moving a draft to `grilled` under the grill lock; one pass over the
  whole specification; `review --close` refuses `--scope`; `--json` output.
- Acceptance criteria may name the test that proves them (`INTENT_CHECK_UNNAMED`,
  `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`); coverage and test lines are blocking, and
  optional and docs tasks are exempt.
- The rule register is filled and the plan answers it; `--strict` turns every warning into a failure;
  `--gate` refuses to run without `--base`.
- New checkers: boundary tables (`BOUNDARY_UNSTATED`), criterion code names
  (`CRITERION_CODE_UNKNOWN`), contract symbols (`CONTRACT_SYMBOL_UNUSED`), duplicate literal sets and
  error codes (`DUPLICATE_LITERAL_SET`, `DUPLICATE_ERROR_CODE`), mojibake (`ENCODING_MOJIBAKE`),
  unlinked grill changes (`GRILL_CHANGE_UNLINKED`), and `RUN_REDUNDANT_CHECK`.
- `--help` on every verb, with every flag printed.

### Quality artefacts after the blind review
- `SOURCE_CLAUSE_UNCOVERED` (warn): the `## Source Clauses` table of `intent.md` answers every
  sentence of the verbatim `source:` request with a criterion id, an `out of scope: "<quote>"` mirrored
  in `## Out of Scope`, or a `grill: Q<n>`; comparison is tolerant of case, outer quotes and trailing
  punctuation, and an uncovered sentence is quoted in full.
- `EDGE_MATRIX_UNSTATED` (warn): every requirement whose acceptance criteria mutate state carries an
  edge matrix (`operation | empty | exhausted | position | repeat | interleave | failure`) whose edge
  cells are `n/a` or a behaviour with a named `(check: ...)` or `(observable: ...)` proof.
- `CONTRACT_ERROR_NO_CRITERION` (warn): every `E_` code in a contract's `## Errors` table is named by
  an acceptance criterion.
- The `intent.md` template and the requirement block ship both tables as live skeletons; the author,
  grill and review skills carry the derived-state rule (one owning pure function or selector named in
  the contract, no per-value special case) and the source-clause and edge-test review questions.

### Lifecycle, close and claims
- `close --self-review` closes in one command with a recorded reason; every refusal names the next
  call.
- `claim --next` in one call; a specification size guard (`SPEC_TOO_LARGE`); the attempts a task
  leaves; `plan` and `next` keep a task with an open marker ready when its outputs exist.
- `evidence: optional` is the default evidence mode; tests are an option a specification declares.
- The stage walk: `stage <spec>` one stage at a time with per-stage review and one human gate at
  requirements; `check --stage`; `E_STAGES_INCOMPLETE`; the `CLARIFY_OPEN` loop until clean;
  `author --file` writes all blocks in one file.

### Context and bundle
- The task bundle prints the whole requirement with the `(this task owns ...)` marker, the `source:`
  line, `Scope:` and `Modify:` lines, and the decisions recorded in `grill.md`.
- `init` prints a machine note on the result stream; a per-specification run log that the repository
  ignores.

### Robustness and speed
- One command closes (`flow/edges`); a repository's own `.opencode/specs` and `.kiro/specs` are not
  ours (`flow/scan`, the 0.3 change: `SPEC_OUTSIDE_ROOT` only for an explicit path outside the
  configured root); the round is recorded whatever its verdict, `grilled` is reachable, `resolve`
  reads the object, and the templates ship a usable register (`flow/reliability`).
- Tests: families folded into case tables and an in-process CLI bridge — 1029 tests, 985 pass, 44
  skipped, in about 18 seconds.

## 0.2.0 — 2026-12-12

- Agent detection and the install record; the `record` verb; seams; declared blockers and the
  frontier; the retro and the rejected register; the normal form; set binding.
- `review-light`: the light review mode beside the heavy one; the amend lane; business flow docs.

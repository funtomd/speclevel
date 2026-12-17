<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/lockup-dark.svg">
    <img src="assets/logo/lockup-light.svg" alt="speclevel" height="56">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/funtomd/speclevel/actions/workflows/ci.yml"><img src="https://github.com/funtomd/speclevel/actions/workflows/ci.yml/badge.svg?branch=funtomd/v8-runtime" alt="CI"></a>
  <a href="https://www.npmjs.com/package/speclevel"><img src="https://img.shields.io/npm/v/speclevel" alt="npm"></a>
  <a href="https://www.npmjs.com/package/speclevel"><img src="https://img.shields.io/node/v/speclevel" alt="node"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

<p align="center"><strong>Check the plan before an agent writes the code.</strong></p>

<p align="center">Spec-driven development for AI coding agents: a small checked specification, a deterministic CLI, and three ways to execute it — the manual agent path, autonomous <code>exec</code>, and scripted <code>flow</code>.</p>

> **Branch status — V12 snapshot, not yet released.** This README documents the code on branch
> `funtomd/v8-runtime` at commit `a585232` (17 Dec 2026). It is not yet merged to `master`
> (`245a491`), and npm `speclevel@0.4.0` (tag `v0.4.0`, 15 Dec 2026) lags the branch: npm 0.4.0 has
> no `finalize`, `exec` or `flow`, no V8–V12 authoring rules and no V12 free-text agent routing.
> The V11 benchmark numbers below apply only to the branch snapshot.

## Start here

The 5-minute path: install, set up the project, ask your coding agent in plain words.

```sh
npm i -g speclevel    # published 0.4.0 — lacks V12 routing, finalize, exec and flow
npx speclevel init
```

(`npx speclevel init` is the no-install first command.)

To try the V12 branch snapshot this README describes, use the checkout separately from npm:

```sh
git clone --branch funtomd/v8-runtime https://github.com/funtomd/speclevel.git
cd speclevel
git checkout a585232
npm link
```

`npm link` puts the checkout's `speclevel` on PATH; the skills call the binary by that name. In a project directory run `speclevel init`:

```sh
speclevel init
```

`init` detects the agent conventions (opencode, Claude Code, codex) and writes the workspace (`.speclevel/config.json`, `principles.md`, lane and profile data) plus the integration: eight skills per detected agent (`speclevel`, `speclevel-format`, `speclevel-author`, `speclevel-light`, `speclevel-grill`, `speclevel-execute`, `speclevel-review`, `explore-spec`), the `speclevel-review` subagent, `/speclevel`, `/speclevel-review` and one `speclevel-<verb>` slash command per verb where the convention has a command directory (opencode and Claude Code; codex uses `$speclevel` and the skills instead). The gate command isolates the review in a child session: opencode holds that isolation in the agent field, Claude Code in the command's own text, and codex, which lists no command directory, in neither, so its review starts in a new session by hand. Options: `--agent <convention>`, `--templates`, `--force`, `--dry-run` (`--dry-run` lists every planned file as `plan: created <path>`).

Then talk to the agent in plain words, in any language:

```text
You:    The duplicate task bug is back after refresh — fix it.
Agent:  fix duplicate-task - ok? (or name another verb)
```

The agent applies the entry skill's decision table, derives a slug, prints that one line and waits for one answer (`ok`, a corrected slug, or another verb). It creates nothing before the answer. After `ok` it runs `speclevel fix duplicate-task` and loads `speclevel-light`. A typed command such as `speclevel fix duplicate-task` or `/speclevel fix duplicate-task` runs exactly that verb and asks nothing.

## Why speclevel

- **A plan that contradicts itself is refused before code exists.** `speclevel check` reads the
  specification files and reports each defect as `<file>[:<line>] <CODE> <message>` with no model call and no network access; the same text gives the same findings on every run.
- **A contract comes before the code.** Every public interface carries its inputs, its outputs and
  a table of error codes with the condition that raises each one.
- **Every task leaves a record.** `claim` writes who took the task and when; `done` records the
  files it touched from the git diff; a `[M]` task is manual and no agent may claim or complete it.
- **A change after approval is a delta.** A deviation, an amendment or a scope change is its own
  small artifact with its own review, not a rewrite of the specification.
- **The checks are binding, the execution is optional.** `approved` needs a review round, an
  `APPROVED` verdict, zero blockers and an attestor; `start` re-runs `check` and refuses on a critical finding; `check --gate --base <ref>` refuses a diff that breaks those facts. Execute by hand through your agent, with `speclevel run`, with autonomous `speclevel exec`, or with the scripted `speclevel flow`.
- **Honest limits.** The binary never starts an agent and never calls a model. The structural half
  of a review is deterministic; the semantic half is a skill the reviewing agent runs, and `check` only catches what it encodes.

## How it compares

The fresh comparison is the V11 run (17 Dec 2026, report `spec-bench/RESULTS-comparative-v11.md`). Both columns ran the same stand: `todo-angular`, three task types (`feature`: priority with validation and UI; `light`: empty-state `aria-live`; `bugfix`: duplicate-text defect), the same task texts and one model, `opencode-go/deepseek-v4.1-flash` in a clean minimal OpenCode environment, base commits `2226056` (feature, light) and `73e6629` (bugfix). The `speclevel` column is the frozen V11 commit `21954e2`; the comparison column is lean Spec Kit 1.5.0 in split-agent mode. One run per type.

| V11 cell (tokens / minutes) | speclevel V11 | split-agent Spec Kit 1.5.0 | Delta |
| --- | --- | --- | --- |
| feature | 90,808 / 4.94 | 125,226 / 7.20 | −34,418 / −2.26 |
| light | 45,613 / 2.17 | 95,665 / 5.01 | −50,052 / −2.84 |
| bugfix | 72,268 / 5.05 | 110,613 / 5.96 | −38,345 / −0.91 |
| **total** | **208,689 / 12.16** | **331,504 / 18.17** | **−37.05% tokens / −33.08% wall** |

Blind quality review: 2 independent reviewers per type (6 runs) scored anonymised packets (X1/X2); 6/6 reviewers exited 0 and parsed on the first attempt; spec 15 + code 15 per type, 45 aggregate per measurement, 90 total.

| Blind review (points / 90) | speclevel V11 spec / code / total | split-agent Spec Kit spec / code / total | Delta total |
| --- | --- | --- | --- |
| feature | 14.00 / 14.25 / 28.25 | 13.00 / 14.50 / 27.50 | +0.75 |
| light | 14.75 / 15.00 / 29.75 | 14.25 / 14.25 / 28.50 | +1.25 |
| bugfix | 13.75 / 14.75 / 28.50 | 13.25 / 14.50 / 27.75 | +0.75 |
| **aggregate** | **42.50 / 44.00 / 86.50** | **40.50 / 43.25 / 83.75** | **+2.75** |

Other outcomes: 3/3 cells done with `close` ok, 0 guard fails, 3/3 reviews `APPROVED` on the first attempt with 0 blockers, criteria mapping 15/15. Tests passed: 63/63 for speclevel against 77/77 for Spec Kit (Spec Kit wrote more tests; that is not hidden here).

What the measurements show, with their limits:

- On this one repository and task set, in a single run per type, on one model and agent, V11 used
  37.05% fewer tokens and 33.08% less wall clock than split-agent Spec Kit 1.5.0, and scored +2.75 of 90 on the blind review (+0.75 feature, +1.25 light, +0.75 bugfix).
- These are single runs, not a guarantee for another repository. Token and wall figures depend on
  the clean minimal environment and the adapter configured for each tool. Spec Kit wrote more tests (77 vs 63) and has a broader ecosystem and longer history. Blind judge noise across rounds is about ±0.5–1.5 points on the aggregate of 90.
- The earlier single-session Spec Kit run is not the fair comparison and was replaced by the
  split-agent mode; only the split-agent numbers appear above. Raw reports: `spec-bench/RESULTS-comparative-v11.md` and `spec-bench/RESULTS-blind-v11-vs-spec-kit-split.md` (sibling `spec-bench` checkout).
- Historical numbers from V8–V10b and the 0.3.x era live in the sibling `spec-bench/RESULTS-*.md`
  reports with their own date and protocol labels; none is quoted here.

**OpenSpec (qualitative).** OpenSpec is an established spec-driven development option; it was not re-run under the split-agent V11 protocol, so it has no cell in the numeric tables above.

**Earlier snapshot — not directly comparable.** speclevel 0.3.0 vs Spec Kit 1.5.0 vs OpenSpec 2.4.0, six task types, protocol `PROTOCOL-v3.md`, model `deepseek/deepseek-flash` in opencode2, one run per type, report dated 14 Dec 2026, source `E:/my-projects/spec-bench/RESULTS-v3.md`. Older artifact versions, different model and a different six-type protocol: history only, never current evidence. No fresh OpenSpec comparison exists for V11.

## How to use it

### The entry: free text or a typed verb

Free text in any language is routed by the agent through a general decision table — not through a closed list of stored phrases:

| The request carries | Verb |
| --- | --- |
| a defect in existing behaviour: a bug, something broken, a regression or a crash, or a repair word or a "bugfix" in any language | `fix` |
| a small bounded change inside an existing contract | `task` |
| new behaviour, a new feature, a new contract, endpoint, schema, auth, money, migration, deletion or a wide change | `spec` |
| a question about state, a review, a continuation, a close or a check | the verb that names it: `status`, `review`, `go`, `close`, `check` |

The agent derives a slug from the subject, prints `verb slug - ok? (or name another verb)` and waits for the one answer (`ok`, a corrected slug, or another verb); only then does the typed verb run. **Nothing is created before the answer.** Conflicting signals are decided by what the person wants created versus repaired; a genuinely ambiguous request gets one bounded question listing the candidate verbs, with no default to the heavy route. A request never falls back to `new` or `spec` merely because no stored phrase matched.

`speclevel resolve "<text>"` is the deterministic helper and explanation tool: it reads the closed phrase table and keyword rows (including Russian defect words), prints the resolved line and the keyword that picked it, and writes nothing. It is not the only allowed mapping. A typed `speclevel <verb> <argument>` or `/speclevel <verb> <argument>` runs that verb and asks nothing; `/speclevel` with plain text follows the entry skill.

### The loop every flow shares

1. **Request and confirmation.** Free text gets the one question above; a typed verb starts at 2.
2. **Author in one pass.** Fill the scaffolded `blocks.txt` once in one write, then
   `speclevel author <slug> --file specs/<slug>/blocks.txt` and one `speclevel check specs/<slug> --all`.
3. **Findings.** Only a critical finding reopens one fix turn in the block that owns it. Exit 0
   with warnings or info is a successful pass: call `finalize` immediately, never rewrite blocks or re-run for ordinary warnings. The three quality-critical warnings — `CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED` — are advisory ordinary warnings and allow **one** targeted fix pass naming only their owning cells, sections or criteria, then one more check and finalize even if they remain; no second quality pass. The warn count is recorded visibly by `finalize`; the flow's `warnings` policy is `record` by default and blocks only under `block`.
4. **Proof parity.** `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING` and
   `INTENT_CHECK_TEST_MISSING` are critical in `check`; `INTENT_CHECK_UNNAMED` warns in the authoring check. All four block `finalize` and are critical at `close` and `check --gate`, so the same content passes or fails in check, finalize, close and the gate.
5. **Approve.** Either the one-call clean round
   `speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"` (records an `APPROVED` text round, stage fields and approval fields over a green tree), or the independent gate: `speclevel review <slug>` (which prints `review <slug> · <artifact> · run /speclevel-review <slug>`), the human says **"I agree with the specification"**, then `speclevel review <slug> --scope --agreed-by <you>` copies the round and moves `grilled -> approved` on `APPROVED` with zero blockers. `speclevel record <name> --scope <paths> --agreed-by <id>` copies the last review round for a hand-written round, and `speclevel status <name> approved` is the manual path for a review that lives outside the ledger; both apply the same locks, and a specification already past `approved` keeps the state the round found. The entry never approves without that sentence.
6. **Begin.** The human says **"begin"**, then `speclevel start <slug> --branch <branch>` moves
   the specification to `in-progress` and prints the wave batch. The entry never starts without that word.
7. **Tasks.** `speclevel claim <slug> --next --owner <agent-id>` claims the plan's next task and
   prints its bundle; work from the bundle; run the verification commands; `speclevel done <slug> <task>` records touched files in `evidence/<task>.json` and marks `[x]`, or `speclevel release <slug> <task> --reason "<why>"` returns it to `[ ]` when a command fails.
8. **Close, ship, archive.** With every task `[x]`, `speclevel review <spec> --close` is the
   optional closing read and `speclevel close <spec>` runs the five closing checks (it writes the closing round from the last `APPROVED` text round when none exists) and moves to `done`; `speclevel close <spec> --self-review --reason "<why>"` covers a solo run and `check --strict` fails on that record. `speclevel ship <spec> --commit <sha>` -> `shipped`; `speclevel archive <spec>` -> `archived`.

### The lanes, the trigger table and optional tests

A specification declares one of two kind values, `light` or `heavy`, read from the primary artifact's frontmatter:

| Lane | When | Artifacts |
| --- | --- | --- |
| **heavy** (`kind: heavy`, default) | new behaviour, a contract, money, auth, migration, deletion, or a wide change | `blocks.txt`, `intent.md`, `architecture.md`, `contracts/<domain>.md`, `tasks.md`, `grill.md`, `review.md`, `evidence/<n>.json`; later `amendments/NNN-<slug>.md`, `deviations.md` |
| **light** (`kind: light`) | a small bounded change inside an existing contract | `blocks.txt`, `brief.md`, `tasks.md`, `review.md`, `evidence/<n>.json`; optional `grill.md` |
| **bug** (`kind: bug`) | a defect in existing behaviour | the light set with `type: bug` and `## Diagnosis` on `brief.md` |

The trigger table in `src/lane/triggers.json` (diagram and prose in [`docs/business/02-lanes.md`](docs/business/02-lanes.md)) measures facts: a contract file, money words, auth words, migration words, a deletion verb or deleted path, or more than five touched paths. A light declaration whose facts fire a trigger is `KIND_UNDERSTATED` (critical under `check` and the merge gate); `speclevel lane <spec>` prints the facts and verdict and exits 0, and `speclevel raise <spec> --kind heavy` widens the lane. `speclevel new <slug> --kind light` preflights the source words and refuses a heavy trigger before writing.

Optional tests are a declared choice: `evidence: optional` is the default (an absent field reads as `optional`), where `_Tests:` and the `## Testing` and `## Seams` sections of `architecture.md` are not required; `evidence: required` makes them required; `_Tests:` reads `yes`, `no` or `mvp`. A `[M]` task is manual: no verb may claim, complete or release it, a code task blocked by one stops and names it, and `close` still requires `[x]` — a person edits that marker. The shipped `principles.md` register has six filled rules (the grammar accepts five to nine); a heavy plan answers all of them in `## Constitution Check` with one-line evidence, and a light brief answers the rules marked `(light)` (rules 1, 3 and 4 of the shipped register).

### Flow: first-time setup

Human request example: "Set up speclevel in this repository and wire it to opencode." The agent runs `speclevel init --agent opencode`; no confirmation question is asked when `--agent` is given (without it, `init` asks which conventions to install on a terminal). It prints one `<status> <path>` line per planned file starting with `created .speclevel/config.json` and writes the integration described in Start here; run `speclevel init --dry-run` to read that list first. The managed `.gitignore` block keeps run state out of commits; `--templates` is the opt-in that also writes a project copy under `specs/_template/` (skipped by discovery).

### Flow: bugfix

- **Human request:** "The duplicate task bug is back after refresh — fix it." → agent prints
  `fix duplicate-task - ok? (or name another verb)`, waits for `ok`, runs `speclevel fix duplicate-task` (`speclevel-light`, bug scaffold), creating nothing before the answer.
- **Artifacts (light/bug):** `brief.md` (`kind: light`, `type: bug`, `State: open`, `## Behaviour`, `## Acceptance`, `## Acceptance Matrix`, `## Boundaries`, `## Out of Scope`, `## Verification`, `## Diagnosis` with `- Command:`, `- Exit:` non-zero and `- Observed:`), `tasks.md`, `blocks.txt`. A bug brief with no failing command is `BRIEF_DIAGNOSIS_MISSING` under `check` and `E_DIAGNOSIS_MISSING` at `claim`; an exit 0 is `BRIEF_DIAGNOSIS_PASSES`, missing observed output `BRIEF_DIAGNOSIS_NO_OUTPUT` (warn). The grill asks only questions that change the brief; a light round may write `Questions: none — <reason>.`.
- **Tests when present:** proportionate and helper-based — the reported repro failing pre-fix,
  boundary variants (trim, blank, duplicates), duplicate/independent items (removing one leaves the other), rejected/blank input leaving state unchanged, id preserved, repeated toggles or counters. Reuse existing render/TestBed/DOM helpers, append focused tests to the existing test file, leave baseline lines untouched; a UI-flow bug ticks or removes the duplicate through the rendered DOM, not only store calls.
- **Handoff and end:** the shared loop — `check --all`, `finalize` (or `review` + "I agree with
  the specification" + `review --scope --agreed-by`), "begin", `start <slug> --branch <branch>`, `claim <slug> --next`, work, verification, `done`; then `review <spec> --close` (optional), `close`, `ship --commit`, `archive`.

### Flow: light task

- **Human request:** "Show the remaining count under the list with `aria-live`." → `task remaining-count - ok? (or name another verb)`; after `ok`, `speclevel task remaining-count`.
- **Artifacts (light):** `brief.md` (`Questions: none — <reason>.` or `grill.md`), `tasks.md`
  (`_Requirements:` lists bare `## Acceptance` item numbers `1, 2, 3`, never `1.1`), `blocks.txt`.
- **When UI is touched:** `## Behaviour` states an explicit UI/DOM + data-model contract from
  actual behaviour — state-to-view mapping, element/placement/classes/attributes (for example `aria-live`), a count/remaining text formatting invariant (exact or normalized/trimmed), view-state/rounding edges, empty vs all-done vs zero items (`items.length==0`), blank/whitespace submit, the last-item transition and unchanged existing behaviour. `## Boundaries` rows are real behavioural rows (`| input | normalize | refusals (in order) | after |`), never filler `none`/`none`. Tests reuse an existing render/TestBed/DOM or harness helper, never duplicate an equivalent, append focused tests to the existing file (a new file only when clearly needed), keep the diff compact and proportional and assert normalized/trimmed text or DOM structure.
- **Handoff and end:** the shared loop — `check --all`, `finalize` or `review` + "I agree with the
  specification" + `review --scope --agreed-by`, "begin", `start`, `claim --next`, work, `done`, optional `review --close`, `close`, `ship`, `archive`.

### Flow: heavy feature

- **Human request:** "Add task priority with validation, stable ordering and a UI control." →
  `spec task-priority - ok? (or name another verb)`; after `ok`, `speclevel spec task-priority` and the `speclevel-author` skill runs `new`, `author <slug> --file specs/<slug>/blocks.txt`, `check specs/<slug> --all`, `finalize ...`.
- **Grill and artifacts:** `grill.md` holds at least three answered questions (`Q`,
  `Recommended`, `Answer`, `Change`); at most four questions per round; recommendations preserve every source clause; a `**Change.**` line names the requirement, criterion or contract line it changed (`GRILL_CHANGE_UNLINKED` otherwise). Heavy artifacts: `intent.md` (verbatim `source:`, `## Source Clauses` one row per source sentence, requirements with numbered criteria and proofs, edge matrices for mutating requirements, boundaries tables, `## Out of Scope`, optional opt-in `## Fact Register` for high-risk specs), `architecture.md` (components, data model, error model, verification, `## Contracts` naming `contracts/<domain>.md`, `## Testing`/`## Seams` under `evidence: required`), `contracts/<domain>.md` (interface, inputs, outputs, `## Acceptance Matrix`, `## Errors` with `Criterion` column), `tasks.md` (blocks with `Files:`, `Outputs:`, `Inputs:`, `Modifies:`, `_Type:`, `_Requirements:`, `_Tests:`, `_Verify:`, wave graph, `## Constitution Check`), `grill.md`, `blocks.txt`, `review.md`.
- **Handoff and end:** the shared loop — `check --all`; `finalize`, or independent `review <slug>`
  (one read-only pass over every artifact and contract) + "I agree with the specification" + `review <slug> --scope --agreed-by`; "begin"; `start <slug> --branch <branch>` (refuses `E_STAGES_INCOMPLETE` until every stage is at its level; `speclevel stage <spec>` prints the stage table — heavy walks `intent`, `requirements`, `clarify`, `design`, `contracts`, `tasks`, only `requirements` asks the human by default, `finalize` records the fields); `claim --next --owner <agent-id>` prints the requirement blocks, architecture sections, contracts, task block and verification commands; work; `done`; optional `review --close`; `close`; `ship --commit`; `archive`.

### Flow: refactor

A small bounded refactor inside the existing contract is `task` (light); one that touches more than five paths, a contract, money, auth, a migration or a deletion is `spec` (heavy). Human request: "Move task persistence into `tasks.reducer.ts` without changing behaviour." → `task tasks-reducer - ok? (or name another verb)` or `spec tasks-reducer - ok? ...`; `speclevel lane <spec>` prints the facts and fired triggers behind the choice. Artifacts are the chosen lane's set; a preservation criterion says existing callers keep working unchanged, cites the existing test that already guards it, and adds one regression assertion only where none exists — never a duplicate copy test; new behaviour is additive (an existing export keeps its semantics, order and return shape unless the source asks to change it). Then the shared loop: `check --all`, `finalize` or `review` + "I agree with the specification" + `review --scope`, "begin", `start`, `claim --next`, work, `done`, optional `review --close`, `close`, `ship`, `archive`.

### Flow: legacy repository baseline

Human request: "Bring this existing service under speclevel; write a specification from the code that is already here." Typed (no routing question): `speclevel baseline billing`. `baseline` scans the real project tree and scaffolds `specs/billing/` from the code that exists: `architecture.md` carries a components inventory from the real tree followed by exported symbols and schema files; the rest of the heavy skeleton starts red under `check`. Fill it with the usual grill and author loop (`author billing --file specs/billing/blocks.txt`, `check specs/billing --all`, `finalize` or `review` + "I agree with the specification" + `review --scope`), then "begin", `start billing --branch <branch>`, `claim billing --next`, work, `done`, optional `review --close`, `close`, `ship`, `archive`. The target directory must be free (or `--force`); `--dir` names another project root.

### Flow: amending an approved specification

A change after approval takes one of three routes (`speclevel raise` picks the artifact):

- **Deviation** (`raise <spec> --kind deviation`): a local implementation choice changing no
  observable behaviour; appends a numbered entry to `deviations.md`, gates nothing by itself, but an open deviation naming a task blocks `done`.
- **Amendment** (`raise <spec> --kind amendment`): a behaviour, contract or boundary change inside
  the same specification; opens `amendments/NNN-<slug>.md` for delta review. Set its frontmatter `status` to `approved` or `rejected` (no command writes the middle values), then `speclevel amend apply <spec> <n>` lands it in one commit: revision +1, named tasks reopened, new tasks appended as a final wave, amendment `applied`. An open amendment blocks `done`, `ship`, `archive`.
- **Scope change** (`raise <spec> --kind scope-change --as <new>`): creates the new specification
  and marks the old one `superseded` with `superseded_by`.

Then continue the shared loop: reopened tasks go back through `claim`/`done`, `close`, `ship`, `archive`.

### Reading and guards

Read-only verbs write nothing: `list`, `show <spec>`, `status <spec>` (no state), `plan <spec>`, `next <spec>`, `lane <spec>`, `context <spec> <task>`, `resolve <text>`, `schema`, `exec status`, `exec context`. They answer "where does the work stand" without moving it: `speclevel list` and `speclevel status <spec>` are the deterministic state report and `speclevel next <spec>` is the step command — both read the files and call no model.

| Guard | Refuses with | What it reads |
| --- | --- | --- |
| `review <spec>` / `status <spec> grilled` | `R_GRILL` (`GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`) | heavy `grill.md` has at least three answered questions; light records its round in the brief or `Questions: none — <reason>.` |
| `review <spec> --scope --agreed-by <id>`, `record`, `finalize` | `R_NOT_GRILLED`, `R_NOT_REVIEWED`, `R_BLOCKERS`, `R_NO_ATTESTATION`; `finalize` also `E_FINALIZE_CHECK` | a round in `review.md`, `verdict: APPROVED`, `blockers: 0`, an attestor, and a green `check --all` tree |
| `start <spec> --branch <branch>` | `R_APPROVED`, `E_STAGES_INCOMPLETE`, `R_CHECK`, `E_NO_BRANCH`, `E_NO_PLAN` | status approved (or already in-progress), stage walk complete, `check` reports no critical finding |
| `claim --next` / `done` / `release` | `E_NOT_STARTED`, `E_TASK_CLAIMED`, `E_TASK_FOREIGN`, `E_TASK_STATE`, `E_TASK_MANUAL`, `E_DIAGNOSIS_MISSING`, `E_AMEND_OPEN`, `E_DEVIATION_OPEN`, `E_DIRTY` | marker state, owner, manual `[M]`, the bug diagnosis, open amendments or deviations |
| `close <spec>` | `E_CLOSE_OPEN_TASKS`, `E_CLOSE_NO_EVIDENCE`, `E_CLOSE_CHECK`, `E_CLOSE_VERDICT` | every task `[x]`, evidence per done task, `check` 0 critical including proof parity, an `APPROVED` closing round |
| `check --gate --base <ref>` | `GATE_NOT_APPROVED`, `GATE_OPEN_BLOCKERS`, `KIND_UNDERSTATED`, `RECORD_SCOPE_NARROW`, `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`, `INTENT_CHECK_UNNAMED` | touched specifications are approved/shipped, blockers 0, lane facts support a light declaration, scope covers the artifacts, every proof resolves |
| `ship --commit <sha>` / `archive <spec>` | `E_TRANSITION`, `E_BAD_COMMIT`, `E_GIT`, `E_AMEND_OPEN`, `E_ARCHIVE_BLOCKED` | status `done`, the commit resolves, no unsettled amendment, archive facts |

`check` exits 1 only when a finding fails the run (`--fail-on`, default critical); ordinary warnings and info exit 0. `--strict` makes any warning fail the run, and under `--gate` every finding on a touched specification fails. Details: [docs/business/07-reading-and-gates.md](docs/business/07-reading-and-gates.md).

### Execution modes

| Mode | What happens | Command | Details |
| --- | --- | --- | --- |
| **Manual agent path** | your agent follows the installed skills and calls the verbs; `go <spec>` loads `speclevel-execute` for an approved plan; `claim` prints the bundle, `done` fills evidence | `speclevel go <spec>` | [docs/business/05-execution.md](docs/business/05-execution.md) |
| **Sequential runner** | `run` drives ready tasks through `.speclevel/orchestration.json` roles (`manual` or `command` argv); it never calls a model, concurrency is 1; `claim` and `done` own markers and commits | `speclevel run <spec>` | [docs/business/10-orchestration.md](docs/business/10-orchestration.md) |
| **Autonomous `exec`** | bounded scope (`spec`, `wave:<n>`, `task:<n>`); a **fresh specialised implementer per task with the full approved specification guide** and an implementation slice; deterministic guards (write set, base/after verify, test-integrity baseline, criteria mapping cross-check), a focused reviewer over risky tasks and one fresh final review with full spec and whole-spec diff; `APPROVED` closes to `done` | `speclevel exec start <spec> --scope wave:1` | [docs/execution.md](docs/execution.md) |
| **Scripted `flow`** | one command runs authoring, stage walk, human gate pause, text review, the task loop and `close` on guard receipts; author/reviewer/worker roles; fresh reviewer per round, fresh worker per task; ends at `close` and never calls `ship` | `speclevel flow <spec> --source "Add billing invoices" --kind heavy` | [docs/business/11-flow.md](docs/business/11-flow.md) |

The manual path — the skills and the individual verbs — is unchanged. `exec` and `flow` record guard receipts and events in `.speclevel/runs/<runId>.jsonl`; `exec` keeps its status at `.speclevel/exec/<spec>/status.json`. No execution mode hands an authoring session to a worker: `exec` and `flow` start a fresh implementer session with the complete approved specification guide plus the implementation slice for the task.

### Troubleshooting: top findings and next commands

| Finding / symptom | Level | Next step |
| --- | --- | --- |
| `GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`, `R_GRILL` | critical / refusal | answer heavy `grill.md` or write `Questions: none — <reason>.` in a light brief, then `speclevel status <spec> grilled` |
| `R_NOT_GRILLED`, `R_NOT_REVIEWED`, `R_BLOCKERS`, `R_NO_ATTESTATION` | refusal | `speclevel review <spec>`, then `speclevel review <spec> --scope --agreed-by <you>`; or `speclevel finalize <spec> --agreed-by <id> --reviewer <name> --notes "<why>"` after a clean `check --all` |
| `R_CHECK`, `E_STAGES_INCOMPLETE` | refusal | `speclevel check specs/<spec>` and fix the critical; `speclevel stage <spec>` names the waiting stage and its signing command |
| `CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`, `EDGE_MATRIX_UNSTATED` | warn (advisory) | one targeted fix pass on the named cells, sections or criteria, one more `check --all`, then `finalize` even if warnings remain |
| `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`, `INTENT_CHECK_UNNAMED` | critical (unnamed warns at authoring check) | fix the proof to `(check: <file> > <test fragment>)`, `(check: cmd: <command>)` or `(observable: <text>)`; blocks `finalize`, `close` and `check --gate` |
| `KIND_UNDERSTATED` | critical | `speclevel raise <spec> --kind heavy` or change the facts; `speclevel lane <spec>` names the fired triggers |
| `LIFECYCLE_STATUS_DRIFT` | warn | `speclevel close <spec>` once every task is `[x]` |
| `E_CLOSE_OPEN_TASKS`, `E_CLOSE_NO_EVIDENCE` | refusal | finish the open task with `claim`/`done`; `done` writes `evidence/<task>.json` |
| `BRIEF_DIAGNOSIS_MISSING`, `BRIEF_DIAGNOSIS_PASSES`, `E_DIAGNOSIS_MISSING` | critical / refusal | record a real failing command with its non-zero exit and observed output in `## Diagnosis` |
| `E_TASK_MANUAL`, `E_TASK_CLAIMED`, `E_DIRTY` | refusal | a person edits the `[M]` marker; `speclevel release <spec> <task> --owner <id> --reason "<why>"` or wait for the owner; commit or clear unrelated changes |
| `TASK_ALREADY_IMPLEMENTED` | info | informational only; the marker decides the task state |

## Commands

One closed verb table; `speclevel --help` prints it and `speclevel <verb> --help` prints one verb's usage and flags.

```sh
speclevel init
speclevel new demo --kind heavy
speclevel spec demo
speclevel task demo
speclevel fix demo
speclevel author demo --file specs/demo/blocks.txt
speclevel check specs
speclevel schema light
speclevel list
speclevel show demo
speclevel review demo
speclevel stage demo
speclevel finalize demo --agreed-by you --reviewer speclevel-review --notes "clean round"
speclevel record demo --scope intent.md --agreed-by you
speclevel plan demo
speclevel next demo
speclevel go demo
speclevel status demo
speclevel start demo --branch feature/demo
speclevel ship demo --commit <sha>
speclevel close demo
speclevel archive demo
speclevel baseline demo
speclevel lane demo
speclevel raise demo --kind amendment
speclevel add demo task
speclevel amend apply demo 1
speclevel claim demo 3
speclevel done demo 3
speclevel release demo 3
speclevel context demo 3
speclevel resolve "write a spec for billing"
speclevel update
speclevel retro demo
speclevel run demo
speclevel flow demo --source "Add billing invoices" --kind heavy
speclevel exec start demo --scope spec
```

`speclevel-mcp` wraps the same exec/context commands as a closed, versioned MCP tool set over stdio or HTTP; see [docs/execution.md](docs/execution.md).

## Exit codes

| Exit | Meaning |
| --- | --- |
| 0 | The command did what was asked; for `check`, no finding that fails the run (`--fail-on`, or any warning under `--strict`) |
| 1 | `check` found a finding that fails the run, or a refusal that is not a fault (`E_SPEC_EXISTS`, `E_TRANSITION`, `E_TASK_CLAIMED`, `E_DIRTY`, `R_*`, `D_*`, `E_CLOSE_*`, `E_STAGE_*` and other state refusals) |
| 2 | An execution error, such as a usage error, a missing path or an unwritable file |

## The worked example

[`examples/todo-cli/`](examples/todo-cli/) is a finished specification and the code that implements it: one command-line task list, written in Russian, with its intent, its sole public contract, its plan, its question log and its review. Its commands (`node src/cli.js add "<text>"` etc.) match the shipped source and its tests pass 18/18. A light brief, its plan and its closing round are in `examples/todo-cli/specs/fix-order/`.

## Docs and graphs

The canonical diagrams and internals live in `docs/`; this README links them instead of repeating them:

- [docs/business/README.md](docs/business/README.md) — the whole loop and chapters 01–11:
  [01-user-and-routing.md](docs/business/01-user-and-routing.md), [02-lanes.md](docs/business/02-lanes.md), [03-authoring.md](docs/business/03-authoring.md), [04-lifecycle.md](docs/business/04-lifecycle.md), [05-execution.md](docs/business/05-execution.md), [06-delivery-and-changes.md](docs/business/06-delivery-and-changes.md), [07-reading-and-gates.md](docs/business/07-reading-and-gates.md), [08-gates-and-enforcement.md](docs/business/08-gates-and-enforcement.md), [09-stage-walk.md](docs/business/09-stage-walk.md), [10-orchestration.md](docs/business/10-orchestration.md), [11-flow.md](docs/business/11-flow.md).
- [docs/execution.md](docs/execution.md) — `speclevel exec` and `speclevel-mcp` reference.
- [docs/flow-bench.md](docs/flow-bench.md),
  [docs/flow-bench-results.md](docs/flow-bench-results.md), [docs/authoring-closure-bench.md](docs/authoring-closure-bench.md) — measured protocols and records for `flow` and authoring closure.
- [glossary.md](glossary.md), [principles.md](principles.md), [CHANGELOG.md](CHANGELOG.md) — term
  owners, the shipped rule register and the release history.

## Enable the pre-commit hook

The repository ships a pre-commit hook in `.githooks/` that runs the checkout's own `bin/speclevel.js check specs --fail-on=critical` and refuses the commit on a non-zero exit; when absent it prints a note and lets the commit through. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

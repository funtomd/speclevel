# Implementation Plan: speclevel-mvp

Mode: stabilize

## Overview

Bottom-up: package shell, primitives and the repository constitution, then the per-artifact checkers
in parallel, then assembly into `check` with its gate, then the writing commands, then the execution
layer — bundle, claiming with evidence, plan, run state, delegation — then the two skills, then the
example, the README and CI. Thirty-five tasks in ten waves, two to five parallel workers per wave. No
two tasks in one wave share a file; every cross-wave dependency is expressed by the wave, and every
ordering inside a wave is an explicit `after` edge.

## Tasks

- [ ] 1. Package shell, entry point and CLI dispatcher
  - Files: `package.json`, `bin/speclevel.js`, `src/cli.js`, `src/exit.js`, `src/version.js`, `test/cli.test.js`, `test/packaging.test.js`
  - ESM, `"type": "module"`, `bin: { "speclevel": "bin/speclevel.js" }`, `files: ["bin", "src", "assets"]`, `engines.node: ">=20"`, `"license": "MIT"`, no `dependencies` and no `devDependencies`, `scripts.test` = `node --test --test-concurrency=4`.
  - `bin/speclevel.js` is the shebang wrapper only; `src/cli.js` parses `argv`, handles `--help` and `--version` before the Node check, and dispatches the fourteen command forms with a lazy `await import()` per command, so a wave that has not landed yet cannot break the dispatcher.
  - `test/packaging.test.js` proves zero dependencies, `engines.node`, the MIT licence and the `LICENSE` file, the `npm pack --dry-run` contents, that every bare import is a `node:` builtin while relative imports stay inside `src/`, that no binding is imported, and that no file names an external harness. The last scan matches whole words with a path boundary and skips its own file, which holds the forbidden names as data — a bare substring search would flag the ordinary verb that introduces a module.
  - `.gitignore` gains `specs/*/.run.json` and `specs/*/.run.jsonl`.
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 16.1, 16.2, 16.3, 16.4, 24.2, 24.4_
  - _Tests: mvp_

- [ ] 2. Finding catalogue, finding model and report renderers
  - Files: `src/findings.js`, `src/render/text.js`, `src/render/json.js`, `test/findings.test.js`, `test/render.test.js`
  - `CATALOGUE` is the single source of codes and severities; `makeFinding(code, file, line, message)` takes the severity from the catalogue and ignores a caller-supplied one.
  - `createReport`, `addSpecResult`, `addGlobalFindings`, `sortReport` and `summarize` implement the order `spec` then `file` then `line` then `code`, the `global[]` bucket for results that belong to no spec, `ok === (summary.critical === 0)`, and no timestamp or absolute path anywhere.
  - `renderText` groups by `CRITICAL`, `WARN`, `INFO`, prints `<file>:<line> <CODE> <message>`, then `<n> specs, <c> critical, <w> warn, <i> info`; colour only when explicitly enabled and `NO_COLOR` is unset.
  - `renderJson` emits one line per object, so the caller can stream a stage event before the report.
  - _Type: backend_
  - _Requirements: 11.2, 11.3_
  - _Tests: mvp_

- [ ] 3. Config, filesystem helpers and spec discovery
  - Files: `src/config.js`, `src/fs-utils.js`, `src/checker/discover.js`, `test/config.test.js`, `test/checker/discover.test.js`
  - `readConfig` returns `{version:1, specsDir:"specs", agents:[]}` when the file is absent and throws `{code:"E_CONFIG"}` on invalid JSON or a non-string `specsDir`; `resolveSpecsDir` applies flag, then config, then `specs`, and rejects `..` and an absolute path.
  - `fs-utils` provides `readText`, `writeAtomic` (temp file plus rename), `isNonEmptyDir` and `mkParent`.
  - `discoverSpecs` treats a directory as a spec when its name does not start with `_` or `.` and it holds one of the six artifact kinds; it skips `draft` and `archived` unless `all` is set, reports `SPEC_EMPTY` at `warn` for a directory with no artifact, and `SPEC_NAME_IGNORED` at `info` for a spec-shaped directory it skipped by name.
  - _Type: backend_
  - _Requirements: 2.1, 3.4, 10.2, 10.3, 10.4_
  - _Tests: mvp_

- [ ] 4. Frontmatter and git helpers
  - Files: `src/frontmatter.js`, `src/git.js`, `test/frontmatter.test.js`
  - `parseFrontmatter(text)` returns `{fields, bodyStart, ok}` for a flat `key: value` block delimited by `---`; `setFields(text, patch)` rewrites only the block and returns every byte outside it unchanged; unknown keys are preserved.
  - A missing, unterminated or unparsable block returns `ok: false`, never a throw.
  - `src/git.js` exposes `resolveRef(cwd, ref)`, `commitOnly(cwd, paths, message)`, `changedSince(cwd, ref)` and `changedInCommit(cwd, sha)` over `node:child_process` with no shell; none of them mutates history beyond that one commit.
  - _Type: backend_
  - _Requirements: 17.1_
  - _Tests: yes_

- [ ] 5. Repository principles
  - Files: `principles.md`
  - Seven numbered rules, each with a `Check:` line: zero runtime dependencies, no external harness or toolkit named, a grilled decision log per specification, observable behaviour in requirements (review), no silent long operation (review), a stated condition per error code, specifications only under `specs/`.
  - The four mechanical rules name ids from the registry in `contracts/principles.md`; the review rules state the question the reviewer answers.
  - The file describes this product's own rules, so it names no external tool.
  - _Type: docs_
  - _Requirements: 31.1, 31.2_
  - _Tests: yes_

- [ ] 6. `intent.md` checker
  - Files: `src/checker/intent.js`, `test/checker/intent.test.js`
  - Findings: `INTENT_MISSING`, `INTENT_NO_SCOPE`, `INTENT_NO_NON_GOALS`, `INTENT_PLACEHOLDER`, `INTENT_VAGUE_TERM`, `INTENT_NONE_FOUND`, `INTENT_NO_AC`, `INTENT_AC_UNTESTABLE`.
  - The placeholder list and the vague-term list live in a single module that mirrors `contracts/spec-format.md`; neither may be extended inside the checker.
  - Requirement headings match `### Requirement <N>: <title>`; criteria are counted only inside `#### Acceptance Criteria`; a criterion is testable when it carries `(check: ...)` with a non-empty reference.
  - The function is pure: `{text, file}` in, findings out, no disk access, no throw.
  - _Type: backend_
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - _Tests: yes_

- [ ] 7. Architecture-to-contract link checker
  - Files: `src/checker/architecture.js`, `test/checker/architecture.test.js`
  - Findings: `ARCH_MISSING`, `ARCH_MISSING_SECTION`, `ARCH_UNREFERENCED_CONTRACT`, `ARCH_UNKNOWN_CONTRACT`.
  - Required sections match by heading prefix: Components, Data Model, Error Model, CLI Surface, Testing.
  - A contract reference is a backticked `contracts/<name>.md` path, so a path drawn inside a tree or a fenced block is not mistaken for a reference; a referenced file must exist, and every file in `contracts/` must be referenced.
  - _Type: backend_
  - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - _Tests: yes_

- [ ] 8. Contract file checker
  - Files: `src/checker/contracts.js`, `test/checker/contracts.test.js`
  - Findings: `CONTRACTS_EMPTY`, `CONTRACT_MISSING_SECTION`, `CONTRACT_NO_ERROR_TABLE`, `CONTRACT_BAD_TABLE`, `CONTRACT_ERROR_NO_CONDITION`.
  - The `## Errors` section runs to the next `## ` heading and may hold several tables; every table header must include `Code` and `Condition`; the Condition cell of every data row must be non-empty.
  - Table parsing tolerates alignment colons and escaped pipes; a row with too few cells is reported, not crashed on.
  - _Type: backend_
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - _Tests: yes_

- [ ] 9. Lifecycle checker
  - Files: `src/checker/lifecycle.js`, `test/checker/lifecycle.test.js`
  - Findings: `LIFECYCLE_NO_FRONTMATTER`, `LIFECYCLE_UNKNOWN_STATUS`, `LIFECYCLE_NO_BRANCH`, `LIFECYCLE_NO_COMMIT`, `LIFECYCLE_BAD_DATE`, `LIFECYCLE_UNKNOWN_VERDICT`, `LIFECYCLE_BAD_BLOCKERS`.
  - Invariants exactly as `contracts/lifecycle.md`: six states with ordinals, `branch` for `in-progress` and `shipped`, a sha for `shipped`, `archived` exempt, dates in `YYYY-MM-DD`, `verdict` in the closed vocabulary, `blockers` a non-negative integer.
  - An unknown state suppresses the field invariants for that spec: one clear finding beats four derived ones.
  - _Type: backend_
  - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6, 27.2, 27.3_
  - _Tests: yes_

- [ ] 10. Task marker parser and `tasks.md` checker
  - Files: `src/markers.js`, `src/checker/tasks.js`, `test/markers.test.js`, `test/checker/tasks.test.js`
  - `src/markers.js` is the single parser and the single writer of a task line: it returns `{number, marker, owner, manual, files, type, tests, refs, title, line}`, and `rewriteLine` changes exactly one line, preserving indentation, the optional `*` and the rest of the file byte for byte. It is created here, in the earliest wave that needs it, and every later consumer imports it.
  - Findings: `TASK_NO_TASKS`, `TASK_DUP_NUMBER`, `TASK_NUMBER_GAP`, `TASK_NO_FILES`, `TASK_NO_REQUIREMENTS_REF`, `TASK_UNKNOWN_REQUIREMENT`, `COVERAGE_UNCOVERED_REQUIREMENT`, `TASK_MALFORMED_CHECKBOX`, `TASK_STATUS`, `TASK_IN_PROGRESS`, `TASK_NO_OWNER`, `TASK_STALE_OWNER`, `TASK_NO_TYPE`, `TASK_NO_TESTS`.
  - Grammar as `contracts/spec-format.md`: marker in ` `, `~`, `x`; optional `*`; a title beginning `[M]` means manual; `Files:`, `_Type:` and `_Tests:` required per their vocabularies; `_Requirements:` accepting `N.M` and `N.Ma`.
  - Returns `{findings, markers, order}` so the graph checker, `plan` and the claim commands reuse one parse; coverage runs in both directions.
  - _Type: backend_
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 22.8, 22.9, 30.1_
  - _Tests: yes_

- [ ] 11. Wave graph checker
  - Files: `src/checker/graph.js`, `test/checker/graph.test.js`
  - Findings: the seventeen `GRAPH_*` codes from `contracts/findings.md`.
  - JSON is extracted by brace balance from the first `{` after the heading; an unclosed structure and an unparsable body are different findings, not one.
  - `after` edges are validated for shape, existence, self-reference, agreement with the wave order and cycles; `dependsOn` accepts a wave of another file as `warn` and rejects a cycle as `critical`.
  - Traversal is iterative or depth-guarded; identifiers compare as strings.
  - _Type: backend_
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_
  - _Tests: yes_

- [ ] 12. `grill.md` checker
  - Files: `src/checker/grill.js`, `test/checker/grill.test.js`
  - Findings: `GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`, `GRILL_NO_CHANGE`.
  - A question is `### Q<N>. <text>`; the block runs to the next `###` heading; `**Answer.**` must be followed by non-empty text and `**Change.**` must exist; the minimum is three.
  - _Type: backend_
  - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - _Tests: yes_

- [ ] 13. `review.md` checker
  - Files: `src/checker/review.js`, `test/checker/review.test.js`
  - Findings: `REVIEW_ROUND_OUT_OF_ORDER`, `REVIEW_ROUND_NO_VERDICT`, `REVIEW_ROUND_INCOMPLETE`.
  - A round is `## Round <N>`; numbers increase strictly; `- date:`, `- agent:` and `- verdict:` are read from the metadata list; the verdict vocabulary is `APPROVED`, `CHANGES REQUESTED`, `BLOCKED`.
  - A specification with no `review.md` produces no finding: a review is a step, not a precondition.
  - _Type: backend_
  - _Requirements: 26.6, 26.9, 26.10_
  - _Tests: yes_

- [ ] 14. Principles checker
  - Files: `src/checker/principles.js`, `test/checker/principles.test.js`
  - Findings: `PRINCIPLES_MISSING`, `PRINCIPLE_COUNT`, `PRINCIPLE_NO_CHECK`, `PRINCIPLE_UNKNOWN_CHECK`, `PRINCIPLE_VIOLATED`.
  - The registry of mechanical ids is a table in the module mirroring `contracts/principles.md`: `no-dependencies`, `no-provenance`, `grilled-log`, `error-conditions`, `spec-root`, `language-boundaries`. Each id is a small function returning pass or a reason string; `language-boundaries` walks the tree and fails on any character in U+0400–U+04FF outside `README.ru.md`, `docs/idea.ru.md` and `examples/`.
  - `PRINCIPLE_VIOLATED` carries the principle number, its title and the check id, so a failure points at a repository rule.
  - _Type: backend_
  - _Requirements: 31.3, 31.4, 31.5, 31.6, 31.7_
  - _Tests: yes_

- [ ] 15. Source reference checker
  - Files: `src/checker/refs.js`, `test/checker/refs.test.js`
  - Scans the project for the marker `spec: <slug>` with a word boundary, skipping `.git/`, `node_modules/`, `specs/`, `dist/`, `build/` and every dot-directory.
  - Findings: `REF_UNKNOWN_SPEC` at `critical` with `file:line`, `REF_ARCHIVED_SPEC` at `warn`, `REF_NONE_FOUND` at `info`.
  - Resolution reads only directory names plus each archived spec's status, so the scan never parses a whole specification to answer one question.
  - _Type: backend_
  - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5_
  - _Tests: yes_

- [ ] 16. Check orchestrator, `check` command and the merge gate
  - Files: `src/checker/index.js`, `src/checker/location.js`, `src/checker/gate.js`, `src/commands/check.js`, `test/checker/index.test.js`, `test/checker/location.test.js`, `test/commands/gate.test.js`
  - `checkSpec` concatenates the nine checkers in file order; `runCheck` applies `--fail-on`, `--all` and the draft/archived skip, and chooses the exit code.
  - `location.js` scans every dot-directory of the project root except `.git` and reports `SPEC_OUTSIDE_ROOT` at `critical`; `refs` and `location` findings go into the report's `global[]` bucket.
  - `gate.js` reads `git diff --name-only <base>`, resolves every path under `specs/` to a spec directory, and reports `GATE_NOT_APPROVED` or `GATE_OPEN_BLOCKERS` at `critical`; a diff that touches no spec passes.
  - The command prints a stage line before each stage and its outcome after, writes `.run.json`/`.run.jsonl` through task 28 when that module is present, and prints one JSON object per line for `--json`.
  - _Type: backend_
  - _Requirements: 1.5, 10.1, 11.1, 11.4, 11.5, 19.1, 19.2, 25.5, 27.4, 27.5, 27.6, 27.7_
  - _Tests: yes_

- [ ] 17. Bundled templates
  - Files: `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/templates/tasks.md`, `assets/templates/grill.md`, `assets/templates/contracts/example.md`
  - English, each file independent of an agent: comments explain what to fill and one example line shows every required element.
  - `intent.md` carries a frontmatter block with the six-state vocabulary and the review fields in a comment, `## Scope`, `## Non-Goals`, `### Requirement 1:` and `#### Acceptance Criteria` with a `(check: ...)` example.
  - `architecture.md` carries the six required sections including `## Data Impact` and names `contracts/example.md`; the contract template carries Interface, Inputs, Outputs and an error table with `Code`, `Condition` and `Exit`.
  - `tasks.md` carries the grammar with `Files:`, `_Type:`, `_Requirements:`, `_Tests:`, the three markers, an `[M]` example and a `## Task Dependency Graph` example; `grill.md` carries the `### Q1.` / `**Answer.**` / `**Change.**` skeleton.
  - Every field the author must replace carries a placeholder marker, so a fresh skeleton is deliberately red under `check`.
  - _Type: docs_
  - _Requirements: 2.2_
  - _Tests: no_

- [ ] 18. Agent conventions and skill payloads
  - Files: `src/agents/conventions.js`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `assets/agents/review.md`, `test/agents.test.js`
  - `AGENTS` holds three rows: `opencode` (`AGENTS.md`, `.opencode/skills`, `.opencode/agents`), `claude` (`CLAUDE.md`, `.claude/skills`, `.claude/agents`), `codex` (`AGENTS.md`, `.codex/skills`, `.codex/agents`).
  - `resolveConventions({cwd, agent})` implements `auto` (existing directory, all matches, `opencode` when none), an explicit id, `all` and `none`; `upsertManagedBlock` replaces only the text between the markers and leaves every other byte untouched.
  - `assets/agents/review.md` is the four-clause read-only instruction, now a pointer to the reviewing skill rather than the whole contract.
  - The three `speclevel/SKILL.md` files carry the same body: the six artifacts, the task markers and `[M]`, the wave graph, the verification section and the fourteen command forms.
  - _Type: backend_
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 13.1, 13.2, 13.3, 13.4_
  - _Tests: yes_

- [ ] 19. Fixture corpus and catalogue completeness
  - Files: `test/fixtures/**`, `test/fixtures.test.js`
  - At least one fixture per catalogue code, and the enumeration in this task is illustrative, not exhaustive: the test walks `CATALOGUE` and fails on any code without a producing fixture.
  - Each fixture directory holds the specification files plus `expected.json` with the expected codes and line numbers; the test compares sets, never message text.
  - Covers at minimum: duplicate number, gap, task without files, unknown requirement, uncovered requirement, claimed without owner, stale owner, manual task, two waves, wave cycle, `after` cycle, `after` against the waves, block order, broken JSON, unclosed braces, contract without a condition, unknown state, unknown verdict, bad blockers, `in-progress` without branch, `shipped` without commit, archived, unknown reference, archived reference, principle without a check, principle violated, review round out of order.
  - _Type: backend_
  - _Requirements: 11.6_
  - _Tests: yes_

- [ ] 20. `init` command
  - Files: `src/commands/init.js`, `test/commands/init.test.js`
  - Writes `.speclevel/config.json`, the five templates into `specs/_template/`, then the agent integration for each resolved convention: the managed block, the `speclevel` skill, the `execute-spec` skill and the `speclevel-review` skill; every planned file gets `created`, `unchanged`, `replaced` or `skipped`.
  - `--dry-run` prints the statuses prefixed with `plan:` and writes nothing, not even a directory; `--force` turns `skipped` into `replaced`; `skipped` is `warn` and does not change the exit code.
  - Specification artifacts are written only under `specs/`; an agent directory receives agent configuration only.
  - _Type: backend_
  - _Requirements: 2.3, 2.4, 2.5, 2.6, 13.5_
  - _Tests: mvp_

- [ ] 21. `new` command
  - Files: `src/commands/new.js`, `test/commands/new.test.js`
  - Validates the slug before building any path; guarantees no write outside `<specsDir>` for `..`, separators or an absolute name, and answers `E_BAD_NAME` with exit 2 and no write.
  - Creates `specs/<name>/` with the five authoring artifacts; a non-empty target without `--force` is `E_SPEC_EXISTS` and exit 1.
  - Template source is `specs/_template/` when complete, else `assets/templates/`; substitution is a single pass over `{{name}}` and `{{date}}`, unknown tokens preserved.
  - _Type: backend_
  - _Requirements: 3.1, 3.2, 3.3, 3.5_
  - _Tests: mvp_

- [ ] 22. Transition commands and the lifecycle guard
  - Files: `src/lifecycle.js`, `src/commands/transition.js`, `test/lifecycle.test.js`, `test/commands/transition.test.js`
  - One `transition({text, target, patch})` guard implements the eight steps of `contracts/lifecycle.md`; `status`, `start` and `ship` are thin wrappers over it, so no rule can exist in one command only.
  - Same state is a no-op `unchanged` with exit 0, except when the payload differs; a lower ordinal is `E_TRANSITION`; `ship` needs `in-progress`; `status` to `in-progress` is `E_NO_BRANCH`; `status` to `shipped` is `E_NO_COMMIT`; a malformed `--commit` is `E_BAD_COMMIT`.
  - The archive target runs the mechanical check in process and refuses with `E_ARCHIVE_BLOCKED` on any open non-manual task, any `critical` finding or a non-zero `blockers`, then writes `archived: <date>`.
  - The write updates `status`, `updated` and the archived date only, and exits 0 with `<name>: <from> -> <to>`.
  - _Type: backend_
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 19.3, 19.4_
  - _Tests: yes_

- [ ] 23. Context bundle builder and command
  - Files: `src/context.js`, `src/commands/context.js`, `test/commands/context.test.js`
  - `buildBundle({specDir, task})` returns the five sections of `contracts/cli.md`: governing requirement blocks, the overview plus every architecture section mentioning a listed file, only the contracts the task block names, the task block, and the verification commands.
  - The test fixture task names `contracts/cli.md` in its block, so the contract-selection path is exercised rather than assumed.
  - `--out <file>` writes the Markdown bundle and prints nothing; `--json` prints one object with the five keys; `E_TASK_NOT_FOUND` for an unknown number.
  - The function is pure over parsed text so the skill and the command produce byte-identical bundles.
  - _Type: backend_
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7_
  - _Tests: yes_

- [ ] 24. Claim, done and release with evidence
  - Files: `src/evidence.js`, `src/commands/claim.js`, `test/commands/claim.test.js`
  - `evidence.js` owns `specs/<name>/evidence/<task>.json`: `{task, owner, claimedAt, claimCommit, doneAt, files}`; it is created by `claim` and completed by `done`.
  - The three commands share one rule table over the marker parser from task 10; same-owner re-claim and repeated done or release are no-ops reported as `unchanged`.
  - Refusals: `E_TASK_CLAIMED`, `E_TASK_FOREIGN`, `E_TASK_STATE`, `E_TASK_MANUAL`, `E_NO_OWNER`, `E_DIRTY`, `E_GIT`, each leaving the files untouched.
  - Each change is committed through `commitOnly`, which stages the marker line and the evidence file only; `done` fills `files` from `git diff --name-only <claimCommit>`.
  - _Type: backend_
  - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 30.3, 30.4, 30.5_
  - _Tests: yes_

- [ ] 25. Delegation interface
  - Files: `src/delegation.js`, `test/delegation.test.js`
  - Exports the `Delegation` shape — `spawn`, `wait`, `collect` — plus the `TaskEnvelope`, `WorkerResult` and `TaskOutcome` typedefs, and `resolveBinding(env)` that returns `null` when no binding is present.
  - With `null`, `localDelegation()` performs the work in place and yields `D_NO_BINDING` as a note on the outcome, never as a failure.
  - The module imports nothing from outside the package and declares no binding implementation; the test asserts both and asserts the three operations exist on the returned object.
  - _Type: backend_
  - _Requirements: 24.1, 24.3_
  - _Tests: yes_

- [ ] 26. The `execute-spec` skill
  - Files: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - Takes the spec name and asks `speclevel plan` for the task; it never chooses one itself and stops when `next` is null.
  - Preflight before the first claim: a missing file stops the run, a source file changed after `reviewed` warns, a `reviewed` date older than 14 days warns.
  - Claims before reading code, builds the bundle from `context`, delegates or works in place, runs the verification commands, then `done` or `release`.
  - Carries the rationalization table (excuse → action) and the unclear-task rule: a task that only names files, or says "make it work", is unfinished and the artifact is fixed first.
  - Never claims, completes or releases a manual `[M]` task, and stops when the next code task is blocked by an open manual one.
  - _Type: docs_
  - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 29.4, 29.5, 29.6, 30.6, 30.7_
  - _Tests: yes_

- [ ] 27. The `review-spec` skill
  - Files: `assets/skills/review-spec.md`, `test/skill-review.test.js`
  - Five steps exactly as `contracts/review.md`: mechanical check first with its printed line, one read-only pass per artifact in parallel, one merge pass over the links, the round appended to `review.md`, the one-line return.
  - Each pass prints a start line and an outcome line with a finding count; no step blocks silently.
  - Appends a round with number, date, agent, model, blockers as `file:line` and verdict; never edits an earlier round.
  - Writes `verdict`, `reviewed` and `blockers` into the frontmatter; sets `approved` on `APPROVED`, restores the previous status on `CHANGES REQUESTED`.
  - Cites the principle number — `violates principle 4` — when a blocker touches a repository rule, and carries the rationalization table and the unclear-task rule.
  - _Type: docs_
  - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.7, 26.8, 26.11, 27.1, 31.8, 31.9_
  - _Tests: yes_

- [ ] 28. Run state and stage events
  - Files: `src/runstate.js`, `test/commands/runstate.test.js`
  - `begin({specDir, command, args})` writes `specs/<name>/.run.json` with `{command, startedAt, pid, args}` and opens `.run.jsonl`; `end()` removes the lock, keeps the log, and records the exit code in the last event.
  - A live lock whose pid is alive refuses a second run with `E_RUN_ACTIVE`; a stale lock is removed and the run proceeds.
  - `stage(name, target, fn)` prints `<stage> <target> start HH:MM` before the call and the outcome with `elapsedMs` after it, and emits the same pair as `{"event":"stage",...}` under `--json`.
  - `watch({specDir})` tails `.run.jsonl` until the lock disappears and exits with the recorded code.
  - _Type: backend_
  - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.6_
  - _Tests: yes_

- [ ] 29. `baseline` command
  - Files: `src/scan.js`, `src/commands/baseline.js`, `test/commands/baseline.test.js`
  - `scan.js` inventories module directories, exported symbols across `.js`, `.mjs`, `.ts`, `.py`, `.go`, `.rs`, `.java`, `.cs`, and schema files, skipping `.git/`, `node_modules/`, `specs/`, `dist/`, `build/` and dot-directories.
  - The command writes `specs/<name>/` with `intent.md`, `architecture.md`, `tasks.md` and one contract file; the inventory lands under `## Components` in the architecture, the other sections carry placeholder markers where an author must decide.
  - The generated spec is `draft`, so `check` skips it until it is written; an empty scan still produces the four artifacts and exits 0; `E_SPEC_EXISTS` guards the target.
  - _Type: backend_
  - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6_
  - _Tests: yes_

- [ ] 30. `plan` command
  - Files: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Reads `tasks.md` and the wave graph and returns `waves`, one row per task with `number`, `title`, `wave`, `state` and `blockedBy`, and `next`.
  - `blockedBy` unions the earlier waves' tasks with the `after` edges, resolved transitively; `next` is the first task in wave order that is `open` and entirely unblocked; a task blocked by an open manual task is never `next`.
  - `--json` prints the object; text output prints one line per task and a final `next: <n>` or `next: none`.
  - _Type: backend_
  - _Requirements: 29.1, 29.2, 29.3, 30.2_
  - _Tests: yes_

- [ ] 31. End-to-end CLI tests
  - Files: `test/e2e.test.js`
  - In a temporary git repository: `init`, `baseline` on a seeded source tree, `new demo`, `status demo approved`, `start demo --branch feature/demo`, `plan demo`, `context demo 1`, `claim demo 1 --owner agent-a`, `done demo 1`, `ship demo --commit <sha>`, `check` and `check --gate` — each step asserting the exit code and the file it changed.
  - A broken copy (duplicate task number) exits 1 and the text output contains the `file:line`; an unknown command exits 2; every `--json` line parses and the last line carries the payload.
  - A specification written under `.opencode/specs/` makes `check` exit 1 with `SPEC_OUTSIDE_ROOT`; a claim on a dirty `tasks.md` exits 1 with `E_DIRTY` and creates no commit; a second `check` on a held spec exits 1 with `E_RUN_ACTIVE`.
  - _Type: backend_
  - _Requirements: 1.5, 2.5, 3.1_
  - _Tests: yes_

- [ ] 32. Worked example specification
  - Files: `examples/todo-cli/specs/todo-cli/intent.md`, `examples/todo-cli/specs/todo-cli/architecture.md`, `examples/todo-cli/specs/todo-cli/tasks.md`, `examples/todo-cli/specs/todo-cli/grill.md`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Written in Russian, as the owner decided; the frontmatter carries `status: shipped`, a branch, a commit sha, and the review fields `verdict: APPROVED`, `reviewed` and `blockers: 0`, because the example is presented as finished.
  - Every artifact satisfies the format contract: numbered requirements with `(check: ...)`, a contract with an error table, tasks with files, `_Type:` and owners resolved to `[x]`, one `[M]` task left open, a wave graph, and answered questions.
  - Mandatory acceptance: `speclevel check examples/todo-cli/specs` exits 0.
  - _Type: docs_
  - _Requirements: 14.1_
  - _Tests: no_

- [ ] 33. Example code and deviations
  - Files: `examples/todo-cli/package.json`, `examples/todo-cli/src/cli.js`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`, `examples/todo-cli/README.md`
  - The code implements the contract of the example specification; every source file carries the comment marker `spec: todo-cli`.
  - `DEVIATIONS.md` lists every divergence with the reason and the commit that introduced it.
  - No dependencies; `node --test` as the script.
  - _Type: backend_
  - _Requirements: 14.2_
  - _Tests: mvp_

- [ ] 34. README: positioning, quick start and the measured comparison
  - Files: `README.md`, `test/readme.test.js`
  - Quick start `npm i -D speclevel`, `npx speclevel init`, `npx speclevel new <name>`, `npx speclevel check`; then the lifecycle commands, the three task commands, `plan`, `baseline` and `check --gate`, plus the exit-code table and a link to `examples/todo-cli`.
  - The comparison section carries two measured rows with the command that produced each: the deterministic layer (`time npx speclevel check examples/todo-cli/specs` — wall clock and finding count) and the semantic layer (one review round on the example — wall clock, blockers, and the round recorded in `examples/todo-cli/specs/todo-cli/review.md`). No unquantified adjective.
  - `test/readme.test.js` asserts the quick-start sequence, the presence of both rows with a number in each, the absence of the words banned by the vocabulary list, and the example link.
  - _Type: docs_
  - _Requirements: 15.1, 15.2, 15.3_
  - _Tests: mvp_

- [ ] 35. GitHub Actions
  - Files: `.github/workflows/ci.yml`
  - Node 20 and 22 in the matrix; `npm test`; `node bin/speclevel.js check specs --fail-on=critical`; `node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical`.
  - The job fails on exit 1; no `--json` in the log, because text is readable in a run summary.
  - The workflow documents that `check --gate` is the merge gate for a diff and needs `--base`, so it is shown as an optional step with a pull-request base ref.
  - _Type: docs_
  - _Requirements: 14.3_
  - _Tests: no_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4", "5"] },
    { "id": 1, "tasks": ["6", "7", "8"], "dependsOn": [0] },
    { "id": 2, "tasks": ["9", "10", "11", "12"], "dependsOn": [1] },
    { "id": 3, "tasks": ["13", "14", "15", "16"], "dependsOn": [2] },
    { "id": 4, "tasks": ["17", "18", "19", "20"], "dependsOn": [3] },
    { "id": 5, "tasks": ["21", "22", "23", "24"], "dependsOn": [4] },
    { "id": 6, "tasks": ["25", "26", "27"], "dependsOn": [5] },
    { "id": 7, "tasks": ["28", "29", "30"], "dependsOn": [6] },
    { "id": 8, "tasks": ["31", "32", "33", "34"], "dependsOn": [7] },
    { "id": 9, "tasks": ["35"], "dependsOn": [8] }
  ],
  "after": {
    "16": ["13", "14", "15"],
    "20": ["17", "18"],
    "33": ["32"],
    "34": ["32"]
  }
}
```

## Notes

Spec-level dependencies: none. This is the first specification in the repository; it consumes no
contract from another spec and shares no file with one.

Review order: the whole specification first, then waves ascending. Inside a wave the diffs are
independent; the only real sequence is the `after` edges above.

Shared files and constraints:

- `package.json` is edited by task 1 only. Tasks 17, 18, 26 and 27 add files under `assets/`, already
  covered by the `files` field, so the manifest is not touched again.
- `README.md` is edited by task 34 only, and its test lives beside it in `test/readme.test.js`.
- `principles.md` is written once by task 5 and read by the checker from task 14; no later task edits
  it.
- `specs/speclevel-mvp/` is the architect's artifact; workers do not edit it. The exception is task
  35, which reads it in CI.
- `src/markers.js` is created by task 10 and imported by the graph checker, `plan`, `context` and the
  claim commands. Any later task that parses a task line imports it; duplicating the parser is a
  defect the review rejects.
- Tasks 32 and 33 are one example in two tasks: the file sets are disjoint, and 33 is verified after
  32 is merged.
- A worker claims its task with the command built in task 24 before reading code. Until 24 is merged,
  the conductor claims in the file by hand and records the owner in the same format.
- Every backend task uses only built-in `node:` modules: `fs`, `path`, `url`, `process`,
  `child_process`, `test`, `assert`.
- Tests run as `node --test --test-concurrency=4`; never raise the concurrency above four in any
  workflow.
- Language: code, identifiers and documentation strings are English; only the example specification
  under `examples/todo-cli` is Russian.
- No file in this repository names an external harness or a binding repository. The delegation
  interface is defined here; its implementations live elsewhere and are never referenced.

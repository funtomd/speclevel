# Implementation Plan: speclevel-mvp

Mode: stabilize

## Overview

Bottom-up: package shell, primitives and the repository constitution, then the per-artifact checkers
in parallel, then the derived-count and forward-consumption checks, then assembly into `check` with
its incremental mode and its gate, then the writing commands, then the execution layer, then the
skills, then the example, the README and the delivery gates. The waves are below; each task declares
what it creates and what it consumes, so the graph check can refuse a task whose input does not exist
yet.

## Tasks

- [x] 1. Package shell, entry point and CLI dispatcher
  - Files: `package.json`, `bin/speclevel.js`, `src/cli.js`, `src/exit.js`, `src/version.js`, `test/cli.test.js`, `test/packaging.test.js`
  - Outputs: `package.json`, `bin/speclevel.js`, `src/cli.js`, `src/exit.js`, `src/version.js`, `test/cli.test.js`, `test/packaging.test.js`
  - Inputs: none
  - ESM, `"type": "module"`, `bin: { "speclevel": "bin/speclevel.js" }`, `files: ["bin", "src", "assets"]`, `engines.node: ">=20"`, `"license": "MIT"`, no `dependencies` and no `devDependencies`, `scripts.test` = `node --test --test-concurrency=4`.
  - `bin/speclevel.js` is the shebang wrapper only; `src/cli.js` parses `argv`, handles `--help` and `--version` before the Node check, and dispatches every command form with a lazy `await import()` per command, so a wave that has not landed yet cannot break the dispatcher.
  - `test/packaging.test.js` proves zero dependencies, `engines.node`, the MIT licence and the `LICENSE` file, the `npm pack --dry-run` contents, that every bare import is a `node:` builtin while relative imports stay inside `src/`, that no binding is imported, and that no file names a member of the closed forbidden list in `contracts/principles.md`. The scan matches whole words with a path boundary and skips its own file and that contract, which hold the names as data.
  - `.gitignore` gains `specs/*/.run.json` and `specs/*/.run.jsonl`.
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 16.1, 16.2, 16.3, 16.4, 24.2, 24.4_
  - _Tests: mvp_

- [x] 2. Finding catalogue, finding model and report renderers
  - Files: `src/findings.js`, `src/render/text.js`, `src/render/json.js`, `test/findings.test.js`, `test/render.test.js`
  - Outputs: `src/findings.js`, `src/render/text.js`, `src/render/json.js`, `test/findings.test.js`, `test/render.test.js`
  - Inputs: none
  - `CATALOGUE` is the single source of codes and severities; `makeFinding(code, file, line, message)` takes the severity from the catalogue and ignores a caller-supplied one.
  - `createReport`, `addSpecResult`, `addGlobalFindings`, `sortReport` and `summarize` implement the order `spec` then `file` then `line` then `code`, the `global[]` bucket, `ok === (summary.critical === 0)`, and no timestamp or absolute path anywhere.
  - `renderText` groups by severity and prints `<file>:<line> <CODE> <message>` then the summary line; `renderJson` emits one line per object, so a caller can stream a stage event before the payload.
  - `renderJson` also carries `subset` when the report came from `--file` or `--only`.
  - _Type: backend_
  - _Requirements: 11.2, 11.3_
  - _Tests: mvp_

- [x] 3. Config, the Tree port and spec discovery
  - Files: `src/config.js`, `src/fs-utils.js`, `src/tree.js`, `src/checker/discover.js`, `test/config.test.js`, `test/checker/discover.test.js`
  - Outputs: `src/config.js`, `src/fs-utils.js`, `src/tree.js`, `src/checker/discover.js`, `test/config.test.js`, `test/checker/discover.test.js`
  - Inputs: `src/findings.js`
  - `readConfig` returns defaults when the file is absent and throws `{code:"E_CONFIG"}` on invalid JSON or a non-string `specsDir`; `resolveSpecsDir` applies flag, then config, then `specs`.
  - `src/tree.js` is the only module that touches the filesystem on behalf of a checker: `{list, read, exists, gitDiff}` plus an in-memory implementation for tests.
  - `discoverSpecs` returns every specification with its lifecycle status, so the caller decides what to validate; it reports `SPEC_EMPTY` and `SPEC_NAME_IGNORED` and applies no status policy of its own.
  - _Type: backend_
  - _Requirements: 2.1, 3.4, 10.2, 10.3, 10.4_
  - _Tests: mvp_

- [x] 4. Frontmatter and git helpers
  - Files: `src/frontmatter.js`, `src/git.js`, `test/frontmatter.test.js`
  - Outputs: `src/frontmatter.js`, `src/git.js`, `test/frontmatter.test.js`
  - Inputs: none
  - `parseFrontmatter` returns `{fields, bodyStart, ok}` for a flat block delimited by `---`; `setFields` rewrites only the block and returns every byte outside it unchanged; unknown keys survive.
  - `src/git.js` exposes `resolveRef`, `commitOnly`, `changedSince` and `changedInCommit` over `node:child_process`, none of them rewriting history.
  - _Type: backend_
  - _Requirements: 17.1_
  - _Tests: yes_

- [x] 5. Repository principles
  - Files: `principles.md`
  - Outputs: `principles.md`
  - Inputs: `specs/speclevel-mvp/contracts/principles.md`
  - Nine numbered rules, each with a `Check:` line: zero runtime dependencies, no external harness or toolkit named, a grilled decision log per specification, observable behaviour in requirements (review), no silent long operation (review), a stated condition per error code, specifications only under `specs/` with the worked example exempt, the grilled log covering the decisions that shaped scope and contracts (review), and the repository written in English.
  - Six rules name ids from the closed registry; three name a question. The file describes this product's own rules and names no external tool outside the data list in the contract.
  - _Type: docs_
  - _Requirements: 31.1, 31.2_
  - _Tests: yes_

- [x] 6. `intent.md` checker
  - Files: `src/checker/intent.js`, `test/checker/intent.test.js`
  - Outputs: `src/checker/intent.js`, `test/checker/intent.test.js`
  - Inputs: `src/findings.js`
  - Findings: `INTENT_MISSING`, `INTENT_NO_SCOPE`, `INTENT_NO_NON_GOALS`, `INTENT_PLACEHOLDER`, `INTENT_VAGUE_TERM`, `INTENT_NONE_FOUND`, `INTENT_NO_AC`, `INTENT_AC_UNTESTABLE`.
  - The two fixed word lists are imported from one module that mirrors `contracts/spec-format.md`; neither may be extended inside the checker.
  - Pure: `{text, file}` in, findings out, no filesystem, no throw.
  - _Type: backend_
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - _Tests: yes_

- [x] 7. Architecture-to-contract link checker
  - Files: `src/checker/architecture.js`, `test/checker/architecture.test.js`
  - Outputs: `src/checker/architecture.js`, `test/checker/architecture.test.js`
  - Inputs: `src/findings.js`, `src/tree.js`
  - Findings: `ARCH_MISSING`, `ARCH_MISSING_SECTION`, `ARCH_UNREFERENCED_CONTRACT`, `ARCH_UNKNOWN_CONTRACT`.
  - Required sections match by heading prefix: Components, Data Model, Error Model, CLI Surface, Testing.
  - A contract reference is a backticked `contracts/<name>.md` path; a referenced file must exist and every file in `contracts/` must be referenced. The directory listing arrives through the Tree port.
  - _Type: backend_
  - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - _Tests: yes_

- [x] 8. Contract file checker
  - Files: `src/checker/contracts.js`, `test/checker/contracts.test.js`
  - Outputs: `src/checker/contracts.js`, `test/checker/contracts.test.js`
  - Inputs: `src/findings.js`
  - Findings: `CONTRACTS_EMPTY`, `CONTRACT_MISSING_SECTION`, `CONTRACT_NO_ERROR_TABLE`, `CONTRACT_BAD_TABLE`, `CONTRACT_ERROR_NO_CONDITION`.
  - The `## Errors` section runs to the next `## ` heading and may hold several tables; every header must include `Code` and `Condition`; every row states a condition.
  - _Type: backend_
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - _Tests: yes_

- [x] 9. Lifecycle checker
  - Files: `src/checker/lifecycle.js`, `test/checker/lifecycle.test.js`
  - Outputs: `src/checker/lifecycle.js`, `test/checker/lifecycle.test.js`
  - Inputs: `src/findings.js`, `src/frontmatter.js`
  - Findings: `LIFECYCLE_NO_FRONTMATTER`, `LIFECYCLE_UNKNOWN_STATUS`, `LIFECYCLE_NO_BRANCH`, `LIFECYCLE_NO_COMMIT`, `LIFECYCLE_BAD_DATE`, `LIFECYCLE_UNKNOWN_VERDICT`, `LIFECYCLE_BAD_BLOCKERS`.
  - Invariants as `contracts/lifecycle.md`: seven states with ordinals, branch for `in-progress` and `shipped`, a sha for `shipped`, `archived` exempt, dates in `YYYY-MM-DD` including `archived`, verdict in the closed vocabulary, blockers a non-negative integer.
  - _Type: backend_
  - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 27.2, 27.3_
  - _Tests: yes_

- [x] 10. Task marker parser and `tasks.md` checker
  - Files: `src/markers.js`, `src/checker/tasks.js`, `test/markers.test.js`, `test/checker/tasks.test.js`
  - Outputs: `src/markers.js`, `src/checker/tasks.js`, `test/markers.test.js`, `test/checker/tasks.test.js`
  - Inputs: `src/findings.js`
  - `src/markers.js` is the single parser and the single writer of a task line: `{number, marker, owner, manual, files, outputs, inputs, type, tests, refs, title, line}`; `rewriteLine` changes exactly one line and leaves every other byte untouched.
  - Findings: `TASK_NO_TASKS`, `TASK_DUP_NUMBER`, `TASK_NUMBER_GAP`, `TASK_NO_FILES`, `TASK_NO_IO`, `TASK_DUPLICATE_OUTPUT`, `TASK_NO_REQUIREMENTS_REF`, `TASK_UNKNOWN_REQUIREMENT`, `COVERAGE_UNCOVERED_REQUIREMENT`, `TASK_MALFORMED_CHECKBOX`, `TASK_STATUS`, `TASK_IN_PROGRESS`, `TASK_NO_OWNER`, `TASK_STALE_OWNER`, `TASK_NO_TYPE`, `TASK_NO_TESTS`.
  - Grammar as `contracts/spec-format.md`, including `Outputs:` and `Inputs:` and a title beginning `[M]` for manual work.
  - _Type: backend_
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 22.8, 22.9, 30.1, 34.1, 34.2, 34.3_
  - _Tests: yes_

- [x] 11. Wave graph checker
  - Files: `src/checker/graph.js`, `test/checker/graph.test.js`
  - Outputs: `src/checker/graph.js`, `test/checker/graph.test.js`
  - Inputs: `src/markers.js`
  - Findings: the whole `GRAPH_*` family of `contracts/findings.md` except the two consumption codes, which task 13 owns.
  - JSON by brace balance; an unclosed structure and an unparsable body are different findings; `after` shape, existence, self-reference, wave agreement, cycles; `dependsOn` accepts a foreign wave as `warn`.
  - _Type: backend_
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_
  - _Tests: yes_

- [x] 12. `grill.md` checker
  - Files: `src/checker/grill.js`, `test/checker/grill.test.js`
  - Outputs: `src/checker/grill.js`, `test/checker/grill.test.js`
  - Inputs: `src/findings.js`
  - Findings: `GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`, `GRILL_NO_CHANGE`.
  - A question is `### Q<N>.`; the block runs to the next heading; `**Answer.**` needs text and `**Change.**` must exist; the minimum is three.
  - _Type: backend_
  - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - _Tests: yes_

- [x] 13. Forward-consumption checker
  - Files: `src/checker/forward.js`, `test/checker/forward.test.js`
  - Outputs: `src/checker/forward.js`, `test/checker/forward.test.js`
  - Inputs: `src/markers.js`, `src/checker/graph.js`
  - Builds the output index from every task's `Outputs:` and resolves each `Inputs:` entry against it: a path output in a later wave is `GRAPH_FORWARD_CONSUMPTION` at `critical`; the same wave without an `after` edge is the same code; a path no task outputs and no repository file provides is `GRAPH_UNOWNED_INPUT` at `warn`.
  - Identity is the resolved repository-relative path; a directory input matches any output beneath it.
  - _Type: backend_
  - _Requirements: 34.4, 34.5_
  - _Tests: yes_

- [x] 14. Evidence store
  - Files: `src/evidence.js`, `test/evidence.test.js`
  - Outputs: `src/evidence.js`, `test/evidence.test.js`
  - Inputs: `src/fs-utils.js`
  - `evidence/<task>.json` is the only record of what a task actually did: `{task, owner, claimedAt, claimCommit, doneAt, files}`; the module exposes `open`, `complete` and `read`, validates the shape on read and never invents a missing field.
  - It writes through `writeAtomic` and is the only writer of that path; a malformed file is reported to the caller, not silently replaced.
  - _Type: backend_
  - _Requirements: 30.3, 30.4_
  - _Tests: yes_

- [x] 15. Payload schemas
  - Files: `src/schema.js`, `test/schema.test.js`, `test/fixtures/schemas/**`
  - Outputs: `src/schema.js`, `test/schema.test.js`, `test/fixtures/schemas/**`
  - Inputs: `src/findings.js`
  - `SCHEMAS` declares the seven payloads of `contracts/schemas.md` — report, plan, bundle, evidence, runstate, lifecycle, amendment — with required keys, types and closed value sets.
  - `validate(name, value)` returns `{ok: true}` or `{ok: false, reason, path}` and never coerces: a number where a string is declared is a mismatch.
  - A fixture per schema holds one valid and one invalid payload, so a drift fails the suite; the emitter path turns a mismatch into `E_INTERNAL`.
  - _Type: backend_
  - _Requirements: 42.1, 42.2, 42.3, 42.5_
  - _Tests: yes_

- [x] 16. `review.md` checker
  - Files: `src/checker/review.js`, `test/checker/review.test.js`
  - Outputs: `src/checker/review.js`, `test/checker/review.test.js`
  - Inputs: `src/findings.js`
  - Findings: `REVIEW_ROUND_OUT_OF_ORDER`, `REVIEW_ROUND_NO_VERDICT`, `REVIEW_ROUND_INCOMPLETE`; a spec without `review.md` produces nothing.
  - A round is `## Round <N> — <date> — <agent>`, numbered strictly upward; the verdict is a `**Verdict: <V>**` line from the closed vocabulary; a missing date or a missing agent name is `REVIEW_ROUND_INCOMPLETE`.
  - _Type: backend_
  - _Requirements: 26.6, 26.9, 26.10_
  - _Tests: yes_

- [x] 17. Principles checker
  - Files: `src/checker/principles.js`, `test/checker/principles.test.js`
  - Outputs: `src/checker/principles.js`, `test/checker/principles.test.js`
  - Inputs: `src/findings.js`, `src/tree.js`
  - Findings: `PRINCIPLES_MISSING`, `PRINCIPLE_COUNT`, `PRINCIPLE_NO_CHECK`, `PRINCIPLE_UNKNOWN_CHECK`, `PRINCIPLE_VIOLATED`.
  - The registry mirrors `contracts/principles.md` and reads the forbidden-name list as data from that contract; `language-boundaries` walks the tree and fails on any character in U+0400–U+04FF outside `README.ru.md`, `docs/idea.ru.md` and `examples/`.
  - _Type: backend_
  - _Requirements: 31.3, 31.4, 31.5, 31.6, 31.7_
  - _Tests: yes_

- [x] 18. Source reference checker
  - Files: `src/checker/refs.js`, `test/checker/refs.test.js`
  - Outputs: `src/checker/refs.js`, `test/checker/refs.test.js`
  - Inputs: `src/findings.js`, `src/tree.js`
  - Findings: `REF_UNKNOWN_SPEC`, `REF_ARCHIVED_SPEC`, `REF_NONE_FOUND`; the scan skips `.git/`, `node_modules/`, `specs/`, `dist/`, `build/` and dot-directories.
  - _Type: backend_
  - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5_
  - _Tests: yes_

- [x] 19. Derived-count checker
  - Files: `src/checker/derived.js`, `test/checker/derived.test.js`
  - Outputs: `src/checker/derived.js`, `test/checker/derived.test.js`
  - Inputs: `src/findings.js`, `src/markers.js`, `src/checker/contracts.js`, `src/checker/principles.js`
  - Recomputes the five totals — tasks, waves, principles, contracts, finding codes — and compares them with every `<n> <kind>` stated in the specification; a difference is `DERIVED_MISMATCH` at `critical` with the file, the line, the stated and the counted number.
  - A reference form writes no number and produces nothing; a subset count is never accepted, so a line that counts a subset is reported.
  - _Type: backend_
  - _Requirements: 33.1, 33.2, 33.3, 33.4_
  - _Tests: yes_

- [x] 20. Run state and stage events
  - Files: `src/runstate.js`, `test/commands/runstate.test.js`
  - Outputs: `src/runstate.js`, `test/commands/runstate.test.js`
  - Inputs: `src/config.js`
  - `begin`/`end` own `.run.json` and `.run.jsonl`; a live lock refuses with `E_RUN_ACTIVE` and a stale one is reclaimed; `stage()` prints the start and the outcome lines and emits the same pair as events; `watch()` tails the log until the lock disappears.
  - _Type: backend_
  - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.6_
  - _Tests: yes_

- [x] 21. Evidence and drift checker
  - Files: `src/checker/evidence.js`, `test/checker/evidence.test.js`
  - Outputs: `src/checker/evidence.js`, `test/checker/evidence.test.js`
  - Inputs: `src/markers.js`, `src/evidence.js`, `src/tree.js`
  - Findings: `TASK_EVIDENCE_MISSING` at `warn` for a task marked done with no evidence entry, and `TASK_ALREADY_IMPLEMENTED` at `warn` for an open task whose `Outputs:` all exist in the working tree.
  - A task with `Outputs: none` never counts as implemented, and a manual task is exempt from both codes because its work is not in the tree.
  - _Type: backend_
  - _Requirements: 30.8, 30.9_
  - _Tests: yes_

- [x] 22. Amendment and deviation model
  - Files: `src/amend.js`, `test/amend.test.js`
  - Outputs: `src/amend.js`, `test/amend.test.js`
  - Inputs: `src/frontmatter.js`, `src/markers.js`, `src/checker/graph.js`
  - Parses `amendments/NNN-<slug>.md` and `deviations.md`: frontmatter `status`, `revision`, `affects`, `evidence`, and the `## Fragments` / `## New tasks` bodies.
  - Scaffolds each of the three lanes and validates the shape it wrote, writing an absent field as a placeholder marker so the artifact is red until an author fills it.
  - Composes `frontmatter`, `markers` and the graph writer instead of reimplementing them; the module owns no policy about when an amendment may be applied, which the command decides.
  - _Type: backend_
  - _Requirements: 37.1, 37.5_
  - _Tests: yes_

- [x] 23. Structure checker
  - Files: `src/checker/structure.js`, `test/checker/structure.test.js`
  - Outputs: `src/checker/structure.js`, `test/checker/structure.test.js`
  - Inputs: `src/markers.js`, `src/tree.js`, `src/findings.js`
  - Reads the structure table of `contracts/spec-format.md` as data: one row per artifact kind, one block kind per row.
  - Validates every file as a whole and every block on its own, and stamps each finding with the block identifier — `requirement:3`, `task:12`, `error:E_IO`, `round:2` — so a finding points inside the file.
  - An artifact kind present with no row is `STRUCTURE_UNDECLARED` at `critical`; a block missing a required element or carrying a forbidden one is `BLOCK_MALFORMED` at `critical`.
  - _Type: backend_
  - _Requirements: 41.1, 41.2, 41.3, 41.4, 41.5_
  - _Tests: yes_

- [x] 24. Bundled templates
  - Files: `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/templates/tasks.md`, `assets/templates/grill.md`, `assets/templates/deviations.md`, `assets/templates/amendment.md`, `assets/templates/contracts/example.md`
  - Outputs: `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/templates/tasks.md`, `assets/templates/grill.md`, `assets/templates/deviations.md`, `assets/templates/amendment.md`, `assets/templates/contracts/example.md`
  - Inputs: none
  - English, self-explanatory: comments say what to fill, one example line per required element, a frontmatter block with the seven states, `revision` and the review fields, `## Data Impact`, a contract with an error table, a task with `Outputs:` and `Inputs:`, an `[M]` example and a wave graph with `waves` and `after`.
  - `deviations.md` carries the `## D1` skeleton; `amendment.md` carries the amendment frontmatter with `status`, `revision`, `affects`, `evidence` and the `## Fragments` body.
  - Every field the author must replace carries a placeholder marker, so a fresh skeleton is deliberately red.
  - _Type: docs_
  - _Requirements: 2.2_
  - _Tests: no_

- [x] 25. Block skeletons
  - Files: `assets/blocks/requirement.md`, `assets/blocks/task.md`, `assets/blocks/contract.md`, `assets/blocks/error-code.md`, `assets/blocks/question.md`, `assets/blocks/round.md`, `assets/blocks/deviation.md`, `assets/blocks/fragment.md`, `test/blocks.test.js`
  - Outputs: `assets/blocks/requirement.md`, `assets/blocks/task.md`, `assets/blocks/contract.md`, `assets/blocks/error-code.md`, `assets/blocks/question.md`, `assets/blocks/round.md`, `assets/blocks/deviation.md`, `assets/blocks/fragment.md`, `test/blocks.test.js`
  - Inputs: `contracts/spec-format.md`
  - One file per addable block kind, each carrying every required element of the structure table, with a placeholder marker where an author must write; `task.md` carries `Files:`, `Outputs:`, `Inputs:`, `_Type:`, `_Requirements:` and `_Tests:` so the shape cannot be half-remembered.
  - `error-code.md` carries `Code`, `Condition` and `Exit` with the condition as a marker; `contract.md` carries the four sections and an empty error table; `fragment.md` carries the before/after pair.
  - `test/blocks.test.js` runs one case per kind: the fresh skeleton is red under `check`, and the same block filled is green.
  - _Type: docs_
  - _Requirements: 43.1, 43.7, 43.8_
  - _Tests: yes_

- [x] 26. Agent conventions and the speclevel skill
  - Files: `src/agents/conventions.js`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `assets/agents/review.md`, `test/agents.test.js`
  - Outputs: `src/agents/conventions.js`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `assets/agents/review.md`, `test/agents.test.js`
  - Inputs: `specs/speclevel-mvp/contracts/cli.md`
  - `AGENTS` holds the three conventions with instruction file, skills dir and agents dir; `resolveConventions` implements `auto`, an explicit id, `all` and `none`; `upsertManagedBlock` touches only the marked block.
  - The three `speclevel/SKILL.md` files carry the artifact set, the task markers and `[M]`, the wave graph, the verification section and the command forms.
  - _Type: backend_
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 13.1, 13.2, 13.3, 13.4, 36.4_
  - _Tests: yes_

- [x] 27. The `execute-spec` skill
  - Files: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - Outputs: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - Inputs: `specs/speclevel-mvp/contracts/delegation.md`
  - Takes the spec name and asks `plan` for the task; never chooses one itself. Preflight before the first claim: a missing file stops, a source changed after `reviewed` warns, a `reviewed` older than 14 days warns.
  - Claims before reading code, builds the bundle from `context`, delegates or works in place, runs the verification commands, then `done` or `release`.
  - Carries the rationalization table and the unclear-task rule; never touches a manual `[M]` task and stops when the next code task is blocked by one.
  - A task the plan marks `already-implemented` is never claimed: the skill reports the drift and moves on, because the work is already in the tree.
  - Its test reads the text only: the commands it documents are exercised end to end by task 46.
  - _Type: docs_
  - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 29.4, 29.5, 29.6, 29.10, 30.6, 30.7_
  - _Tests: yes_

- [x] 28. The `review-spec` skill
  - Files: `assets/skills/review-spec.md`, `test/skill-review.test.js`
  - Outputs: `assets/skills/review-spec.md`, `test/skill-review.test.js`
  - Inputs: `specs/speclevel-mvp/contracts/review.md`
  - The five steps of the contract: mechanical check first with its printed line, one read-only pass per artifact concurrently, the merge pass over links, the round appended to `review.md`, the one-line return.
  - The round is written as `## Round <n> — <date> — <agent> on <model>` followed by `**Verdict: <V>** · <b> blockers`, so the artifact and the checker agree on one shape.
  - An amendment is reviewed as a delta: only the amendment, the fragments it names and its evidence, two rounds per revision, the verdict appended to the amendment file, and the whole-spec pass is never re-run.
  - Writes `verdict`, `reviewed` and `blockers` into the frontmatter; approved on `APPROVED`, restore on `CHANGES REQUESTED`; cites `violates principle <n>`; carries the rationalization table and the unclear-task rule.
  - _Type: docs_
  - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.7, 26.8, 26.11, 27.1, 31.8, 31.9, 37.5, 40.1, 40.2, 40.3_
  - _Tests: yes_

- [x] 29. The authoring skill
  - Files: `assets/skills/author-spec.md`, `test/skill-author.test.js`
  - Outputs: `assets/skills/author-spec.md`, `test/skill-author.test.js`
  - Inputs: `specs/speclevel-mvp/contracts/spec-format.md`
  - The loop is write a block, run its `check --only`, fix, then the next block; it never drafts a whole specification and validates afterwards.
  - It names the matching subset per block: requirements go with `--only=intent`, contracts with `--only=contracts`, tasks with `--only=tasks`, the graph with `--only=graph`, the log with `--only=grill`.
  - It may not start a block while the previous subset is red, and it states that a mechanical finding at the whole-spec gate means the loop was skipped.
  - _Type: docs_
  - _Requirements: 35.1, 35.2_
  - _Tests: yes_

- [x] 30. Amendment and deviation checkers
  - Files: `src/checker/amendment.js`, `src/checker/deviations.js`, `test/checker/amendment.test.js`, `test/checker/deviations.test.js`
  - Outputs: `src/checker/amendment.js`, `src/checker/deviations.js`, `test/checker/amendment.test.js`, `test/checker/deviations.test.js`
  - Inputs: `src/amend.js`, `src/markers.js`
  - Findings: `AMENDMENT_NO_EVIDENCE`, `AMENDMENT_BAD_STATUS`, `AMENDMENT_BAD_ID`, `AMENDMENT_UNKNOWN_REVISION`, `AMENDMENT_NO_AFFECTS`, `AMENDMENT_UNKNOWN_TASK`, and `DEVIATION_OUT_OF_LANE` at `warn`.
  - The revision is compared with the specification's own `revision`; every task named in `affects` must exist; a contract id is accepted as written and resolved by the architecture checker, not here.
  - _Type: backend_
  - _Requirements: 37.2, 37.3, 37.4, 38.1, 38.2, 38.3, 38.4_
  - _Tests: yes_

- [x] 31. Check orchestrator, incremental mode and the merge gate
  - Files: `src/checker/index.js`, `src/checker/location.js`, `src/checker/gate.js`, `src/commands/check.js`, `test/checker/index.test.js`, `test/checker/location.test.js`, `test/commands/gate.test.js`, `test/commands/check-subset.test.js`
  - Outputs: `src/checker/index.js`, `src/checker/location.js`, `src/checker/gate.js`, `src/commands/check.js`, `test/checker/index.test.js`, `test/checker/location.test.js`, `test/commands/gate.test.js`, `test/commands/check-subset.test.js`
  - Inputs: `src/checker/derived.js`, `src/checker/forward.js`, `src/checker/evidence.js`, `src/runstate.js`, `src/tree.js`
  - `checkSpec` runs the checkers in file order; the draft-and-archive skip is applied here, once, from the status discovery reports; `--all` disables it; the location scan fills `global[]`.
  - `--file` and `--only` run one checker, print only its findings, carry `subset` in the report and finish in under a second without a model or a network.
  - `--gate` reads `git diff --name-only <base>`, resolves spec directories and reports `GATE_NOT_APPROVED` / `GATE_OPEN_BLOCKERS`.
  - Stage lines and the run lock are wired through task 20.
  - _Type: backend_
  - _Requirements: 1.5, 10.1, 11.1, 11.4, 11.5, 19.1, 19.2, 25.5, 27.4, 27.5, 27.6, 27.7, 32.1, 32.2, 32.3, 32.4, 32.5, 42.1_
  - _Tests: yes_

- [x] 32. Fixture corpus and catalogue completeness
  - Files: `test/fixtures/**`, `test/fixtures.test.js`
  - Outputs: `test/fixtures/**`, `test/fixtures.test.js`
  - Inputs: `src/checker/index.js`
  - At least one fixture per catalogue code; the enumeration in this task is illustrative, not exhaustive, because the test walks `CATALOGUE` and fails on any code without a producing fixture.
  - Each fixture holds the specification files plus `expected.json` with codes and line numbers; the test compares sets, never message text.
  - Covers at minimum: duplicate number, gap, task without files, task without IO, duplicate output, unknown requirement, uncovered requirement, claimed without owner, stale owner, manual task, done without evidence, open but already implemented, amendment without evidence, amendment with a stale revision, amendment naming an unknown task, amendment with no affects, deviation out of lane, two waves, wave cycle, `after` cycle, `after` against the waves, block order, forward consumption, unowned input, broken JSON, unclosed braces, contract without a condition, unknown state, unknown verdict, bad blockers, `in-progress` without branch, `shipped` without commit, archived, unknown reference, archived reference, principle without a check, principle violated, derived mismatch, review round out of order.
  - _Type: backend_
  - _Requirements: 11.6, 42.4_
  - _Tests: yes_

- [x] 33. `init` command
  - Files: `src/commands/init.js`, `test/commands/init.test.js`
  - Outputs: `src/commands/init.js`, `test/commands/init.test.js`
  - Inputs: `assets/templates/tasks.md`, `src/agents/conventions.js`, `assets/skills/execute-spec.md`, `assets/skills/review-spec.md`
  - Writes `.speclevel/config.json`, the five templates into `specs/_template/`, then per convention the managed block, the `speclevel` skill, the `execute-spec` skill and the `speclevel-review` skill; each planned file gets `created`, `unchanged`, `replaced` or `skipped`.
  - `--dry-run` writes nothing and prints `plan:` lines; `--force` turns `skipped` into `replaced`; `skipped` is `warn` and does not change the exit code.
  - _Type: backend_
  - _Requirements: 2.3, 2.4, 2.5, 2.6, 13.5_
  - _Tests: mvp_

- [x] 34. `new` command
  - Files: `src/commands/new.js`, `test/commands/new.test.js`
  - Outputs: `src/commands/new.js`, `test/commands/new.test.js`
  - Inputs: `assets/templates/intent.md`, `src/config.js`
  - Slug validated before any path is built; `E_BAD_NAME` with exit 2 and no write; `E_SPEC_EXISTS` for a non-empty target without `--force`; project templates win over bundled; single-pass `{{name}}` and `{{date}}` substitution.
  - _Type: backend_
  - _Requirements: 3.1, 3.2, 3.3, 3.5_
  - _Tests: mvp_

- [x] 35. Context bundle builder and command
  - Files: `src/context.js`, `src/commands/context.js`, `test/commands/context.test.js`
  - Outputs: `src/context.js`, `src/commands/context.js`, `test/commands/context.test.js`
  - Inputs: `src/markers.js`, `src/checker/intent.js`, `src/checker/architecture.js`, `src/checker/contracts.js`
  - Five sections: governing requirement blocks, overview plus every architecture section mentioning a listed file, only the contracts the task names, the task block, and the verification commands.
  - The fixture task names `contracts/cli.md`, so the contract-selection path is exercised; `--out` writes the bundle, `--json` prints the object, an unknown task is `E_TASK_NOT_FOUND`.
  - _Type: backend_
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 30.5_
  - _Tests: yes_

- [x] 36. Transition commands and the lifecycle guard
  - Files: `src/lifecycle.js`, `src/commands/transition.js`, `test/lifecycle.test.js`, `test/commands/transition.test.js`
  - Outputs: `src/lifecycle.js`, `src/commands/transition.js`, `test/lifecycle.test.js`, `test/commands/transition.test.js`
  - Inputs: `src/frontmatter.js`, `src/checker/index.js`
  - One guard implements the steps of `contracts/lifecycle.md`; `status`, `start` and `ship` are thin wrappers. `ship` and the archive target also refuse while any amendment is neither `applied` nor `rejected`, with `E_AMEND_OPEN`.
  - Same state is a no-op `unchanged` except when the payload differs; lower ordinal is `E_TRANSITION`; the archive target runs the mechanical check in process and refuses with `E_ARCHIVE_BLOCKED`, then writes `archived: <date>`.
  - _Type: backend_
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 19.3, 19.4, 19.5_
  - _Tests: yes_

- [x] 37. Claim, done and release with evidence
  - Files: `src/commands/claim.js`, `test/commands/claim.test.js`
  - Outputs: `src/commands/claim.js`, `test/commands/claim.test.js`
  - Inputs: `src/markers.js`, `src/evidence.js`, `src/git.js`
  - `evidence/<task>.json` holds owner, claim time, claim commit, done time and the files touched; `done` fills them from `git diff --name-only <claimCommit>`.
  - Refusals: `E_TASK_CLAIMED`, `E_TASK_FOREIGN`, `E_TASK_STATE`, `E_TASK_MANUAL`, `E_NO_OWNER`, `E_DIRTY`, `E_GIT`, plus `E_AMEND_OPEN` and `E_DEVIATION_OPEN` for `done`, each leaving the files untouched; the change is committed through `commitOnly`.
  - _Type: backend_
  - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 30.3, 30.4, 30.10, 30.11_
  - _Tests: yes_

- [x] 38. `raise` command
  - Files: `src/commands/raise.js`, `test/commands/raise.test.js`
  - Outputs: `src/commands/raise.js`, `test/commands/raise.test.js`
  - Inputs: `src/amend.js`
  - `--kind deviation` appends a numbered entry to `deviations.md` and gates nothing.
  - `--kind amendment` creates `amendments/NNN-<slug>.md` with the next number and the given fields.
  - `--kind scope-change --as <name>` creates `specs/<name>/` from the templates and marks the source specification `superseded` with `superseded_by: <name>`.
  - The lane is decided by the flag, never inferred from who ran the command; the messages name responsibilities and no role.
  - _Type: backend_
  - _Requirements: 36.1, 36.2, 36.3, 37.1_
  - _Tests: yes_

- [x] 39. `add` command
  - Files: `src/commands/add.js`, `test/commands/add.test.js`
  - Outputs: `src/commands/add.js`, `test/commands/add.test.js`
  - Inputs: `src/markers.js`, `src/frontmatter.js`, `src/checker/graph.js`, `assets/blocks/task.md`
  - Copies the skeleton for the kind and writes it where that kind lives; every author decision stays a placeholder marker.
  - Owns the number: `task --wave <n>` takes the next free number, appends to the end of that wave and adds the entry to the graph in one write; `requirement`, `question`, `round` and `deviation` take the next number of their sequence.
  - Creates a contract with an empty error table, appends one error row with a placeholder condition, and refuses a wave the graph does not define (`E_WAVE_UNKNOWN`) or a kind outside the eight (`E_BLOCK_KIND`).
  - _Type: backend_
  - _Requirements: 43.2, 43.3, 43.4, 43.5, 43.6_
  - _Tests: yes_

- [x] 40. `plan` command
  - Files: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Outputs: `src/commands/plan.js`, `test/commands/plan.test.js`
  - Inputs: `src/markers.js`, `src/checker/graph.js`
  - Returns `waves`, one row per task with `number`, `title`, `wave`, `state` and `blockedBy`, plus `next` and `drifted`; `blockedBy` unions earlier waves with the `after` edges transitively; a task blocked by an open manual task is never `next`.
  - `state` is `ready`, `blocked` or `already-implemented`: the last means the marker is open while every path in the task's `Outputs:` already exists in the working tree, so the marker is lying and the work would be redone. Such a task is listed under `drifted` and never returned as `next`.
  - _Type: backend_
  - _Requirements: 29.1, 29.2, 29.3, 29.7, 29.8, 29.9, 30.2_
  - _Tests: yes_

- [x] 41. Delegation interface
  - Files: `src/delegation.js`, `test/delegation.test.js`
  - Outputs: `src/delegation.js`, `test/delegation.test.js`
  - Inputs: `src/context.js`
  - Exports the `Delegation` shape, the envelope and outcome typedefs, `resolveBinding` returning `null`, and `localDelegation` that works in place with `D_NO_BINDING` as a note; imports nothing from outside the package.
  - _Type: backend_
  - _Requirements: 24.1, 24.3_
  - _Tests: yes_

- [x] 42. `baseline` command
  - Files: `src/scan.js`, `src/commands/baseline.js`, `test/commands/baseline.test.js`
  - Outputs: `src/scan.js`, `src/commands/baseline.js`, `test/commands/baseline.test.js`
  - Inputs: `assets/templates/architecture.md`, `src/config.js`
  - Inventories module directories, exported symbols across the recognized languages and schema files; writes the four artifacts with the inventory under `## Components`; the generated spec is `draft`; an empty scan still produces the artifacts and exits 0.
  - _Type: backend_
  - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6_
  - _Tests: yes_

- [x] 43. `amend apply` command
  - Files: `src/commands/amend.js`, `test/commands/amend.test.js`
  - Outputs: `src/commands/amend.js`, `test/commands/amend.test.js`
  - Inputs: `src/amend.js`, `src/markers.js`, `src/frontmatter.js`
  - Applies an approved amendment in one commit: bumps `revision`, moves `updated`, reopens every done task named in `affects` with a note, appends `## New tasks` blocks in a new final wave, rewrites the graph, sets the amendment to `applied`.
  - Refusals: `E_AMEND_NOT_FOUND`, `E_AMEND_NOT_APPROVED`, `E_AMEND_APPLIED`, `E_AMEND_BAD_TASKS`, each leaving the tree untouched.
  - _Type: backend_
  - _Requirements: 39.1, 39.2, 39.3, 39.4, 39.5_
  - _Tests: yes_

- [x] 44. Worked example specification
  - Files: `examples/todo-cli/specs/todo-cli/intent.md`, `examples/todo-cli/specs/todo-cli/architecture.md`, `examples/todo-cli/specs/todo-cli/tasks.md`, `examples/todo-cli/specs/todo-cli/grill.md`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Outputs: `examples/todo-cli/specs/todo-cli/intent.md`, `examples/todo-cli/specs/todo-cli/architecture.md`, `examples/todo-cli/specs/todo-cli/tasks.md`, `examples/todo-cli/specs/todo-cli/grill.md`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Inputs: none
  - Written in Russian, as the owner decided; the frontmatter carries `status: shipped`, a branch, a commit sha, and the review fields, because the example is presented as finished.
  - Every artifact satisfies the format contract: numbered requirements with `(check: ...)`, a contract with an error table, tasks with files, IO and `_Type:`, one `[M]` task left open, a wave graph, and answered questions. `speclevel check examples/todo-cli/specs` exits 0.
  - _Type: docs_
  - _Requirements: 14.1_
  - _Tests: no_

- [x] 45. Example code and deviations
  - Files: `examples/todo-cli/package.json`, `examples/todo-cli/src/cli.js`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`, `examples/todo-cli/README.md`
  - Outputs: `examples/todo-cli/package.json`, `examples/todo-cli/src/cli.js`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`, `examples/todo-cli/README.md`
  - Inputs: `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Implements the contract of the example specification; every source file carries the marker `spec: todo-cli`; `DEVIATIONS.md` lists every divergence with its reason and the commit that introduced it.
  - _Type: backend_
  - _Requirements: 14.2_
  - _Tests: mvp_

- [x] 46. End-to-end CLI tests
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `bin/speclevel.js`, `test/commands/plan.test.js`, `examples/todo-cli/DEVIATIONS.md`
  - In a temporary git repository: `init`, `baseline`, `new`, `status`, `start`, `plan`, `context`, `claim`, `done`, `ship`, `check`, `check --gate`, `check --only=tasks` — each step asserting the exit code and the file it changed.
  - A broken copy exits 1 with a `file:line`; an unknown command exits 2; a second `check` on a held spec exits 1 with `E_RUN_ACTIVE`; a spec under `.opencode/specs/` exits 1 with `SPEC_OUTSIDE_ROOT`.
  - Also asserts that a specification written through the authoring loop produces no mechanical finding at the whole-spec gate.
  - _Type: backend_
  - _Requirements: 1.5, 2.5, 3.1, 35.3_
  - _Tests: yes_

- [x] 47. README: positioning, quick start and the measured comparison
  - Files: `README.md`, `test/readme.test.js`
  - Outputs: `README.md`, `test/readme.test.js`
  - Inputs: `examples/todo-cli/README.md`
  - Quick start, then the lifecycle and task commands, `plan`, `baseline`, `check --gate` and the incremental mode, the exit-code table, and a link to the example.
  - Two measured rows with the command that produced each: the deterministic layer and one semantic round recorded in the example's `review.md`. No unquantified adjective.
  - _Type: docs_
  - _Requirements: 15.1, 15.2, 15.3_
  - _Tests: mvp_

- [x] 48. CI and the pre-commit hook
  - Files: `.github/workflows/ci.yml`, `.githooks/pre-commit`
  - Outputs: `.github/workflows/ci.yml`, `.githooks/pre-commit`
  - Inputs: `bin/speclevel.js`, `.gitignore`
  - CI runs `npm test`, `check specs --fail-on=critical` and `check examples/todo-cli/specs --fail-on=critical` on Node 20 and 22, and fails on exit 1; `check --gate` is shown with a pull-request base ref.
  - `.githooks/pre-commit` runs `speclevel check specs` and refuses the commit on a non-zero exit; when `bin/speclevel.js` is absent it prints a note and allows the commit, so the hook cannot block a checkout that has not been built. Enabling it is `git config core.hooksPath .githooks`, documented in the README task.
  - _Type: docs_
  - _Requirements: 14.3, 35.4, 35.5_
  - _Tests: no_


- [~] 49. Print the held-run line from `status` <!-- owner: conductor -->
  - Files: `src/commands/transition.js`, `test/commands/transition-held.test.js`
  - Outputs: `test/commands/transition-held.test.js`
  - Inputs: `src/runstate.js`, `src/commands/transition.js`
  - `speclevel status <name>` reads `specs/<name>/.run.json` through `src/runstate.js` (its `isLocked`/header read) before the state line and, when a live lock is present, prints `reviewing since HH:MM` derived from the lock's `startedAt` (local clock) on its own line, ahead of the state; an absent, stale or dead-pid lock prints nothing extra and leaves the current output byte-identical. Acceptance: a test in `test/commands/transition-held.test.js` holds a live `begin()` lock on a spec directory and asserts the `status` output's first line matches `^reviewing since \d{2}:\d{2}$` and that the state line follows it; with no lock the output carries no `reviewing` line at all.
  - _Requirements: 25.4_
  - _Type: backend_
  - _Tests: yes_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4", "5"] },
    { "id": 1, "tasks": ["6", "7", "8"], "dependsOn": [0] },
    { "id": 2, "tasks": ["9", "10", "11", "12", "13", "14", "15"], "dependsOn": [1] },
    { "id": 3, "tasks": ["16", "17", "18", "19", "20", "21", "22"], "dependsOn": [2] },
    { "id": 4, "tasks": ["23", "24", "25", "26", "27", "28", "29", "30"], "dependsOn": [3] },
    { "id": 5, "tasks": ["31", "32", "33", "34"], "dependsOn": [4] },
    { "id": 6, "tasks": ["35", "36", "37", "38", "39"], "dependsOn": [5] },
    { "id": 7, "tasks": ["40", "41", "42", "43"], "dependsOn": [6] },
    { "id": 8, "tasks": ["44", "45", "46"], "dependsOn": [7] },
    { "id": 9, "tasks": ["47", "48"], "dependsOn": [8] },
    { "id": 10, "tasks": ["49"], "dependsOn": [9] }
  ],
  "after": {
    "3": ["2"],
    "11": ["10"],
    "13": ["10", "11"],
    "19": ["17"],
    "25": ["24"],
    "29": ["24"],
    "32": ["31"],
    "45": ["44"],
    "46": ["45"],
    "49": ["36"]
  }
}
```

## Notes

Spec-level dependencies: none. This is the first specification in the repository; it consumes no
contract from another spec and shares no file with one.

Review order: the whole specification first, then waves ascending. Inside a wave the diffs are
independent; the only real sequence is the `after` edges above.

Shared files and constraints:

- `package.json` is edited by task 1 only. Tasks 25, 26, 27, 28 and 29 add files under `assets/`,
  already covered by the `files` field, so the manifest is not touched again.
- `README.md` is edited by task 47 only, and its test lives beside it.
- `principles.md` is written once by task 5 and read by the checker from task 17; no later task edits
  it.
- `src/markers.js` is created by task 10 and imported by the graph checker, the forward checker, the evidence checker,
  `plan`, `context` and the claim commands. Any later task that parses a task line imports it;
  duplicating the parser is a defect the review rejects.
- `specs/speclevel-mvp/` belongs to whoever owns this specification; task work does not edit it. Tasks 27, 28, 29 and 48
  read it, and no task writes it.
- The two skill assets are written before `init` because `init` installs them: tasks 27 and 28 sit in
  the wave before 33, and their tests read text only.
- Tasks 44 and 45 are one example in two tasks: the file sets are disjoint, and 45 is verified after
  44 is merged.
- Whoever takes a task claims it with the command built in task 38 before reading code. Until 38 is merged,
  the conductor claims in the file by hand and records the owner in the same format.
- Every backend task uses only built-in `node:` modules: `fs`, `path`, `url`, `process`,
  `child_process`, `test`, `assert`.
- Tests run as `node --test --test-concurrency=4`; never raise the concurrency above four.
- Language: code, identifiers and documentation strings are English; only the example specification
  under `examples/todo-cli` is Russian, as principle 9 states.
- No file in this repository names an external harness or a binding repository outside the data list
  in `contracts/principles.md`.

Wave-order deviations taken by the conductor, recorded here because they belong to the criterion:

- **Task 32 ran while wave 5 was otherwise closing** and wave 6 started before it merged: wave 6 declares
  `dependsOn` wave 5, but no wave-6 task consumes `test/fixtures/**`, and the file sets are disjoint.
- **Tasks 40, 42 and 43 started before wave 6 finished** (35, 36 and 37 were still in gate rounds): 40 and 42
  consume nothing a wave-6 task outputs, and 43 consumes `src/commands/add.js` from task 39, which was already
  merged when 43 was dispatched. The file sets are disjoint and every task is still gated and merged on its own.
- **Task 48 was claimed ahead of wave 9 and parked back to `[ ]`**: `node bin/speclevel.js plan
  speclevel-mvp --json` reports it `blocked` with `blockedBy` naming every task of waves 0-8, so a wave is a
  barrier and there was nothing to deviate from. It is taken together with 47 after 46 closes. From here on
  the plan decides the frontier, and `start` refuses a blocked task with `task-blocked`.

# Implementation Plan: speclevel-mvp

Mode: stabilize

## Overview

Bottom-up: package shell and primitives, then the per-artifact checkers in parallel, then assembly
into `check`, then the writing commands, then the execution layer — bundle, claiming, delegation and
the skill — then the example, the README and CI. Twenty-eight tasks in eight waves, two to four
parallel workers per wave. No two tasks in one wave share a file; every cross-wave dependency is
expressed by the wave, and every ordering inside a wave is an explicit `after` edge.

## Tasks

- [ ] 1. Package shell, entry point and CLI dispatcher
  - Files: `package.json`, `bin/speclevel.js`, `src/cli.js`, `src/exit.js`, `src/version.js`, `test/cli.test.js`, `test/packaging.test.js`
  - ESM, `"type": "module"`, `bin: { "speclevel": "bin/speclevel.js" }`, `files: ["bin", "src", "assets"]`, `engines.node: ">=20"`, no `dependencies` and no `devDependencies`, `scripts.test` = `node --test --test-concurrency=4`.
  - `bin/speclevel.js` is the shebang wrapper only; `src/cli.js` parses `argv`, handles `--help` and `--version` before the Node check, dispatches `init`, `new`, `check`, `status`, `start`, `ship`, `context`, `claim`, `done`, `release`, and answers an unknown command with `E_USAGE` on stderr and exit 2.
  - `src/exit.js` holds the exit constants and the error table from `contracts/cli.md`; `src/version.js` reads semver from `package.json`.
  - `test/packaging.test.js` proves zero dependencies, `engines.node`, the `npm pack --dry-run` contents, that every import is a `node:` builtin, that the package imports no delegation binding, and that no file in the repository names an external harness: the test greps the tree against a list of forbidden names held in the test itself.
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 16.1, 16.2, 16.3, 24.2, 24.4_
  - _Tests: mvp_

- [ ] 2. Finding catalogue, finding model and report renderers
  - Files: `src/findings.js`, `src/render/text.js`, `src/render/json.js`, `test/findings.test.js`, `test/render.test.js`
  - `CATALOGUE` is the single source of codes and severities; `makeFinding(code, file, line, message)` takes the severity from the catalogue and ignores a caller-supplied one.
  - `createReport`, `addSpecResult`, `sortReport` and `summarize` implement the order `spec` then `file` then `line` then `code`, and write no timestamp and no absolute path.
  - `renderText` groups by `CRITICAL`, `WARN`, `INFO`, prints `<file>:<line> <CODE> <message>`, then `<n> specs, <c> critical, <w> warn, <i> info`; colour only when explicitly enabled and `NO_COLOR` is unset.
  - `renderJson` is `JSON.stringify(report, null, 2)` with no extra field.
  - _Type: backend_
  - _Requirements: 11.2, 11.3_
  - _Tests: mvp_

- [ ] 3. Config, filesystem helpers and spec discovery
  - Files: `src/config.js`, `src/fs-utils.js`, `src/checker/discover.js`, `test/config.test.js`, `test/checker/discover.test.js`
  - `readConfig` returns `{version:1, specsDir:"specs", agents:[]}` when the file is absent and throws `{code:"E_CONFIG"}` on invalid JSON or a non-string `specsDir`; `resolveSpecsDir` applies flag, then config, then `specs`, and rejects `..` and an absolute path.
  - `fs-utils` provides `readText`, `writeAtomic` (temp file plus rename), `isNonEmptyDir` and `mkParent`.
  - `discoverSpecs` treats a directory as a spec when its name does not start with `_` or `.` and it holds `intent.md`, `architecture.md`, `tasks.md`, `grill.md` or a non-empty `contracts/`; it reports ignored spec-shaped directories as `SPEC_NAME_IGNORED`.
  - _Type: backend_
  - _Requirements: 2.1, 3.4, 10.2_
  - _Tests: mvp_

- [ ] 4. Frontmatter and git helpers
  - Files: `src/frontmatter.js`, `src/git.js`, `test/frontmatter.test.js`
  - `parseFrontmatter(text)` returns `{fields, bodyStart, ok}` for a flat `key: value` block delimited by `---`; `setFields(text, patch)` rewrites only the block and returns every byte outside it unchanged; `serialize` keeps field order.
  - A missing, unterminated or unparsable block returns `ok: false`, never a throw.
  - `src/git.js` exposes `resolveRef(cwd, ref)` and `commitOnly(cwd, path, message)`: the first runs `git rev-parse --verify <ref>`, the second commits one path through `git commit --only`, both through `node:child_process` with no shell. Neither mutates history beyond that one commit.
  - _Type: backend_
  - _Requirements: 17.1_
  - _Tests: yes_

- [ ] 5. `intent.md` checker
  - Files: `src/checker/intent.js`, `test/checker/intent.test.js`
  - Findings: `INTENT_MISSING`, `INTENT_NO_SCOPE`, `INTENT_NO_NON_GOALS`, `INTENT_PLACEHOLDER`, `INTENT_VAGUE_TERM`, `INTENT_NONE_FOUND`, `INTENT_NO_AC`, `INTENT_AC_UNTESTABLE`.
  - Requirement headings match `### Requirement <N>: <title>`; criteria are counted only inside `#### Acceptance Criteria`; a criterion is testable when it carries `(check: ...)` with a non-empty reference.
  - The placeholder list and the vague-adjective list are data at the top of the module; one vague finding per line, maximum.
  - The function is pure: `{text, file}` in, findings out, no disk access, no throw.
  - _Type: backend_
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - _Tests: yes_

- [ ] 6. Architecture-to-contract link checker
  - Files: `src/checker/architecture.js`, `test/checker/architecture.test.js`
  - Findings: `ARCH_MISSING`, `ARCH_MISSING_SECTION`, `ARCH_UNREFERENCED_CONTRACT`, `ARCH_UNKNOWN_CONTRACT`.
  - Required sections match by heading prefix: `## Components`, `## Data Model`, `## Error Model`, `## CLI Surface`, `## Testing`.
  - A contract reference is a backticked `contracts/<name>.md` path, so a path drawn inside a tree or a fenced block is not mistaken for a reference; a referenced file must exist, and every file in `contracts/` must be referenced.
  - _Type: backend_
  - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - _Tests: yes_

- [ ] 7. Contract file checker
  - Files: `src/checker/contracts.js`, `test/checker/contracts.test.js`
  - Findings: `CONTRACTS_EMPTY`, `CONTRACT_MISSING_SECTION`, `CONTRACT_NO_ERROR_TABLE`, `CONTRACT_BAD_TABLE`, `CONTRACT_ERROR_NO_CONDITION`.
  - The `## Errors` section runs to the next `## ` heading and may hold several tables; every table header must include `Code` and `Condition`; the Condition cell of every data row must be non-empty.
  - Table parsing tolerates alignment colons and escaped pipes; a row whose cell count is short is reported, not crashed on.
  - _Type: backend_
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - _Tests: yes_

- [ ] 8. Lifecycle checker
  - Files: `src/checker/lifecycle.js`, `test/checker/lifecycle.test.js`
  - Findings: `LIFECYCLE_NO_FRONTMATTER`, `LIFECYCLE_UNKNOWN_STATUS`, `LIFECYCLE_NO_BRANCH`, `LIFECYCLE_NO_COMMIT`, `LIFECYCLE_BAD_DATE`.
  - Invariants exactly as `contracts/lifecycle.md`: the six states with their ordinals, `branch` required for `in-progress` and `shipped`, a sha matching `^[0-9a-f]{7,40}$` required for `shipped`, `archived` exempt from both, dates in `YYYY-MM-DD`.
  - An unknown state suppresses the field invariants for that spec: one clear finding beats four derived ones.
  - _Type: backend_
  - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6_
  - _Tests: yes_

- [ ] 9. `tasks.md` checker: numbering, files, markers, coverage
  - Files: `src/checker/tasks.js`, `test/checker/tasks.test.js`
  - Findings: `TASK_NO_TASKS`, `TASK_DUP_NUMBER`, `TASK_NUMBER_GAP`, `TASK_NO_FILES`, `TASK_NO_REQUIREMENTS_REF`, `TASK_UNKNOWN_REQUIREMENT`, `COVERAGE_UNCOVERED_REQUIREMENT`, `TASK_MALFORMED_CHECKBOX`, `TASK_STATUS`, `TASK_IN_PROGRESS`, `TASK_NO_OWNER`, `TASK_STALE_OWNER`, `TASK_NO_TYPE`, `TASK_NO_TESTS`.
  - Task grammar as `contracts/spec-format.md`: `- [ ] N. Title` at column 0, optional `*`, block runs to the next task or `## ` heading, `Files:` required, `_Type:` and `_Tests:` in their closed vocabularies, `_Requirements:` accepting `N.M` and `N.Ma`.
  - Marker semantics: `~` is claimed and requires `<!-- owner: <id> -->` on the same line; ` ` and `x` must not carry one.
  - Returns `{findings, markers, order}` so the graph checker and the claim commands reuse the parse; coverage runs in both directions.
  - _Type: backend_
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 22.8_
  - _Tests: yes_

- [ ] 10. Wave graph checker
  - Files: `src/checker/graph.js`, `test/checker/graph.test.js`
  - Findings: the thirteen `GRAPH_*` codes from `contracts/findings.md`.
  - JSON is extracted by brace balance from the first `{` after the heading; an unclosed structure and an unparsable body are different findings, not one.
  - `after` edges are validated for shape, existence, self-reference, agreement with the wave order and cycles; `dependsOn` accepts a wave of another file as `warn` and rejects a cycle as `critical`.
  - Traversal is iterative or depth-guarded; identifiers compare as strings.
  - _Type: backend_
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_
  - _Tests: yes_

- [ ] 11. `grill.md` checker
  - Files: `src/checker/grill.js`, `test/checker/grill.test.js`
  - Findings: `GRILL_MISSING`, `GRILL_TOO_FEW`, `GRILL_UNANSWERED`, `GRILL_NO_CHANGE`.
  - A question is `### Q<N>. <text>`; the block runs to the next `###` heading; `**Answer.**` must be followed by non-empty text and `**Change.**` must exist.
  - The minimum is three answered questions, declared as a constant; an empty answer and a placeholder marker are both `GRILL_UNANSWERED`.
  - _Type: backend_
  - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - _Tests: yes_

- [ ] 12. Source reference checker
  - Files: `src/checker/refs.js`, `test/checker/refs.test.js`
  - Scans the project for the marker `spec: <slug>` with a word boundary, skipping `.git/`, `node_modules/`, `specs/` and every dot-directory.
  - Findings: `REF_UNKNOWN_SPEC` at `critical` with `file:line`, `REF_ARCHIVED_SPEC` at `warn`, `REF_NONE_FOUND` at `info`.
  - Resolution reads only directory names plus each archived spec's lifecycle status, so the scan never parses a whole specification to answer one question.
  - _Type: backend_
  - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5_
  - _Tests: yes_

- [ ] 13. Check orchestrator and `check` command
  - Files: `src/checker/index.js`, `src/checker/location.js`, `src/commands/check.js`, `test/checker/index.test.js`, `test/checker/location.test.js`
  - `checkSpec` concatenates the seven checkers in file order; `runCheck` applies `--fail-on` and chooses the exit code.
  - `src/checker/location.js` scans every dot-directory of the project root except `.git` for specification artifacts and reports `SPEC_OUTSIDE_ROOT` at `critical`.
  - The command applies `--all` (archived specs are skipped otherwise) and `--refs` (the scan from task 12 is appended to the report), reads the disk, and prints exactly one JSON object for `--json`.
  - Error handling: `E_NOT_FOUND`, `E_NOT_DIR`, `E_CONFIG`, `E_IO`, `E_INTERNAL` with the exit codes from `contracts/cli.md`.
  - _Type: backend_
  - _Requirements: 1.5, 10.1, 11.1, 11.4, 11.5, 19.1, 19.2_
  - _Tests: yes_

- [ ] 14. Bundled templates
  - Files: `assets/templates/intent.md`, `assets/templates/architecture.md`, `assets/templates/tasks.md`, `assets/templates/grill.md`, `assets/templates/contracts/example.md`
  - English, each file independent of an agent: comments explain what to fill and one example line shows every required element.
  - `intent.md` carries a frontmatter block with the six-state vocabulary in a comment, `## Scope`, `## Non-Goals`, `### Requirement 1:` and `#### Acceptance Criteria` with a `(check: ...)` example.
  - `architecture.md` carries the five required sections and names `contracts/example.md`; the contract template carries Interface, Inputs, Outputs and an error table with `Code`, `Condition` and `Exit`.
  - `tasks.md` carries the task grammar with `Files:`, `_Type:`, `_Requirements:`, `_Tests:`, the three markers and a `## Task Dependency Graph` example with `waves` and `after`; `grill.md` carries the `### Q1.` / `**Answer.**` / `**Change.**` skeleton.
  - Every field the author must replace carries a placeholder marker, so a fresh skeleton is deliberately red under `check`.
  - _Type: docs_
  - _Requirements: 2.2_
  - _Tests: no_

- [ ] 15. Agent conventions, skills and the reviewing instruction
  - Files: `src/agents/conventions.js`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `assets/agents/review.md`, `test/agents.test.js`
  - `AGENTS` holds three rows: `opencode` (`AGENTS.md`, `.opencode/skills`, `.opencode/agents`), `claude` (`CLAUDE.md`, `.claude/skills`, `.claude/agents`), `codex` (`AGENTS.md`, `.codex/skills`, `.codex/agents`).
  - `resolveConventions({cwd, agent})` implements `auto` (existing directory, all matches, `opencode` when none), an explicit id, `all` and `none`.
  - `upsertManagedBlock` replaces only the text between `<!-- speclevel:begin -->` and `<!-- speclevel:end -->`, appends after one blank line when the markers are absent, and leaves every other byte untouched.
  - `review.md` states the four clauses of `contracts/review.md` — read-only, cited as `file:line`, ordered, one verdict line — and ends with a worked example whose last line is `VERDICT: CHANGES REQUESTED`.
  - The three skill files carry the same body: the five artifacts, the task markers, the wave graph, the verification section and the ten commands.
  - _Type: backend_
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 13.1, 13.2, 13.3, 13.4_
  - _Tests: yes_

- [ ] 16. Fixture corpus and catalogue completeness
  - Files: `test/fixtures/**`, `test/fixtures.test.js`
  - At least one fixture per catalogue code: duplicate number, numbering gap, task without files, unknown requirement, uncovered requirement, claimed task without owner, stale owner, task in two waves, wave cycle, `after` cycle, `after` against the waves, block order, broken JSON, unclosed braces, contract without a condition, unknown state, `in-progress` without branch, `shipped` without commit, archived spec, unknown reference, archived reference.
  - Each fixture directory holds the specification files plus `expected.json` with the expected codes and line numbers; the test compares sets, never message text.
  - `test/fixtures.test.js` walks `CATALOGUE` and fails when a code has no producing fixture.
  - _Type: backend_
  - _Requirements: 11.6_
  - _Tests: yes_

- [ ] 17. `init` command
  - Files: `src/commands/init.js`, `test/commands/init.test.js`
  - Writes `.speclevel/config.json`, the five templates into `specs/_template/`, then the agent integration for each resolved convention; every planned file gets `created`, `unchanged`, `replaced` or `skipped`.
  - `--dry-run` prints the statuses prefixed with `plan:` and writes nothing, not even a directory; `--force` turns `skipped` into `replaced`; `skipped` is `warn` and does not change the exit code.
  - Specification artifacts are written only under `specs/`; an agent directory receives the instruction block, the skills and `speclevel-review.md`, never a specification file.
  - _Type: backend_
  - _Requirements: 2.3, 2.4, 2.5, 2.6_
  - _Tests: mvp_

- [ ] 18. `new` command
  - Files: `src/commands/new.js`, `test/commands/new.test.js`
  - Validates the slug before building any path; guarantees no write outside `<specsDir>` for `..`, separators or an absolute name.
  - Creates `specs/<name>/` with the five artifacts; a non-empty target without `--force` is `E_SPEC_EXISTS` and exit 1.
  - Template source is `specs/_template/` when complete, else `assets/templates/`; substitution is a single pass over `{{name}}` and `{{date}}`, unknown tokens preserved.
  - _Type: backend_
  - _Requirements: 3.1, 3.3, 3.5_
  - _Tests: mvp_

- [ ] 19. Transition commands and the lifecycle guard
  - Files: `src/lifecycle.js`, `src/commands/transition.js`, `test/lifecycle.test.js`, `test/commands/transition.test.js`
  - One `transition({text, target, patch})` guard implements steps 1 to 6 of `contracts/lifecycle.md`; `status`, `start` and `ship` are thin wrappers over it, so no rule can exist in one command only.
  - Ordering: lower ordinal is `E_TRANSITION`; `ship` requires `in-progress`; `status` to `in-progress` is `E_NO_BRANCH`; `status` to `shipped` is `E_NO_COMMIT`; a malformed `--commit` is `E_BAD_COMMIT`; `--branch` resolution through `src/git.js` fails as `E_GIT`.
  - The write updates `status` and `updated` only, and exits 0 with `<name>: <from> -> <to>`.
  - _Type: backend_
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8_
  - _Tests: yes_

- [ ] 20. Context bundle builder and command
  - Files: `src/context.js`, `src/commands/context.js`, `test/commands/context.test.js`
  - `buildBundle({specDir, task})` returns the five sections of `contracts/cli.md`: the governing requirement blocks, the overview plus every architecture section mentioning a listed file, only the contracts the task block names, the task block itself, and the verification commands.
  - Requirements are selected by prefix from `_Requirements:`; architecture sections are matched by any path from `Files:` appearing in the section body; contracts are matched by an explicit `contracts/<name>.md` path in the task block.
  - `--out <file>` writes the Markdown bundle and prints nothing; `--json` prints one object with the five keys; `E_TASK_NOT_FOUND` for an unknown number.
  - The function is pure over parsed text so the skill and the command produce byte-identical bundles.
  - _Type: backend_
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7_
  - _Tests: yes_

- [ ] 21. Task claiming commands
  - Files: `src/markers.js`, `src/commands/claim.js`, `test/commands/claim.test.js`
  - `src/markers.js` parses a task line into `{number, marker, owner, title, line}` and rewrites exactly one line, preserving indentation, the optional `*` and the rest of the file byte for byte; it is the only writer of the owner comment.
  - Standalone: the three commands share one rule table — claim `[ ]` to `[~]` with owner, done `[~]` to `[x]`, release `[~]` to `[ ]`; same-owner re-claim and repeated done or release are no-ops reported as `unchanged`.
  - Refusals: `E_TASK_CLAIMED`, `E_TASK_FOREIGN`, `E_TASK_STATE`, `E_NO_OWNER`, `E_DIRTY`, `E_GIT`, each leaving the file untouched.
  - Each change is committed as one line through `commitOnly`; with `--no-commit` the write happens without a commit and the output says so.
  - _Type: backend_
  - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7_
  - _Tests: yes_

- [ ] 22. Delegation interface
  - Files: `src/delegation.js`, `test/delegation.test.js`
  - Exports the `Delegation` shape — `spawn`, `wait`, `collect` — plus the `TaskEnvelope`, `WorkerResult` and `TaskOutcome` typedefs, and `resolveBinding(env)` that returns `null` when no binding is present.
  - With `null`, the exported `localDelegation()` performs the work in place and yields `D_NO_BINDING` as a note on the outcome, never as a failure.
  - The module imports nothing from outside the package and declares no binding implementation; a test asserts both, and asserts that `spawn`, `wait` and `collect` are present on the returned object.
  - _Type: backend_
  - _Requirements: 24.1, 24.3_
  - _Tests: yes_

- [ ] 23. The `execute-spec` skill asset
  - Files: `assets/skills/execute-spec.md`, `test/skill-execute.test.js`
  - One file, independent of any harness: it takes the spec name, reads `tasks.md` and the wave graph, and computes the ready set as unchecked tasks whose wave predecessors and `after` dependencies are all done.
  - It names the exact command sequence per task: `context`, then `claim` before reading code, then delegate or work in place, then the verification commands, then `done` or `release`.
  - It states the stop condition (empty ready set), the skip rule (a claim refused by another owner skips that task and continues) and the rule that a task is done only after its verification passes.
  - A test asserts the file names all four commands, the ready-set rule, the claim-before-code rule and the verification-before-done rule, and that it never names an external harness.
  - _Type: docs_
  - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6_
  - _Tests: yes_

- [ ] 24. End-to-end CLI tests
  - Files: `test/e2e.test.js`
  - In a temporary git repository: `init`, `new demo`, `status demo approved`, `start demo --branch feature/demo`, `claim demo 1 --owner agent-a`, `context demo 1`, `done demo 1`, `ship demo --commit <sha>`, then `check` — each step asserting the exit code and the file it changed.
  - A broken copy (duplicate task number) exits 1 and the text output contains the `file:line`; an unknown command exits 2; every `--json` payload parses and carries the command field.
  - Also asserts that a specification written under `.opencode/specs/` makes `check` exit 1 with `SPEC_OUTSIDE_ROOT`, and that a claim on a dirty `tasks.md` exits 1 with `E_DIRTY` and creates no commit.
  - _Type: backend_
  - _Requirements: 1.5, 2.5, 3.1_
  - _Tests: yes_

- [ ] 25. Worked example specification
  - Files: `examples/todo-cli/specs/todo-cli/intent.md`, `examples/todo-cli/specs/todo-cli/architecture.md`, `examples/todo-cli/specs/todo-cli/tasks.md`, `examples/todo-cli/specs/todo-cli/grill.md`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Written in Russian, as the owner decided; the frontmatter carries `status: shipped` with a branch and a commit sha, because the example is presented as finished.
  - Every artifact satisfies the format contract: numbered requirements with `(check: ...)`, a contract with an error table, tasks with files, `_Type:` and owners resolved to `[x]`, a wave graph, and answered questions.
  - Mandatory acceptance: `speclevel check examples/todo-cli/specs` exits 0.
  - _Type: docs_
  - _Requirements: 14.1_
  - _Tests: no_

- [ ] 26. Example code and deviations
  - Files: `examples/todo-cli/package.json`, `examples/todo-cli/src/cli.js`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`, `examples/todo-cli/README.md`
  - The code implements the contract of the example specification; every source file carries the comment marker `spec: todo-cli`.
  - `DEVIATIONS.md` lists every divergence from the spec with the reason and the commit that introduced it.
  - No dependencies; `node --test` as the script.
  - _Type: backend_
  - _Requirements: 14.2_
  - _Tests: mvp_

- [ ] 27. README: positioning and quick start
  - Files: `README.md`
  - Keeps the pitch and adds the quick start `npm i -D speclevel`, `npx speclevel init`, `npx speclevel new <name>`, `npx speclevel check`, the four task commands, the lifecycle commands, the exit-code table and a link to `examples/todo-cli`.
  - The comparison section states measured numbers for the deterministic check and for the semantic review, and contains no unquantified adjective.
  - _Type: docs_
  - _Requirements: 15.1, 15.2, 15.3_
  - _Tests: no_

- [ ] 28. GitHub Actions
  - Files: `.github/workflows/ci.yml`
  - Node 20 and 22 in the matrix; `npm test`; `node bin/speclevel.js check specs --fail-on=critical`; `node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical`.
  - The job fails on exit 1; no `--json` in the log, because text is readable in a run summary.
  - _Type: docs_
  - _Requirements: 14.3_
  - _Tests: no_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4"] },
    { "id": 1, "tasks": ["5", "6", "7"], "dependsOn": [0] },
    { "id": 2, "tasks": ["8", "9", "10", "11"], "dependsOn": [1] },
    { "id": 3, "tasks": ["12", "13", "14", "15"], "dependsOn": [2] },
    { "id": 4, "tasks": ["16", "17", "18", "19"], "dependsOn": [3] },
    { "id": 5, "tasks": ["20", "21", "22", "23"], "dependsOn": [4] },
    { "id": 6, "tasks": ["24", "25", "26"], "dependsOn": [5] },
    { "id": 7, "tasks": ["27", "28"], "dependsOn": [6] }
  ],
  "after": {
    "13": ["12"],
    "23": ["22"],
    "26": ["25"]
  }
}
```

## Notes

Spec-level dependencies: none. This is the first specification in the repository; it consumes no
contract from another spec and shares no file with one. A future specification of the semantic layer
or of a converter can be cut from `master` once this one is merged.

Review order: the whole specification first, then waves ascending. Inside a wave the diffs are
independent; the only real sequence is the `after` edges above.

Shared files and constraints:

- `package.json` is edited by task 1 only. Tasks 14, 15 and 23 add files under `assets/`, already
  covered by the `files` field, so the manifest is not touched again.
- `README.md` is edited by task 27 only. No `AGENTS.md` or `CLAUDE.md` is created at the repository
  root: `init` writes those into a user project, never into this one.
- `specs/speclevel-mvp/` is the architect's artifact; workers do not edit it. The exception is task
  28, which reads it in CI.
- Tasks 25 and 26 are one example in two tasks: the file sets are disjoint, but 26 is only verified
  after 25 is merged.
- Execution is claimed before it starts: a worker running any task claims it with the command built
  in task 21. Until that task is merged, the conductor claims in the file by hand and says so.
- Every backend task uses only built-in `node:` modules: `fs`, `path`, `url`, `process`,
  `child_process`, `test`, `assert`.
- Tests run as `node --test --test-concurrency=4`; never raise the concurrency above four in any
  workflow.
- Language: code, identifiers and documentation strings are English; only the example specification
  under `examples/todo-cli` is Russian.
- No file in this repository names an external harness or a binding repository. The delegation
  interface is defined here; its implementations live elsewhere and are never referenced.

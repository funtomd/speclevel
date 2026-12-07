---
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
verdict: CHANGES REQUESTED
reviewed: 2026-12-06
blockers: 14
revision: 1
---

# Intent: speclevel MVP

## What it is

`speclevel` is a command-line toolkit for people who build software together with AI coding agents.
It writes a specification into a fixed structure, checks that structure deterministically, tracks the
specification from a draft to a shipped commit, and hands the result to an agent — with the exact
interface and the exact commands that prove the work is done.

An agent that receives a specification guesses when the specification is silent. `speclevel`
removes the silence: every interface has a contract, every task names its files, every handover
names its checks, and every specification states where it stands.

## Why

Existing spec workflows ask a language model whether a specification is good. That answer costs
money, takes minutes, and differs between runs. `speclevel` splits the question in two:

- **structure** — numbering, coverage, dependency graph, links between artifacts, lifecycle state —
  is answered by a deterministic checker, for free, in milliseconds, identically on every run, and
  it runs in CI;
- **meaning** — whether this is the right design at all — is answered by a separate read-only
  reviewing agent, once, as a gate.

The second answer is a review; the first is a test. Only the first belongs in a pipeline.

## The wish

A person with a wish should be able to scaffold a specification, question it, check it, start the
work on a branch, and ship it with the commit that closed it — and an agent should be able to
execute it without asking a single clarifying question, because the contract and the verification
section are already in it.

## Scope

One npm package on Node >= 20 with zero runtime dependencies, providing:

- `speclevel init` — lay the spec workspace, the templates and the agent integration into a project;
- `speclevel new <name>` — create `specs/<name>/` from the templates;
- `speclevel check [path]` — validate one specification or all of them, with a text or JSON report
  and a documented exit code;
- `speclevel status`, `speclevel start`, `speclevel ship` — move a specification forward through its
  lifecycle and record the branch and the commit that closed it;
- a specification format with these artifact kinds: `intent.md`, `architecture.md`, `contracts/<domain>.md`,
  `tasks.md`, `grill.md` and `review.md`;
- a shipped, read-only reviewing agent instruction;
- agent skills for opencode, Claude Code and Codex.

## Non-Goals

- **Model calls inside the CLI.** `check` never contacts a network service. The semantic layer is a
  reviewing agent the user runs, not a command this tool pays for.
- **Code generation.** `speclevel` writes and checks specifications; it never writes product code.
- **Orchestration, queues, runner processes, gate servers.** The tool stops at a validated
  specification and a dispatchable task list.
- **Adapters for foreign spec formats.** The format is defined by this repository; a converter is a
  separate product with its own fixture corpus.
- **A web interface.** The product is a CLI with a machine-readable report.
- **A project tracker.** The lifecycle is a state on the specification, not a board, an assignment
  or a notification system.
- **A harness binding.** The core defines the delegation interface and ships no implementation of
  it; a binding lives in its own repository and is never referenced from this one.

## Out of Scope

- Publishing to a registry, release automation and versioning policy.
- Localisation of the templates; the documentation language is a decision, not a feature.
- Performance tuning of the checker beyond the size of a repository that fits in memory.
- Editor plugins and JSON-schema distribution for the report.
- Rewriting git history: `ship` reads a commit sha and never creates a tag, a branch or a merge.

## Requirements

### Requirement 1: Entry point and exit contract

**User Story:** As a user, I want `speclevel` to answer `--version` and `--help`, and to fail only
with a documented exit code, so that I can embed it in a script without guessing.

#### Acceptance Criteria

1. WHEN `speclevel --version` runs THE CLI SHALL print one semver line and exit 0 (check: `test/cli.test.js`).
2. WHEN `speclevel --help` runs THE CLI SHALL print the commands `init`, `new`, `check`, `status`, `start`, `ship`, `context`, `plan`, `baseline`, `claim`, `done` and `release` and exit 0 (check: `test/cli.test.js`).
3. IF the command is unknown THEN THE CLI SHALL print `E_USAGE` to stderr, write nothing to stdout and exit 2 (check: `test/cli.test.js`).
4. IF the Node major version is below 20 THEN EVERY COMMAND EXCEPT `--version` AND `--help` SHALL print `E_NODE_VERSION` to stderr and exit 2 before touching the filesystem; `--version` and `--help` run on any Node version and exit 0 (check: `test/cli.test.js`).
5. WHEN any command finishes THE CLI SHALL exit with 0, 1 or 2 only, as defined by `contracts/cli.md` (check: `test/e2e.test.js`).

### Requirement 2: `init` lays out the workspace

**User Story:** As a user, I want one command to give me the templates, the configuration and the
skills of my agent, so that I never copy specification files by hand.

#### Acceptance Criteria

1. WHEN `init` runs in an empty directory THE CLI SHALL create `.speclevel/config.json` with `version`, `specsDir` and `agents` (check: `test/commands/init.test.js`).
2. WHEN `init` finishes THE DIRECTORY `specs/_template/` SHALL contain `intent.md`, `architecture.md`, `tasks.md`, `grill.md`, `deviations.md`, `amendment.md` and `contracts/example.md` (check: `test/commands/init.test.js`).
3. IF `--agent=auto` is given and the project contains none of `.opencode/`, `.claude/` or `.codex/` THEN THE CLI SHALL install the opencode convention (check: `test/commands/init.test.js`).
4. WHEN `--dry-run` is given THE CLI SHALL list every planned write and change no file (check: `test/commands/init.test.js`).
5. WHEN `init` runs twice on an unchanged tree THE CLI SHALL leave every file byte-identical and report `unchanged` (check: `test/commands/init.test.js`).
6. IF a target file differs and `--force` is absent THEN THE CLI SHALL keep the file, report `skipped` at `warn` level and still exit 0 (check: `test/commands/init.test.js`).

### Requirement 3: `new` creates a specification skeleton

**User Story:** As a user, I want a new specification to appear as a complete skeleton under
`specs/`, so that the only work left is content.

#### Acceptance Criteria

1. WHEN `new store-admin` runs THE CLI SHALL create `specs/store-admin/` containing the five artifacts (check: `test/commands/new.test.js`).
2. IF the name does not match `^[a-z0-9][a-z0-9-]{0,63}$` THEN THE CLI SHALL print `E_BAD_NAME`, exit 2 and write nothing (check: `test/commands/new.test.js`).
3. IF the target directory already holds a specification artifact and `--force` is absent THEN THE CLI SHALL print `E_SPEC_EXISTS` and exit 1 (check: `test/commands/new.test.js`).
4. WHEN `specs/_template/` exists THE CLI SHALL take the templates from it and use the bundled templates only as a fallback (check: `test/commands/new.test.js`).
5. WHEN a template contains `{{name}}` or `{{date}}` THE CLI SHALL substitute the spec slug and an ISO date, and leave any other token unchanged (check: `test/commands/new.test.js`).

### Requirement 4: `check` validates `intent.md`

**User Story:** As whoever owns the specification, I want to be told which requirement cannot fail a check and which
question is still open, so that a wish never reaches an executor disguised as a requirement.

#### Acceptance Criteria

1. IF `intent.md` is absent THEN THE CHECKER SHALL report `INTENT_MISSING` at `critical` (check: `test/checker/intent.test.js`).
2. IF `intent.md` has no `## Scope` or no `## Non-Goals` THEN THE CHECKER SHALL report `INTENT_NO_SCOPE` or `INTENT_NO_NON_GOALS` at `warn` (check: `test/checker/intent.test.js`).
3. IF a line contains a placeholder marker from the catalogue THEN THE CHECKER SHALL report `INTENT_PLACEHOLDER` at `critical` with the line number (check: `test/checker/intent.test.js`).
4. IF a line contains a vague adjective and no digit THEN THE CHECKER SHALL report `INTENT_VAGUE_TERM` at `info`, at most once per line (check: `test/checker/intent.test.js`).
5. IF a requirement has no numbered acceptance criterion THEN THE CHECKER SHALL report `INTENT_NO_AC` at `critical` (check: `test/checker/intent.test.js`).
6. IF an acceptance criterion names no check THEN THE CHECKER SHALL report `INTENT_AC_UNTESTABLE` at `critical` (check: `test/checker/intent.test.js`).
7. WHEN any finding is produced THE CHECKER SHALL name the file and a 1-based line number (check: `test/checker/intent.test.js`).
8. IF `intent.md` contains no heading of the form `### Requirement <N>:` THEN THE CHECKER SHALL report `INTENT_NONE_FOUND` at `warn` (check: `test/checker/intent.test.js`).

### Requirement 5: `check` validates the architecture-to-contract link

**User Story:** As a reviewer, I want every contract to be reachable from the architecture, so that
no interface exists in isolation and no architecture claims an interface that is missing.

#### Acceptance Criteria

1. IF `architecture.md` is absent THEN THE CHECKER SHALL report `ARCH_MISSING` at `critical` (check: `test/checker/architecture.test.js`).
2. IF `architecture.md` lacks one of the sections Components, Data Model, Error Model, CLI Surface, Testing THEN THE CHECKER SHALL report `ARCH_MISSING_SECTION` at `warn` (check: `test/checker/architecture.test.js`).
3. IF a file in `contracts/` is not referenced in `architecture.md` THEN THE CHECKER SHALL report `ARCH_UNREFERENCED_CONTRACT` at `critical` (check: `test/checker/architecture.test.js`).
4. IF `architecture.md` references a `contracts/*.md` path that does not exist THEN THE CHECKER SHALL report `ARCH_UNKNOWN_CONTRACT` at `warn` (check: `test/checker/architecture.test.js`).

### Requirement 6: `check` validates every contract file

**User Story:** As whoever executes the task, I want a contract to state its interface, its inputs, its outputs and
every error with a condition, so that I never invent a response shape or an error code.

#### Acceptance Criteria

1. IF `contracts/` holds no `.md` file THEN THE CHECKER SHALL report `CONTRACTS_EMPTY` at `critical` (check: `test/checker/contracts.test.js`).
2. IF a contract file lacks Interface, Inputs, Outputs or Errors THEN THE CHECKER SHALL report `CONTRACT_MISSING_SECTION` at `critical` (check: `test/checker/contracts.test.js`).
3. IF the `## Errors` section holds no table row THEN THE CHECKER SHALL report `CONTRACT_NO_ERROR_TABLE` at `critical` (check: `test/checker/contracts.test.js`).
4. IF the error table header lacks `Code` or `Condition` THEN THE CHECKER SHALL report `CONTRACT_BAD_TABLE` at `critical` (check: `test/checker/contracts.test.js`).
5. IF an error row leaves the Condition cell empty THEN THE CHECKER SHALL report `CONTRACT_ERROR_NO_CONDITION` at `critical` (check: `test/checker/contracts.test.js`).

### Requirement 7: `check` validates `tasks.md`

**User Story:** As a coordinator, I want task numbers to be a stable identity and coverage to hold
in both directions, so that no task and no requirement disappears silently.

#### Acceptance Criteria

1. IF a task number repeats THEN THE CHECKER SHALL report `TASK_DUP_NUMBER` at `critical` with the line of the second copy (check: `test/checker/tasks.test.js`).
2. IF the numbering has a gap THEN THE CHECKER SHALL report `TASK_NUMBER_GAP` at `critical` and list the missing numbers (check: `test/checker/tasks.test.js`).
3. IF a task lists no files THEN THE CHECKER SHALL report `TASK_NO_FILES` at `critical` (check: `test/checker/tasks.test.js`).
4. IF a task has no `_Requirements:` line with at least one identifier THEN THE CHECKER SHALL report `TASK_NO_REQUIREMENTS_REF` at `warn` (check: `test/checker/tasks.test.js`).
5. IF a task references a requirement that `intent.md` does not define THEN THE CHECKER SHALL report `TASK_UNKNOWN_REQUIREMENT` at `critical` (check: `test/checker/tasks.test.js`).
6. IF a requirement is referenced by no task THEN THE CHECKER SHALL report `COVERAGE_UNCOVERED_REQUIREMENT` at `warn` (check: `test/checker/tasks.test.js`).
7. IF a checkbox does not match `- [ ] N. Title` THEN THE CHECKER SHALL report `TASK_MALFORMED_CHECKBOX` at `warn` (check: `test/checker/tasks.test.js`).
8. WHEN the task pass finishes THE CHECKER SHALL report `TASK_STATUS` at `info` with open, claimed and done counts, and `TASK_IN_PROGRESS` at `info` when the claimed count is above zero (check: `test/checker/tasks.test.js`).
9. IF a task lacks `_Type:` or `_Tests:` THEN THE CHECKER SHALL report `TASK_NO_TYPE` or `TASK_NO_TESTS` at `warn` (check: `test/checker/tasks.test.js`).
10. IF `tasks.md` contains no task line at all, whatever its marker THEN THE CHECKER SHALL report `TASK_NO_TASKS` at `warn` (check: `test/checker/tasks.test.js`).

### Requirement 8: `check` validates the wave graph

**User Story:** As a coordinator, I want the graph to be executable without reading prose, so that
parallelism comes from data and not from interpretation.

#### Acceptance Criteria

1. IF the section `## Task Dependency Graph` is absent THEN THE CHECKER SHALL report `GRAPH_NO_HEADING` at `warn` (check: `test/checker/graph.test.js`).
2. IF the JSON object is missing, has unbalanced braces or does not parse THEN THE CHECKER SHALL report `GRAPH_NO_JSON`, `GRAPH_UNCLOSED_JSON` or `GRAPH_INVALID_JSON` at `critical` (check: `test/checker/graph.test.js`).
3. IF a wave names a task that does not exist THEN THE CHECKER SHALL report `GRAPH_UNKNOWN_TASK` at `critical` (check: `test/checker/graph.test.js`).
4. IF a task appears in two waves THEN THE CHECKER SHALL report `GRAPH_TASK_IN_MULTIPLE_WAVES` at `critical` with both wave ids (check: `test/checker/graph.test.js`).
5. IF a task appears in no wave THEN THE CHECKER SHALL report `GRAPH_TASK_UNASSIGNED` at `warn` (check: `test/checker/graph.test.js`).
6. IF the order of task blocks disagrees with the wave order THEN THE CHECKER SHALL report `GRAPH_BLOCK_ORDER` at `warn` (check: `test/checker/graph.test.js`).
7. IF `after` is not an object, a value is not an array, an edge names an unknown task or the task itself THEN THE CHECKER SHALL report `GRAPH_AFTER_NOT_OBJECT`, `GRAPH_AFTER_NOT_ARRAY`, `GRAPH_AFTER_UNKNOWN_TASK` or `GRAPH_AFTER_SELF` at `critical` (check: `test/checker/graph.test.js`).
8. IF an `after` edge contradicts the wave order THEN THE CHECKER SHALL report `GRAPH_AFTER_CONTRADICTS_WAVES` at `critical`; IF the edges form a cycle THEN `GRAPH_AFTER_CYCLE` at `critical`; IF an edge is already implied by the waves THEN `GRAPH_AFTER_REDUNDANT` at `info` (check: `test/checker/graph.test.js`).
9. IF `dependsOn` names a wave that the file does not define THEN THE CHECKER SHALL report `GRAPH_WAVE_UNKNOWN_DEPENDS_ON` at `warn`; IF the waves form a cycle THEN `GRAPH_WAVE_CYCLE` at `critical` (check: `test/checker/graph.test.js`).

### Requirement 9: `check` validates `grill.md`

**User Story:** As a reviewer, I want proof that the questions were asked before the specification
was written, so that an agent cannot present an assumption as an owner decision.

#### Acceptance Criteria

1. IF `grill.md` is absent THEN THE CHECKER SHALL report `GRILL_MISSING` at `critical` (check: `test/checker/grill.test.js`).
2. IF `grill.md` holds fewer than three answered questions THEN THE CHECKER SHALL report `GRILL_TOO_FEW` at `critical` (check: `test/checker/grill.test.js`).
3. IF an answer is empty or carries a placeholder marker THEN THE CHECKER SHALL report `GRILL_UNANSWERED` at `critical` (check: `test/checker/grill.test.js`).
4. IF a question has no `Change.` line THEN THE CHECKER SHALL report `GRILL_NO_CHANGE` at `warn` (check: `test/checker/grill.test.js`).

### Requirement 10: `check` enforces the specification root

**User Story:** As the owner of the repository, I want specifications to live only under `specs/`,
so that no agent directory becomes a second, invisible source of truth.

#### Acceptance Criteria

1. IF a specification artifact is found under a dot-directory of the project root other than `.git` THEN THE CHECKER SHALL report `SPEC_OUTSIDE_ROOT` at `critical` (check: `test/checker/location.test.js`).
2. WHEN a directory name starts with `_` or `.` THE CHECKER SHALL NOT treat it as a specification (check: `test/checker/discover.test.js`).
3. IF the checked directory holds none of the artifact kinds THEN THE CHECKER SHALL report `SPEC_EMPTY` at `warn` (check: `test/checker/discover.test.js`).
4. IF a spec-shaped directory is skipped because its name starts with `_` or `.` THEN THE CHECKER SHALL report `SPEC_NAME_IGNORED` at `info` (check: `test/checker/discover.test.js`).

### Requirement 11: Machine-readable report

**User Story:** As a CI author, I want one stable JSON object and an explicit failure threshold, so
that a warning is never mistaken for a blocker.

#### Acceptance Criteria

1. WHEN `--json` is given THE CLI SHALL write one JSON object per line to stdout — stage events first, the report last — and nothing else on stdout (check: `test/checker/index.test.js`).
2. WHEN a finding is produced THE CLI SHALL represent it with `code`, `severity`, `file`, `line` and `message` (check: `test/findings.test.js`).
3. WHEN the same input is checked twice THE CLI SHALL produce byte-identical JSON: specs by path, findings by file, then line, then code (check: `test/render.test.js`).
4. WHEN the report is complete THE CLI SHALL include a summary with the spec count and a count per severity (check: `test/render.test.js`).
5. WHEN `--fail-on=warn` is given THE CLI SHALL exit 1 on any `warn` or `critical` finding; WHEN `--fail-on=none` is given THE CLI SHALL exit 0 whatever the findings (check: `test/checker/index.test.js`).
6. WHEN the fixture corpus is checked THE TEST SUITE SHALL prove that every catalogue code is reachable by at least one fixture (check: `test/fixtures.test.js`).

### Requirement 12: Read-only reviewing agent

**User Story:** As a maintainer, I want a shipped reviewing instruction that cannot edit the spec
and must cite the line it objects to, so that the semantic layer is auditable.

#### Acceptance Criteria

1. WHEN the reviewing instruction is read THEN IT SHALL state that the agent may not edit any file and may not use a writing tool (check: `test/agents.test.js`).
2. WHEN the reviewing instruction is read THEN IT SHALL require every blocker to be reported as `file:line` (check: `test/agents.test.js`).
3. WHEN a review finishes THEN THE ANSWER SHALL end with exactly one verdict line, one of `APPROVED`, `CHANGES REQUESTED` or `BLOCKED` (check: `test/agents.test.js`).
4. WHEN `init` installs a convention THE CLI SHALL install the reviewing instruction into that convention's agent directory (check: `test/commands/init.test.js`).

### Requirement 13: Agent skills

**User Story:** As a user, I want my agent to see the format and the commands after `init`, so that
I do not restate the convention in every conversation.

#### Acceptance Criteria

1. WHEN `init` installs the opencode convention THE CLI SHALL create `.opencode/skills/speclevel/SKILL.md` and a managed block in `AGENTS.md` (check: `test/agents.test.js`).
2. WHEN `init` installs the Claude Code convention THE CLI SHALL create `.claude/skills/speclevel/SKILL.md` and a managed block in `CLAUDE.md` (check: `test/agents.test.js`).
3. WHEN `init` installs the Codex convention THE CLI SHALL create `.codex/skills/speclevel/SKILL.md` and a managed block in `AGENTS.md` (check: `test/agents.test.js`).
4. WHEN `init` runs again THE CLI SHALL replace only the text between the markers and leave the rest of the file byte-identical (check: `test/agents.test.js`).
5. WHEN `init` installs a convention THE CLI SHALL also install the execution skill as `<skillsDir>/execute-spec/SKILL.md` and the reviewing skill as `<skillsDir>/speclevel-review/SKILL.md` (check: `test/commands/init.test.js`).

### Requirement 14: Worked example and continuous check

**User Story:** As a reader, I want to see a complete specification and the code it produced, so
that I can judge the tool before installing it.

#### Acceptance Criteria

1. WHEN `speclevel check` runs on `examples/todo-cli/specs` THE CLI SHALL exit 0 with no `critical` finding (check: `test/e2e.test.js`).
2. WHEN the example is opened THEN `examples/todo-cli/` SHALL hold the code generated from the spec and a `DEVIATIONS.md` listing every divergence (check: `test/e2e.test.js`).
3. WHEN the workflow runs THEN CI SHALL check `specs/` and `examples/` and fail on exit 1 (check: `.github/workflows/ci.yml`).

### Requirement 15: README comparison

**User Story:** As a prospective user, I want a comparison with numbers instead of adjectives, so
that I can decide in one screen.

#### Acceptance Criteria

1. WHEN the README is read THEN IT SHALL show the sequence `init`, `new`, `check` with no missing step (check: `test/readme.test.js`).
2. WHEN the README comparison is read THEN IT SHALL contain the numbers produced by the procedure in `architecture.md`, for the deterministic layer and for one semantic round of the example, each with the command that produced it, and no unquantified adjective (check: `test/readme.test.js`).
3. WHEN the README is read THEN IT SHALL link to `examples/todo-cli` (check: `test/readme.test.js`).

### Requirement 16: Package and delivery

**User Story:** As a user, I want to install the tool without a dependency tree, so that it never
brings foreign code into my project.

#### Acceptance Criteria

1. WHEN `package.json` is read THEN IT SHALL declare neither `dependencies` nor `devDependencies` (check: `test/packaging.test.js`).
2. WHEN `npm pack --dry-run` runs THEN THE ARCHIVE SHALL contain `bin`, `src`, `assets/templates` and `assets/skills` (check: `test/packaging.test.js`).
3. WHEN the sources are read THEN EVERY BARE import SHALL be a built-in `node:` module, relative imports SHALL stay inside `src/`, and `engines.node` SHALL be `>=20` (check: `test/packaging.test.js`).
4. WHEN `package.json` is read THEN IT SHALL declare `"license": "MIT"`, and the repository SHALL carry a `LICENSE` file (check: `test/packaging.test.js`).

### Requirement 17: Lifecycle state in the frontmatter

**User Story:** As a reader, I want a specification to state where it stands at its own top, so that
I never open a second file or ask a person for the state.

#### Acceptance Criteria

1. WHEN a specification is read ITS STATE SHALL come from a frontmatter block at the top of `intent.md` with the fields `status`, `branch`, `started`, `shipped`, `updated`, `revision` and, when superseded, `superseded_by` (check: `test/checker/lifecycle.test.js`).
2. IF `intent.md` has no frontmatter block or the block never closes THEN THE CHECKER SHALL report `LIFECYCLE_NO_FRONTMATTER` at `critical` (check: `test/checker/lifecycle.test.js`).
3. IF `status` is absent or is not one of `draft`, `grilled`, `approved`, `in-progress`, `shipped`, `archived`, `superseded` THEN THE CHECKER SHALL report `LIFECYCLE_UNKNOWN_STATUS` at `critical` (check: `test/checker/lifecycle.test.js`).
4. IF the status is `in-progress` or `shipped` and `branch` is empty THEN THE CHECKER SHALL report `LIFECYCLE_NO_BRANCH` at `critical` (check: `test/checker/lifecycle.test.js`).
5. IF the status is `shipped` and `shipped` is absent or does not match `^[0-9a-f]{7,40}$` THEN THE CHECKER SHALL report `LIFECYCLE_NO_COMMIT` at `critical` (check: `test/checker/lifecycle.test.js`).
6. IF `started`, `updated` or `archived` does not match `YYYY-MM-DD`, or `updated` is absent, THEN THE CHECKER SHALL report `LIFECYCLE_BAD_DATE` at `warn` (check: `test/checker/lifecycle.test.js`).
7. WHEN a specification is `superseded` IT SHALL name the specification that replaced it in `superseded_by` (check: `test/checker/lifecycle.test.js`).
8. IF the status is `superseded` and `superseded_by` names no existing specification THEN THE CHECKER SHALL report `LIFECYCLE_NO_SUPERSEDED_BY` at `critical` (check: `test/checker/lifecycle.test.js`).

### Requirement 18: Lifecycle transitions

**User Story:** As an owner, I want the state to move in one direction only, with the branch and the
commit recorded when they exist, so that no specification can be silently un-shipped or un-started.

#### Acceptance Criteria

1. WHEN `speclevel status <name> <state>` moves to a later state THE CLI SHALL write `status` and `updated`, keep every other byte of `intent.md`, and exit 0 (check: `test/commands/transition.test.js`).
2. IF the target state is earlier than the current one THEN THE CLI SHALL print `E_TRANSITION`, exit 1 and leave the file unchanged (check: `test/commands/transition.test.js`).
3. WHEN `speclevel start <name> --branch <branch>` runs THE CLI SHALL set `in-progress`, write `branch` and `started`, and exit 0 (check: `test/commands/transition.test.js`).
4. WHEN `speclevel ship <name> --commit <sha>` runs THE CLI SHALL set `shipped` and write the sha (check: `test/commands/transition.test.js`).
5. WHEN `speclevel ship <name> --branch <b>` runs THE CLI SHALL resolve the ref through git and store the resolved sha (check: `test/commands/transition.test.js`).
6. IF git cannot resolve the ref or is unavailable THEN THE CLI SHALL print `E_GIT`, exit 2 and write nothing (check: `test/commands/transition.test.js`).
7. IF the target state is `in-progress` without a branch, or `shipped` without a commit, THEN THE CLI SHALL refuse with `E_NO_BRANCH` or `E_NO_COMMIT` and exit 2 (check: `test/commands/transition.test.js`).
8. IF no specification directory matches the name THEN THE CLI SHALL print `E_SPEC_NOT_FOUND` and exit 2 (check: `test/commands/transition.test.js`).
9. IF `ship` runs while any amendment is neither `applied` nor `rejected` THEN THE CLI SHALL print `E_AMEND_OPEN` and exit 1, because a specification must not ship with a known divergence (check: `test/commands/transition.test.js`).

### Requirement 19: Archived specifications are frozen

**User Story:** As a maintainer, I want an archived specification to leave the pipeline without
leaving the repository, so that history stays readable and the working set stays small.

#### Acceptance Criteria

1. WHEN `check` runs without `--all` THE CLI SHALL validate only specifications whose status is neither `draft` nor `archived`, and report no finding for the others (check: `test/checker/index.test.js`).
2. WHEN `check --all` runs THE CLI SHALL validate every status, drafts and archives included (check: `test/checker/index.test.js`).
3. IF `status <name> archived` is requested and any task is neither done nor manual, or the mechanical check reports a `critical` finding, or `blockers` is above zero THEN THE CLI SHALL print `E_ARCHIVE_BLOCKED` and exit 1 (check: `test/commands/transition.test.js`).
4. WHEN a specification becomes `archived` THE CLI SHALL write `archived: YYYY-MM-DD` into the frontmatter (check: `test/commands/transition.test.js`).
5. IF the archive transition runs while any amendment is neither `applied` nor `rejected` THEN THE CLI SHALL print `E_AMEND_OPEN` and exit 1 (check: `test/commands/transition.test.js`).

### Requirement 20: Source references a specification by id

**User Story:** As a maintainer, I want code to name the specification that governs it, so that a
stale reference is caught by the same command that checks the specs.

#### Acceptance Criteria

1. WHEN a source file carries the comment marker `spec: <name>` THE TOOL SHALL treat it as a reference to the specification with that slug (check: `test/checker/refs.test.js`).
2. WHEN `check --refs` finds a marker whose slug has no specification under `specs/` THEN THE CLI SHALL report `REF_UNKNOWN_SPEC` at `critical` (check: `test/checker/refs.test.js`).
3. WHEN `check --refs` finds a marker whose slug names an archived specification THEN THE CLI SHALL report `REF_ARCHIVED_SPEC` at `warn` (check: `test/checker/refs.test.js`).
4. WHEN `check --refs` finds no marker at all THEN THE CLI SHALL report `REF_NONE_FOUND` at `info` (check: `test/checker/refs.test.js`).
5. WHEN the reference scan runs THE CLI SHALL skip `.git/`, `node_modules/`, `specs/` and every dot-directory (check: `test/checker/refs.test.js`).

### Requirement 21: Context bundle for one task

**User Story:** As whoever executes the task, I want one command to hand me exactly the material my task needs, so
that I read five hundred lines instead of five thousand and still miss nothing.

#### Acceptance Criteria

1. WHEN `speclevel context <spec> <task>` runs THE CLI SHALL print a bundle whose first section is the `### Requirement N:` blocks named by the task's `_Requirements:` line, with their acceptance criteria unchanged (check: `test/commands/context.test.js`).
2. WHEN the bundle is assembled THE CLI SHALL include the `## Overview` section and every architecture section whose body mentions a path from the task's `Files:` list (check: `test/commands/context.test.js`).
3. WHEN the bundle is assembled THE CLI SHALL include only the contract files that the task block names by path (check: `test/commands/context.test.js`).
4. WHEN the bundle is assembled THE CLI SHALL include the task block with its file list and its verification commands (check: `test/commands/context.test.js`).
5. WHEN `--out <file>` is given THE CLI SHALL write the bundle to that file and print nothing to stdout (check: `test/commands/context.test.js`).
6. WHEN `--json` is given THE CLI SHALL print one object with the keys `requirements`, `architecture`, `contracts`, `files` and `verification` (check: `test/commands/context.test.js`).
7. IF the task number does not exist THEN THE CLI SHALL print `E_TASK_NOT_FOUND` and exit 2 (check: `test/commands/context.test.js`).

### Requirement 22: Task claiming

**User Story:** As a coordinator, I want a task to be claimed in writing before work starts and
released when it stops, so that two claimants never build the same task.

#### Acceptance Criteria

1. WHEN `speclevel claim <spec> <task> --owner <id>` runs THE CLI SHALL change the marker to `[~]`, record the owner on the task line, and commit the marker line together with the task's evidence file as a single commit (check: `test/commands/claim.test.js`).
2. IF another owner already holds the task THEN THE CLI SHALL print `E_TASK_CLAIMED`, exit 1 and leave the file unchanged (check: `test/commands/claim.test.js`).
3. WHEN the same owner claims a task it already holds THE CLI SHALL report `unchanged` and exit 0 (check: `test/commands/claim.test.js`).
4. WHEN `speclevel done` runs on a task held by the caller THE CLI SHALL set `[x]`, drop the owner record and commit (check: `test/commands/claim.test.js`).
5. WHEN `speclevel release` runs on a task held by the caller THE CLI SHALL set `[ ]`, drop the owner record and commit (check: `test/commands/claim.test.js`).
6. IF `done` or `release` runs on a task held by another owner THEN THE CLI SHALL print `E_TASK_FOREIGN` and exit 1 (check: `test/commands/claim.test.js`).
7. IF `tasks.md` carries any other uncommitted change THEN THE CLI SHALL print `E_DIRTY`, exit 1 and commit nothing (check: `test/commands/claim.test.js`).
8. IF a claimed task records no owner THEN THE CHECKER SHALL report `TASK_NO_OWNER` at `critical` (check: `test/checker/tasks.test.js`).
9. IF an unchecked or done task still records an owner THEN THE CHECKER SHALL report `TASK_STALE_OWNER` at `warn` (check: `test/checker/tasks.test.js`).

### Requirement 23: The execution skill

**User Story:** As an owner, I want one skill that drives a specification to completion, so that
execution is a repeatable procedure and not an improvised session.

#### Acceptance Criteria

1. WHEN `execute-spec` is loaded IT SHALL take one argument, the spec name, and read that spec's `tasks.md` (check: `test/skill-execute.test.js`).
2. WHEN the ready set is computed THE SKILL SHALL include only unchecked tasks whose wave predecessors and `after` dependencies are all done (check: `test/skill-execute.test.js`).
3. WHEN a task is about to start THE SKILL SHALL claim it with `speclevel claim` before reading code (check: `test/skill-execute.test.js`).
4. WHEN a bundle is needed THE SKILL SHALL use the same source as `speclevel context` (check: `test/skill-execute.test.js`).
5. WHEN the work is handed off THE SKILL SHALL delegate through the delegation interface and fall back to doing the work itself when no binding is configured (check: `test/skill-execute.test.js`).
6. WHEN the work is reported finished THE SKILL SHALL mark the task done only after the verification commands pass, and release it otherwise (check: `test/skill-execute.test.js`).
7. WHEN the skill is loaded IT SHALL carry a rationalization table: one row per excuse an agent makes before guessing, each with the action that replaces it (check: `test/skill-execute.test.js`).
8. WHEN a task names only files, or says "make it work", THE SKILL SHALL treat the task as unclear, stop, and fix the artifact instead of guessing (check: `test/skill-execute.test.js`).

### Requirement 24: Harness-neutral delegation

**User Story:** As a maintainer, I want the core to define delegation and ship no binding, so that
the tool works with a plain coding agent and never depends on someone else's runtime.

#### Acceptance Criteria

1. WHEN the sources are read THEN THE PACKAGE SHALL define the delegation interface with the operations spawn, wait and collect (check: `test/delegation.test.js`).
2. WHEN the package is read THEN IT SHALL contain no binding implementation and no import of a binding (check: `test/packaging.test.js`).
3. WHEN no binding is configured THE SKILL SHALL perform the work itself and report `D_NO_BINDING` as a note, not as a failure (check: `test/delegation.test.js`).
4. WHEN the repository is scanned THEN NO FILE SHALL reference an external harness or binding repository, and the scan SHALL exclude the test file that holds the forbidden names (check: `test/packaging.test.js`).

### Requirement 25: A running check is observable

**User Story:** As the person waiting, I want every stage of a long run to announce itself, so that
a run producing nothing for nineteen minutes cannot be mistaken for a hung process.

#### Acceptance Criteria

1. BEFORE any step that can take more than a second THE CLI SHALL print one line naming the stage, the target and the start time; WHEN the step returns THE CLI SHALL print one line with the outcome and the elapsed time (check: `test/commands/runstate.test.js`).
2. WHILE `check` runs on a specification THE CLI SHALL hold `specs/<name>/.run.json` containing `{command, startedAt, pid, args}`, and remove it when the process exits, by success or by failure (check: `test/commands/runstate.test.js`).
3. IF a second `check` targets a specification that is already held THEN THE CLI SHALL print `E_RUN_ACTIVE` and exit 1 without reading that spec (check: `test/commands/runstate.test.js`).
4. WHEN `speclevel status` runs on a held specification THE CLI SHALL print `reviewing since HH:MM` before the state line (check: `test/commands/runstate.test.js`).
5. WHEN `--json` is given THE CLI SHALL emit one object per stage, `{"event":"stage","name":"<stage>","state":"started"|"finished","elapsedMs":<n>}`, and the report as the last line (check: `test/commands/runstate.test.js`).
6. WHEN the run also writes its events to `specs/<name>/.run.jsonl` THEN `speclevel check --watch <spec>` SHALL tail that file until `specs/<name>/.run.json` disappears and exit with the observed code (check: `test/commands/runstate.test.js`).

### Requirement 26: The review is a skill, not a command

**User Story:** As an owner, I want the semantic layer to be an agent session driven by a skill, so
that the CLI stays deterministic and a review is auditable from its own artifact.

#### Acceptance Criteria

1. WHEN the reviewing skill starts IT SHALL take the spec name and, before anything else, run `speclevel check --json` and print `check: <n> tasks, <c> critical` (check: `test/skill-review.test.js`).
2. WHEN the mechanical check returns THE SKILL SHALL start one read-only pass per artifact — `intent.md`, `architecture.md`, `tasks.md`, `grill.md` and each file in `contracts/` — concurrently, each pass seeing only its own file plus the contract files that file references (check: `test/skill-review.test.js`).
3. WHEN a pass starts and when it ends THE SKILL SHALL print one line naming the artifact, the start time and the finding count, and no step SHALL block without such a line (check: `test/skill-review.test.js`).
4. WHEN the per-artifact passes finish THE SKILL SHALL run one merge pass over the links between artifacts, and ONLY that pass SHALL judge the links (check: `test/skill-review.test.js`).
5. WHEN the run ends THE SKILL SHALL write the verdict into `specs/<name>/review.md`, appending a round and never overwriting an earlier one (check: `test/skill-review.test.js`).
6. WHEN a round is written IT SHALL carry the round number, the date, the agent and model, the blockers as `file:line` and the verdict (check: `test/checker/review.test.js`).
7. WHEN the skill returns THE ANSWER SHALL be exactly one line `<VERDICT> · <n> blockers · specs/<name>/review.md` (check: `test/skill-review.test.js`).
8. WHEN the verdict is `APPROVED` THE SKILL SHALL set the frontmatter status to `approved` and record the review date; WHEN the verdict is `CHANGES REQUESTED` THE SKILL SHALL restore the status it found and still record the review date (check: `test/skill-review.test.js`).
9. IF `review.md` lists rounds out of order, or a round without a verdict THEN THE CHECKER SHALL report `REVIEW_ROUND_OUT_OF_ORDER` or `REVIEW_ROUND_NO_VERDICT` at `critical` (check: `test/checker/review.test.js`).
10. IF `review.md` carries a round without a date or an agent THEN THE CHECKER SHALL report `REVIEW_ROUND_INCOMPLETE` at `warn` (check: `test/checker/review.test.js`).
11. WHEN the reviewing skill is loaded IT SHALL carry the same rationalization table and the same unclear-task rule as the execution skill (check: `test/skill-review.test.js`).

### Requirement 27: Machine verdict and merge gate

**User Story:** As a maintainer, I want the verdict in a machine-readable field and a gate that
reads it, so that CI can block a merge and a prose file never has to be parsed.

#### Acceptance Criteria

1. WHEN a review round ends THE SKILL SHALL write `verdict`, `reviewed` and `blockers` into the frontmatter of `intent.md` (check: `test/skill-review.test.js`).
2. IF `verdict` is present and is not one of `APPROVED`, `CHANGES REQUESTED` or `BLOCKED` THEN THE CHECKER SHALL report `LIFECYCLE_UNKNOWN_VERDICT` at `critical` (check: `test/checker/lifecycle.test.js`).
3. IF `blockers` is present and is not a non-negative integer THEN THE CHECKER SHALL report `LIFECYCLE_BAD_BLOCKERS` at `critical` (check: `test/checker/lifecycle.test.js`).
4. WHEN `check --gate [--base <ref>]` runs THE CLI SHALL take every specification touched by `git diff --name-only <ref>` and exit 1 for each one whose status is neither `approved` nor `shipped` (check: `test/commands/gate.test.js`).
5. WHEN a gated specification records `blockers` above zero THE CLI SHALL exit 1 (check: `test/commands/gate.test.js`).
6. WHEN the diff touches no specification THE CLI SHALL exit 0 (check: `test/commands/gate.test.js`).
7. WHEN `--gate` runs THE CLI SHALL print one line per gated specification, `<spec> <status> blockers=<n>` (check: `test/commands/gate.test.js`).

### Requirement 28: Baseline entry for a live repository

**User Story:** As someone with a large codebase and no specs, I want the first draft of a
specification generated from the code I already have, so that adoption does not start from a blank
page.

#### Acceptance Criteria

1. WHEN `speclevel baseline <name>` runs THE CLI SHALL create `specs/<name>/` with `intent.md`, `architecture.md`, `tasks.md` and one contract file (check: `test/commands/baseline.test.js`).
2. WHEN the scan runs THE CLI SHALL inventory every module directory, every exported symbol and every schema file, and write that inventory into `architecture.md` (check: `test/commands/baseline.test.js`).
3. WHEN the scan finds no source file THE CLI SHALL still create the four artifacts with an empty inventory and exit 0 (check: `test/commands/baseline.test.js`).
4. IF the target directory already holds a specification artifact THEN THE CLI SHALL print `E_SPEC_EXISTS` and exit 1 (check: `test/commands/baseline.test.js`).
5. WHEN the generated specification is read ITS status SHALL be `draft` (check: `test/commands/baseline.test.js`).
6. WHEN `--json` is given THE CLI SHALL print `{ "event": "result", "command": "baseline", "spec": "...", "modules": [], "exports": [], "schemas": [] }` (check: `test/commands/baseline.test.js`).

### Requirement 29: Plan and preflight

**User Story:** As whoever executes the task, I want the next task chosen for me by a command and the ground checked
before I start, so that I never pick work out of order or build on a moved file.

#### Acceptance Criteria

1. WHEN `speclevel plan <spec> --json` runs THE CLI SHALL return `waves`, each task with its number and a `blockedBy` array naming the tasks that must finish first (check: `test/commands/plan.test.js`).
2. WHEN the plan is computed THE CLI SHALL return `next`: the first task in wave order that is unchecked, is not manual, and whose wave predecessors and `after` dependencies are done (check: `test/commands/plan.test.js`).
3. WHEN every task is done or manual THE CLI SHALL return `next: null` (check: `test/commands/plan.test.js`).
4. WHEN the execution skill runs IT SHALL take its task from `plan` and SHALL NOT select a task by itself (check: `test/skill-execute.test.js`).
5. WHEN preflight runs THE SKILL SHALL report each of three conditions — a file named in a task that does not exist, a source file changed after `reviewed`, a specification older than the threshold — and SHALL stop only on a missing file (check: `test/skill-execute.test.js`).
6. WHEN the threshold is not configured THE SKILL SHALL use 14 days (check: `test/skill-execute.test.js`).
7. WHEN `plan` runs IT SHALL give every task a state among `ready`, `blocked` and `already-implemented` (check: `test/commands/plan.test.js`).
8. WHEN a task is open and every path in its `Outputs:` already exists in the working tree THE PLAN SHALL report that task as `already-implemented` (check: `test/commands/plan.test.js`).
9. WHEN a task is `already-implemented` THE PLAN SHALL list it under a separate `drifted` key, and SHALL NOT return it as `next` (check: `test/commands/plan.test.js`).
10. WHEN the execution skill meets a task the plan marks `already-implemented` IT SHALL NOT claim it and SHALL report the drift instead (check: `test/skill-execute.test.js`).

### Requirement 30: Task evidence and manual tasks

**User Story:** As a reviewer, I want the files a task actually touched recorded when it closes, so
that the review scope comes from evidence and not from a claim.

#### Acceptance Criteria

1. WHEN a task title begins with `[M]` THE TASK SHALL be manual work, outside what an agent may execute (check: `test/checker/tasks.test.js`).
2. WHEN a code task depends on an open manual task THE PLAN SHALL report that task as blocked (check: `test/commands/plan.test.js`).
3. WHEN `claim` runs THE CLI SHALL write `specs/<name>/evidence/<task>.json` with the owner and the start time (check: `test/commands/claim.test.js`).
4. WHEN `done` runs THE CLI SHALL record into the same file the files the task touched, taken from `git diff --name-only` since the claim commit (check: `test/commands/claim.test.js`).
5. WHEN `speclevel context <spec> <task>` runs and an evidence file exists for that task THE BUNDLE SHALL list the files recorded there instead of the task's `Files:` line (check: `test/commands/context.test.js`).
6. WHEN the execution skill sees a manual task IT SHALL NOT claim it, complete it or mark it done (check: `test/skill-execute.test.js`).
7. WHEN a code task depends on an open manual task THE SKILL SHALL stop the run and report it (check: `test/skill-execute.test.js`).
8. IF a task is marked done and no evidence entry exists for it THEN THE CHECKER SHALL report `TASK_EVIDENCE_MISSING` at `warn` (check: `test/checker/evidence.test.js`).
9. IF a task is open and every path in its `Outputs:` exists in the working tree THEN THE CHECKER SHALL report `TASK_ALREADY_IMPLEMENTED` at `warn`, so a marker that lies in either direction is visible before work starts (check: `test/checker/evidence.test.js`).
10. IF an amendment names the task in `affects` and is neither `applied` nor `rejected` THEN `done` SHALL print `E_AMEND_OPEN` and exit 1, because a task must not close under a rule that is about to change (check: `test/commands/claim.test.js`).
11. IF a deviation names the task and is still `open` THEN `done` SHALL print `E_DEVIATION_OPEN` and exit 1, because a task must not close with a known deviation (check: `test/commands/claim.test.js`).

### Requirement 31: Project principles, enforceable

**User Story:** As the owner of a repository, I want the rules the product lives by to be numbered
files with a check each, so that a review can cite a number instead of an opinion and the validator
can fail a violation.

#### Acceptance Criteria

1. WHEN `principles.md` is read THEN IT SHALL hold between five and nine numbered rules (check: `test/checker/principles.test.js`).
2. WHEN a rule is read THEN IT SHALL carry a `Check:` line naming `mechanical <id>` or `review <question>` (check: `test/checker/principles.test.js`).
3. IF a rule has no `Check:` line THEN THE CHECKER SHALL report `PRINCIPLE_NO_CHECK` at `critical` (check: `test/checker/principles.test.js`).
4. IF a `Check:` line names a mechanical id outside the registry or a review rule with no question THEN THE CHECKER SHALL report `PRINCIPLE_UNKNOWN_CHECK` at `critical` (check: `test/checker/principles.test.js`).
5. WHEN the validator runs THE CHECKER SHALL run every mechanical principle and report `PRINCIPLE_VIOLATED` at `critical` with the principle number and check id when it fails (check: `test/checker/principles.test.js`).
6. IF `principles.md` is absent THEN THE CHECKER SHALL report `PRINCIPLES_MISSING` at `warn` (check: `test/checker/principles.test.js`).
7. IF the rule count is outside five to nine THEN THE CHECKER SHALL report `PRINCIPLE_COUNT` at `warn` (check: `test/checker/principles.test.js`).
8. WHEN a review blocker touches a principle THEN THE BLOCKER SHALL cite its number as `violates principle <n>` (check: `test/skill-review.test.js`).
9. WHEN a specification contradicts a principle THE REVIEW SHALL return `CHANGES REQUESTED` and the status SHALL NOT become `approved` (check: `test/skill-review.test.js`).

### Requirement 32: Incremental validation

**User Story:** As an author, I want to check the one block I just wrote in under a second, so that a
defect is found while the block is still in my hands instead of at the end of a whole draft.

#### Acceptance Criteria

1. WHEN `check --file <path>` runs THE CLI SHALL validate only that file and finish in under one second for a file of up to 2 000 lines (check: `test/commands/check-subset.test.js`).
2. WHEN `check --only <artifact>` runs THE CLI SHALL run only that artifact's checker, where the artifact is one of `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`, `principles` (check: `test/commands/check-subset.test.js`).
3. IF `--only` names an artifact outside that set THEN THE CLI SHALL print `E_USAGE` and exit 2 (check: `test/commands/check-subset.test.js`).
4. WHEN `--file` or `--only` runs THE CLI SHALL make no network call and start no model (check: `test/commands/check-subset.test.js`).
5. WHEN `--only=tasks` runs and the file also has a wave graph THEN THE CLI SHALL NOT report a graph finding, because a subset reports only what it ran (check: `test/commands/check-subset.test.js`).

### Requirement 33: Derived values are counted, never typed

**User Story:** As a maintainer, I want a stated count to be recomputed by the checker, so that the
two drifts we already paid for — a code count and a rule count — cannot happen again.

#### Acceptance Criteria

1. WHEN a specification states a count for tasks, waves, principles, contracts or finding codes THE CHECKER SHALL recompute that count and report `DERIVED_MISMATCH` at `critical` when the stated and the counted numbers differ (check: `test/checker/derived.test.js`).
2. WHEN the count is written as a reference instead — "see the catalogue", "the waves below" — THE CHECKER SHALL report nothing (check: `test/checker/derived.test.js`).
3. WHEN `DERIVED_MISMATCH` is reported IT SHALL name the file, the line, the stated number and the counted number (check: `test/checker/derived.test.js`).
4. WHEN a count describes a subset — the `GRAPH_*` family, the mechanical principles — IT SHALL be written as a reference and never as a number, because a subset has no single source of truth (check: `test/checker/derived.test.js`).

### Requirement 34: Forward consumption is a graph error

**User Story:** As a coordinator, I want a task that needs something a later wave creates to fail the
graph check, so that no one opens a task whose input does not exist yet.

#### Acceptance Criteria

1. WHEN a task block is parsed IT SHALL declare `Outputs:` and `Inputs:`, each a list of paths or the word `none` (check: `test/checker/tasks.test.js`).
2. IF a task declares no `Outputs:` or no `Inputs:` THEN THE CHECKER SHALL report `TASK_NO_IO` at `critical` (check: `test/checker/tasks.test.js`).
3. IF two tasks declare the same output path THEN THE CHECKER SHALL report `TASK_DUPLICATE_OUTPUT` at `critical` (check: `test/checker/tasks.test.js`).
4. IF a task consumes a path that another task outputs in a later wave, or in the same wave without an `after` edge THEN THE CHECKER SHALL report `GRAPH_FORWARD_CONSUMPTION` at `critical` (check: `test/checker/forward.test.js`).
5. IF a task consumes a path that no task outputs and no repository file provides THEN THE CHECKER SHALL report `GRAPH_UNOWNED_INPUT` at `warn` (check: `test/checker/forward.test.js`).

### Requirement 35: The authoring loop

**User Story:** As an owner, I want the spec written block by block against the checker, so that the
whole-spec gate only ever judges meaning and never structure.

#### Acceptance Criteria

1. WHEN an authoring skill has written a block of a specification IT SHALL run the matching `check --only` before starting the next block (check: `test/skill-author.test.js`).
2. IF that subset reports a finding THEN THE SKILL SHALL fix the block before continuing and SHALL NOT draft the remaining blocks first (check: `test/skill-author.test.js`).
3. WHEN the whole-spec gate runs on a specification written by the loop IT SHALL find no mechanical finding (check: `test/e2e.test.js`).
4. WHEN a commit is made in this repository THE PRE-COMMIT HOOK SHALL run `speclevel check specs` and refuse the commit on a non-zero exit (check: `.githooks/pre-commit`).
5. WHEN the CLI is not built yet THE HOOK SHALL print a note and allow the commit instead of failing on a missing binary (check: `.githooks/pre-commit`).

### Requirement 36: Three lanes, chosen by what changed

**User Story:** As whoever owns a specification, I want a change to take the route its content
demands, so that a local choice costs nothing while a rule change is gated and a wrong unit is
replaced instead of patched.

#### Acceptance Criteria

1. WHEN a change alters no acceptance criterion, no contract field, no error code, no boundary and no non-goal THE TOOL SHALL record it as a deviation in `deviations.md` and gate nothing (check: `test/commands/raise.test.js`).
2. WHEN a change alters an acceptance criterion, a contract field, an error code, a boundary or a non-goal THE TOOL SHALL require an amendment under `amendments/`, gated by its delta alone (check: `test/commands/raise.test.js`).
3. WHEN a task or a unit must be added or removed THE TOOL SHALL require a new specification and mark the previous one `superseded` with `superseded_by` (check: `test/commands/raise.test.js`).
4. WHEN shipped guidance or a command message names an actor IT SHALL name a responsibility — "whoever raises the change", "whoever owns the specification" — and never a role name, a count of actors, or the assumption that an actor is a model (check: `test/agents.test.js`).

### Requirement 37: The amendment artifact

**User Story:** As a reviewer, I want the need and the evidence inside the amendment, so that judging
it is one read and never an investigation.

#### Acceptance Criteria

1. WHEN `raise <spec> --kind amendment` runs THE TOOL SHALL create `amendments/NNN-<slug>.md` whose frontmatter carries `status`, `revision`, `affects` and `evidence`, and whose body names the fragments it changes (check: `test/commands/raise.test.js`).
2. IF an amendment carries no `evidence` or an empty one THEN THE CHECKER SHALL report `AMENDMENT_NO_EVIDENCE` at `critical`, because an amendment without evidence is invalid (check: `test/checker/amendment.test.js`).
3. IF an amendment's `status` is outside `draft`, `approved`, `applied` and `rejected` THEN THE CHECKER SHALL report `AMENDMENT_BAD_STATUS` at `critical` (check: `test/checker/amendment.test.js`).
4. IF an amendment's file name does not match `NNN-<slug>.md` THEN THE CHECKER SHALL report `AMENDMENT_BAD_ID` at `critical` (check: `test/checker/amendment.test.js`).
5. WHEN a delta review runs on an amendment IT SHALL read the evidence from the artifact and SHALL NOT rediscover the facts (check: `test/skill-review.test.js`).

### Requirement 38: Amendment check

**User Story:** As whoever owns a specification, I want an amendment that cites a stale revision, an
unknown task or no evidence to fail before it is reviewed, so that a delta gate judges a sound
artifact.

#### Acceptance Criteria

1. IF an amendment's `revision` differs from the specification's current `revision` THEN THE CHECKER SHALL report `AMENDMENT_UNKNOWN_REVISION` at `critical` (check: `test/checker/amendment.test.js`).
2. IF `affects` names no task and no contract id THEN THE CHECKER SHALL report `AMENDMENT_NO_AFFECTS` at `critical` (check: `test/checker/amendment.test.js`).
3. IF `affects` names a task number that `tasks.md` does not define THEN THE CHECKER SHALL report `AMENDMENT_UNKNOWN_TASK` at `critical` (check: `test/checker/amendment.test.js`).
4. WHEN a deviation names a contract path or a requirement identifier THE CHECKER SHALL report `DEVIATION_OUT_OF_LANE` at `warn`, because that change belonged to the amendment lane (check: `test/checker/deviations.test.js`).

### Requirement 39: Applying an amendment

**User Story:** As whoever owns a specification, I want an approved amendment to move the specification
forward in one step, so that no finished work survives a rule it no longer satisfies.

#### Acceptance Criteria

1. WHEN `amend apply <spec> <n>` runs on an `approved` amendment THE TOOL SHALL bump `revision`, move `updated` to today and set the amendment's status to `applied` (check: `test/commands/amend.test.js`).
2. WHEN an affected task is already done THE TOOL SHALL reopen it — the marker returns to `[ ]` and the line gains a note naming the amendment — so the work is redone against the new text (check: `test/commands/amend.test.js`).
3. WHEN the amendment declares new tasks THE TOOL SHALL append them with the next numbers in a new final wave and rewrite the graph so the wave order still holds (check: `test/commands/amend.test.js`).
4. IF the amendment is not `approved` THEN THE TOOL SHALL print `E_AMEND_NOT_APPROVED` and exit 1 without changing a file (check: `test/commands/amend.test.js`).
5. IF the amendment is already `applied` THEN THE TOOL SHALL print `E_AMEND_APPLIED` and exit 1 (check: `test/commands/amend.test.js`).

### Requirement 40: The amendment review

**User Story:** As whoever pays for review, I want an amendment judged on its delta alone, so that a
one-line rule change costs one line and not a whole specification.

#### Acceptance Criteria

1. WHEN an amendment is reviewed THE REVIEW SHALL read only the amendment, the fragments it names and its evidence (check: `test/skill-review.test.js`).
2. WHEN an amendment is reviewed THE REVIEW SHALL NOT re-run the whole-specification review (check: `test/skill-review.test.js`).
3. WHEN an amendment review runs IT SHALL have two rounds per revision of the specification, appending each verdict to the amendment file, and SHALL refuse a third round for the same revision (check: `test/skill-review.test.js`).

### Requirement 41: Every artifact declares its structure

**User Story:** As whoever reads a specification, I want each file and each block inside it checked
against a declared shape, so that a hallucinated section or a stray table row is reported where it is
instead of passing as prose.

#### Acceptance Criteria

1. WHEN `contracts/spec-format.md` is read IT SHALL declare, for every artifact kind, the block kinds it contains and the required element of each (check: `test/checker/structure.test.js`).
2. WHEN a specification is checked EVERY FILE SHALL be validated as a whole and EVERY BLOCK SHALL be validated on its own, so one malformed block does not hide its neighbours (check: `test/checker/structure.test.js`).
3. WHEN a finding comes from a block THE FINDING SHALL name the block — its kind and its identifier — and not only the file (check: `test/checker/structure.test.js`).
4. IF an artifact kind is present with no declared structure THEN THE CHECKER SHALL report `STRUCTURE_UNDECLARED` at `critical` (check: `test/checker/structure.test.js`).
5. IF a block lacks a required element or carries one the structure does not allow THEN THE CHECKER SHALL report `BLOCK_MALFORMED` at `critical` with the block identifier (check: `test/checker/structure.test.js`).

### Requirement 42: Every payload has a schema

**User Story:** As whoever integrates the tool, I want a payload that cannot arrive malformed, so that a
consumer never has to defend itself against our own output.

#### Acceptance Criteria

1. WHEN the CLI is about to print a payload IT SHALL validate that payload against its declared schema first (check: `test/schema.test.js`).
2. IF a payload does not match its schema THEN THE CLI SHALL print `E_INTERNAL` and exit 2, because a malformed payload is the tool's defect and never the caller's (check: `test/schema.test.js`).
3. WHEN a schema is read IT SHALL declare the required keys, their types and their allowed values (check: `test/schema.test.js`).
4. WHEN the suite runs EACH BLOCK KIND AND EACH PAYLOAD SCHEMA SHALL have a fixture, so a drift fails a test instead of reaching a caller (check: `test/schema.test.js`).
5. WHEN a payload is validated THE SEVEN PAYLOADS SHALL be covered: the report, the plan payload, the context bundle, the evidence file, the run state, the lifecycle frontmatter and the amendment frontmatter (check: `test/schema.test.js`).

### Requirement 43: Block skeletons and tool-owned numbering

**User Story:** As whoever writes a block, I want the tool to hand me its shape and its number, so that a
missing `Outputs:` line or a task that drifts out of the graph is impossible rather than merely
discouraged.

#### Acceptance Criteria

1. WHEN a block is added THE TOOL SHALL append the skeleton for that kind from `assets/blocks/`, carrying the same placeholder markers as the file templates, so the block is red until an author fills it (check: `test/commands/add.test.js`).
2. WHEN `add task --wave <n>` runs THE TOOL SHALL assign the next free task number, insert the block at the end of that wave, and add the number to the graph (check: `test/commands/add.test.js`).
3. WHEN `add requirement` runs THE TOOL SHALL assign the next requirement number and write the block where requirement blocks live (check: `test/commands/add.test.js`).
4. WHEN `add contract <domain>` runs THE TOOL SHALL create an interface block with the four required sections and an error table that holds no row yet (check: `test/commands/add.test.js`).
5. WHEN `add error-code <domain> --code <X>` runs THE TOOL SHALL append one row whose Condition is a placeholder marker (check: `test/commands/add.test.js`).
6. WHEN a numbered block is added THE AUTHOR SHALL NOT type its number: the command assigns it, and the graph and the numbering stay consistent without a manual edit (check: `test/commands/add.test.js`).
7. WHEN the suite runs IT SHALL hold one test per block kind, and that test SHALL prove a fresh skeleton is red and the same block filled is green (check: `test/blocks.test.js`).
8. WHEN a skeleton is read IT SHALL carry every required element of its block kind, so the shape cannot be half-remembered (check: `test/blocks.test.js`).

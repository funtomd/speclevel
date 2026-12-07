# Architecture: speclevel MVP

## Overview

One npm package, ESM, Node >= 20, zero runtime dependencies. The key choice: **checking a
specification is a pure function over file text**. Checkers take strings and a file name, and return
findings; commands read the disk, assemble a report and choose an exit code. Every check is
therefore testable without a temporary directory, and identical input produces a byte-identical
report.

The second choice: **the finding catalogue is the single source of truth**. No checker writes a
code or a severity as a literal — both come from the catalogue. A test walks the catalogue and
demands a fixture that produces each code, so a ported class can never be lost silently.

The third choice: **state lives in the specification, not in the tool**. The lifecycle block is
frontmatter inside `intent.md`, so the state travels with the file through branches, merges and
archives, and no database or sidecar is needed.

## Components

```
speclevel/
├── package.json                  # ESM, bin, files, engines, no dependencies
├── bin/speclevel.js              # shebang wrapper, the only package entry
├── src/
│   ├── cli.js                    # argv parsing, command dispatch, --help / --version
│   ├── exit.js                   # exit-code constants and the error table
│   ├── version.js                # semver read from package.json
│   ├── findings.js               # code catalogue, finding factory, report assembly
│   ├── config.js                 # .speclevel/config.json: read, validate, defaults
│   ├── frontmatter.js            # flat YAML block: parse, edit in place, serialise
│   ├── lifecycle.js              # states, ordinals, transition guard
│   ├── git.js                    # `git rev-parse --verify <ref>` through child_process
│   ├── fs-utils.js               # readText, writeAtomic, isNonEmptyDir, mkParent
│   ├── markers.js                # task marker and owner comment: parse, rewrite, commit one line
│   ├── context.js                # bundle builder for one task
│   ├── evidence.js               # per-task evidence file: claim, files touched, done
│   ├── amend.js                  # amendment and deviation model: parse, scaffold, apply
│   ├── schema.js                 # payload schemas and the validate() every emitter calls
│   ├── runstate.js               # .run.json lock, .run.jsonl events, --watch tail
│   ├── scan.js                   # baseline inventory: modules, exports, schemas
│   ├── tree.js                   # Tree port: list, read, exists, gitDiff
│   ├── delegation.js             # spawn/wait/collect interface, null binding by default
│   ├── commands/
│   │   ├── init.js               # workspace, templates, agent integration
│   │   ├── new.js                # specs/<name>/ skeleton
│   │   ├── baseline.js           # spec scaffolded from existing code
│   │   ├── check.js              # read, assemble, render, gate
│   │   ├── plan.js               # waves, blockedBy, next
│   │   ├── transition.js         # status, start, ship
│   │   ├── add.js                # append a block skeleton; owns the number and the graph
│   │   ├── raise.js              # the three lanes as scaffolds
│   │   ├── amend.js              # apply: revision, reopen, append tasks
│   │   ├── context.js            # context bundle, --out and --json
│   │   └── claim.js              # claim, done, release
│   ├── checker/
│   │   ├── index.js              # spec directory -> report
│   │   ├── discover.js           # spec roots, ignored names
│   │   ├── location.js           # outside-root scan, SPEC_OUTSIDE_ROOT
│   │   ├── lifecycle.js          # frontmatter and state invariants
│   │   ├── intent.js
│   │   ├── architecture.js
│   │   ├── contracts.js
│   │   ├── tasks.js
│   │   ├── graph.js
│   │   ├── grill.js
│   │   ├── review.js             # review.md rounds
│   │   ├── principles.js         # principles.md rules and their mechanical checks
│   │   ├── derived.js            # stated counts recomputed
│   │   ├── forward.js            # Inputs/Outputs forward-consumption check
│   │   ├── evidence.js           # done-without-evidence and open-but-implemented drift
│   │   ├── amendment.js          # amendment shape, revision, affects, evidence
│   │   ├── deviations.js          # deviation shape and out-of-lane detection
│   │   ├── structure.js           # block-level validation per artifact, per the structure table
│   │   ├── refs.js               # `spec: <name>` marker scan
│   │   └── gate.js               # specs touched by a diff, verdict and blocker gate
│   ├── render/
│   │   ├── text.js
│   │   └── json.js
│   └── agents/
│       └── conventions.js        # agent -> instruction file + skills dir + agent dir
├── assets/
│   ├── templates/
│   │   ├── intent.md
│   │   ├── architecture.md
│   │   ├── tasks.md
│   │   ├── grill.md
│   │   └── contracts/example.md
│   ├── skills/{opencode,claude,codex}/speclevel/SKILL.md
│   ├── blocks/{requirement,task,contract,error-code,question,round,deviation,fragment}.md
│   ├── skills/execute-spec.md    # execution skill, installed per convention
│   ├── skills/review-spec.md     # reviewing skill, installed per convention
│   └── agents/review.md          # read-only reviewing instruction
├── test/
│   ├── fixtures/<case>/
│   └── *.test.js
├── examples/todo-cli/
└── .github/workflows/ci.yml
```

Module boundaries, enforced by review:

- `src/checker/*` never touches `process`, `console` or the filesystem directly. A checker that must
  look at the tree — `discover`, `location`, `principles`, `refs`, `gate` — receives a `Tree` port
  from the command that owns it: `{ list(dir), read(path), exists(path), gitDiff(base) }`. The port is
  the only place a filesystem call happens, so a checker is testable against an in-memory tree and no
  module under `src/checker/` imports `node:fs` or `node:child_process`.
- `src/commands/*` are the only modules that read and write the disk, and the only ones that decide
  an exit code.
- `src/render/*` receives a finished report and returns a string. It never terminates a process.
- `src/frontmatter.js` is the only module that edits a specification file, and it edits only inside
  the leading block: every byte outside it is rewritten unchanged.
- `src/git.js` is the only module that spawns a process, and it never mutates the repository: it
  runs `rev-parse` and reads stdout.
- `src/amend.js` is the only module that writes an amendment or a deviation and the only one that reopens a task on apply; it composes `markers`, `frontmatter` and the graph writer rather than reimplementing them.
- `src/markers.js` is the only module that rewrites a task line, and it changes exactly one line;
  the three claim commands and `check` share its parser, so the grammar cannot drift.
- `src/delegation.js` declares the three operations and returns no binding by default; nothing in
  the package imports a binding, and no file names one.
- `src/agents/conventions.js` is data, not logic: adding a convention is a row, not a branch.

## Data Model

```js
// Finding — one unit of a check result
{
  code: "TASK_DUP_NUMBER",     // from the catalogue
  severity: "critical",        // taken from the catalogue, never from the caller
  file: "tasks.md",            // relative to the spec directory
  line: 23,                    // 1-based; null for spec-level findings
  message: "task number 3 repeats; the second copy silently overwrites the first"
}

// Report
{
  tool: "speclevel",
  version: "0.1.0",
  ok: false,
  checked: [ { spec: "specs/store-admin", findings: [ /* deterministic order */ ] } ],
  summary: { specs: 1, tasks: 38, critical: 2, warn: 3, info: 4 }
}

// Config — .speclevel/config.json
{ version: 1, specsDir: "specs", agents: ["opencode"] }

// Lifecycle — parsed frontmatter of intent.md
{ status: "grilled", branch: null, started: null, shipped: null,
  archived: null, verdict: null, reviewed: null, blockers: null, updated: "2026-12-06" }

// SpecModel — what a spec directory parses into
{
  dir: "specs/store-admin",
  lifecycle: Lifecycle,
  intent: { requirementIds: Map<string, { title, criteriaCount }> },
  architecture: { contractRefs: string[] },
  contracts: [ { file: "contracts/cli.md", errorRows: [{ code, condition }] } ],
  tasks: { items: Map<string, { files, type, tests, refs }>, order: string[] },
  grill: { questions: [{ id, answered, hasChange }] }
}

// Graph — the JSON under ## Task Dependency Graph
{
  waves: [ { id: 0, tasks: ["1", "2"], dependsOn: [0] } ],
  after: { "9": ["8"] }
}

// TaskMarker — one parsed task line
{ number: "7", marker: "~", owner: "agent-3", title: "Wave graph checker", line: 118 }

// Bundle — the material one task needs, from src/context.js
{
  task: "7",
  requirements: [ { id: "8", title: "...", lines: ["..."] } ],
  architecture: [ { heading: "## Components", lines: ["..."] } ],
  contracts:    [ { file: "contracts/spec-format.md", lines: ["..."] } ],
  files: ["src/checker/graph.js", "test/checker/graph.test.js"],
  verification: { commands: ["node --test"], checks: ["test/checker/graph.test.js"] }
}

// Delegation — the interface the core defines and never implements
//   spawn(TaskEnvelope) -> Promise<Handle>
//   wait(Handle)        -> Promise<ExecutorResult>
//   collect(ExecutorResult) -> Promise<TaskOutcome>
{ spec, task, bundle, files, owner, cwd }   // TaskEnvelope
{ exitCode, log, changedFiles }             // ExecutorResult
{ task, status: "done" | "failed" | "skipped", exitCode, log }  // TaskOutcome

// AgentConvention
{ id: "opencode", instructionsFile: "AGENTS.md", skillsDir: ".opencode/skills", agentsDir: ".opencode/agents" }

// TemplateSet
{ files: { "intent.md": "...", "architecture.md": "...", "tasks.md": "...", "grill.md": "...", "contracts/example.md": "..." }, source: "project" | "bundled" }
```

Invariants:

- A finding's `severity` always equals the catalogue severity of its code; `test/findings.test.js`
  fails on any divergence.
- `Report.checked` is sorted by `spec`; findings are sorted by `(file, line, code)`.
- `Config.specsDir` is `"specs"` unless overridden; a value containing `..` or starting with `/` is
  rejected with `E_CONFIG`.
- Task and requirement identifiers compare as strings: `"10"` is not `"1"`, and `"1.10"` is not
  `"1.1"`.
- A directory is a specification only if it holds `intent.md`, `architecture.md`, `tasks.md`,
  `grill.md` or a non-empty `contracts/`, and its own name does not start with `_` or `.`.
- `Lifecycle.status` is one of six values with a total order; a transition writes `status` and
  `updated` and leaves every other byte of `intent.md` unchanged.
- An archived specification is skipped by `check` unless `--all` is given, and its id still resolves
  at the reference scan.

## Error Model

Two families, never mixed.

**Execution errors** — the command could not do what was asked. Printed to stderr as
`<CODE>: <description>`; exit 2, except the two refusals below, which are exit 1 because refusing is
not a fault.

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | Unknown command, unknown flag, unknown flag value, missing required argument | 2 |
| `E_NODE_VERSION` | Node major version below 20 | 2 |
| `E_NOT_FOUND` | A path given to `check` does not exist | 2 |
| `E_NOT_DIR` | A path given to `check` exists but is not a directory | 2 |
| `E_BAD_NAME` | The `new` name fails the slug pattern | 2 |
| `E_SPEC_EXISTS` | The target directory holds a spec artifact and `--force` is absent | 1 |
| `E_SPEC_NOT_FOUND` | No spec directory matches the name given to `status`, `start` or `ship` | 2 |
| `E_BAD_STATE` | The target state is not one of the six lifecycle states | 2 |
| `E_TRANSITION` | The target state is earlier than the current one, or `ship` runs on a spec that is not `in-progress` | 1 |
| `E_NO_BRANCH` | `in-progress` is requested without a recorded branch, or `start` has no `--branch` | 2 |
| `E_NO_COMMIT` | `shipped` is requested without a recorded commit | 2 |
| `E_BAD_COMMIT` | `--commit` does not match `^[0-9a-f]{7,40}$` | 2 |
| `E_GIT` | `--branch` was given and git could not resolve it to a commit sha | 2 |
| `E_TASK_NOT_FOUND` | The named task number does not exist in `tasks.md` | 2 |
| `E_TASK_CLAIMED` | The task is claimed by a different owner | 1 |
| `E_TASK_FOREIGN` | The task is claimed by a different owner, so this owner may not finish or release it | 1 |
| `E_TASK_STATE` | The task's marker does not allow the requested change | 1 |
| `E_TASK_MANUAL` | The task is manual (`[M]`) and an agent may not claim, finish or release it | 1 |
| `E_NO_OWNER` | A claim command ran without `--owner` and without `SPECLEVEL_OWNER` | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line | 1 |
| `E_RUN_ACTIVE` | Another run holds the specification through `.run.json` | 1 |
| `E_ARCHIVE_BLOCKED` | The archive transition found an open task, a `critical` finding or a non-zero blocker count | 1 |
| `E_AMEND_OPEN` | An amendment is neither applied nor rejected, so a task, a ship or an archive is blocked | 1 |
| `E_DEVIATION_OPEN` | A deviation naming the task is still open | 1 |
| `E_CONFIG` | `.speclevel/config.json` is not valid JSON or has the wrong shape | 2 |
| `E_IO` | A read or write failed: `EACCES`, `ENOSPC`, `EISDIR` | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

**Check findings** — the command succeeded, the specification did not. Printed to stdout; the exit
code depends on `--fail-on`.

The full catalogue, with one condition per code, lives in `contracts/findings.md`. The severity rule
is uniform: `critical` only where a machine-readable contract of the specification breaks (a
duplicate, a gap, an unknown reference, broken JSON, a cycle, a missing artifact, an unknown state,
an untestable criterion); prose defects are `warn`; advice is `info`. A ported class keeps its
original severity — in particular an uncovered requirement stays `warn`, so any fixture that must
prove exit 1 uses a `critical` finding instead.

## Data Impact

`data impact: none` for every external store: the tool owns no database, no queue and no remote
service, and it never writes outside the project it runs in.

What it does write, and why no migration is needed:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| `.speclevel/config.json` | `{ version: 1, specsDir, agents }` | a later version would need a migration | the reader accepts only `version: 1` and answers `E_CONFIG` on anything else; the file is small, regenerable and never the source of truth |
| `intent.md` frontmatter | flat key/value pairs | an unknown key is ignored, never dropped | every write rewrites only known keys through `src/frontmatter.js` and preserves the rest byte for byte |
| `tasks.md` markers and owner comments | one line per task | a wrong write loses a claim | the writer rewrites exactly one line and commits it alone, so a bad write is one revert away |
| `evidence/<task>.json` | per-task record | derived, not authoritative | deletable and rebuildable from git history; no migration path is promised |
| `review.md` | append-only rounds | none | rounds are never edited, so old rounds stay valid as the format grows |
| `.run.json`, `.run.jsonl` | transient | none | created and removed by the process, gitignored, safe to delete by hand |

Rollback is the git revert of the one commit a command created; no command writes more than one file
plus one commit, and `check` writes nothing at all. Deleting a specification is out of scope: the
lifecycle stops at `archived`, and removing a directory is a human decision.

## CLI Surface

| Command | Purpose | Exit |
| --- | --- | --- |
| `speclevel --version` | Print the package semver | 0 |
| `speclevel --help` | List commands and global flags | 0 |
| `speclevel init` | Write the workspace under `specs/_template/`, the config and the agent integration | 0 |
| `speclevel new <name>` | Create `specs/<name>/` from the templates | 0 |
| `speclevel check [path]` | Validate one spec or every spec under `specs/` | 0, 1 or 2 |
| `speclevel status <name> <state>` | Move a spec forward | 0, 1 or 2 |
| `speclevel start <name> --branch <b>` | Enter `in-progress` and record the branch | 0, 1 or 2 |
| `speclevel ship <name> --commit <sha>` | Enter `shipped` and record the commit | 0, 1 or 2 |
| `speclevel context <spec> <task>` | Print the execution bundle for one task | 0 or 2 |
| `speclevel plan <spec>` | Print waves, blocked-by sets and the next task | 0 or 2 |
| `speclevel baseline <name>` | Scaffold a specification from existing code | 0, 1 or 2 |
| `speclevel claim <spec> <task>` | Claim a task and commit the marker line | 0, 1 or 2 |
| `speclevel done <spec> <task>` | Mark a claimed task done and commit the marker line | 0, 1 or 2 |
| `speclevel release <spec> <task>` | Return a claimed task to unchecked | 0, 1 or 2 |

Global behaviour: `--help` and `--version` are handled before the Node version check; every command
accepts `--json`; stdout carries the result and stderr carries diagnostics, with no overlap. The
three transition commands share one guard and one frontmatter writer, and the three claim commands
share one marker writer, so a rule added to a guard cannot be forgotten in one command and honoured
in another.

The execution skill `execute-spec` is not a command: it is an agent asset that composes `context`,
`claim`, `done` and `release`, and it reaches executors only through the delegation interface.

## Contracts

Every public interface is defined by one file, and every file is referenced from this section so the
checker can prove the architecture and the contract directory agree:

- `contracts/cli.md` — the whole command surface: every command form, its inputs, its outputs
  and a per-command error table with exit codes.
- `contracts/lifecycle.md` — the seven states, the forward-only guard, the frontmatter fields and the
  invariants `check` enforces.
- `contracts/spec-format.md` — the five artifacts, the task grammar and its three markers, the
  wave-graph JSON, the discovery rules, the source-reference marker and the specification-root rule.
- `contracts/findings.md` — the `Finding` and `Report` shapes and the complete code catalogue.
- `contracts/review.md` — the reviewing skill, its fan-out, the round it appends and the one-line
  return.
- `contracts/schemas.md` — the seven payload schemas, their required keys and the rule that an
  emitter validates its own output before printing.
- `contracts/principles.md` — `principles.md` at the repository root: the rule grammar, the closed
  registry of mechanical check ids, and what a violation means.
- `contracts/delegation.md` — the execution skill, the spawn/wait/collect interface and the
  harness-neutrality rule.

A contract is owned by exactly one file so that a reviewer can judge one interface without reading
the rest of the suite. An interface added without a file here is a specification defect:
`ARCH_UNREFERENCED_CONTRACT` is `critical`.

## Testing Strategy

Built-in `node:test` with `node:assert/strict`, run as `node --test --test-concurrency=4`. No test
library, matching the zero-dependency rule.

| Level | Files | Proves |
| --- | --- | --- |
| Unit | `test/findings.test.js`, `test/render.test.js`, `test/frontmatter.test.js` | Severity comes from the catalogue, ordering is deterministic, the frontmatter edit touches only the block |
| Checkers | `test/checker/*.test.js` | Each finding at the expected line, and no false positive on a clean spec |
| Lifecycle | `test/lifecycle.test.js`, `test/commands/transition.test.js` | Forward-only guard, missing branch, missing commit, git resolution failure |
| Execution | `test/commands/context.test.js`, `test/commands/claim.test.js`, `test/delegation.test.js` | Bundle sections, marker rewrite with one-line commit, ownership refusals, a null binding that falls back to work in place |
| Principles | `test/checker/principles.test.js` | Rule grammar, the closed check registry, one violation per failed mechanical check |
| Gate and plan | `test/commands/gate.test.js`, `test/commands/plan.test.js` | Diff-scoped gating, `blockedBy` and `next`, the three task states, manual-task blocking |
| Evidence drift | `test/checker/evidence.test.js` | A done task without evidence, an open task whose outputs already exist |
| Lanes | `test/commands/raise.test.js`, `test/commands/amend.test.js`, `test/checker/amendment.test.js`, `test/checker/deviations.test.js` | A deviation appends and gates nothing, an amendment is scaffolded and validated, apply bumps the revision and reopens affected tasks |
| Structure | `test/checker/structure.test.js` | Every artifact kind has a declared structure, every block is validated on its own, every finding names its block |
| Schemas | `test/schema.test.js` | Each of the seven payloads validates against its schema, a drift fails the test, and an emitter refuses to print a mismatch |
| Blocks | `test/blocks.test.js`, `test/commands/add.test.js` | One test per block kind: a fresh skeleton is red and the filled block is green; `add task --wave` assigns the number and the graph entry together |
| Fixtures | `test/fixtures.test.js` | Catalogue completeness and one fixture per class, with `expected.json` per case |
| Commands | `test/commands/*.test.js`, `test/agents.test.js`, `test/config.test.js` | File writes, idempotence, managed block, templates, config |
| End-to-end | `test/e2e.test.js` | `init` then `new` then `status` then `check`; a broken copy exits 1 with a line address; misuse exits 2 |
| Packaging | `test/packaging.test.js` | No dependencies, `engines.node`, `npm pack --dry-run` contents, built-in imports only |

Fixtures are directories: `test/fixtures/<case>/` holds the specification files and an
`expected.json` listing the expected codes and line numbers. The test compares sets of codes, never
message text, so messages stay free to improve. One test per finding class; boundaries are
enumerated explicitly — line number, duplicate, gap, cycle, contradiction, archived skip — with no
random generation and no golden report files.

## Verification

Before handing back a task, the executor runs exactly these commands from the repository root and gets
the stated result.

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical
node bin/speclevel.js init --dry-run --dir "$(mktemp -d)"
```

Expected: `npm test` exits 0 with no failing test; both `check` calls print a summary with zero
`critical` findings and exit 0; `init --dry-run` prints a plan and creates no file. A red line is a
reason to not hand the task back, never a reason to rewrite the test.

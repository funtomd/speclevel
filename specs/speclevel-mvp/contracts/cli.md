# Contract: CLI surface

## Interface

One binary, `speclevel`, with the command forms below. Every command writes its result to stdout and its
diagnostics to stderr, never both to the same stream.

| Command | Purpose |
| --- | --- |
| `speclevel --version` | Print the package semver |
| `speclevel --help` | List the commands and the global flags |
| `speclevel init` | Write the workspace, the templates and the agent integration |
| `speclevel new <name>` | Create `specs/<name>/` from the templates |
| `speclevel check [<path>]` | Validate one specification or all of them |
| `speclevel status <name> <state>` | Move a specification to a forward state |
| `speclevel start <name> --branch <branch>` | Move a specification to `in-progress` and record its branch |
| `speclevel ship <name> --commit <sha>` | Move a specification to `shipped` and record its commit |
| `speclevel context <spec> <task>` | Print the execution bundle for one task |
| `speclevel plan <spec>` | Print the waves, each task's blocked-by set, and the next task |
| `speclevel baseline <name>` | Scaffold a specification from the code that already exists |
| `speclevel raise <spec> --kind <deviation\|amendment\|scope-change>` | Scaffold the artifact the lane requires |
| `speclevel amend apply <spec> <n>` | Apply an approved amendment |
| `speclevel add <spec> <kind>` | Append a block skeleton of that kind and assign its number |
| `speclevel claim <spec> <task>` | Claim a task and commit the marker line plus its evidence file |
| `speclevel done <spec> <task>` | Mark a claimed task done and commit the marker line plus its evidence file |
| `speclevel release <spec> <task>` | Return a claimed task to unchecked and commit the marker line plus its evidence file |

The execution skill `execute-spec` is an agent asset, not a command: it drives the four task
commands below and is described in `contracts/delegation.md`.

`--version` and `--help` are handled before the Node version check and before any filesystem access.
Every command accepts `--json`; stdout then carries newline-delimited objects — stage events first,
the payload last — and nothing else.

## Inputs

### Global

| Input | Type | Default | Meaning |
| --- | --- | --- | --- |
| `--dir` | path | `.` | Project root: the base for `--specs-dir`, the reference scan and the git working directory |
| `--json` | flag | off | Machine-readable output |
| `--help` | flag | off | Usage text |
| `--version` | flag | off | Semver line |

### `speclevel init`

| Input | Type | Default | Meaning |
| --- | --- | --- | --- |
| `--agent` | `auto\|opencode\|claude\|codex\|all\|none` | `auto` | Which agent conventions to install |
| `--force` | flag | off | Overwrite a differing file |
| `--dry-run` | flag | off | Report the plan, write nothing |

`--agent=auto` installs a convention when its directory exists in the project root, all matches when
several exist, and `opencode` when none does. Specification artifacts are written only under
`specs/`: the template set lands in `specs/_template/`. An agent directory receives agent
configuration only — an instruction block, a skill and the reviewing instruction — never a
specification file.

### `speclevel new`

| Input | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `<name>` | string | yes | — | Slug matching `^[a-z0-9][a-z0-9-]{0,63}$` |
| `--specs-dir` | path | no | config, then `specs` | Root that receives the directory |
| `--force` | flag | no | off | Write into a target that already holds artifacts |

### `speclevel check`

| Input | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `<path>` | path | no | every spec under `--specs-dir` | Spec directory; a file argument uses its directory |
| `--specs-dir` | path | no | config, then `specs` | Root used when `<path>` is absent |
| `--fail-on` | `critical\|warn\|none` | no | `critical` | Severity threshold for exit 1 |
| `--all` | flag | no | off | Validate drafts and archived specifications too |
| `--file` | path | no | — | Validate only this file, whatever artifact it belongs to |
| `--only` | `intent\|architecture\|contracts\|tasks\|graph\|grill\|principles\|amendments\|deviations` | no | — | Run only that artifact's checker |
| `--refs` | flag | no | off | Also resolve `spec: <name>` markers found in the source |
| `--gate` | flag | no | off | Gate the specifications touched by a diff instead of validating the tree |
| `--base` | ref | no | `HEAD` | Commit or ref the gate diffs against |
| `--watch` | flag | no | off | Tail the stage events of a run already in progress instead of starting one |
| `--no-color` | flag | no | off | Disable ANSI colour in text output |

Without `--all`, a specification whose status is `draft` or `archived` is skipped: it is not
validated and it produces no finding, though it still appears in the report with an empty finding
list. With `--all` it is validated like any other.

`--watch` reads `specs/<name>/.run.jsonl` and follows it until `specs/<name>/.run.json` disappears,
then exits with the code recorded in the last event. It starts no work of its own.

`--file` and `--only` are the incremental mode: they run one checker and print only its findings, in
under a second, with no model and no network. `--file` infers the artifact from the path; `--only`
names it. Neither implies `--gate`, `--all` or `--refs`, and a subset report carries
`"subset": "<artifact>"` so a caller cannot mistake it for the whole-spec verdict. When both are
given, `--file` decides the target and `--only` the checker, and a mismatch is `E_USAGE`.

`--gate` changes what the command looks at: every path in `git diff --name-only <base>` that lies
under `specs/` is resolved to a specification directory, and only those are judged. For each, the
command exits 1 when the status is neither `approved` nor `shipped`, or when `blockers` is above
zero. A diff that touches no specification exits 0: the gate judges what it was given and nothing
else. `--gate` and `--all` are mutually exclusive; `--gate` ignores `--fail-on` and uses its own rule.

### `speclevel status`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<name>` | string | yes | Slug of an existing specification |
| `<state>` | string | yes | Target state; one of the six lifecycle states |
| `--specs-dir` | path | no | Root that holds the specification |

### `speclevel start`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<name>` | string | yes | Slug of an existing specification |
| `--branch` | string | yes | Branch the work happens on; recorded verbatim |
| `--specs-dir` | path | no | Root that holds the specification |

### `speclevel ship`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<name>` | string | yes | Slug of an existing specification |
| `--commit` | string | one of the two | Commit sha, `^[0-9a-f]{7,40}$` |
| `--branch` | string | one of the two | Branch or ref whose tip is resolved to a commit sha |
| `--specs-dir` | path | no | Root that holds the specification |

`--commit` and `--branch` are mutually exclusive. `--branch` is resolved with
`git rev-parse --verify <branch>`, so the stored value is always a sha; when git is unavailable or
the ref does not resolve, the command fails with `E_GIT` and writes nothing.

One rule serves all three commands. A target state equal to the current state is a no-op reported as
`unchanged` with exit 0 and no write — unless the command carries a value that differs from the
recorded one (a different `--branch` for `start`, a different `--commit` for `ship`), which is
`E_TRANSITION`. A target state earlier than the current one is `E_TRANSITION` too. Nothing else can
happen: there is no fourth outcome.

### `speclevel context`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `<task>` | string | yes | Task number in `tasks.md` |
| `--out` | path | no | Write the bundle to this file instead of stdout |
| `--specs-dir` | path | no | Root that holds the specification |

The bundle is assembled from the specification alone, in this order:

1. the intent excerpt — every `### Requirement N:` block whose number appears in the task's
   `_Requirements:` line, with its acceptance criteria unchanged;
2. the architecture sections — `## Overview` always, plus every `## ` section whose body mentions a
   path from the task's `Files:` list, in document order, without duplicates;
3. the contracts — only the contract files the task block names by path, nothing else;
4. the task block itself, including its file list and metadata;
5. the verification commands — the fenced blocks of `## Verification` plus the `(check: ...)`
   references of the criteria selected in step 1.

### `speclevel plan`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `--json` | flag | no | Emit the plan as one object |
| `--specs-dir` | path | no | Root that holds the specification |

The plan is derived from `tasks.md` and the wave graph alone. Each task reports `number`, `title`,
`wave`, `state` and `blockedBy` — every task that must finish first, from both the wave order and the
`after` edges. `state` is one of `ready`, `blocked` or `already-implemented`: the last means the
marker is still open while every path in the task's `Outputs:` already exists in the working tree, so
the marker is lying and the work would be redone. `next` is the first task in wave order that
is `ready` and whose `blockedBy` set is entirely done; an `already-implemented` task is never `next`
and is reported under the separate `drifted` key. A task blocked by an open manual task is reported
with that dependency and is never `next`.

### `speclevel baseline`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<name>` | string | yes | Slug for the generated specification |
| `--dir` | path | no | Project root to scan |
| `--force` | flag | no | Write into a directory that already holds artifacts |
| `--json` | flag | no | Emit the inventory as one object |

The scan walks the project, skipping `.git/`, `node_modules/`, `specs/`, `dist/`, `build/` and every
dot-directory, and records three inventories: module directories (a directory holding two or more
source files), exported symbols (an `export` declaration, per language family the scanner recognizes:
`.js`, `.mjs`, `.ts`, `.py`, `.go`, `.rs`, `.java`, `.cs`), and schema files (a file whose name
matches `schema`, `migration` or `*.sql`). The result is written into the generated
`architecture.md` under `## Components`, and the other three artifacts carry the usual sections with
placeholder markers where an author must decide.

### `speclevel raise`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `--kind` | `deviation\|amendment\|scope-change` | yes | The lane the change belongs to |
| `--title` | string | no | Entry or amendment title |
| `--task` | number | no | The task a deviation belongs to |
| `--evidence` | string | no | The `file:line` or command output that proves the need |
| `--affects` | list | no | Task numbers and contract ids the amendment touches |
| `--as` | string | scope-change only | Slug of the new specification |

The lane is chosen by what changed, never by who raised it. A deviation appends a `## D<N> — <date>`
block to `deviations.md`; an amendment creates `amendments/NNN-<slug>.md` with the next number; a
scope change creates `specs/<as>/` from the templates and marks the first specification
`superseded` with `superseded_by: <as>`.

The command scaffolds the artifact and validates its shape. A field it was not given is written as a
placeholder marker, so the artifact is deliberately red under `check` until an author fills it —
`raise` never guesses a decision.

### `speclevel amend apply`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `<n>` | string | yes | The amendment number, as in `001` |

Applies an approved amendment in one commit:

1. bumps `revision` in `intent.md` and moves `updated` to today;
2. reopens every task named in `affects` that is already done — the marker returns to `[ ]` and the
   line gains `<!-- reopened-by: NNN -->`, because the work must be redone against the new text;
3. appends every block from the amendment's `## New tasks` with the next task numbers, in a new final
   wave, and rewrites the graph so the wave order still holds;
4. sets the amendment's own `status` to `applied`.

A task that is not done is left untouched; a code task that was reopened keeps its evidence file and
gains the note.

### `speclevel add`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `<kind>` | `requirement\|task\|contract\|error-code\|question\|round\|deviation\|fragment` | yes | The block kind to append |
| `--wave` | integer | for `task` | The wave that receives the task |
| `--domain` | string | for `contract` and `error-code` | The contract file name without `.md` |
| `--code` | string | for `error-code` | The error code the new row documents |
| `--task` | number | for `deviation` | The task the deviation belongs to |
| `--amendment` | string | for `fragment` | The amendment number the fragment belongs to |

The command copies `assets/blocks/<kind>.md`, fills only the placement and the number, and writes the
result where that kind lives. Every field an author must decide stays a placeholder marker, so the
block is red under `check` until it is filled.

For a numbered kind the command owns the number and its side effect: `task` takes the next free number,
lands at the end of the named wave and is added to `## Task Dependency Graph` in the same write;
`requirement`, `question`, `round` and `deviation` take the next number of their sequence. `contract`
creates the four sections with an empty error table; `error-code` appends one row whose Condition is a
placeholder.

### `speclevel claim`, `done`, `release`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `<spec>` | string | yes | Slug of an existing specification |
| `<task>` | string | yes | Task number in `tasks.md` |
| `--owner` | string | no | Claimant id; falls back to the `SPECLEVEL_OWNER` environment variable |
| `--specs-dir` | path | no | Root that holds the specification |
| `--no-commit` | flag | no | Write the marker without creating a git commit |

The three commands share one rule set:

- `claim` moves `[ ]` to `[~]` and appends `<!-- owner: <id> -->` to the task line; claiming a task
  already claimed by the same owner is a no-op reported as `unchanged`; claiming a task held by
  another owner is `E_TASK_CLAIMED`; claiming a done task is `E_TASK_STATE`.
- `done` moves `[~]` to `[x]` and drops the owner comment; a task already done is a no-op; an
  unchecked task is `E_TASK_STATE`; another owner's task is `E_TASK_FOREIGN`.
- `release` moves `[~]` back to `[ ]` and drops the owner comment; an unchecked task is a no-op; a
  done task is `E_TASK_STATE`; another owner's task is `E_TASK_FOREIGN`.
- Each command writes the file, then commits exactly that one line with `git commit` scoped to
  `tasks.md`. If `tasks.md` carries any other uncommitted change, the command refuses with
  `E_DIRTY` rather than sweep unrelated work into the commit.
- A missing owner on a command that needs one is `E_NO_OWNER`; git being absent or failing is
  `E_GIT`.
- `claim` writes `specs/<name>/evidence/<task>.json` with `{task, owner, claimedAt, claimCommit, files: []}`
  and commits it with the marker line; `done` fills `files` from
  `git diff --name-only <claimCommit>..HEAD` and records `doneAt`. That file is the only source of a
  task's real file scope: the review and any diff scope read it instead of the task text.
- A manual task — one whose title begins with `[M]` — is refused by all three commands with
  `E_TASK_MANUAL`.

## Outputs

**Progress.** No step blocks silently. Before any step that can take more than a second, one line
names the stage, the target and the start time; when the step returns, one line carries the outcome
and the elapsed time:

```
stage mechanical specs/store-admin start 20:31:07
stage mechanical specs/store-admin ok 4 findings 0.42s
```

**Text.**

- `--version`: one semver line.
- `--help`: the command table above.
- `init`: one line per planned file, `<status> <path>`, where status is `created`, `unchanged`,
  `replaced` or `skipped`.
- `new`: one line per created file.
- `status`, `start`, `ship`: one line, `<name>: <from> -> <to>`.
- `claim`, `done`, `release`: one line, `<spec>#<task>: <from-marker> -> <to-marker>`.
- `context`: a Markdown bundle with the five sections in contract order, each under a heading that
  names its source file, or nothing but a one-line note when a section is empty.
- `check`: a block per specification with findings grouped by severity as
  `<file>:<line> <CODE> <message>`, then one summary line
  `<n> specs, <c> critical, <w> warn, <i> info`.

Every payload is validated against its schema in `contracts/schemas.md` before it is printed; a
mismatch is `E_INTERNAL` with exit 2, because the defect is the tool's.

**JSON.** Newline-delimited objects, one per line: a stage event when a stage starts and when it
ends, then the payload as the final line.

```
{"event":"stage","name":"mechanical","target":"specs/store-admin","state":"started","at":"2026-12-06T20:31:07Z"}
{"event":"stage","name":"mechanical","state":"finished","elapsedMs":420,"findings":4}
{"event":"report","report":{ "tool": "speclevel", ... }}
```

A stage that throws ends with
`{"event":"stage","name":"mechanical","state":"finished","elapsedMs":420,"ok":false,"error":"<one-line message>"}`,
and a stage that returns carries `"ok":true` beside its own result fields; the state vocabulary therefore
stays exactly `started` and `finished`, so a consumer reads failure from `ok` and never from a third
state. Before the lock disappears the run writes its exit code as one last event,
`{"event":"run","state":"finished","exitCode":<n>}`. `--watch` resolves with that `exitCode`, which is the
code recorded in the last event promised above.

`init` and `new` return `{ "event": "result", "command": "...", "actions": [ { "path": "...", "status": "created" } ] }`;
`status`, `start` and `ship` return `{ "event": "result", "command": "...", "name": "...", "from": "...", "to": "..." }`;
`claim`, `done` and `release` return `{ "event": "result", "command": "claim", "spec": "...", "task": "7", "from": " ", "to": "~", "owner": "agent-3", "commit": "<sha>" }`;
`context` returns `{ "event": "result", "command": "context", "spec": "...", "task": "7", "requirements": [], "architecture": [], "contracts": [], "files": [], "verification": { "commands": [], "checks": [] } }`;
`plan` returns `{ "event": "result", "command": "plan", "spec": "...", "waves": [0, 1], "tasks": [ { "number": "7", "title": "...", "wave": 2, "state": "ready", "blockedBy": ["1", "2"] } ], "next": "7", "drifted": ["9"] }`;
`baseline` returns `{ "event": "result", "command": "baseline", "spec": "...", "modules": [], "exports": [], "schemas": [] }`;
`raise` returns `{ "event": "result", "command": "raise", "kind": "amendment", "path": "specs/x/amendments/001-...md" }`;
`amend apply` returns `{ "event": "result", "command": "amend", "spec": "...", "revision": { "from": 3, "to": 4 }, "reopened": [12], "added": [41] }`;
`check` returns `{ "event": "report", "report": Report }` as its last line;
`add` returns `{ "event": "result", "command": "add", "kind": "task", "path": "specs/x/tasks.md", "number": "47", "wave": 4 }`.

**The reviewing skill.** `review` is not a command: it is an agent session driven by a skill
(`contracts/review.md`). When that session ends, its answer is exactly one line:

```
CHANGES REQUESTED · 14 blockers · specs/speclevel-mvp/review.md
```

The line is the whole return value, so the calling agent needs no file hunt.

**Exit codes.**

| Outcome | Exit |
| --- | --- |
| The command did what was asked | 0 |
| No finding at or above `--fail-on` for `check` | 0 |
| At least one finding at or above `--fail-on` for `check` | 1 |
| A refusal that is not a fault: `E_SPEC_EXISTS`, `E_RUN_ACTIVE`, `E_TRANSITION`, `E_ARCHIVE_BLOCKED`, `E_TASK_CLAIMED`, `E_TASK_STATE`, `E_TASK_FOREIGN`, `E_TASK_MANUAL`, `E_DIRTY` | 1 |
| An execution error from the tables below | 2 |

## Errors

### `speclevel init`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | Unknown `--agent` value, unknown flag, or an unexpected positional argument | 2 |
| `E_CONFIG` | An existing `.speclevel/config.json` does not parse or has the wrong shape | 2 |
| `E_IO` | A read or write failed: `EACCES`, `ENOSPC`, `EISDIR`, a path occupied by a file | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel new`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_BAD_NAME` | The name does not match the slug pattern, including `..`, a separator, a leading hyphen or an empty string | 2 |
| `E_SPEC_EXISTS` | The target directory already holds a specification artifact and `--force` is absent | 1 |
| `E_USAGE` | The name is missing, a flag is unknown, or an extra positional argument is given | 2 |
| `E_CONFIG` | `.speclevel/config.json` does not parse or sets a non-string `specsDir` | 2 |
| `E_IO` | A template could not be read or a file could not be written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel check`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | Unknown flag, unknown `--fail-on` value, or more than one positional argument | 2 |
| `E_NOT_FOUND` | `<path>` or `--specs-dir` does not exist | 2 |
| `E_NOT_DIR` | `<path>` exists but is not a directory | 2 |
| `E_RUN_ACTIVE` | `specs/<name>/.run.json` exists and its pid is alive, so another run holds the specification | 1 |
| `E_CONFIG` | `.speclevel/config.json` does not parse or sets a non-string `specsDir` | 2 |
| `E_IO` | A specification or source file could not be read during discovery or reference scanning | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel status`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the name under `--specs-dir` | 2 |
| `E_BAD_STATE` | The target state is not one of the six lifecycle states | 2 |
| `E_TRANSITION` | The target state is earlier than the current one; states move forward only | 1 |
| `E_TRANSITION` | The target state equals the current one and the command carries a value that differs from the recorded one (a different `--branch`, a different `--commit`) | 1 |
| `E_NO_BRANCH` | The target state is `in-progress` and the specification records no branch | 2 |
| `E_NO_COMMIT` | The target state is `shipped` and the specification records no commit | 2 |
| `E_ARCHIVE_BLOCKED` | The target state is `archived` and an open task, a `critical` finding or a non-zero `blockers` stands in the way | 1 |
| `E_AMEND_OPEN` | The target state is `archived` and an amendment is neither `applied` nor `rejected` | 1 |
| `E_USAGE` | The name or the state is missing, or an unknown flag is given | 2 |
| `E_IO` | The frontmatter could not be read or written, or `intent.md` has no frontmatter block | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel start`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the name under `--specs-dir` | 2 |
| `E_TRANSITION` | The specification is already `shipped` or `archived`, so the target `in-progress` is backward; an already `in-progress` specification is a no-op instead | 1 |
| `E_NO_BRANCH` | `--branch` is absent or empty | 2 |
| `E_USAGE` | The name is missing or an unknown flag is given | 2 |
| `E_IO` | The frontmatter could not be read or written, or `intent.md` has no frontmatter block | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel ship`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the name under `--specs-dir` | 2 |
| `E_TRANSITION` | The specification is `approved` or earlier, so it was never started, or it is `archived`; an already `shipped` specification is a no-op instead | 1 |
| `E_AMEND_OPEN` | An amendment is neither `applied` nor `rejected`, so the specification carries a known divergence | 1 |
| `E_BAD_COMMIT` | `--commit` does not match `^[0-9a-f]{7,40}$` | 2 |
| `E_GIT` | `--branch` was given and git could not resolve it to a commit sha | 2 |
| `E_USAGE` | Both `--commit` and `--branch` are given, neither is given, or an unknown flag appears | 2 |
| `E_IO` | The frontmatter could not be read or written, or `intent.md` has no frontmatter block | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel --version` and `speclevel --help`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | The command is unknown, or an unknown flag follows a command | 2 |

These two forms run on any Node version: they are the only ones that never pass the version gate, so
`E_NODE_VERSION` cannot be produced by them.

### `speclevel context`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_TASK_NOT_FOUND` | `tasks.md` defines no task with that number | 2 |
| `E_USAGE` | Either positional argument is missing, or an unknown flag is given | 2 |
| `E_CONFIG` | `.speclevel/config.json` does not parse or sets a non-string `specsDir` | 2 |
| `E_IO` | A specification file could not be read, or `--out` could not be written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel claim`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_TASK_NOT_FOUND` | `tasks.md` defines no task with that number | 2 |
| `E_TASK_CLAIMED` | The task is `[~]` and owned by a different owner | 1 |
| `E_TASK_STATE` | The task is `[x]`, so it cannot be claimed | 1 |
| `E_TASK_MANUAL` | The task title begins with `[M]`, so an agent may not claim it | 1 |
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line and its evidence file | 1 |
| `E_GIT` | git is unavailable, the directory is not a repository, or the commit failed | 2 |
| `E_USAGE` | A positional argument is missing, or an unknown flag is given | 2 |
| `E_IO` | `tasks.md` could not be read or written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel done`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_TASK_NOT_FOUND` | `tasks.md` defines no task with that number | 2 |
| `E_TASK_FOREIGN` | The task is `[~]` and owned by a different owner | 1 |
| `E_TASK_STATE` | The task is `[ ]`, so it is not claimed and cannot be finished | 1 |
| `E_TASK_MANUAL` | A manual task is not completed by the tool | 1 |
| `E_AMEND_OPEN` | An amendment naming this task is neither `applied` nor `rejected` | 1 |
| `E_DEVIATION_OPEN` | A deviation naming this task is still `open` | 1 |
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line and its evidence file | 1 |
| `E_GIT` | git is unavailable, the directory is not a repository, or the commit failed | 2 |
| `E_USAGE` | A positional argument is missing, or an unknown flag is given | 2 |
| `E_IO` | `tasks.md` could not be read or written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel release`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_TASK_NOT_FOUND` | `tasks.md` defines no task with that number | 2 |
| `E_TASK_FOREIGN` | The task is `[~]` and owned by a different owner | 1 |
| `E_TASK_STATE` | The task is `[x]`, so it cannot be released | 1 |
| `E_TASK_MANUAL` | The task title begins with `[M]`, so an agent may not touch it | 1 |
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line and its evidence file | 1 |
| `E_GIT` | git is unavailable, the directory is not a repository, or the commit failed | 2 |
| `E_USAGE` | A positional argument is missing, or an unknown flag is given | 2 |
| `E_IO` | `tasks.md` could not be read or written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel plan`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_USAGE` | The spec name is missing, or an unknown flag is given | 2 |
| `E_CONFIG` | `.speclevel/config.json` does not parse or sets a non-string `specsDir` | 2 |
| `E_IO` | A specification file could not be read | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel baseline`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_BAD_NAME` | The name does not match the slug pattern | 2 |
| `E_SPEC_EXISTS` | The target directory already holds a specification artifact and `--force` is absent | 1 |
| `E_USAGE` | The name is missing, or an unknown flag is given | 2 |
| `E_CONFIG` | `.speclevel/config.json` does not parse or sets a non-string `specsDir` | 2 |
| `E_IO` | The scan could not read a directory, or a generated file could not be written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel check --gate`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_GIT` | `--base` does not resolve, or git is unavailable, so the diff cannot be read | 2 |
| `E_USAGE` | `--gate` is combined with `--all` | 2 |

### `speclevel raise`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_USAGE` | `--kind` is missing or unknown, `--as` is absent for a scope change, or an unknown flag appears | 2 |
| `E_SPEC_EXISTS` | A scope change targets a specification directory that already holds an artifact | 1 |
| `E_BAD_NAME` | `--as` does not match the slug pattern | 2 |
| `E_IO` | An artifact could not be written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel amend apply`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_AMEND_NOT_FOUND` | `amendments/` holds no file with that number | 2 |
| `E_AMEND_NOT_APPROVED` | The amendment's status is not `approved` | 1 |
| `E_AMEND_APPLIED` | The amendment is already `applied` | 1 |
| `E_AMEND_BAD_TASKS` | A task under `## New tasks` lacks `Files:`, `Outputs:` or `Inputs:`, or repeats an existing output path | 2 |
| `E_IO` | The frontmatter, `tasks.md` or the graph could not be written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel add`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the spec name | 2 |
| `E_BLOCK_KIND` | The kind is not one of the eight addable kinds | 2 |
| `E_WAVE_UNKNOWN` | `--wave` names a wave the graph does not define | 2 |
| `E_DOMAIN_NOT_FOUND` | `--domain` names no file in `contracts/` | 2 |
| `E_DOMAIN_EXISTS` | `contract` targets a contract file that already exists | 1 |
| `E_USAGE` | A required flag for that kind is missing, or an unknown flag appears | 2 |
| `E_IO` | A skeleton or target file could not be read or written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

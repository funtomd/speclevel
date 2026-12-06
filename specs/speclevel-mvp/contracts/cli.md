# Contract: CLI surface

## Interface

One binary, `speclevel`, with twelve command forms. Every command writes its result to stdout and its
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
| `speclevel claim <spec> <task>` | Claim a task and commit the marker line |
| `speclevel done <spec> <task>` | Mark a claimed task done and commit the marker line |
| `speclevel release <spec> <task>` | Return a claimed task to unchecked and commit the marker line |

The execution skill `execute-spec` is an agent asset, not a command: it drives the four task
commands below and is described in `contracts/delegation.md`.

`--version` and `--help` are handled before the Node version check and before any filesystem access.
Every command accepts `--json`; stdout then carries exactly one object and nothing else.

## Inputs

### Global

| Input | Type | Default | Meaning |
| --- | --- | --- | --- |
| `--dir` | path | `.` | Project root for `init`, `new`, `status`, `start`, `ship` |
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
| `--all` | flag | no | off | Validate archived specifications too |
| `--refs` | flag | no | off | Also resolve `spec: <name>` markers found in the source |
| `--no-color` | flag | no | off | Disable ANSI colour in text output |

Without `--all`, a specification whose status is `archived` is skipped: it is not validated and it
produces no finding. With `--all` it is validated like any other.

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

## Outputs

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

**JSON.** One object per run:

```json
{ "command": "check", "report": { "tool": "speclevel", "version": "0.1.0", "ok": false, "checked": [], "summary": { "specs": 1, "critical": 0, "warn": 0, "info": 0 } } }
```

`init` and `new` return `{ "command": "...", "actions": [ { "path": "...", "status": "created" } ] }`;
`status`, `start` and `ship` return `{ "command": "...", "name": "...", "from": "...", "to": "..." }`;
`claim`, `done` and `release` return `{ "command": "claim", "spec": "...", "task": "7", "from": " ", "to": "~", "owner": "agent-3", "commit": "<sha>" }`;
`context` returns `{ "command": "context", "spec": "...", "task": "7", "requirements": [], "architecture": [], "contracts": [], "files": [], "verification": [] }`;
`check` returns `{ "command": "check", "report": Report }`.

**Exit codes.**

| Outcome | Exit |
| --- | --- |
| The command did what was asked | 0 |
| No finding at or above `--fail-on` for `check` | 0 |
| At least one finding at or above `--fail-on` for `check` | 1 |
| A refusal that is not a fault: `E_SPEC_EXISTS`, `E_TRANSITION` | 1 |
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
| `E_NO_BRANCH` | The target state is `in-progress` and the specification records no branch | 2 |
| `E_NO_COMMIT` | The target state is `shipped` and the specification records no commit | 2 |
| `E_USAGE` | The name or the state is missing, or an unknown flag is given | 2 |
| `E_IO` | The frontmatter could not be read or written, or `intent.md` has no frontmatter block | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel start`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the name under `--specs-dir` | 2 |
| `E_TRANSITION` | The specification is already `in-progress`, or already `shipped` or `archived` | 1 |
| `E_NO_BRANCH` | `--branch` is absent or empty | 2 |
| `E_USAGE` | The name is missing or an unknown flag is given | 2 |
| `E_IO` | The frontmatter could not be read or written, or `intent.md` has no frontmatter block | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

### `speclevel ship`

| Code | Condition | Exit |
| --- | --- | --- |
| `E_SPEC_NOT_FOUND` | No specification directory matches the name under `--specs-dir` | 2 |
| `E_TRANSITION` | The specification is not `in-progress`: it was never started, or it is already shipped or archived | 1 |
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
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |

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
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line | 1 |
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
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line | 1 |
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
| `E_NO_OWNER` | Neither `--owner` nor `SPECLEVEL_OWNER` is present | 2 |
| `E_DIRTY` | `tasks.md` carries an uncommitted change other than the marker line | 1 |
| `E_GIT` | git is unavailable, the directory is not a repository, or the commit failed | 2 |
| `E_USAGE` | A positional argument is missing, or an unknown flag is given | 2 |
| `E_IO` | `tasks.md` could not be read or written | 2 |
| `E_NODE_VERSION` | The Node major version is below 20 | 2 |
| `E_INTERNAL` | An uncaught exception reached the command boundary | 2 |

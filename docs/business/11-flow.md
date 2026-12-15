# 11. The flow command (`speclevel flow <slug>`)

`speclevel flow <slug>` runs or resumes the scripted specification cycle: it creates an absent
specification, walks the authoring stages, pauses for the human gate, runs the text review, starts
the work, drives every ready task through the task loop and ends by calling `close`. It owns no
model client: every model call is a configured role command spawned by the script, and every state
move is taken through the existing commands on a passing receipt.

The verb is optional and listed in the `expanded` profile only, hidden from `default`.

```
speclevel flow <slug> [--source <text>|--source-file <path>|--source -] [--kind <lane>] [--branch <branch>] [--orchestration <path>] [--specs-dir <path>]
```

## Inputs and flags

| Input | Required | Meaning |
| --- | --- | --- |
| `<slug>` | yes | The specification to run or resume, matching `new`'s name pattern. |
| `--source` / `--source-file` / `--source -` | when the specification does not exist | The one-line request recorded by `new --source`; read with the same rules as `new`. |
| `--kind <lane>` | no | `light` or `heavy`, passed to `new` when creating an absent specification; default `heavy`. |
| `--branch <branch>` | no | Branch passed to `start` when the status is `approved`; default `feature/<slug>`. |
| `--orchestration <path>` | no | Alternative orchestration configuration path. |
| `--specs-dir <path>` | no | Specification root. |

On entry the script loads and validates the configuration, refuses a dirty working tree outside the
ignored paths, and selects the phase from the specification's current status: `draft` or `grilled`
runs the stage walk and text review; `approved` runs `start`, the task loop and `close`; `in-progress`
runs the task loop and `close`; an absent specification is created through `new` and then enters the
stage walk; `done`, `shipped` or `archived` finish with outcome `done` and write no specification
file; `superseded` ends blocked.

## Configuration: `.speclevel/orchestration.json`

The file keeps `version: 1` and every existing key for `run`. `flow` adds three closed additions,
accepted by the same validator so `run` does not refuse a file `flow` owns:

- `roles.author` — a role record with the existing closed fields (`runner`, `command`, `model`,
  `agent`, `effort`, `env`, `timeoutSec`, `attempts`, `preflight`, `readOnly`) plus `resumeCommand`.
  `flow` requires `roles.author`, `roles.reviewer` and `roles.worker`; each must have
  `runner: "command"` and a non-empty `command` argv. The reviewer's `readOnly` must be true
  (default) and `readOnly: false` is `E_CONFIG`; the author's and worker's `readOnly` must be false
  and `true` is `E_CONFIG`.
- `resumeCommand` — optional non-empty argv array of non-empty strings, valid only with
  `runner: "command"`. Its template variables are `{model}`, `{agent}`, `{effort}` and `{session}`;
  `{session}` must stand as a whole argv item and must appear at least once, and `command` must not
  carry `{session}`. Any other variable is `E_CONFIG`.
- `flow` — optional closed object with keys `maxAttempts` (integer at least 1, default `3`) and
  `warnings` (`"record"` or `"block"`, default `"record"`).

The existing `humanGate` validation is reused unchanged: absent means `{ required: "required" }`,
and `auto` requires a non-empty `reason`; `humanGate` equal to `auto` without one is `E_CONFIG`.

## Sessions, prompts and resume

A role turn spawns one configured argv array directly, with no shell, in the project root, under a
timeout that kills the process tree. The child writes its result JSON to the path in
`SPECLEVEL_RESULT`; an invalid or missing result file, or a non-zero child exit, fails the
`turn-exit` check of that turn.

Session topology is fixed: one `author` session carries every stage of one invocation and every text
review fix of that invocation; every reviewer round starts a fresh reviewer session; every task
starts with a fresh worker session. A retry after a failed guard returns to the same role session by
spawning the role's `resumeCommand` with `{session}` replaced by the `session` id from the role's
previous result and `SPECLEVEL_SESSION` set to it; a resume turn never inherits a session across
invocations. When a retry is required and the previous result carried no `session`, or no
`resumeCommand` is configured, the retry is refused and the run ends blocked with check
`session-continuity` false.

## Stage walk, human gate and text review

Each stage of the lane is walked in order until its state reaches the required level. For each
stage the author turn writes the artifacts, the CLI `check --stage <stage> <slug>` is evaluated under
the `stage-check` guard, and a failed guard returns the findings to the same author session up to
`flow.maxAttempts` attempts. When the human level is required:

- With `humanGate.required` set to `required` (the default) the script prints the pause command
  `speclevel stage <slug> <stage> --human --note "<why>"`, logs `human_gate` with mode `required`
  and `flow_paused`, prints the paused outcome line and stops with outcome `paused` at exit 0
  without writing the stage. The next invocation repeats the pause until the human runs the printed
  command.
- With `humanGate.required` set to `auto` and a non-empty configured `reason`, the script requires
  the `human-gate-reason` check, runs `stage <slug> <stage> --human --note "<reason>"`, and requires
  `human-gate-recorded`; it logs `human_gate` with mode `auto` and the reason.

After every stage is at its level, the full `check <slug>` runs, the `review <slug>` door opens the
text gate when the status is `draft`, and the text review loop runs up to `flow.maxAttempts` fresh
read-only reviewer rounds. On an `APPROVED` round with zero blockers the script runs
`review <slug> --scope --agreed-by <reviewer>` and logs `approval_recorded`.

## Execution loop and the boundary at `close`

When the status is `approved` the script runs `start <slug> --branch <branch>` and loops on the
plan's next ready task. Each task passes, in order, the `task-preflight` guard, the base `_Verify:`
command under `base-verify`, `claim <slug> <task> --owner flow-<runId> --json` under `claim`, a
worker turn under `worker` (commit advances the claim base, changed paths stay inside the declared
write set, declared outputs exist, the specification directory is untouched, the tree has no
residue), the same `_Verify:` command at the result commit under `after-verify`, the full `check`
under `task-check`, a fresh read-only reviewer turn under `task-review`, and `done <slug> <task>
--owner flow-<runId> --json` under `task-done`. The script never stashes, resets, commits or cleans
a worker's tree.

When every task is closed, the closing verify command runs under `closing-verify`, then the full
check and `close <slug>` under the `close` guard, and the run finishes with outcome `done` and exit
0. The script never calls `ship`, never creates or merges a branch, never opens a pull request and
never writes `shipped`: the boundary is the `close` status `done`.

## Receipts and fail-closed rule

Every transition event in the event log (`spec_created`, `stage_checked`, `gate_opened`,
`human_gate`, `approval_recorded`, `task_claimed`, `task_done`, `spec_closed`) must be immediately
preceded in the same log by a `guard` event with the same step and `ok: true` whose `checks` array
is non-empty and every entry is `ok: true`. The closed guard step names are `config`, `create`,
`author`, `stage-check`, `check-all`, `open-gate`, `human-gate`, `text-review`, `approval`, `start`,
`task-preflight`, `base-verify`, `claim`, `worker`, `after-verify`, `task-check`, `task-review`,
`task-done`, `closing-verify` and `close`.

When a guard returns no receipt object, the engine synthesizes `{ ok: false, checks: [{ id:
"receipt-missing", ok: false }] }`, logs it and ends blocked without emitting the transition. A
transition function that observes no preceding passing receipt treats the receipt as missing with
the same result.

## Event log, live step line and outcome lines

Every invocation creates `.speclevel/runs/<runId>.jsonl` and appends one JSON object per line with
`ts`, `runId`, `command: "flow"` and `event`. The closed event set is `flow_started`,
`spec_created`, `turn_result`, `guard`, `stage_checked`, `gate_opened`, `human_gate`,
`approval_recorded`, `task_claimed`, `task_done`, `spec_closed`, `flow_paused`, `flow_finished` and
`refused`.

In text mode, after each completed step one line is printed to stdout:

```
flow <step> · role=<role> · durationMs=<n> · guard=pass|fail · session=<id|->
```

`<role>` is `author`, `reviewer`, `worker` or `-`; `guard` is `pass` when the guard receipt is ok
and `fail` otherwise; `session` is the session id from the role result or `-` when none. After the
live lines, text mode prints exactly one final outcome line:

```
flow done · <spec> · tasks <done>/<total> · events <events-path>
flow paused · <spec> · stage <stage> · run: <next.command> · events <events-path>
flow blocked · <spec> · reason <reason> · tasks <done>/<total> · events <events-path>
```

In `--json` mode no live lines and no text outcome line are printed; the command prints one final
result object on one line. The exit codes are `0` for `done` and `paused`, `1` for `blocked`, and
`2` for a usage or configuration refusal (`E_USAGE`, `E_CONFIG`, `E_FLOW_NO_SOURCE`; a dirty tree is
`E_DIRTY` at exit 1).

## Sources

`specs/flow-harness/contracts/flow.md`, `specs/flow-harness/tasks.md`, `src/commands/flow.js`,
`src/orchestration/flow-events.js`, `src/orchestration/config.js`, `docs/business/10-orchestration.md`.

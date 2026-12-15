# 10. Orchestration (`speclevel run`)

`speclevel run <spec>` drives the ready tasks of one specification through a configured runner
adapter. It is a thin sequential loop around the deterministic core: it never calls a model itself,
never schedules in parallel (`concurrency` is validated as `1`), and never moves a task marker
directly — `claim` and `done` still own the bookkeeping files and their commits.

## Configuration: `.speclevel/orchestration.json`

The file is optional and versioned inside itself (`version: 1`). `--orchestration <path>` overrides
its location. It is a per-machine setting and sits in the managed `.gitignore` block `init` writes,
together with `.speclevel/runs/`, so a fresh project can run without committing either; `run` also
tolerates both untracked when the project's ignore block predates them. An absent default file means
the safe manual handoff:

```json
{ "version": 1, "isolation": "workspace", "concurrency": 1, "roles": { "worker": { "runner": "manual" } } }
```

| Key | Meaning |
| --- | --- |
| `version` | Must be `1`. |
| `isolation` | `workspace` (default), `task` or `worktree`. |
| `concurrency` | Positive integer; only `1` is supported by the built-in runner. A higher value is refused and names external orchestrators as the place for parallel dispatch. |
| `shared.parallelWrite` | Boolean, accepted for workspace isolation; no effect in the sequential runner. |
| `roles.worker` | Required. The role `run` dispatches. |
| `roles.reviewer` | Optional; its shape is validated but it is not invoked by `run` yet (W3). A reviewer role may set `readOnly: true`; a worker may not. |
| `verify` | String or argv array run on base, after each task, and at closing. Absent: the first `## Verification` command the specification declares (`brief.md` on the light lane, `architecture.md`/`tasks.md` on the heavy lane). |
| `humanGate` | `{ "required": "required" }` (default) or `{ "required": "auto", "reason": "<why>" }`. Auto is recorded in the run events. |

A role carries:

- `runner`: `manual` or `command`.
- `command`: non-empty argv array of strings, required for `command`. No shell is involved.
- `model`, `agent`, `effort`: optional strings. `{model}`, `{agent}`, `{effort}` may stand as a
  **whole argv item** only; an unknown variable or a variable embedded in a larger string is a
  validation error.
- `env`: map of string to string added to the child environment.
- `timeoutSec`: positive number, default `1800`.
- `attempts`: integer `>= 1`, default `1`.
- `preflight`: optional argv array run before the first dispatch; non-zero or a start failure
  refuses the run.
- `readOnly`: boolean; worker must be `false`.

Validation errors are `E_CONFIG` and exit 2.

## Runner contract

For each ready task the loop claims it through the CLI (`claim <spec> <task> --owner <id>
--json`), takes the claim commit as the base, writes the prompt and result paths into temp files,
spawns the configured argv directly in the repository root, and validates the result.

Environment given to the child:

| Variable | Value |
| --- | --- |
| `SPECLEVEL_SPEC` | Specification slug. |
| `SPECLEVEL_TASK` | Task number. |
| `SPECLEVEL_ROLE` | `worker`. |
| `SPECLEVEL_ATTEMPT` | 1-based attempt number. |
| `SPECLEVEL_BASE` | Claim commit sha before dispatch. |
| `SPECLEVEL_RESULT` | Temp file path where the worker writes its result JSON. |
| `SPECLEVEL_PROMPT_FILE` | Temp file holding the task bundle (spec, task number, rendered bundle). |

Values from the specification and task travel only through env and the prompt file, never argv.

Result JSON written to `SPECLEVEL_RESULT`:

```json
{
  "commit": "<7-40 hex sha>",
  "tests": [{ "command": "npm test", "exit": 0 }],
  "summary": "what changed"
}
```

An attempt succeeds only when the exit code is `0`, the JSON is valid, the commit resolves, is a
descendant of the base and advances it (a `readOnly` role must leave the tree unchanged), changed
paths stay inside the task's declared write set (`Files`, `Outputs`, `Modifies`) when one is
declared, and every `tests[].exit` is `0`. A timeout kills the process tree (`taskkill /T /F` on
Windows, the process group on POSIX). Temp files are removed after the attempt.

After a valid result the loop runs the verify command, runs `check --all` on the specification and
requires zero critical findings, then calls `done`. Any failure is recorded as a failed attempt;
after `attempts` are exhausted the task is blocked and the run stops with exit 1. No state transition
ever auto-approves.

The `manual` runner prints the next `claim`/`context` lines and exits 0 without claiming or writing
to the tree; it records a `manual_next` event.

## Preflight (fail-closed, before any dispatch)

1. `check --all` on the specification reports zero critical findings.
2. Status is `approved` or `in-progress`, the frontmatter verdict is `APPROVED` with no open
   blockers, and `review.md` holds an `APPROVED` round.
3. The lane's stage requirements are met (the human gate), or `humanGate.required` is `auto` with a
   reason recorded as a `human_gate` event.
4. The working tree is clean (`E_DIRTY`); HEAD and the branch are recorded.
5. The worker's `preflight` argv exits zero.
6. The verify command exists and exits zero on base.
7. Every open task's `Inputs` exists at base or is output of an earlier (done or blocking) task,
   and no open amendment names a task that still has to run.

## Event log and result

Every run writes `.speclevel/runs/<runId>.jsonl`, one JSON object per line with `ts`, `runId`,
`event`, and as applicable `task`, `role`, `attempt`, `exit`, `commit`, `durationMs`, `validation`
and `reason`. `run_finished` records `success`, `manual`, `blocked` or `refused`.

`--json` prints one summary object: `runId`, `spec`, `outcome`, `tasks: { done, blocked, total }`
and `events` (the relative path of the log). Exit codes: `0` success or manual handoff, `1` blocked
or refused precondition, `2` configuration or usage fault.

## External orchestrator examples

The prompt is read from `SPECLEVEL_PROMPT_FILE`; each adapter passes it through its own command:

```json
{
  "roles": {
    "worker": {
      "runner": "command",
      "command": ["opencode", "run", "--agent", "{agent}", "--model", "{model}"],
      "agent": "backend",
      "model": "opencode-go/deepseek-v4.1-flash"
    }
  }
}
```

```json
{
  "roles": {
    "worker": {
      "runner": "command",
      "command": ["claude", "-p", "--model", "{model}"],
      "model": "claude-sonnet-4.5"
    }
  }
}
```

```json
{
  "roles": {
    "worker": {
      "runner": "command",
      "command": ["orca", "worker", "run", "--agent", "{agent}"],
      "agent": "backend"
    }
  }
}
```

The external contract for a custom scheduler is the existing plan/next surface: `speclevel plan
<spec> --json` returns waves, each task's `blockedBy` set and `next`; `speclevel next <spec> --json`
returns the single ready task; `speclevel claim <spec> <task> --owner <id> --json` and `speclevel done
<spec> <task> --owner <id> --json` are the two state moves. A custom orchestrator uses them in that
order and never edits `tasks.md` itself.

## Safety rules

- No shell: argv only, template variables whole-item only.
- No new state transitions that approve; `done` is called only after the result commit validates,
  the verify command exits 0 and `check --all` reports zero critical.
- Sequential only; `concurrency > 1` is refused.
- Temp prompt/result files are cleaned after each attempt.
- Files changed outside the task's declared write set fail the attempt.

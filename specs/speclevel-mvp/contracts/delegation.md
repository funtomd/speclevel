# Contract: execution and delegation

## Interface

Authoring is half the product. The other half is execution: a skill called `execute-spec` that turns
`tasks.md` into work. It takes one argument, the spec name, and it is an agent asset — a file the
agent loads — not a CLI command. It drives four commands: `context`, `claim`, `done`, `release`.

### The skill algorithm

1. Take the spec name. Ask `speclevel plan <spec> --json` for the plan: the waves, every task's
   `blockedBy`, and `next`. **The skill never chooses a task itself** — if `plan` says `null`, the run
   stops.
2. Run **preflight** before the first claim and report each condition it finds:
   - a file named in `Files:` that does not exist — a blocker: the run stops;
   - a source file touched by a task that changed after the specification's `reviewed` date — a
     warning: the review is stale, the run continues;
   - a specification whose `reviewed` date is older than the threshold (default 14 days) — a warning.
3. For `next`, claim it with `speclevel claim <spec> <task> --owner <id>` before reading any code.
   The claim also opens the evidence file, which is where the task's real file scope will land.
4. Build the bundle with the same source as `speclevel context <spec> <task>`.
5. Delegate the bundle through the delegation interface, or do the work itself when no binding is
   configured.
6. Run the verification commands from the bundle.
7. On success call `speclevel done` — which records the files the task touched — and ask `plan`
   again. On failure call `speclevel release` and report the output.

A **manual** task — a title beginning with `[M]` — is never claimed, completed or released by the
skill, and a code task whose `blockedBy` contains an open manual task stops the run with that
dependency named. Manual work belongs to a person, and the plan is what keeps the agent away from it.

The skill never marks a task done on the strength of a claim about the work; it marks it done after
the verification commands pass.

### The delegation interface

The core defines three operations and ships no implementation of them:

```js
// src/delegation.js
/**
 * @typedef {Object} Delegation
 * @property {(task: TaskEnvelope) => Promise<Handle>} spawn    start an executor for one task
 * @property {(handle: Handle) => Promise<ExecutorResult>} wait   block until the executor ends
 * @property {(result: ExecutorResult) => Promise<TaskOutcome>} collect  normalise the result
 */

// TaskEnvelope — what an executor receives
{ spec, task, bundle, files: string[], owner: string, cwd: string }

// ExecutorResult — what an executor returns
{ exitCode: number, log: string, changedFiles: string[] }

// TaskOutcome — what the skill records
{ task, status: "done" | "failed" | "skipped", exitCode, log }
```

`resolveBinding(env)` returns a binding or `null`. With `null` the skill does the work itself, in the
current session, and reports `D_NO_BINDING` as a note — not as a failure. That is the whole point of
the interface: a plain coding agent with no harness runs the same skill and loses only parallelism.

**Harness neutrality is a hard rule.** This repository ships no binding and names none. A binding
lives in its own repository, implements the three operations, and is installed by the user; it is
never imported here, never referenced from a file here, and never required by a test here. A grep for
any external binding name over this repository must return nothing, and one task proves it.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| spec name | string | Directory under `specs/` |
| `tasks.md` | text | The task list and the wave graph |
| bundle | text or object | Produced by the same builder as `speclevel context` |
| `--owner` or `SPECLEVEL_OWNER` | string | Claimant identity, recorded on the task line |
| binding | `Delegation` or null | Injected by the caller; null means work in place |

## Outputs

A run report: one row per task with its number, title, wave, owner, outcome and the verification
result, then a summary line `<ready> ready, <done> done, <failed> failed, <skipped> skipped`. The
report is written to stdout as text; with `--json` the skill prints one object with the same rows.

A task line after `claim`, before `done`:

```
- [~] 7. Wave graph checker <!-- owner: agent-3 -->
```

## Errors

| Code | Condition |
| --- | --- |
| `D_NO_BINDING` | No delegation binding is configured; the skill performs the work itself and notes it |
| `D_SPAWN_FAILED` | A binding was configured but `spawn` rejected; the task is released and the run continues |
| `D_WAIT_TIMEOUT` | The executor did not finish within the stated timeout; the task is released, never marked done |
| `D_VERIFY_FAILED` | A verification command exited non-zero; the task is released and the output is reported |
| `D_NOT_READY` | A task was requested whose wave predecessors are not all done |
| `D_UNKNOWN_TASK` | The requested task number does not exist in `tasks.md` |
| `D_PREFLIGHT_MISSING_FILE` | Preflight found a file named in `Files:` that does not exist; the run stops |
| `D_PREFLIGHT_STALE_SOURCE` | A file a task will touch changed after `reviewed`; the run continues and says so |
| `D_PREFLIGHT_STALE_SPEC` | `reviewed` is older than the threshold, 14 days by default; the run continues and says so |
| `D_MANUAL_BLOCKED` | The next code task is blocked by an open manual task; the run stops and names it |
| `D_TASK_UNCLEAR` | A task names only files or says "make it work"; the specification is fixed before work starts |

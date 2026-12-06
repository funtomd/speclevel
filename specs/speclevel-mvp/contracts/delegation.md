# Contract: execution and delegation

## Interface

Authoring is half the product. The other half is execution: a skill called `execute-spec` that turns
`tasks.md` into work. It takes one argument, the spec name, and it is an agent asset — a file the
agent loads — not a CLI command. It drives four commands: `context`, `claim`, `done`, `release`.

### The skill algorithm

1. Read `tasks.md` and the wave graph.
2. Compute the **ready set**: every unchecked task whose wave predecessors are all `[x]` and whose
   `after` dependencies are all `[x]`. A task in a wave that is partly done and partly blocked is not
   ready; the wave is the unit of proof, the task is the unit of work.
3. For each ready task, in wave order and up to a concurrency the skill states explicitly:
   1. build the bundle with the same source as `speclevel context <spec> <task>`;
   2. claim the task with `speclevel claim <spec> <task> --owner <id>` before reading any code;
   3. delegate the bundle through the delegation interface, or do the work itself when no binding is
      configured;
   4. wait, then collect the result;
   5. run the verification commands from the bundle;
   6. on success call `speclevel done`; on failure call `speclevel release` and report the failure
      with the command output.
4. Stop when the ready set is empty. A claim that fails because another owner holds the task is not
   an error of the run: skip that task and continue.

The skill never marks a task done on the strength of a claim about the work; it marks it done after
the verification commands pass.

### The delegation interface

The core defines three operations and ships no implementation of them:

```js
// src/delegation.js
/**
 * @typedef {Object} Delegation
 * @property {(task: TaskEnvelope) => Promise<Handle>} spawn    start a worker for one task
 * @property {(handle: Handle) => Promise<WorkerResult>} wait   block until the worker ends
 * @property {(result: WorkerResult) => Promise<TaskOutcome>} collect  normalise the result
 */

// TaskEnvelope — what a worker receives
{ spec, task, bundle, files: string[], owner: string, cwd: string }

// WorkerResult — what a worker returns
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
| `D_WAIT_TIMEOUT` | The worker did not finish within the stated timeout; the task is released, never marked done |
| `D_VERIFY_FAILED` | A verification command exited non-zero; the task is released and the output is reported |
| `D_NOT_READY` | A task was requested whose wave predecessors are not all done |
| `D_UNKNOWN_TASK` | The requested task number does not exist in `tasks.md` |

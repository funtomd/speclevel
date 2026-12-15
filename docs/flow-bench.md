# Flow benchmark protocol

This protocol is pre-registered before any live measurement of `speclevel flow`. It fixes the task
set, the rows that are measured, the thresholds the harness must clear and the failure-injection
checks it must prove. The live six-type model bench is a separate owner-run measurement; this file
records only the protocol and its acceptance bar.

## Measurement set

- The v3r six-type task set, or a larger multi-task specification when the owner prefers it, run
  with the same agent and model for the baseline path and the `flow` path.
- At least three tasks of different types, so one task class cannot carry the result.
- Both paths use the same task texts, the same specification inputs and the same model
  configuration; only the orchestration path changes.

## Rows measured separately

Cost and time are recorded in two separate rows and never summed into one number:

| Row | What it covers |
| --- | --- |
| execution-only | the worker turns that write code and the task fixes after a failed verify |
| authoring-glue | specification authoring, `check`/`stage`/`review`/`claim`/`done`/`close` calls, review rounds and any orchestration overhead |

Each row records cost and wall-clock time for the baseline and for `flow`, beside the test result of
every task.

## Pre-registered thresholds

The harness wins only when all of these hold against the baseline on the same measurement set:

- at least a 10 percent cost or time improvement in the measured rows;
- tests not lower: every task's tests pass on the first pass and the test count is not lower than the
  baseline;
- blind spec and code quality not lower: an independent blind review of the specification and the
  code judges the `flow` output at least as good as the baseline;
- quality non-regression is a hard acceptance condition: a cost or time win with lower blind quality
  is a failed measurement, not a pass with a caveat.

## Mitigation rule

When cost wins while blind quality drops, fix the worker prompt context before blaming the script.
The richer worker prompt envelope of `contracts/flow.md` (task bundle, grill text, last approved
review round, write set, verify command and forbidden paths) is repaired first; only after the
context fix still fails may the script itself be held responsible.

## Failure-injection fixtures

Each of the four named failure modes is a fixture under `test/flow-e2e.test.js`; the named failure
must block and must not advance a task or a stage.

| Fixture | Expected blocked check |
| --- | --- |
| verify-green-but-task-wrong | `task-review` (`review-approved` / `review-result-match`) |
| worker edits spec or outside write-set | `spec-dir-untouched` / `write-set-bound` (`write-set-subset` / `forbidden-path-clean`) |
| missing or self-approved review | `review-round-appended` / `reviewer-distinct` |
| base-red verify | `base-verify` (`verify-base-green`) |

## Sources

- `specs/flow-harness/intent.md` (Requirement 6.1 and 6.3, criterion 5.4, the grilling decision on
  measurement and the second-opinion additions);
- `specs/flow-harness/contracts/flow.md` (receipt checks, the worker prompt envelope and the four
  failure modes);
- `docs/business/10-orchestration.md` (the `run` orchestration path this protocol compares against);
- `package.json` (zero `dependencies` and zero `devDependencies`).

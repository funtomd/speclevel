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
| worker edits spec or outside write-set | `spec-dir-untouched` / `write-set-subset` / `forbidden-path-clean` |
| missing or self-approved review | `review-round-appended` / `reviewer-distinct` |
| base-red verify | `base-verify` (`verify-base-green`) |

## Recorded baseline from the first live measurement

The first live measurement of `speclevel flow` against the manual path (the bench report
`spec-bench/RESULTS-flow-harness.md`, 2026-12-16, stand `todo-angular`, CLI master `6723b80`) is
recorded here unchanged as the baseline the re-measurement is judged against:

- **All three flow cells blocked**: `flow-feature`, `flow-light` and `flow-bugfix` ended blocked
  (exit 1); the manual baseline path finished all three.
- **Time**: 58 min 36 s of `flow` across the three cells against 16 min 9 s for the manual
  baseline.
- **Tests**: the baseline tasks ended with 31, 18 and 17 passing tests, against 15, 15 and 18 for
  `flow` (flow-feature and flow-light reached no worker and stayed at the base 15; flow-bugfix
  added 3 new tests).
- **Blind quality lower in two of three types**: the independent blind review preferred the
  baseline for feature and light (flow-feature and flow-light produced no code); bugfix was a tie
  on the specification and slightly higher for flow on code.
- Every pre-registered threshold above was not met (no 10 percent cost or time improvement, tests
  lower, blind quality lower, quality non-regression is a hard acceptance condition).

This section adds the baseline numbers only; it does not alter any pre-registered threshold or
protocol text above.

## Re-measurement pre-registration

The re-measurement is pre-registered here before it runs, with the same bench protocol as above
(rows, thresholds, mitigation rule and failure-injection fixtures unchanged). It uses the same
three task texts from the sibling bench repository `spec-bench` (relative to the parent directory
of `speclevel` and `spec-bench`):

- feature (priority): `flow-harness-bench/tasks/feature.txt`;
- light (empty-state aria-live): `flow-harness-bench/tasks/light.txt`;
- bugfix (duplicate-text): `flow-harness-bench/tasks/bugfix.txt`.

Both paths run with the same model `opencode-go/deepseek-v4.1-flash` and agent `backend`. The
three flow cells are `flow-feature`, `flow-light` and `flow-bugfix`; the measured record is written
to `docs/flow-bench-results.md` under `## re-measurement record` after the fixes are merged.

## Status note (2026-12-17)

This protocol and the two measurements it points at (baseline on master `6723b80`, re-measurement
on master `b73dddd`, dated 2026-12-17) pre-date the V12 changes snapshot at `a585232`, which is
included in 0.5.0. The numbers stand as measured on those named commits. The V8–V12 authoring
rules (advisory warnings, one targeted quality pass, proof parity), the complete-guide worker
prompt changes and V12 free-text agent routing are not part of that measurement, and no
re-measurement was run on `a585232` or for the 0.5.0 tag.

## Sources

- `specs/flow-harness/intent.md` (Requirement 6.1 and 6.3, criterion 5.4, the grilling decision on
  measurement and the second-opinion additions);
- `specs/flow-harness-2/intent.md` (Requirement 5.2 and 5.3, the re-measurement pre-registration);
- `spec-bench/RESULTS-flow-harness.md` (the recorded baseline from the first live measurement);
- `specs/flow-harness/contracts/flow.md` (receipt checks, the worker prompt envelope and the four
  failure modes);
- `docs/business/10-orchestration.md` (the `run` orchestration path this protocol compares against);
- `package.json` (zero `dependencies` and zero `devDependencies`).

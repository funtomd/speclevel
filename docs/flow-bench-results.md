# Flow bench re-measurement results

This document is the post-merge re-measurement record for the `flow` fixes, judged against the
baseline recorded in `docs/flow-bench.md` under `## Recorded baseline from the first live
measurement` (all three flow cells blocked, 58 min 36 s flow against 16 min 9 s baseline, tests
15/15/18 against baseline 31/18/17, blind quality lower in two of three types). The
pre-registration lives in `docs/flow-bench.md` under `## Re-measurement pre-registration`; the
recorded baseline is never changed by this document.

## re-measurement record

Measured 2026-12-16 on `speclevel` master `b73dddd` (full specification guide in author/worker/
task-review prompts, Fact Register shifted-token acceptance, Windows resolver preferring `.cmd`/
`.bat`), same stand (`todo-angular`), same three task texts
(`flow-harness-bench/tasks/{feature,light,bugfix}.txt`), model `opencode-go/deepseek-v4.1-flash`,
agent `backend`, same harness/protocol. Verify command used the portable repository-relative
`npm --prefix app test -- --watch=false` (bare `npm` now resolves through the Windows shim). Cost
in RUB/USD is 0 for both paths (`opencode-go` subscription, every `step_finish.cost = 0`);
provider units are tokens (input + output + reasoning) and tool calls. Blind scores are the fresh
independent blind review of the anonymised packets (A/B mapping in
`.blind-flow-harness-mapping.json`), compared with the recorded baseline numbers above.

| cell | outcome | wall_min | exec_min | glue_min | exec_tokens | glue_tokens | tests | blind | thresholds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flow-feature | not met | 30.75 | 2.14 | 28.61 | 47154 | 1163904 | 25 passed (baseline 31) | not met | not met |
| flow-light | met | 6.53 | 1.92 | 4.61 | 131467 | 425437 | 18 passed first pass (baseline 18) | met | not met |
| flow-bugfix | met | 8.35 | 1.55 | 6.8 | 66108 | 291322 | 18 passed first pass (baseline 17) | met | not met |
| overall | not met | 45.63 | 5.61 | 40.02 | 244729 | 1880663 | 61 passed vs baseline 66 | met | not met |

### Cell notes

- **flow-feature:** outcome blocked (exit 1) at `task-check` after task 2, with 1/2 tasks done
  (task 1 `[x]`, task 2 `[~]` claimed, commits `ffe97e6` and `5787095`), so the cell outcome is
  `not met`. Authoring, text review, approval, `start`, task 1, base/after verify all passed; the
  task 2 worker commit changed the render template from `service.items()` to `orderedItems()`, so
  the Fact Register row citing `service.items()` against `app/src/app/app.html` no longer matched
  its file and `check` returned 1 critical `FACT_CITATION_UNSUPPORTED`; `task-check` blocked with
  `task-check:check-exit-zero,critical-zero` at 1/2 tasks done. Tests 25 passed vs baseline 31.
  Blind `not met` strictly (spec 13.5 vs baseline 14.5 lower;
  code 15 vs baseline 14 higher). Thresholds `not met`.
- **flow-light:** outcome done (exit 0), 1/1 tasks `[x]` (`2183327`), `close` recorded, zero guard
  failures, so the cell outcome is `met`. Tests 18 passed on the first worker attempt (baseline 18).
  Blind `met` (spec 14 vs baseline 13.5; code tie 14.5 vs 14.5). Thresholds `not met` (6.53 vs
  3.95 min slower and 556,904 vs 146,334 tokens higher; tests and blind met).
- **flow-bugfix:** outcome done (exit 0), 1/1 tasks `[x]` (`b649dd5`), `close` recorded, zero guard
  failures, so the cell outcome is `met`. Tests 18 passed on the first worker attempt (baseline 17,
  higher by one). Blind `met` (spec 13.5 vs baseline 12; code 15 vs baseline 14.5). Thresholds
  `not met` (8.35 vs 3.09 min, 357,430 vs 100,807 tokens; execution-only time 1.55 vs 2.06 min
  is the one row faster than baseline, -24.8 percent, but glue and total are slower).
- **overall:** 2/3 cells done, 1/3 blocked (1 of 2 feature tasks closed), so overall outcome is
  `not met`. Blind `met` on the measurement set: sum of the three spec scores 41 vs baseline 40,
  sum of code 44.5 vs baseline 43 (per-cell feature spec is lower, light/bugfix are met).
  Thresholds `not met` because time/cost did not improve and aggregate tests are 61 vs 66.

### Threshold verdicts vs the recorded baseline

- **At least a 10 percent cost or time improvement: not met.** Overall wall time 45.63 min vs
  baseline 16.15 min (+182.5 percent) and tokens 2,125,392 vs baseline 513,090 (+314 percent).
  Per cell flow is slower than the baseline: feature 30.75 vs 9.11, light 6.53 vs 3.95, bugfix
  8.35 vs 3.09. The only row faster is execution-only bugfix (1.55 vs 2.06 min, -24.8 percent);
  execution-only feature (2.14 vs 1.83) and light (1.92 vs 0.96) are slower, and every glue row
  is slower. No monetary cost difference exists on the subscription (both 0, exact gap
  "0 / not billed").
- **Tests not lower and pass first pass: not met.** flow-light 18 = baseline 18 and flow-bugfix
  18 vs baseline 17 both passed first-pass worker tests (zero guard failures) and closed;
  flow-feature has 25 vs baseline 31 and is blocked at task 2 of 2 on the Fact Register citation.
  Aggregate 61 vs 66. First-pass details: flow-light/bugfix worker `tests[].exit = 0` on the only
  attempt; flow-feature both worker test runs exited 0, the block is the post-worker `task-check`.
- **Blind spec and code quality not lower: met on the overall measurement set** (spec scores
  13.5 + 14 + 13.5 = 41 vs baseline 14.5 + 13.5 + 12 = 40; code scores 15 + 14.5 + 15 = 44.5 vs
  baseline 14 + 14.5 + 14.5 = 43), with the per-cell caveat that flow-feature's spec scored lower
  (13.5 vs 14.5) while its code scored higher (15 vs 14) because the baseline added unrequested UI
  pickers that the blind reviewer judged extra scope.
- **Quality non-regression as hard acceptance condition:** blind quality is not lower overall,
  but the hard acceptance is not reachable because two pre-registered thresholds (time/cost and
  tests) and the feature cell outcome are not met. **No threshold bundle is met; overall
  `thresholds` is `not met`.**

### Recorded gaps and root causes observed in this run

- Every table cell is a measured value from the run logs under
  `E:/my-projects/spec-bench/flow-harness-bench/logs/` (earlier runs archived in `logs-run1/` and
  `logs-run2/`); no cell is estimated. RUB/USD cost is the exact gap "0 / not billed by the
  subscription" on both paths.
- **flow-feature remaining block (Fact Register token changed by the implementation):** the
  master `b73dddd` fix accepts a Fact Register token that shifts line within the cited file, but
  task 2 legitimately changed the render template from `service.items()` to `orderedItems()`, so
  the fact naming `service.items()` against `app/src/app/app.html` disappeared from its cited file
  and `check` returned `FACT_CITATION_UNSUPPORTED` (1 critical). The worker cannot edit the
  specification directory; `task-check` therefore blocks after the task 2 worker and `after-verify`
  both succeeded. A heavy specification whose Fact Register cites a token that the implementation
  renames or replaces still deadlocks at `task-check`; task 2 stays claimed (`[~]`) and a resume
  would hit the claimed-task rule. Suggested direction: fact citations should name stable
  concepts/contracts (or the author should be allowed a post-task-check fix round) rather than a
  source token that the task may change.
- **Fixed and confirmed in this run:** bare `npm --prefix app test -- --watch=false` now spawns via
  the Windows shim (`base-verify`, `after-verify`, `closing-verify` all green with exit 0), light
  lane passes stage-check/approval/close, task-review passes with the single claim base and Base
  line, text review converges without rejection loops, and all worker test runs exited 0 on first
  attempt. No harness-only workaround (`npm.cmd` or absolute paths) was needed.
- Harness notes: the three measured cells are single clean invocations on the reset worktrees
  `flowbench-flow-{feature,light,bugfix}`; `flow-adapter.mjs` guidance was restored to the
  portable `npm --prefix app test -- --watch=false` verify rule with the mandatory `_Verify:` line,
  and `orchestration.template.json` verify is the same repository-relative argv.
- Status note (2026-12-17): this record is historical, measured on master `b73dddd`. It pre-dates
  the V12 changes snapshot `a585232` (V8–V12 authoring rules including the one targeted quality
  warning pass and proof parity, and V12 free-text agent routing), which is included in 0.5.0;
  it has not been re-measured for 0.5.0.

# Flow bench re-measurement results

This document is the post-merge re-measurement record for the `flow` fixes, judged against the
baseline recorded in `docs/flow-bench.md` under `## Recorded baseline from the first live
measurement` (all three flow cells blocked, 58 min 36 s flow against 16 min 9 s baseline, tests
15/15/18 against baseline 31/18/17, blind quality lower in two of three types). The
pre-registration lives in `docs/flow-bench.md` under `## Re-measurement pre-registration`; the
recorded baseline is never changed by this document.

## re-measurement record

Measured 2026-12-16 on `speclevel` master `9ae6ab9`, same stand (`todo-angular`), same three task
texts (`flow-harness-bench/tasks/{feature,light,bugfix}.txt`), model
`opencode-go/deepseek-v4.1-flash`, agent `backend`, same harness/protocol. Cost in RUB/USD is 0 for
both paths (`opencode-go` subscription, every `step_finish.cost = 0`); provider units are tokens
(input + output + reasoning) and tool calls. Blind scores are the fresh independent blind review of
the anonymised packets (A/B mapping in `.blind-flow-harness-mapping.json`), compared with the
recorded baseline numbers above.

| cell | outcome | wall_min | exec_min | glue_min | exec_tokens | glue_tokens | tests | blind | thresholds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flow-feature | not met | 18.87 | 0.83 | 18.04 | 79810 | 601657 | 15 passed (baseline 31) | not met | not met |
| flow-light | met | 5.67 | 1.05 | 4.62 | 64999 | 169061 | 18 passed first pass (baseline 18) | met | not met |
| flow-bugfix | met | 5.63 | 1.19 | 4.44 | 68676 | 256761 | 17 passed first pass (baseline 17) | not met | not met |
| overall | not met | 30.17 | 3.07 | 27.10 | 213485 | 1027479 | 50 passed vs baseline 66 | not met | not met |

### Cell notes

- **flow-feature:** outcome blocked (exit 1) at `task-check` with 0/4 tasks done and 1 partial commit `d1c86dd`, so the cell outcome is `not met`. Blind `not met` (baseline better: spec 14.5 vs 15, code 7 vs 14). Thresholds `not met`.
- **flow-light:** outcome done (exit 0), 1/1 tasks `[x]`, `close` recorded, so the cell outcome is `met`. Blind `met` (flow better: spec 15 vs 14, code 15 vs 14.5). Thresholds `not met` (time and tokens higher than baseline; tests and blind met).
- **flow-bugfix:** outcome done (exit 0), 1/1 tasks `[x]`, `close` recorded, so the cell outcome is `met`. Blind `not met` (spec 14 vs baseline 12; code 14 vs baseline 15). Thresholds `not met` (time and tokens higher; blind code lower).
- **overall:** 2/3 cells done, 1/3 blocked, so the overall outcome is `not met`. Blind `not met` (baseline better on 2/3 specs and 2/3 code; quality non-regression failed on flow-feature). Thresholds `not met`.

### Threshold verdicts vs the recorded baseline

- **At least a 10 percent cost or time improvement: not met.** Overall wall time 30.17 min vs
  baseline 16.15 min (+86.8 percent) and tokens 1,240,964 vs baseline 513,090 (+142 percent). Per
  cell flow is slower than the baseline: feature 18.87 vs 9.11, light 5.67 vs 3.95, bugfix 5.63 vs
  3.09. The only measured row that improved is execution-only on bugfix (1.19 vs 2.06 min, -42
  percent); execution-only on light is slightly slower (1.05 vs 0.96), and glue is slower in every
  cell. No monetary cost difference exists on the subscription (both 0).
- **Tests not lower and pass first pass: not met.** flow-light 18 = baseline 18 and flow-bugfix 17 =
  baseline 17 both passed on the first worker attempt and closed; flow-feature stopped at 15
  (baseline 31) because it blocked at `task-check` with 0/4 tasks done. Aggregate 50 vs 66.
- **Blind spec and code quality not lower: not met.** flow-light scored higher than baseline on
  both axes; flow-bugfix scored higher on the specification and lower on code (14 vs 15);
  flow-feature scored lower on both (spec 14.5 vs 15, code 7 vs 14) because it shipped only a
  partial service edit and no new tests.
- **Quality non-regression as hard acceptance: failed** (flow-feature regressed; flow-bugfix code
  slightly lower). **No threshold is met overall.**

### Recorded gaps and root causes observed in this run

- Every table cell is a measured value from the run logs under
  `E:/my-projects/spec-bench/flow-harness-bench/logs/` (run 1 archived in `logs-run1/`); no cell is
  estimated. RUB/USD cost is the exact gap "0 / not billed by the subscription" on both paths.
- `flow-feature` fixed its authoring path (approval and `start` succeeded) and reached the task
  loop, but `task-check` then reported 11 critical `FACT_CITATION_UNSUPPORTED` in `intent.md`:
  the implementing worker shifted lines in `app/src/app/tasks.service.ts` while flow forbids the
  worker to edit the specification directory, so the `Fact Register` `path:line` citations in
  `intent.md` no longer match the changed file. The run ended blocked at
  `task-check:check-exit-zero,critical-zero`; task 1 stayed claimed (`[~]`), so a resume on entry
  would also hit the claimed-task rule.
- Windows `windowsShim`: the bare `npm` verify command still failed (`exit: null`, 7 ms) because
  `resolveWindowsExecutable` prefers the extensionless `C:/nvm4w/nodejs/npm` file over `npm.cmd`;
  the harness used the repository-relative `npm.cmd --prefix app test -- --watch=false` command
  (and told the author to write a `_Verify:` line with it), after which base/after/closing verify
  passed. This is a portable relative command, no absolute machine path.
- Harness note: an earlier attempt of this re-measurement was aborted before the `npm.cmd`
  adaptation (author omitted `_Verify:` without the harness hint, then `npm` failed `windowsShim`);
  its logs are in `logs-aborted-run2/` and `logs-aborted-run2b/` and are not part of the numbers
  above. The three measured cells here are single clean invocations.

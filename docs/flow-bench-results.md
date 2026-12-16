# Flow bench re-measurement results

This document is the post-merge re-measurement record for the `flow` fixes, judged against the
baseline recorded in `docs/flow-bench.md` under `## Recorded baseline from the first live
measurement` (all three flow cells blocked, 58 min 36 s flow against 16 min 9 s baseline, tests
15/15/18 against baseline 31/18/17, blind quality lower in two of three types). The
pre-registration lives in `docs/flow-bench.md` under `## Re-measurement pre-registration`; the
recorded baseline is never changed by this document.

## re-measurement record

| cell | outcome | wall_min | exec_min | glue_min | exec_tokens | glue_tokens | tests | blind | thresholds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flow-feature | pending | pending | pending | pending | pending | pending | pending | pending | pending |
| flow-light | pending | pending | pending | pending | pending | pending | pending | pending | pending |
| flow-bugfix | pending | pending | pending | pending | pending | pending | pending | pending | pending |
| overall | pending | pending | pending | pending | pending | pending | pending | pending | pending |

Before the live run every outcome and thresholds cell is `pending`. The post-merge measurement
task replaces every `pending` with `met` or `not met` and records the measured numbers or, for a
missing number, the exact gap - never a guess. It never changes the recorded baseline.

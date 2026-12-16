# Authoring closure bench: the next fresh specification measurement

This document pre-registers the measurement of the next fresh specification reviewed after the
authoring-closure rules landed. The protocol is recorded before any measurement runs; the
conductor fills the placeholder row after the next fresh specification completes its review.

## measurement fields

The measured fields are recorded per review round of the next fresh specification:

| field | meaning |
| --- | --- |
| review rounds | the number of review rounds in `review.md`, including the round that reaches `APPROVED` |
| blockers | the blocker count each round reports |
| wall-clock minutes | elapsed minutes from the first authoring turn to the `APPROVED` round |
| token cost | the token cost of the authoring session, in rubles or provider cost units |
| finding class | for any review blocker, its closure finding class or `unclassified` when no mechanical code fits |

The closure finding classes are `FACT_CITATION_UNRESOLVED`, `CLOSED_SET_BINDING_MISMATCH`,
`CLOSED_SET_UNCHECKED`, `STALE_CRITERION_REFERENCE`, `CONTRACT_SYMBOL_UNOWNED` and
`NOOP_SIDE_EFFECT_CONFLICT`.

## Acceptance threshold

The hard acceptance threshold is: the first review round is `APPROVED` with zero review blockers.
Any review blocker is recorded with its finding class in the measurement below; a review blocker is authoring defect of the closure audit, recorded with its finding class, and it never weakens the review gate or adds tolerance for blockers.

## Recorded baselines

| specification | review rounds and verdicts | blockers per round | source |
| --- | --- | --- | --- |
| `flow-harness` | Round 1 `CHANGES REQUESTED`, Round 2 `CHANGES REQUESTED`, Round 3 `APPROVED` | 6, 5, 0 | `specs/flow-harness/review.md:8,40,78` |
| `blocked-frontier` | Round 1 `CHANGES REQUESTED`, Round 2 `CHANGES REQUESTED`, Round 3 `CHANGES REQUESTED`, Round 4 `APPROVED`, Round 5 `CHANGES REQUESTED`, Round 6 `APPROVED` | 6, 2, 3, 0, 1, 0 | `specs/blocked-frontier/review.md:10,224,404,627,831,1098` |
| `task-width` | 13 rounds: Rounds 1-11 `CHANGES REQUESTED`, Round 12 `APPROVED` (first approval), Round 13 `APPROVED` closing round | 4, 3, 4, 2, 2, 1, 1, 2, 2, 3, 1, 0, 0 | `specs/task-width/review.md:14,30,65,216,424,656,873,1074,1316,1581,1859,2118,2394` |

## Measurement record

| specification | review rounds | blockers | wall-clock minutes | token cost | finding class | status |
| --- | --- | --- | --- | --- | --- | --- |
| next fresh specification | to be filled | to be filled | to be filled | to be filled | to be filled | placeholder: filled by the conductor after the measurement runs |

## Measured result (2026-12-16)

The pre-registered placeholder row above is kept verbatim so the pre-registration proof stays intact; the measured record of the next fresh specification is the table below.

- specification: `bench-history`, a fresh small heavy specification (read-only `speclevel history <spec>` CLI verb) authored in worktree `ac-bench` cut from `feature/authoring-closure` at `412c4f3`, under the updated closure rules (`assets/skills/internal/speclevel-author/SKILL.md`, `speclevel-grill/SKILL.md`, `speclevel-format/SKILL.md` and `contracts/closure.md`), with one fresh author session per revision and the independent `spec-gate` review session per round. The authored text is kept at `specs/bench-history/` (git-ignored planning text, carried in the conductor worktree).
- model: `opencode-go/deepseek-v4.1-flash` for both author and reviewer sessions.

| field | measured value |
| --- | --- |
| review rounds | 2: Round 1 `CHANGES REQUESTED`, Round 2 `APPROVED` |
| blockers | Round 1: 6 blockers, 5 non-blockers; Round 2: 0 blockers, 8 non-blockers |
| wall-clock minutes | 38.4 minutes from the first authoring turn (`2026-12-15T22:15:27Z`) to the Round 2 `APPROVED` verdict (`2026-12-15T22:53:51Z`); authoring sessions 26.6 minutes (14.6 + 12.0), review sessions 9.5 minutes (4.5 + 5.1) |
| token cost | 4 sessions, 856,783 input tokens, 40,262 output tokens, 18,436,480 cache-read tokens; reported cost 0.00 RUB (`cost_rub` 0, `cost_reported` 0, `costUnknown` 4 - the `opencode-go` subscription has no per-token price in the proxy ledger) |
| finding class | Round 1: 6 blockers, all `unclassified` by the six mechanical closure codes - 1 incorrect Fact Register line claim, 1 imprecise JSON element key set (`owner` omitted from the criterion), 1 unspecified `<spec>` resolution rule, 1 contract versus CLI `--version` drift, 1 unstated verb-table row position and fields, 1 two-way task/requirement coverage mismatch; Round 2: 0 |
| acceptance threshold | the hard threshold is NOT met: Round 1 returned 6 blockers, while the pre-registered threshold is `APPROVED` in the first review round with zero blockers. Round 2 approved with 0 blockers after one author revision, but the threshold stays NOT met until the follow-up fix from the closure audit analysis is applied and measured on a fresh specification |

Comparison with the recorded baselines: `flow-harness` needed 3 rounds with 6, 5, 0 blockers (11 blockers in total); `bench-history` needed 2 rounds with 6, 0 blockers (6 blockers in total). Every Round 1 blocker was a review blocker that is authoring defect of the closure audit and was closed by one author revision before Round 2 approved with 0 blockers; the measurement threshold is nevertheless NOT met, and the follow-up fix comes from the closure audit analysis.

## Second fresh specification record

The second fresh specification is pre-registered against the same fields and the same hard
acceptance threshold as the `bench-history` baseline above. Before measurement this record carries
`outcome: pending`; the conductor replaces `pending` with `met` or `not met` and fills the measured
values after the post-merge measurement.

| field | value |
| --- | --- |
| review rounds | pending |
| blockers | pending |
| wall-clock minutes | pending |
| token cost | pending |
| finding class | pending |
| acceptance threshold | the first review round is `APPROVED` with zero blockers |
| outcome | pending |

outcome: pending

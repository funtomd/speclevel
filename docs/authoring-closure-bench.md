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

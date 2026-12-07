# Gate round 2 — schema-profiles-explore

- runtime: `opencode-go/deepseek-v4.1-flash` via the `spec-gate` subagent, read-only
- scope: the delta of commit `78e07a0` plus the frozen contracts it cites
- finished: 2026-12-07, 9m 11s
- verdict: **CHANGES REQUESTED** — ten blockers closed, no blocker still open, three new findings

The verdict text is kept verbatim at
`C:\Users\alex4\.config\opencode\state\speclevel\regate-schema-profiles-explore.md`.

## Blockers from round 1

All ten are confirmed closed; the re-gate lists each one with the line that now carries the fix. No
blocker remains open.

## New findings and their disposition

| New | Cite | Finding | Disposition |
| --- | --- | --- | --- |
| N1 | `grill.md:78` | the owner's answer to Q8 says `--help` lists the visible verbs only, while the text prints the full table — two mutually exclusive instructions to a worker | closed: the answer stays as the owner gave it, and the deviation is recorded in `grill.md` as `asked: assumed - deviation from question 8 on the help text`, because visible-only help cannot be implemented without a file read before the frozen entry-point gate |
| N2 | `architecture.md:34` | the Components line still described `cli.js` as "`--help` filtered by profile" | closed: the line now reads "help prints the full table", matching `architecture.md:166` and the contract |
| N3 | `intent.md:149` | an absent `version` fell under both `PROFILE_INVALID` and `PROFILE_VERSION` | closed: `PROFILE_VERSION` now covers a present version other than `1`, and an absent one stays `PROFILE_INVALID` |

## Debt

The round cap is two, so these findings are closed in the text without a third round. None is left
open, so the debt handed to the wave is zero: nothing in this specification is a known defect that the
plan defers.

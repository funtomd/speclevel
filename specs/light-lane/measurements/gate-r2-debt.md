# Gate debt — round 2

Round 2 verdict: CHANGES REQUESTED. Eleven of the twelve round-1 blockers closed; two residual findings, both
closed in this commit and recorded here because the round cap of two forbids a third gate round.

| # | Finding | file:line | Disposition |
| --- | --- | --- | --- |
| 1 | R7.4 said "the two checkers only the light lane runs", while the table lists one (`brief`; `prose` and `blockedby` run in both lanes), and task 8's detail still described the set in the phrase the table rejects | `intent.md:205`, `tasks.md:103`, `contracts/lanes.md:95-108` | Closed: R7.4 names the one light-only checker and the seven heavy-only ones, and task 8 points at the table instead of paraphrasing it |
| 2 | A `(check: test/link.test.js)` reference inside `## Acceptance` is a path-shaped token, so the contract's own example and any filled brief would carry `PROSE_PATH` at critical | `contracts/brief.md:110-126` against `:64`, `intent.md:167`, `:192` | Closed: the check reference is a carrier of its own in the prose rule, and R6.2 names it |

Carried as accepted risk after these fixes: none. The two items above are the whole ledger of the round.
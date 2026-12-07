# Gate debt — round 2

Round 2 verdict: CHANGES REQUESTED. Fifteen of the sixteen round-1 blockers closed; four residual findings, all
closed in this commit and recorded here because the round cap of two forbids a third gate round.

| # | Finding | file:line | Disposition |
| --- | --- | --- | --- |
| 1 | The unit-level test policy was declared only by `Mode:`, and the Notes argued against the top-level `_Tests:` line the gate asks for | `tasks.md:3`, `notes` | Closed: `_Tests: mvp` sits beside `Mode: stabilize`, and the Notes explain that it declares the policy for a reader rather than being a field the checker parses |
| 2 | The `resolve "where are we"` example printed `status, heavy lane`, contradicting the lane rule and the null-lane line form introduced by the same fix | `contracts/cli.md:150-151` against `:141`, `:144` | Closed: the line has three forms, the slug is resolved only for a verb that requires one, and the example now shows a lane, a null lane and a bare verb |
| 3 | One section said the block goes into both instruction files and the next said a project with one file receives it in that file | `contracts/skills.md:44` against `:46-48` | Closed: one rule — both files, a missing one created, the convention decides only where skills go |
| 4 | Task 5 proves "exactly one user-invocable skill", which needs the entry's file written by task 4, with no Input and no ordering edge, while the Notes claimed the two tests touch no common file | `tasks.md:71-74`, `:150-153` | Closed: the entry file is an Input of task 5 and the graph declares `"5": ["4"]` |

Carried as accepted risk after these fixes: none.
# Review: speclevel MVP

## Round 1 — 2026-12-06 ~20:32 — `spec-check` on `opencode-go/deepseek-v4.1-flash`

**Verdict: CHANGES REQUESTED** · 14 blockers · 19 non-blockers · 5.9 min

Main classes of finding: a stated count contradicted the contract ("thirteen `GRAPH_*` codes" vs
seventeen defined); no task listed a `contracts/*.md` file in its `Files:`, so every bundle the plan
would build carried zero contracts; `verification` was an object in one model and an array in the
JSON; `grill.md` answers were already stale against the structure; three codes in the catalogue had
no requirement producing them.

Disposition: all 14 fixed, plus the owner's amendments — observability, per-artifact review fan-out,
machine verdict and CI gate, `baseline` entry, `plan`/evidence/manual tasks, principles layer.

## Round 2 — 2026-12-06 ~21:08 — same agent and model

**Verdict: CHANGES REQUESTED** · 12 blockers · 14 non-blockers · 6.4 min

1. `tasks.md:197` — task 20 (wave 4) installs two skills whose payloads are created by tasks 26–27
   in wave 6; the worker cannot pass its own test.
2. `architecture.md:90` — `src/checker/*` may not touch the filesystem, but five modules placed
   there scan the tree and call git.
3. `contracts/cli.md:267` — the exit-code summary names two exit-1 codes while the tables define
   seven.
4. `contracts/cli.md:29` — `--json` is "exactly one object" and NDJSON in the same contract.
5. `intent.md:375` — `claim` commits "exactly one line" while the contract also writes an evidence
   file.
6. `intent.md:434` — the review's first line needs a task count the `Report` shape does not carry.
7. `intent.md:483` — `plan --json` has two different shapes.
8. `principles.md:3` — the rule count is 7, 8 and 9 in three places.
9. `principles.md:29` — `spec-root` fails the repository's own worked example under `examples/`.
10. `principles.md:10` — `no-provenance` has no closed name list, so it can never fail.
11. `tasks.md:40` — the draft/archived skip is owned by two tasks, and the earlier one depends on
    a parser from the same wave.
12. `intent.md:501` — R30.5 has no observable subject and its named check tests something else.

Disposition: this is round 2 of the cap. These twelve are recorded as debt, fixed in an authoring
pass before wave 0, and **not** re-gated a third time. Wave 0 starts on the fixed text.

## Timing note
Round 2 took 6.4 min, slightly more than round 1 (5.9), because the specification grew by four
requirements and by ten tasks between the two rounds. The per-artifact review fan-out that
Requirement 26 demands does not exist in this harness yet — it is part of the product being
specified, so this number is the baseline the product must beat, not a measurement of the product.

## Owner decision on the forbidden-name list

The closed list in `contracts/principles.md` names the forbidden toolkits literally. The owner
chose to keep it literal: a guard list is not an attribution, and a hashed list would be
unreadable and unmaintainable.


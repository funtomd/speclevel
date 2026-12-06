# Review: speclevel-mvp

## Round 1 — 2026-12-06

- agent: spec-check
- model: opencode-go/deepseek-v4.1-flash
- date: 2026-12-06
- verdict: CHANGES REQUESTED

### Blockers

1. `intent.md:92` — requirement 1.4 and the CLI error table define Node-below-20 behaviour three incompatible ways — state one rule: `--version` and `--help` never pass the version gate.
2. `intent.md:287` — "every import is a `node:` module" is impossible for a multi-file package — say "every bare import".
3. `architecture.md:89` — the shared task-line parser is created in wave 5 but needed in wave 2 — move it to the earliest consumer.
4. `lifecycle.md:30` — a same-state transition has three behaviours — collapse them into one rule with one exception.
5. `intent.md:117` — requirement 3.2 is referenced by no task — assign it.
6. `findings.md:68` — three catalogue codes are emitted by no module — implement them or delete them.
7. `intent.md:263` — five acceptance criteria name tests that no task writes — give each an owning task.
8. `intent.md:275` — the README demands a semantic measurement that no task produces — define the measurement.
9. `findings.md:37` — `Report.checked[]` cannot hold a finding that belongs to no spec — add the bucket.
10. `tasks.md:102` — "thirteen `GRAPH_*` codes" while the catalogue defines seventeen — fix the count.
11. `intent.md:380` — requirement 23 names one test file while the task creates another — pick one.
12. `intent.md:55` — the execution skill is never installed by `init` — add the install criterion.
13. `intent.md:132` — the vague-term list is left to be invented — enumerate it in a contract.
14. `architecture.md` — no data-impact statement for the config version or the frontmatter — state it explicitly.

### Non-blockers

- The architecture error table omits six `E_TASK_*` codes, `E_NO_OWNER`, `E_DIRTY` and `E_RUN_ACTIVE`.
- `TASK_NO_TASKS` reads as if a finished spec has no tasks — say "no task line at all".
- `[X]` is accepted by the grammar but unreachable in the claim rules — drop it from the grammar.
- `Mode:` and the `_Tests:` vocabulary are used but never defined.
- `Report.ok` has no stated meaning.
- A fresh `new` skeleton is critical-red while CI checks `specs/` — drafts must not break the build.

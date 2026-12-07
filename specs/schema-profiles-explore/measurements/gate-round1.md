# Gate round 1 — schema-profiles-explore

- runtime: `opencode-go/deepseek-v4.1-flash` via the `spec-check` gate, read-only
- scope: the whole specification directory, read from disk
- finished: 2026-12-07
- verdict: **CHANGES REQUESTED** — ten blockers, eight non-blockers

The verdict text is kept verbatim at
`C:\Users\alex4\.config\opencode\state\speclevel\gate-verdict-schema-profiles-explore.md`; the
blockers and how each was closed are listed in the body of commit `78e07a0`.

| Blocker | Rule | Cite | Closed by |
| --- | --- | --- | --- |
| B1 | QB-01 | `intent.md:11`, `## Scope` | Scope states one deliverable with three dispatchable units; the boundary is recorded in `grill.md` as `asked: assumed` |
| B2 | QB-04 | `tasks.md:236` | the reserved class removed; `src/verbs.js` is the dispatcher's table, `verb-surface` lands first |
| B3 | QB-02 | `intent.md:181` | R13.1 conditioned on every bundled verb being implemented, which the declared order guarantees |
| B4 | QB-04 | `architecture.md:164`, `contracts/data-files.md:94` | the help text prints the dispatcher's table and reads no file |
| B5 | QB-04, QB-05 | `contracts/data-files.md:154,186,174` | `check` reports a finding and never `E_DATA_FILE`; `schema` and the dispatcher raise it |
| B6 | QB-04 | `intent.md:125` | `--only` keeps the frozen values and adds lane ids; the incremental mode validates no data file |
| B7 | QB-04 | `contracts/data-files.md:106` | the `schema --json` object is quoted key by key |
| B8 | QB-04, QB-02 | `intent.md:159` | the two asserted literals are quoted in the exploration contract |
| B9 | QB-02 | `intent.md:77` | a `#` after a value is data; grammar, criterion and task agree |
| B10 | QB-12 | `grill.md:11` | every answer carries `asked: owner, round 2026-12-07 - question N`; assumptions use `asked: assumed - <reason>` |

Debt after round 1: none — every blocker was closed in the text.

# 9. The stage walk: the agent reviews, the human approves, the next stage opens

Sources: `src/stages.js`, `src/commands/stage.js`, `src/checker/stages.js`,
`assets/skills/internal/speclevel-author/SKILL.md`,
`assets/skills/internal/speclevel-review/SKILL.md`.

## 9.1 One stage at a time

A specification is reviewed one part at a time instead of in one whole-text pass. Each lane has its
own ordered stage set:

| Lane | Stages |
| --- | --- |
| heavy | `intent`, `requirements`, `clarify`, `design`, `contracts`, `tasks` |
| light | `intent`, `requirements`, `clarify`, `tasks` |

Every stage owns a part of the specification that already exists as an artifact or a named block of
one. The stage state lives in the primary artifact's frontmatter, one line per stage:

```yaml
stage-intent: human
stage-requirements: agent
```

The value is the furthest approval reached: `agent` when `check --stage <name>` reports no critical
and the stage is recorded with `--agent`, `human` when the human read the stage and approved it with
`--note "<why>"`. The stages are an authoring and gate order; the agent's semantic review is one walk
over the complete specification before `start`, and a `stage:<name>` round is optional. An absent
line means the stage is not started.

## 9.2 The two approvals

```mermaid
flowchart TD
  N["Next stage not started"] --> AUTH["Author the stage material"]
  AUTH --> CHK["speclevel check --stage <stage> <spec>"]
  CHK -->|"no critical"| AG["speclevel stage <spec> <stage> --agent"]
  AG --> ASK{"Does this stage require the human?"}
  ASK -->|"no: every stage except requirements"| NEXT["The next stage opens"]
  ASK -->|"yes: requirements, or every stage under walk"| HU["speclevel stage <spec> <stage> --human --note \"<why>\""]
  HU --> NEXT
  NEXT --> N
  ASK -->|"human sends it back"| RE["speclevel stage <spec> <stage> --reopen --note \"<why>\""]
  RE --> AUTH
```

Only `requirements` asks the human by default, because a wrong acceptance criterion propagates into
design, tasks, code and tests. A project that wants the human on every stage sets
`"stages": "walk"` in `.speclevel/config.json` or passes `--walk` to `new`. An approval of a stage
that did not require the human is accepted and recorded; the human is simply not asked.

A human approval of a stage that is already `human` is refused, `--human` without `--note` is
refused, and `--agent` refuses when the stage is already at `human` or when an earlier stage has not
reached its level. A reopen returns the stage and every later stage to not started, records the
reason as a round of kind `reopen:<name>`, and names what has to be re-authored.

## 9.3 The gate at start

`speclevel stage <spec>` prints the stage table, the requirement level in force, the command that
approves or reopens a waiting stage, and the next command. `check` reports `STAGES_INCOMPLETE`
(critical) when the specification is `approved` and a stage is below its required level, and `start`
refuses with `E_STAGES_INCOMPLETE` naming the same first stage and the command that fixes it. With
every stage at its level, `start` proceeds exactly as before. `check --stage <name>` narrows the
check to the stage's own material through the existing `--only=` machinery.

The number of fix rounds falls because the human reads one step's review while it is cheap to change
and approves before anything builds on it; the loop is described in the author and review skills.

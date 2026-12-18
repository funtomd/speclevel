# 9. The stage walk: each stage checked and recorded in order, a human gate at requirements

Sources: `src/stages.js`, `src/commands/stage.js`, `src/checker/stages.js`,
`assets/skills/internal/speclevel-author/SKILL.md`,
`assets/skills/internal/speclevel-review/SKILL.md`.

## 9.1 One stage at a time

A specification is gated one stage at a time: each stage is checked mechanically and recorded in
order, and the semantic review remains one pass over the complete specification before `start`.
Each lane has its own ordered stage set:

| Lane | Stages |
| --- | --- |
| heavy | `intent`, `requirements`, `clarify`, `design`, `contracts`, `tasks` |
| light | `requirements` |

A light specification has no `intent`, `clarify`, `design`, `contracts` or `tasks` stage row: its
whole walk is the single `requirements` stage, recorded by the human in one call.

Every stage owns a part of the specification that already exists as an artifact or a named block of
one. The stage state lives in the primary artifact's frontmatter, one line per stage:

```yaml
stage-intent: human
stage-requirements: agent
```

The value is the furthest approval reached: on the heavy lane `agent` when `check --stage <name>
<spec>` reports no critical and records the stage itself, `human` when the human read the stage and
approved it with `--note "<why>"`; on the light lane the human records the single `requirements`
stage directly from not started. The stages are an authoring and gate order; the agent's semantic
review is one walk over the complete specification before `start`, and a `stage:<name>` round is
optional. An absent line means the stage is not started.

## 9.2 The two approvals

```mermaid
flowchart TD
  N["Next stage not started"] --> L{"Lane"}
  L -->|"light: the single requirements stage"| HU["speclevel stage SPEC requirements --human --note WHY"]
  HU --> READY["All stages recorded: the specification is ready to start"]
  L -->|"heavy: six stages"| AUTH["Author the stage material"]
  AUTH --> CHK["speclevel check --stage STAGE SPEC"]
  CHK -->|"no critical"| AG["stage STAGE: agent recorded in the same call"]
  AG --> ASK{"Does this stage require the human?"}
  ASK -->|"no: every stage except requirements"| NEXT["The next stage opens"]
  ASK -->|"yes: requirements, or every stage under walk"| HUH["speclevel stage SPEC STAGE --human --note WHY"]
  HUH --> NEXT
  NEXT --> N
  ASK -->|"human sends it back"| RE["speclevel stage SPEC STAGE --reopen --note WHY"]
  HUH -->|"human sends it back"| RE
  RE --> AUTH
```

The autonomous authoring path records the agent bookkeeping in one call: `speclevel finalize <slug>
--agreed-by <id> --reviewer <name> --notes "<why>"` writes every stage field as `agent`, appends
the mechanical `APPROVED` text round (`- mechanical: true`), and records the approval fields
(including the content-bound `spec_digest`), all over a green tree. It writes no human round and
leaves a human-required stage pending: the human still runs `speclevel stage <spec> <stage>
--human --note "<why>"` before `start` succeeds (which refuses `E_STAGES_INCOMPLETE`), and both
`start` and `exec start` require an independent non-mechanical `APPROVED` round whenever
`spec_digest` is present. Proof files and `cmd:` scripts must exist at approval (`finalize`,
`close`, `gate`, `record`). The stage walk below is the manual path and stays available for an
independent gate and a human walk.

Only `requirements` asks the human by default, because a wrong acceptance criterion propagates into
design, tasks, code and tests. A project that wants the human on every stage sets
`"stages": "walk"` in `.speclevel/config.json` or passes `--walk` to `new`, which writes
`stages: walk` into the specification's primary artifact and overrides the project config. An
approval of a stage that did not require the human is accepted and recorded; the human is simply
not asked.

A human approval of a stage that is already `human` is refused, `--human` without a note (`--note`,
or its alias `--reason`) is refused, and the explicit `stage <spec> <name> --agent` remains legal
while `check --stage` records the stage itself; it refuses with `E_STAGE_ORDER` until earlier stages
have reached their level. On the light lane the single `requirements` stage is recorded by the human
directly with `speclevel stage <spec> requirements --human --note "<why>"`, with no `--agent` call
first; the heavy lane still records the agent review before the human signs. A reopen returns the
stage and every later stage to not started, records the reason as a round of kind `reopen:<name>`,
and names what has to be re-authored. On an `approved` or `in-progress` specification, `--reopen`
also clears the approval: status returns to `grilled` and `verdict`, `reviewed`, `reviewer`,
`blockers`, `scope`, `agreed_by`, `agreed_at` and `spec_digest` are removed, so the edited text can
be re-approved; editing an approved specification always goes through `--reopen` first.

## 9.3 The gate at start

`speclevel stage <spec>` prints the stage table, the requirement level in force, the command that
approves or reopens a waiting stage, and the next command. `check` reports `STAGES_INCOMPLETE`
(critical) when the specification is `approved` and a stage is below its required level, and `start`
refuses with `E_STAGES_INCOMPLETE` naming the same first stage and the command that fixes it. With
every stage at its level, `start` also refuses `E_APPROVAL_STALE` when `spec_digest` no longer
matches the specification content and `E_INDEPENDENT_REVIEW` when the latest ordinary `APPROVED`
text round is mechanical or absent for a digest-bound approval; otherwise it proceeds. `check --stage <name>` narrows the
check to the stage's own material through the existing `--only=` machinery (`brief` for the light
lane's `requirements` stage).

The number of fix rounds falls because the human reads the requirements review while it is cheap to
change and approves before anything builds on it; the loop is described in the author and review
skills.

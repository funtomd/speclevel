# Business flow of speclevel

These diagrams describe the business the library implements, from the person's first sentence to a
shipped and archived specification, including the moves that are easy to forget: the status ladder,
the grill round, the lane decision, the task markers, closing, shipping, archiving, the three change
routes, the read-only surface and the merge gate.

The diagrams describe the shipped behaviour. Where a document and the code disagree, the code wins.
Each file names the sources it was drawn from.

## The whole loop at a glance

```mermaid
flowchart TD
  U["Person: a wish, a ticket or a defect"] --> R{"Typed verb or free text?"}
  R -->|"typed command or slash verb command"| V["Run that verb; asks nothing"]
  R -->|"free text in any language"| DT["Agent applies the general decision table: defect, bugfix or repair -> fix; bounded change inside an existing contract -> task; new behaviour, contract or wide change -> spec; state, review, continue, close or check -> their verb"]
  DT --> SLUG["Derive a slug from the subject; conflicting signals decided by create vs repair; genuinely ambiguous asks one bounded question"]
  SLUG --> CONF["Print: verb slug - ok? (or name another verb); create nothing yet"]
  CONF --> ANS{"Person's one answer"}
  ANS -->|"ok or corrected slug"| V
  ANS -->|"another verb"| DT
  RS["speclevel resolve - deterministic helper reading the phrase table and keywords; writes nothing"] -.->|"optional explanation"| CONF
  V --> LANE["Lane: light or heavy"]
  LANE --> GRILL["Grill round: at most four questions (a light round may record Questions: none)"]
  GRILL --> AUTH["Author every block from one block file"]
  AUTH --> CHK["One whole-specification check: check specs/slug --all"]
  CHK --> CRI{"Critical findings?"}
  CRI -->|"yes"| FIX["One fix turn in the block that owns the finding"]
  FIX --> CHK
  CRI -->|"no: ordinary warnings and info are advisory"| FIN["finalize: records the mechanical APPROVED text round, agent stage fields and approval in one call over a green tree; human stage and independent review follow"]
  CRI -->|"only the three quality-critical warnings"| QFIX["ONE targeted fix pass on the owning cells; one more check; then finalize even if warnings remain"]
  QFIX --> FIN
  AUTH --> REV["Independent gate: review spec opens a draft to grilled; one read-only pass over the whole specification"]
  REV --> VER{"Verdict"}
  VER -->|"CHANGES REQUESTED"| AUTH
  VER -->|"APPROVED"| AGREE["Person: I agree with the specification"]
  AGREE --> REC["review spec --scope --agreed-by ID (or record): copies the round; grilled to approved"]
  FIN --> STG["Stage walk: heavy walks six stages (check --stage records agent, requirements --human --note); light has one requirements stage signed directly; start refuses E_STAGES_INCOMPLETE"]
  REC --> STG
  STG --> BEGIN["Person: begin"]
  BEGIN --> START["start spec --branch: status in-progress"]
  STG --> GO["go spec (alias implement): prints the line that loads speclevel-execute (needs approved + ready task)"]
  START --> LOOP["Task loop: plan, claim --next (prints the bundle), work, verify, done"]
  GO --> LOOP
  LOOP --> LOOP
  LOOP -->|"no ready task"| CR["review spec --close opens the optional closing round"]
  CR --> CLOSE["close: five checks incl. proof parity; writes its closing round if absent; status done"]
  CLOSE --> SHIP["ship --commit: status shipped"]
  SHIP --> ARCH["archive: status archived"]
  LOOP -->|"change found"| CHANGE["deviation, amendment or scope change"]
  CHANGE --> LOOP
  CHANGE -->|"scope change"| SUP["Old spec superseded, new spec created"]
  READ["list, show, status (no state), plan, next, lane, context, resolve, schema, exec status, exec context"] -.->|"read only, any time"| U
```

## The documents

| File | The question it answers |
| --- | --- |
| [01-user-and-routing.md](01-user-and-routing.md) | How a person's request becomes one verb through the agent decision table and one confirmation line, what the deterministic `resolve` helper answers, and which acts stay the person's. |
| [02-lanes.md](02-lanes.md) | Light or heavy: how the lane is chosen, measured, reviewed and refused. |
| [03-authoring.md](03-authoring.md) | How a specification is written block by block, grilled, checked, finalized or reviewed, and approved: advisory warnings, the one targeted quality pass, the UI/DOM contract, helper reuse and proof parity. |
| [04-lifecycle.md](04-lifecycle.md) | Every status, the verb that writes it, and what each move requires. |
| [05-execution.md](05-execution.md) | How a task is planned, claimed, executed, verified and closed, with its evidence, and the helper-based tests in the implementation task. |
| [06-delivery-and-changes.md](06-delivery-and-changes.md) | Closing, shipping, archiving, and the three routes a change may take. |
| [07-reading-and-gates.md](07-reading-and-gates.md) | How to ask where the work stands, what `check` runs, and what gates a merge. |
| [08-gates-and-enforcement.md](08-gates-and-enforcement.md) | Every pre-work lock, its code, what stays procedural, the execution-mode guards and the pattern two widely used spec-driven kits follow. |
| [09-stage-walk.md](09-stage-walk.md) | How a specification is gated one stage at a time: each stage checked mechanically and recorded in order, a human gate at `requirements` (or every stage under walk), and the start gate. |
| [10-orchestration.md](10-orchestration.md) | How `run` drives ready tasks through configured runner adapters and how the three execution modes (manual path, `exec`, `flow`) fit beside it: fresh specialised implementer with the full guide, guards, criteria mapping, close boundary. |
| [11-flow.md](11-flow.md) | How `flow <slug>` runs or resumes the scripted cycle: its flags, configuration keys including `roles.author`, `resumeCommand` and the `flow` block, the human gate pause and auto reason, the live step line, the event log and its closed event set, the receipt checks, sessions, the quality-warning pass, fresh implementer with the full guide and the boundary at `close`. |

## Conventions

- A solid arrow is a command or an act of the person; a dotted arrow is a read that writes nothing.
- A refusal is drawn as a terminal node carrying its error code, because the code is part of the
  contract and the line a caller sees.
- Counts (`0/7 done`), field names (`status`, `blockers`) and codes (`E_TRANSITION`) are quoted
  exactly as the tool prints or stores them.

## Where execution begins

`start <spec> --branch <branch>` opens the work, moves the state to `in-progress` and prints the
batch. `go <spec>` (alias `implement`) is the dispatch door and requires the status `approved` and a
ready task; it prints the one line that loads the executing skill and moves nothing. After `start`
the status is `in-progress`, so the batch is claimed directly — `go` is the door for the approved
state, not a step after `start`. The three execution modes are drawn in
[10-orchestration.md](10-orchestration.md).

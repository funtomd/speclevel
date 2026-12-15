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
  R -->|"typed"| V["Run that verb"]
  R -->|"free text"| RS["speclevel resolve"]
  RS --> Q{"One row matches?"}
  Q -->|"no"| ASK["Print the verb list and one question"]
  ASK --> U
  Q -->|"yes"| CONF["Print the resolved line, ask ok?"]
  CONF -->|"ok"| V
  V --> LANE["Lane: light or heavy"]
  LANE --> GRILL["Grill round: at most four questions (a light round may record Questions: none)"]
  GRILL --> AUTH["Author the artifacts block by block"]
  AUTH --> CHK["speclevel check"]
  CHK --> CRI{"Critical findings?"}
  CRI -->|"yes"| AUTH
  CRI -->|"no"| REV["review spec: moves draft to grilled (heavy grill lock); the reviewing agent writes the round"]
  REV --> VER{"Verdict"}
  VER -->|"CHANGES REQUESTED"| AUTH
  VER -->|"APPROVED"| AGREE["Person: I agree with the specification"]
  AGREE --> REC["review spec --scope --agreed-by ID (or record spec --scope): copies the round; grilled to approved"]
  REC --> STG["Stage walk: heavy walks six stages (check --stage records agent, requirements --human --note); light has one requirements stage signed directly with stage --human; start refuses E_STAGES_INCOMPLETE"]
  STG --> START["start spec --branch: status in-progress"]
  STG --> GO["go spec (alias implement): prints the line that loads speclevel-execute (needs approved + ready task)"]
  START --> LOOP["Task loop: plan, claim (prints the bundle), work, verify, done"]
  GO --> LOOP
  LOOP --> LOOP
  LOOP -->|"no ready task"| CLOSE["close: status done"]
  CLOSE --> SHIP["ship --commit: status shipped"]
  SHIP --> ARCH["archive: status archived"]
  LOOP -->|"change found"| CHANGE["deviation, amendment or scope change"]
  CHANGE --> LOOP
  CHANGE -->|"scope change"| SUP["Old spec superseded, new spec created"]
  READ["list, show, status (no state), plan, next, lane, context, resolve, schema, stage with no arguments"] -.->|"read only, any time"| U
```

## The documents

| File | The question it answers |
| --- | --- |
| [01-user-and-routing.md](01-user-and-routing.md) | How a person's request becomes one verb, and which acts stay the person's. |
| [02-lanes.md](02-lanes.md) | Light or heavy: how the lane is chosen, measured, reviewed and refused. |
| [03-authoring.md](03-authoring.md) | How a specification is written block by block, grilled, checked and approved. |
| [04-lifecycle.md](04-lifecycle.md) | Every status, the verb that writes it, and what each move requires. |
| [05-execution.md](05-execution.md) | How a task is planned, claimed, executed, verified and closed, with its evidence. |
| [06-delivery-and-changes.md](06-delivery-and-changes.md) | Closing, shipping, archiving, and the three routes a change may take. |
| [07-reading-and-gates.md](07-reading-and-gates.md) | How to ask where the work stands, what `check` runs, and what gates a merge. |
| [08-gates-and-enforcement.md](08-gates-and-enforcement.md) | Every pre-work lock, its code, what stays procedural, and the pattern two widely used spec-driven kits follow. |
| [09-stage-walk.md](09-stage-walk.md) | How a specification is gated one stage at a time: each stage checked mechanically and recorded in order, a human gate at `requirements` (or every stage under walk), and the start gate. |
| [10-orchestration.md](10-orchestration.md) | How `run` drives ready tasks through configured runner adapters: the config schema, the runner contract and env/result, preflight, events and safety rules. |
| [11-flow.md](11-flow.md) | How `flow <slug>` runs or resumes the scripted cycle: its flags, configuration keys including `roles.author`, `resumeCommand` and the `flow` block, the human gate pause and auto reason, the live step line, the event log and its closed event set, the receipt checks, sessions and the boundary at `close`. |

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
state, not a step after `start`.

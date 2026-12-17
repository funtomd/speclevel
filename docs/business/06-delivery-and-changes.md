# 6. Delivery and change: close, ship, archive, and the three change routes

Sources: `src/commands/close.js`, `src/commands/transition.js`, `src/lifecycle.js`,
`src/commands/raise.js`, `src/commands/amend.js`, `src/amend.js`, `src/commands/add.js`.

## 6.1 `close`: five checks, then `done`

`close` is the specification-level counterpart of `done`. It runs three mechanical checks and two
review checks, in this order, and refuses before writing a single byte. Five of them print a line of
their own; a closing round already present must carry an `APPROVED` verdict, and `close` writes the
round itself when none exists.

```mermaid
flowchart TD
  CL["close spec"] --> T{"Every task is [x]?"}
  T -->|"no"| R1["E_CLOSE_OPEN_TASKS: names the first open task and the claim or done line"]
  T -->|"yes"| EV{"Every done task has evidence/TASK.json?"}
  EV -->|"no"| R2["E_CLOSE_NO_EVIDENCE"]
  EV -->|"yes"| CK{"check reports 0 critical?"}
  CK -->|"no"| R3["E_CLOSE_CHECK: names the first critical file and line"]
  CK -->|"yes"| RV{"review.md holds a round of kind close?"}
  RV -->|"no"| WR["Write the closing round from the last APPROVED text round"]
  RV -->|"yes"| VD{"The closing round's verdict is APPROVED?"}
  VD -->|"no"| R5["E_CLOSE_VERDICT: /speclevel-review spec"]
  VD -->|"yes"| D["Write status done and print the five lines"]
  WR --> D
```

A manual task is closed by a person editing its marker: no verb may claim, complete or release a
`[M]` task, and `close` still requires `[x]` on every block. The closing review must name its
reviewer (`kind: close`) and carry an `APPROVED` verdict; a closing round without a reviewer, or
with `CHANGES REQUESTED` or `BLOCKED`, proves nothing and does not count. The check in the third
step is the same full check the authoring loop and the merge gate use: proof parity holds through
close, so `PROOF_REF_UNRESOLVED`, `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING` and
`INTENT_CHECK_UNNAMED` are critical here regardless of `evidence: optional`, exactly as they
block `finalize` and fail `check --gate`.

The order matters: nobody is asked to commission a review of a specification that still has open
tasks. A specification with no closing round at all gets the round written by `close` itself - kind
`close`, the last done task's owner as its reviewer, and an APPROVED verdict from the last APPROVED
text round plus the mechanical facts - so one command closes. When no second reviewer exists,
`close <spec> --self-review --reason "<why>"` records the reason as the round's stamp, and
`check --strict` fails on that record. A project that wants the closing read can still write the
closing round through `review --close`.

## 6.2 `ship`: the commit, and nothing else

```mermaid
flowchart TD
  S["ship spec --commit SHA or --branch REF"] --> ST{"Status is done?"}
  ST -->|"no"| E1["E_TRANSITION: close is the missing step"]
  ST -->|"yes"| RS{"The sha resolves"}
  RS -->|"no"| E2["E_GIT or E_BAD_COMMIT"]
  RS -->|"yes"| AM{"An amendment is neither applied nor rejected?"}
  AM -->|"yes"| E3["E_AMEND_OPEN: settle the amendment first"]
  AM -->|"no"| W["Write status shipped and the sha"]
```

`ship` is the only verb that writes `shipped`, and it demands exactly one of `--commit` and
`--branch`; `--branch` is resolved to a sha through git. Shipping a specification that was only
started is refused, so the checked `done` state cannot be skipped.

## 6.3 `archive`: the last state

```mermaid
flowchart TD
  A["archive spec"] --> F{"Forward move?"}
  F -->|"no"| X1["E_TRANSITION"]
  F -->|"yes"| TK{"Every task is done or manual?"}
  TK -->|"no"| X2["E_ARCHIVE_BLOCKED: a task is neither"]
  TK -->|"yes"| CK{"check reports 0 critical?"}
  CK -->|"no"| X2
  CK -->|"yes"| BL{"blockers is absent or 0?"}
  BL -->|"no"| X2
  BL -->|"yes"| AM{"An amendment is settled?"}
  AM -->|"no"| X3["E_AMEND_OPEN"]
  AM -->|"yes"| W["Write status archived and the archive date"]
```

Unlike `close`, the archive exempts manual tasks; unlike `ship`, it does not demand a commit, because
an archived specification may have been abandoned rather than released. The archive is the state a
reference survives: code points at the specification by a stable id after the archive.

## 6.4 A change after approval takes one of three routes

```mermaid
flowchart TD
  CH["A change discovered after approval"] --> Q{"Does observable behaviour, a contract or a scope boundary move?"}
  Q -->|"no, a local implementation choice"| DV["raise spec --kind deviation"]
  Q -->|"yes, inside this specification"| AM["raise spec --kind amendment"]
  Q -->|"the change is a new unit"| SC["raise spec --kind scope-change --as NEW"]
  DV --> DF["deviations.md gains D-number with task, evidence, change, why"]
  AM --> AF["amendments/NNN-slug.md, status draft"]
  SC --> NF["specs/NEW/ from the templates"]
  NF --> SUP["The old specification becomes superseded and names its replacement"]
  DF --> G1["Gates nothing, but an open deviation naming a task blocks done"]
  AF --> REV["The delta is reviewed"]
  REV --> ST{"Status"}
  ST -->|"approved"| AP["amend apply spec NNN"]
  ST -->|"rejected"| REJ["No apply; the specification is unchanged"]
  ST -->|"still draft"| WAIT["amend apply refuses E_AMEND_NOT_APPROVED"]
  AP --> RO["Reopen every done task the amendment names"]
  AP --> NW["Append New tasks as one new final wave"]
  AP --> RV["Revision + 1, amendment applied, one commit"]
```

A deviation is a record, not a review: it changes no observable behaviour and gates nothing by
itself, but `done` refuses a task that an open deviation names (`E_DEVIATION_OPEN`), and so does an
open amendment (`E_AMEND_OPEN`). Settled means `applied` or `rejected`; anything else is unsettled
and stops `ship` and `archive`.

## 6.5 The amendment lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: raise --kind amendment
  draft --> approved: the frontmatter records approved
  draft --> rejected: the frontmatter records rejected
  approved --> applied: amend apply spec NNN
  note right of applied
    One commit: intent revision +1, the named
    tasks reopened, New tasks as a final wave,
    the amendment marked applied.
  end note
```

`amend apply` refuses an amendment that is not `approved` (`E_AMEND_NOT_APPROVED`) or one already
`applied` (`E_AMEND_APPLIED`), and it validates the new task blocks before any write: a block without
`Files:`, `Outputs:` or `Inputs:`, or an output another task already owns, is `E_AMEND_BAD_TASKS`.
Reopened tasks come back as `[ ]` with an `<!-- reopened-by: NNN -->` comment, so the work re-enters
the same execution loop with the same evidence rules.

## 6.6 Adding a block after the fact

`add spec KIND` is how a late requirement, contract or task joins without hand-editing the graph: it
appends the skeleton of that kind, assigns the next number, and, for a task, inserts the block at the
end of its wave and adds the number to the graph. The new block is red until an author fills it, which
is the intended state: an unfilled block is visible debt, not a silent one.

## 6.7 Measured notes

- No command writes an amendment's `approved` or `rejected` status: `raise` writes `draft`,
  `amend apply` requires `approved` and writes `applied`, and the two middle values are edited in the
  amendment's frontmatter by whichever review settles the delta. The diagram above draws the status
  as the artifact records it, not as a command that sets it.
- `raise` also accepts `--kind heavy` and `--kind light` for the lane field: `raise --kind heavy`
  scaffolds the full heavy artifact set from the shared lane table (`intent.md`, `architecture.md`,
  `tasks.md`, `grill.md` and `contracts/`), preserving files already present, while `raise --kind
  light` requires `brief.md` and is refused by the trigger table when the facts fire a heavy trigger.

# 4. The lifecycle: states, the verb that writes each one, and the guard

Sources: `src/lifecycle.js`, `src/checker/lifecycle.js`, `src/commands/transition.js`,
`src/commands/close.js`, `src/commands/raise.js`, `src/verbs/table.json`.

## 4.1 The ladder

Eight states, one direction, and one verb per move that needs a check. The ordinal order is the
guard's and `done` sits between `in-progress` and `shipped`.

```mermaid
stateDiagram-v2
  state "in-progress" as inProgress
  [*] --> draft: new writes the template
  draft --> grilled: review spec (or status spec grilled)
  grilled --> approved: review spec --scope --agreed-by, record or finalize, with the attestation
  approved --> inProgress: start spec --branch
  inProgress --> done: close spec
  done --> shipped: ship spec --commit
  shipped --> archived: archive spec
  approved --> archived: archive a unit that never ran
  inProgress --> archived: archive after the tasks are closed
  approved --> superseded: raise --kind scope-change --as NEW
  shipped --> superseded: raise --kind scope-change --as NEW
  note right of approved
    approved records agreed_by and agreed_at
    in the same transition.
  end note
  note right of done
    done is written only by close, after its five checks.
  end note
```

The guard compares ordinals, so a plain `status` may move a specification forward across several
states at once. It may never move one backwards (`E_TRANSITION`), and it may not write the three
states a verb owns (`R_STATE_OWNED`): `in-progress` belongs to `start`, `done` to `close`, `shipped`
to `ship`. `superseded` is refused by `status` too, because it needs `superseded_by`, which only the
scope-change lane of `raise` supplies.

## 4.2 Which verb writes which state

| State | The verb | What it checks first | What it writes |
| --- | --- | --- | --- |
| `draft` | `new` (the template) | the target is free, or `--force` | the skeleton with `status: draft` |
| `grilled` | `review spec`, or `status spec grilled` | a forward move, and on the heavy lane a grill log with no critical finding | `status`, `updated` |
| `approved` | `review spec --scope --agreed-by <id>` (or `record spec --scope --agreed-by <id>`), `finalize spec --agreed-by <id> --reviewer <name> --notes <text>` (one mechanical round: text round marked `- mechanical: true`, `agent` stage fields and approval over a green tree; the human still records the stage with `stage --human`), and `status spec approved` as the manual path | status `grilled`, a round in `review.md`, `verdict: APPROVED`, `blockers` zero, and an attestor (`--agreed-by`, or the git identity); `finalize` also runs the full `check --all` and blocks the closing-critical proof findings | `status`, `agreed_by`, `agreed_at`, `updated` |
| `in-progress` | `start spec --branch` | status exactly `approved` (or the no-op of a repeat), a branch, a non-empty plan | `status`, `branch`, `started`, `updated`, then the work batch |
| `done` | `close spec` | the five closing checks | `status`, `updated` |
| `shipped` | `ship spec --commit` or `--branch` | status `done`, the sha resolves, no unsettled amendment | `status`, `shipped`, `updated` |
| `archived` | `archive spec` | every task done or manual, `check` critical 0, `blockers` zero, no unsettled amendment | `status`, `archived`, `updated` |
| `superseded` | `raise spec --kind scope-change --as NEW` | the target name is free and holds no artifact | new suite from the templates, then `status: superseded`, `superseded_by` |

## 4.3 One guard, every transition entry point

The guard below owns the ladder. Three locks sit in front of it, in the command layer, and are not
part of the pure guard: `grilled` reads the heavy lane's `grill.md` — the lock `review` and
`status spec grilled` both apply, because `review` moves a draft to `grilled` itself — `approved`
reads the review round, the `verdict` and `blockers`, and `start` runs the in-process `check`. They
are drawn in [08-gates-and-enforcement.md](08-gates-and-enforcement.md); the diagram here is the
guard alone.

```mermaid
flowchart TD
  CMD["status, start, ship, archive, close, review or finalize"] --> R{"Frontmatter block parses?"}
  R -->|"no"| E1["E_IO: the primary artifact has no closed block"]
  R -->|"yes"| S{"Current state is one of the ladder?"}
  S -->|"no"| E2["E_BAD_STATE"]
  S -->|"yes"| T{"Target state a transition may enter?"}
  T -->|"no"| E3["E_BAD_STATE"]
  T -->|"yes"| O{"Target ordinal versus current"}
  O -->|"earlier"| E4["E_TRANSITION: moves to an earlier state"]
  O -->|"equal"| N{"A branch or commit value differs?"}
  N -->|"no"| NOOP["No write, no-op"]
  N -->|"yes"| E5["E_TRANSITION: the recorded value differs"]
  O -->|"later"| P{"Which target"}
  P -->|"approved"| AT{"An attestor is recorded?"}
  AT -->|"no"| E6["R_NO_ATTESTATION"]
  AT -->|"yes"| W1["Write status and the three agreement fields"]
  P -->|"in-progress"| BR{"A branch is recorded or given?"}
  BR -->|"no"| E7["E_NO_BRANCH"]
  BR -->|"yes"| W2["Write status, branch and started"]
  P -->|"shipped"| SH{"Status done and the sha resolves?"}
  SH -->|"no"| E8["E_TRANSITION or E_BAD_COMMIT or E_GIT"]
  SH -->|"yes"| AM{"An amendment is neither applied nor rejected?"}
  AM -->|"yes"| E9["E_AMEND_OPEN"]
  AM -->|"no"| W3["Write status and shipped"]
  P -->|"archived"| AR{"Tasks closed or manual, check green, blockers zero, amendments settled?"}
  AR -->|"no"| E10["E_ARCHIVE_BLOCKED or E_AMEND_OPEN"]
  AR -->|"yes"| W4["Write status and the archive date"]
```

A transition writes the state and its evidence together, never in two steps. A same-state call is a
no-op, and a no-op writes nothing.

## 4.4 The states that carry extra fields

```mermaid
flowchart LR
  subgraph FIELDS["Fields a state requires"]
    IP["in-progress: branch, started"]
    AP["approved: agreed_by, agreed_at"]
    SV["shipped: shipped as a commit sha"]
    SU["superseded: superseded_by naming an existing spec"]
    DO["done: no extra field, but the five checks must pass"]
  end
  IP --> CK1["check: LIFECYCLE_NO_BRANCH"]
  AP --> CK2["check: LIFECYCLE_NO_ATTESTATION when agreed_by or agreed_at is missing"]
  SV --> CK3["check: LIFECYCLE_NO_COMMIT"]
  SU --> CK4["check: LIFECYCLE_NO_SUPERSEDED_BY"]
  DO --> CK5["check: LIFECYCLE_STATUS_DRIFT while every task is done and the status is still in-progress"]
```

An unknown `status`, a bad date, an unknown `verdict`, a malformed `blockers` value and a status that
disagrees with the task list are all ordinary `check` findings, not command faults: the same artifact
is judged the same way by the author, the reviewer and CI.

## 4.5 What the person sees

- `status` with no argument: one line per specification.
- `status spec`: that one line: the directory, the lane, the status and the progress (`3/7 done`, or
  the brief's own state for a light unit with no plan).
- `status spec state`: `spec: from -> to`, and `spec: already <state>` when the state already holds.
  `status spec grilled` on a specification at `grilled` or later says `already grilled` and writes
  nothing, so the step is safe to repeat after `review` opened the gate itself.
- A refusal: one line with the code, the reason and the verb that fixes it, exit 1.

The line is the state's evidence, not a claim that a review happened: `close` prints five lines, one
per check it ran, `start` prints the batch it opened, and `finalize` prints its round number, the
`0 critical · N warn` count, `status approved` and the stage count. `close` writes the closing
round itself when none exists. When no second reviewer exists, `close spec --self-review --reason "<why>"` closes
and records the reason, and `check --strict` fails on that record.

## 4.6 Measured notes

- The guard and the checker both carry eight states, with `done` between `in-progress` and `shipped`;
  `close` writes it and `ship` leaves it. `check` reports `LIFECYCLE_STATUS_DRIFT` at warn while every
  task is done and the status is still `in-progress` — the work is finished but `close` has not run;
  a `done` specification is the closed state and reports nothing.
- `archive` and `status spec archived` run the same facts: the command loads the task list, the
  amendments and the mechanical check for any target of `archived`, so both doors refuse with
  `E_ARCHIVE_BLOCKED` and `E_AMEND_OPEN` alike. A probe on a fresh template confirmed it: `status
  demo archived` answered `E_ARCHIVE_BLOCKED` with an open task, not a silent archive.

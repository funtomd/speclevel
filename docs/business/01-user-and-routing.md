# 1. The person, the request and the routing

Sources: `assets/skills/entry/SKILL.md`, `src/commands/resolve.js`, `src/verbs/phrases.json`,
`src/verbs/table.json`, `src/commands/init.js`, `src/agents/conventions.js`.

## 1.1 From nothing to a working project

```mermaid
flowchart TD
  I["npm i -g speclevel"] --> INIT["speclevel init"]
  INIT --> CFG["Workspace: .speclevel/config.json, defaults specs/ and agents"]
  INIT --> SK["Agent integration: eight skills per agent"]
  INIT --> SB["speclevel-review subagent"]
  INIT --> CMD["Slash commands: /speclevel, /speclevel-review and /speclevel-verb per verb, where the agent has one"]
  INIT --> BLK["Managed block in AGENTS.md or CLAUDE.md"]
  INIT --> GI["Managed .gitignore block for run state"]
  SK --> ASK["Person asks in plain words"]
  BLK --> ASK
  CFG --> NEW["speclevel new demo --kind heavy or --kind light"]
  NEW --> CHECK["speclevel check specs"]
```

`init` takes `--agent auto|opencode|claude|codex|all|none`, `--templates`, `--force` and
`--dry-run`. It prints one `<status> <path>` line per planned file; the first line of a fresh run is
`created .speclevel/config.json`. A file the person changed is left alone until `--force` names it.
Where the convention lists a command directory, `init` generates one slash command per verb row of
`src/verbs/table.json`, named `speclevel-<verb>.md` (`amend apply` becomes `speclevel-amend-apply.md`)
and described by the row's summary, so the palette lists every verb; `/speclevel` stays the free-text
entry and `/speclevel-review` the review gate, and codex, with no command directory, uses the skills
and the CLI.

## 1.2 One request, one verb

The verb surface is closed: `--help` prints it from `src/verbs/table.json`, and a verb the table does
not carry is a usage error that lists the table.

```mermaid
sequenceDiagram
  actor P as Person
  participant E as Entry skill
  participant C as speclevel CLI
  participant S as Verb's skill
  P->>E: "write a spec for billing"
  E->>C: speclevel resolve "write a spec for billing"
  C-->>E: spec billing, heavy lane
  E->>P: spec billing - ok?
  P-->>E: ok
  E->>C: speclevel spec billing
  C-->>E: spec billing - load speclevel-author
  E->>S: load speclevel-author
  S->>C: new, spec, write every block, check --all
```

Three outcomes of a resolution, and no fourth:

| Outcome | When | What the entry does |
| --- | --- | --- |
| One verb and a slug | one phrase family matches, longest match wins | prints the line and asks exactly one question carrying verb and slug; waits for the answer |
| A question, verbs listed | no phrase matches | prints the verb list and the one question, then stops |
| A question, verbs named | two families match with phrases of equal length | asks which verb was meant; never picks the first row |

`resolve` stays a deterministic helper and explanation tool: it reads the closed phrase table and
keyword rows, and prints the slug it derived (four words, no stop words, at most 63 characters) or
asks for one. For free text the agent routes the request itself with a short general decision table
in any language — a defect or repair request for existing behaviour, `bugfix` and "a specification
for a bugfix" included, is `fix`; a small bounded change inside an existing contract is `task`; new
behaviour, a new feature, a new contract, endpoint, schema, auth, money, migration, deletion or a
wide change is `spec`; state, review, continue, close and check take their own verbs. The agent
never falls back to `new` or the heavy route merely because no stored phrase matched: conflicting
signals are decided by what the person wants created versus repaired, and a genuinely ambiguous
request gets one bounded question with candidate verbs and no heavy default. The agent derives a
short slug from the subject (or takes one from the dialogue or `--slug`) and prints the proposed
line `fix <slug> - ok? (or name another verb)`, waiting for the one answer before any typed verb
runs. A typed command stays exact: `speclevel <verb> <argument>` runs that verb and asks nothing.

## 1.3 Dispatch: one verb, one skill

```mermaid
flowchart LR
  V["Resolved verb"] --> T{"Row in the verb table"}
  T -->|"skill is null"| RUN["The command does the work itself"]
  T -->|"skill named"| LOAD["Load that skill, and no other"]
  RUN --> EX["init, new, author, check, schema, list, show, stage, record, plan, next, status, start, ship, close, archive, baseline, lane, raise, add, amend apply, claim, done, release, context, resolve, update, retro"]
  LOAD --> AU["speclevel-author (heavy): spec"]
  LOAD --> LT["speclevel-light (light): task, fix"]
  LOAD --> RV["speclevel-review: review"]
  LOAD --> GOS["speclevel-execute: go, implement"]
```

`speclevel-format`, `speclevel-grill`, `speclevel-light` and `speclevel-execute` are internal
references: they are reached through a verb's flow, never as an entry. `speclevel-author` serves
`spec` for the heavy suite and loads `speclevel-grill` as its first step; `speclevel-light` serves
`task` and `fix` for the light brief, where a bug's brief carries `type: bug` in its frontmatter and
the `## Diagnosis` block; `speclevel-format` is the format reference the authoring and reviewing
flows
read; `speclevel-execute` is the execution procedure, reached through `go` (or its alias
`implement`).

## 1.4 Reading is not moving

```mermaid
flowchart LR
  subgraph READ["Read only: writes nothing"]
    L["list"]
    SH["show"]
    ST["status with no state"]
    PL["plan"]
    NX["next"]
    LN["lane"]
    CX["context"]
    RS["resolve"]
    SC["schema"]
  end
  subgraph MOVE["Moves the work"]
    STA["start"]
    CL["claim"]
    DN["done"]
    RL["release"]
    CS["close"]
    SHP["ship"]
    AR["archive"]
    STAT["status spec state"]
    REW["review"]
    STG["stage"]
    REC["record"]
    RAI["raise"]
    ADD["add"]
    AM["amend apply"]
  end
```

A question about state is answered with a read-only verb. A verb that moves the work runs only when
the person asked for that move. The two sets are never interchanged.

## 1.5 The two sentences nobody stands in for

```mermaid
flowchart TD
  R["Review verdict APPROVED"] --> H{"Person said: I agree with the specification?"}
  H -->|"no"| WAIT["No approval; the entry waits"]
  H -->|"yes"| AP["review spec --scope --agreed-by (or status spec approved)"]
  AP --> B{"Person said: begin?"}
  B -->|"no"| WAIT2["No start; the entry waits"]
  B -->|"yes"| S["start spec --branch"]
```

The approval writes two fields in the same transition: `agreed_by` and `agreed_at`. `--agreed-by` is
optional; without it the command falls back to `git config user.name`, then `user.email`, and with no
attestor at all it refuses (`R_NO_ATTESTATION`). `start` refuses a specification that is neither
`approved` nor already `in-progress` (`R_APPROVED`). A verdict alone never starts work.

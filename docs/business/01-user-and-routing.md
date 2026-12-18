# 1. The person, the request and the routing

Sources: `assets/skills/entry/SKILL.md`, `src/commands/resolve.js`, `src/verbs/phrases.json`,
`src/verbs/table.json`, `src/commands/init.js`, `src/agents/conventions.js`.

## 1.1 From nothing to a working project

```mermaid
flowchart TD
  I["npm install or npm link on the checkout"] --> INIT["speclevel init"]
  INIT --> CFG["Workspace: .speclevel/config.json, principles.md, schema and profile data, defaults specs/"]
  INIT --> SK["Agent integration: eight skills per agent"]
  INIT --> SB["speclevel-review subagent"]
  INIT --> CMD["Slash commands: /speclevel, /speclevel-review and /speclevel-verb per verb, where the agent has a command directory"]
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
The eight skills are the entry `speclevel`, the six internal reference skills `speclevel-format`,
`speclevel-author`, `speclevel-light`, `speclevel-grill`, `speclevel-execute` and
`speclevel-review`, and `explore-spec`. Where the convention lists a command directory (opencode
and Claude Code), `init` generates one slash command per verb row of `src/verbs/table.json`, named
`speclevel-<verb>.md` (`amend apply` becomes `speclevel-amend-apply.md`) and described by the
row's summary, so the palette lists every verb; `/speclevel` stays the free-text entry and
`/speclevel-review` the review gate. codex, which lists no command directory, uses `$speclevel`
and the skills and starts its review in a new session by hand.

## 1.2 One request, one verb

The verb surface is closed: `--help` prints it from `src/verbs/table.json`, and a verb the table
does not carry is a usage error that lists the table.

Free text in any language is routed by the agent through a general decision table, not through a
closed list of stored phrases:

| The request carries | Verb |
| --- | --- |
| a defect in existing behaviour: a bug, something broken, a regression or a crash, or a repair word or a "bugfix" in any language | `fix` |
| a small bounded change inside an existing contract | `task` |
| new behaviour, a new feature, a new contract, endpoint, schema, auth, money, migration, deletion or a wide change | `spec` |
| a question about state, a review, a continuation, a close or a check | the verb that names it: `status`, `review`, `go`, `close`, `check` |

```mermaid
sequenceDiagram
  actor P as Person
  participant E as Entry skill
  participant C as speclevel CLI
  participant S as Verb's skill
  P->>E: "the duplicate task bug is back - fix it"
  E->>E: apply the general decision table: defect in existing behaviour -> fix; derive slug duplicate-task
  E->>P: print fix duplicate-task - ok? (or name another verb); create nothing yet
  P-->>E: ok
  E->>C: speclevel fix duplicate-task
  C-->>E: fix duplicate-task - load speclevel-light
  E->>S: load speclevel-light
```

The row for `fix` is decided by what the person wants created versus repaired: "a specification
for a bugfix" and the word "bugfix" in any language are a defect request and take `fix`, not the
heavy `spec` route, unless the actual content describes new behaviour. A request carrying
conflicting signals is decided by that same rule; when it is genuinely ambiguous the agent asks
ONE bounded question that lists the candidate verbs, with no default to the heavy route. The agent
derives a short slug from the subject (the object noun the request is about), or accepts a slug
from the dialogue or `--slug`. It prints the one resolved line `verb slug - ok? (or name another
verb)` and waits for the one answer; nothing is created before the answer, because a created file
is a decision and the decision is the person's. The answer is `ok`, a corrected slug or another
verb, and only then the typed verb runs. A request is never sent to `new` or `spec` merely because
no stored phrase matched.

A typed command is exact: `speclevel <verb> <argument>` (or `/speclevel <verb> <argument>`) runs
that verb and asks nothing — the person already chose the verb, and a missing or wrong argument is
that command's usage error, not a question. `/speclevel` with plain text goes through the entry
skill's decision table.

`resolve` stays a deterministic helper and explanation tool: it reads the closed phrase table and
keyword rows and writes nothing. It maps a stored phrase, or the first intent keyword it finds
(`bug`, `bugfix`, `broken`, `regression`, `crash`, `fix`, the Russian defect words and the other
rows' words), to one verb and a derived slug, printing the verb with the slug and the keyword that
picked it; a text carrying neither resolves to `new <slug>` with that note; a text made only of
filler words, or one matching two families equally, prints the verb list with one question instead
of guessing. It is the phrase table's reading the agent can show, not the only allowed mapping.

## 1.3 Dispatch: one verb, one skill

```mermaid
flowchart LR
  V["Resolved verb"] --> T{"Row in the verb table"}
  T -->|"skill is null"| RUN["The command does the work itself"]
  T -->|"skill named"| LOAD["Load that skill, and no other"]
  RUN --> EX["init, new, author, check, schema, list, show, stage, finalize, record, plan, next, status, start, ship, close, archive, baseline, lane, raise, add, amend apply, claim, done, release, context, resolve, update, retro, run, flow, exec"]
  LOAD --> AU["speclevel-author (heavy): spec"]
  LOAD --> LT["speclevel-light (light): task, fix"]
  LOAD --> RV["speclevel-review: review"]
  LOAD --> GOS["speclevel-execute: go"]
```

`speclevel-format`, `speclevel-grill` and the three worker skills `speclevel-author`,
`speclevel-light`, `speclevel-execute` are internal references: they are reached through a verb's
flow, never as an entry. `speclevel-author` serves `spec` for the heavy suite and loads
`speclevel-grill` as its first step; `speclevel-light` serves `task` and `fix` for the light brief,
where a bug's brief carries `type: bug` in its frontmatter and the `## Diagnosis` block;
`speclevel-format` is the format reference the authoring and reviewing flows read;
`speclevel-execute` is the execution procedure, reached through `go` (or its alias `implement`).
The verb `go` only prints its dispatch line; the command that writes is the skill's own.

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
    ES["exec status"]
    EC["exec context"]
  end
  subgraph MOVE["Moves or writes the work"]
    NW["new"]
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
    FIN["finalize"]
    RAI["raise"]
    ADD["add"]
    AM["amend apply"]
    RUNV["run, flow, exec start or resume"]
  end
```

A question about state is answered with a read-only verb. A verb that writes or moves the work runs
only when the person asked for that move. The two sets are never interchanged: `list`, `show` and
`status <slug>` with no state are the state report, and `start`, `claim`, `done`, `release` and
`close` are how the work moves.

## 1.5 The two sentences nobody stands in for

```mermaid
flowchart TD
  R["Review verdict APPROVED"] --> H{"Person said: I agree with the specification?"}
  H -->|"no"| WAIT["No approval; the entry waits"]
  H -->|"yes"| AP["review spec --scope --agreed-by (or record, or status spec approved)"]
  AP --> B{"Person said: begin?"}
  B -->|"no"| WAIT2["No start; the entry waits"]
  B -->|"yes"| S["start spec --branch"]
```

The approval writes two fields in the same transition: `agreed_by` and `agreed_at`. `--agreed-by`
is optional; without it the command falls back to `git config user.name`, then `user.email`, and
with no attestor at all it refuses (`R_NO_ATTESTATION`). `start` refuses a specification that is
neither `approved` nor already `in-progress` (`R_APPROVED`). A verdict alone never starts work.

An autonomous authoring pass records the same fields in one call with `finalize <slug>
--agreed-by <id> --reviewer <name> --notes "<why>"`, which appends the mechanical `APPROVED` text
round, writes the `agent` stage fields and approves over a green tree; the human still approves a
human-required stage with `stage <spec> <stage> --human --note` before `start`, and an independent
review is required before `exec`. The manual entry path still gates the approval on "I agree with
the specification" and the start on "begin", and never invents the person's decision.

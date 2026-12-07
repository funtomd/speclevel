# Architecture: the verb surface

## Overview

Two choices decide this unit.

**The surface is a table, and every command is one row.** The dispatch reads the table and nothing else: an
unknown first argument is answered from the table's own list, and a verb's name, argument, preconditions,
artifact, skill and exit codes are written once, in the row. A command module that kept its own list of valid
flags would be the second source of truth this unit exists to remove, and the criterion that proves the
opposite is observable: a row added without a code change must start working, and a row removed must stop
working while its module still exists.

**The resolution is a computation, and the entry is a shell.** Free text is mapped to one verb by a pure
function over the phrase table, the text and the slug the dialogue implies. The skill calls that function,
prints its line and asks its one question. A model that reads the line and obeys it is auditable; a model that
improvises the route is not, and no test could fail on it.

## Components

```
src/
├── verbs.js                  # the table load, the argument check, the door (pure)
├── verbs/table.json          # one row per verb: argument, preconditions, artifact, skill, exits
├── verbs/phrases.json        # free text to verb, closed, both languages
├── cli.js                    # dispatch over the table; bare call; unknown verb
└── commands/
    ├── resolve.js            # the resolution, its line and its question
    ├── next.js               # the state report and the recommended step
    ├── transition.js         # + the one-line state form of `status <slug>`
    ├── raise.js              # the lane field, upward free, downward by facts
    ├── init.js               # + the entry block, + the internal skills, + collisions
    └── author.js             # the authoring skill's command-side preconditions
src/agents/conventions.js     # + the block markers and the installed skill names
assets/skills/
├── entry/SKILL.md            # the only user-facing skill
└── internal/
    ├── speclevel-format/SKILL.md
    ├── speclevel-author/SKILL.md
    ├── speclevel-grill/SKILL.md
    ├── speclevel-execute/SKILL.md
    └── speclevel-review/SKILL.md
```

Module boundaries:

- `src/verbs.js` is pure: a table row, an argument and a state object in; a decision out. It reads no disk and
  imports no command, and the state arrives as an object because the thing that reads the tree is a command.
- `src/cli.js` keeps the base shape: it parses, it dispatches through the table, and it decides an exit code.
  It holds no verb list of its own.
- The skills are assets, tested by reading them; the commands they document are exercised end to end.

## Data Model

```js
// VerbRow — one row of the table, one JSON object per verb
{ "verb": "go", "aliases": ["implement"], "argument": "slug", "preconditions": ["approved"],
  "artifact": "the executed tasks", "skill": "speclevel-execute", "exit": [0, 1, 2] }

// Resolution — what free text becomes
{ verb: "spec" | null, slug: "billing" | null, lane: "heavy" | null,
  line: "spec billing, heavy lane", matched: "write a spec for billing" | null,
  inferred: true, question: "spec billing — ok? (or name another verb)" | null,
  verbs: ["init", "new", "spec", ...] | null }

// AgentConvention — one row, both instruction files
{ id: "opencode", instructionsFiles: ["AGENTS.md", "CLAUDE.md"],
  skillsDir: ".opencode/skills", agentsDir: ".opencode/agents",
  blockBegin: "<!-- speclevel:entry:start -->", blockEnd: "<!-- speclevel:entry:end -->" }
```

Invariants:

- One JSON row per verb; an alias lives in that row's `aliases` array and in no other row.
- The `walked` order of the table is the order of the help list, so the two cannot drift.
- The resolution is a function of `(text, slug, the phrase table)` and of nothing else: the same text gives
  the same verb, or the same question, on every run.
- A skill's `invocation` field is `user` for the entry only and `internal` for every other skill of the
  library; a verb that dispatches names its skill, and no skill names another as a thing to load.
- The phrase table is closed: a text outside it produces the question, and the table grows only through a
  retro proposal.

## Error Model

**Execution errors and refusals** — printed to stderr as `<CODE>: <description>`; exit 2 for a fault, exit 1
for a refusal. Every refusal names the verb that fixes it.

| Code | Condition | Exit |
| --- | --- | --- |
| `R_SPEC_EXISTS` | `spec` targeted a slug that an `approved` or a `shipped` specification covers | 1 |
| `R_HEAVY_TRIGGER` | `task`, or `raise --kind light`, met facts that fire a heavy trigger | 1 |
| `R_NO_RED_COMMAND` | `fix` targeted a defect with no failing command and exit code recorded | 1 |
| `E_SKILL_COLLISION` | `init` met a skill directory or a binary entry of the same name it did not write | 1 |
| `E_USAGE` | The first argument is not a verb, or a verb's argument is missing or unknown, or a flag its row does not accept | 2 |
| `E_SPEC_NOT_FOUND` | A verb named a specification that does not exist | 2 |
| `E_TASK_NOT_FOUND` | A verb named a task number the specification does not define | 2 |
| `E_TRANSITION` | A transition targeted a state earlier than the current one | 1 |
| `E_IO` | A specification file, an evidence record or a data table could not be read | 2 |

No catalogue code is added here, so this unit owes no fixture; the catalogue and its completeness test are
untouched. Two **skill refusals** are introduced and listed in `contracts/skills.md`, not in this table,
because a skill is an agent asset and has no exit code: `G_UNBOUNDED_ROUND` and `G_ANSWER_NO_EFFECT`.

## CLI Surface

| Verb | Change in this unit |
| --- | --- |
| `spec <slug>` | new: authors the heavy suite from the session through the authoring skill |
| `task <slug\|ID>` | new: the light lane, refused when a heavy trigger fires |
| `fix <slug\|ID>` | new: the bug lane, refused without a recorded failing command |
| `go <slug>`, `implement` | new: executes approved work; one row, two spellings |
| `review <slug>` | new verb over the base review skill |
| `next <slug>` | new: the task the plan would give the executor |
| `status [<slug> [<state>]]` | gains the report form: no state prints every specification, a slug prints one |
| `raise <slug> --kind <kind>` | new: upward free, downward only while no trigger fires |
| `resolve <text>` | new: the resolution, its line and its question |
| every base verb | keeps its name, its argument and its exit codes |

A bare call prints the usage and a per-specification summary of one line per specification; `status` prints
the same rows plus the count of done tasks, which is why the two are one surface with two entry points: the
bare call is the help path, `status` is the report path.

## Seams

### Seam 1: the verb table and the dispatch

- **Interface.** `src/verbs/table.json`, `src/verbs.js`, `src/cli.js`.
- **Catches.** An unknown verb, a verb whose argument is missing, a flag a row does not accept, and a command
  module that would keep its own list — the last one by the add/remove criterion.
- **Misses.** A verb whose row states a precondition the door does not implement, because the row is data and
  the check is code; the row-for-row test catches a missing row, not a stale predicate.
- **Status.** confirmed

### Seam 2: the phrase table and the resolution

- **Interface.** `src/verbs/phrases.json`, `src/commands/resolve.js`, the entry skill.
- **Catches.** A text outside the table, a text matching two rows of equal length, and a phrase the table
  carries under the wrong verb, because the test walks every row.
- **Misses.** A real sentence whose meaning the table carries under a different intent, because the table
  matches phrases and not intent; the person corrects the printed line, and the correction is the retro
  proposal that adds a row.
- **Status.** confirmed

### Seam 3: the entry and the internal skills

- **Interface.** the entry skill, the `invocation` field, the namespace block, `speclevel resolve`.
- **Catches.** A second user-facing skill, an internal skill loaded without a verb naming it, and a route taken
  without its line being printed.
- **Misses.** A model that resolves correctly and then acts outside the verb in prose; the instruction block is
  the only guard, and the fallback command is the answer to the doubt it creates.
- **Status.** confirmed

## Contracts

- `contracts/cli.md` — the whole verb surface, the row rule, the bare call, the unknown verb, the closed phrase
  table with its matching and length rules, the slug and lane rules, the adapter with its one line and one
  question, the door, and the exact JSON shapes of the new outputs.
- `contracts/skills.md` — the invocation axis, the namespace, the installed names, the two instruction files,
  the block and the collision refusal, and the two skill refusals with their conditions.

## Testing

| Level | Files | Proves |
| --- | --- | --- |
| Pure | `test/verbs.test.js`, `test/phrases.test.js` | The tables equal their contract rows; a row added without code starts working and a removed row stops; every phrase resolves to its verb; a phrase outside the table or beside a second row yields the question; an unknown verb exits 2 with the list |
| Commands | `test/cli.test.js`, `test/commands/{resolve,next,raise}.test.js` | The bare call and the report form, the unknown verb, the resolved line with and without a lane, the one question, the step, the lane raise and its refusal |
| Assets | `test/skills.test.js`, `test/skills-internal.test.js`, `test/commands/init.test.js` | The entry's one line and one question; one user-invocable skill and five internal ones; the block in both instruction files; the collision refusal |
| End to end | `test/e2e.test.js` | A typed command and a free-text request reach the same verb; each of the three refusals exits 1 and writes nothing |

`mvp` throughout: one owning test per behaviour, boundaries enumerated, no fuzz and no golden files.

## Data Impact

`data impact: none` for every external store: no database, no queue, no remote service. What the unit writes,
and how it is re-applied or rolled back:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| `src/verbs/table.json`, `src/verbs/phrases.json` | two shipped data files | a wrong row changes what the CLI accepts | read-only at run time; the row-for-row test fails on a divergence; a correction is one commit |
| `AGENTS.md`, `CLAUDE.md` | one managed block between `speclevel:entry:start` and `speclevel:entry:end` | a wrong block misinstructs the agent | a re-run replaces only the text between the markers and preserves every other byte; a project that edits around the block keeps its text |
| the base skill files | two bare-named files removed, five namespaced files added | a worker who still loads the old name gets a missing file | the removal lands in the same commit as the new name; a re-run of `init --force` restores the installed copy, and a revert of the commit restores the old layout |
| the installed skill set | five directories under the skills directory | a foreign skill of the same name is overwritten only with `--force` | the collision refusal is the guard; `--force` names every replaced path in its report |

Rollback is the git revert of the install commit plus a re-run of `init --force`; no command writes more than
one file plus one commit, and the resolver and the dispatcher write nothing at all.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js
node bin/speclevel.js resolve "write a spec for billing" --json
node bin/speclevel.js go light-lane
```

Expected: `npm test` exits 0; `check` reports zero `critical`; the bare call prints the usage and one summary
line per specification and exits 0; `resolve` prints one object whose `verb` is `spec` and whose `lane` is
`heavy`; `go light-lane` exits 1 and names `review`, because the specification is grilled rather than approved.

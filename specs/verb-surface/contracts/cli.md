# Contract: the verb surface

## Interface

One command, `speclevel`, and a closed list of verbs. The verb surface is the single source of truth for the
person and for the agent: a verb states what it takes, what it needs to be true, what it touches and what it
exits with, and it runs the same steps every time. Nothing in the library is reachable except through a verb.

Where the base contract already defines a verb, this file restates its argument shape and adds its
precondition; the base contract stays the authority for its behaviour. Where this unit introduces a verb, this
file is its whole statement.

### The verbs

The table below groups a verb family on one line for readability. The shipped data file holds **one JSON row
per verb**, and an alias is an `aliases` array on its own verb's row — never a second row and never an alias on
another row. The test compares the two as a set of verbs plus, for each verb, its argument, preconditions,
artifact, skill and exit codes; grouping in the prose table is not part of the comparison.

| Verb | Argument | Preconditions | Artifact | Dispatches to | Exit |
| --- | --- | --- | --- | --- | --- |
| `init` | none | — | workspace, templates, skills, entry block | — | 0, 1, 2 |
| `new <slug>` | slug, `--kind` | the target is free, or `--force` | the lane's skeleton | — | 0, 1, 2 |
| `spec <slug>` | slug | the slug is not covered by an `approved` or `shipped` specification | the heavy suite | `speclevel-author` | 0, 1, 2 |
| `task <slug\|ID>` | slug or ticket id | the lane verdict is light | the brief, `type: change` | `speclevel-author` | 0, 1, 2 |
| `fix <slug\|ID>` | slug or ticket id | a failing command and its exit code are recorded | the brief, `type: bug` and its diagnosis | `speclevel-author` | 0, 1, 2 |
| `check [<slug>]` | optional slug | — | the report | — | 0, 1, 2 |
| `review <slug>` | slug | the status is `grilled` or later, and the primary artifact parses | a round and the three frontmatter fields | `speclevel-review` | 0, 1, 2 |
| `plan <slug>` | slug | — | the plan object | — | 0, 2 |
| `next <slug>` | slug | — | the recommended step | — | 0, 2 |
| `go <slug>`, alias `implement` | slug | the status is `approved`, and the plan has a ready task | the executed tasks | `speclevel-execute` | 0, 1, 2 |
| `status [<slug> [<state>]]` | optional slug, optional state | a transition moves forward only | a state report, or the frontmatter | — | 0, 1, 2 |
| `start <slug>` | slug, `--branch` | the status is earlier than in progress | the frontmatter with its branch | — | 0, 1, 2 |
| `ship <slug>` | slug, `--commit` or `--branch` | the status is in progress | the frontmatter with the sha | — | 0, 1, 2 |
| `archive <slug>` | slug | every task is done or manual, no `critical` finding, `blockers` zero | the frontmatter with the archive date | — | 0, 1, 2 |
| `baseline <slug>` | slug | the target is free | the heavy suite from the scan | — | 0, 1, 2 |
| `lane <slug>` | slug, optional `--base` | — | the facts and the verdict | — | 0, 2 |
| `raise <slug> --kind <kind>` | slug and kind | raising to `heavy` always; raising to `light` only while no trigger fires | the lane field | — | 0, 1, 2 |
| `resolve <text>` | free text, optional `--slug` | — | the resolved line, or one question | — | 0, 2 |
| `claim`, `done`, `release` | slug and task | the base rules; `claim` needs a started specification and a diagnosis for a bug | the marker or the state line, and the evidence | — | 0, 1, 2 |
| `context <slug> <n>` | slug and task | — | the bundle | — | 0, 2 |

Two more rows are appended by later units: `retro <slug>` and `amend apply <slug> <n>`. A row for a verb that
does not exist yet is a lie, so the table grows with the unit that can honour the row.

`--version` and `--help` are handled before any verb and are not verbs of the table.

### What a row means

- **Adding a row is enough.** A verb whose row exists is accepted by the dispatch without a code change; a verb
  whose row is removed answers `E_USAGE` even though its module still ships. That is the observable
  consequence of a dispatch that reads the table, and it is what the criterion asserts.
- **The argument is validated before anything runs.** A missing or unknown argument is `E_USAGE` and exit 2; it
  is never a question, because a command that has begun must not start a conversation.
- **A precondition is a door, not a fault.** A failed door refusal prints the reason and the verb that fixes it,
  exits 1 and writes nothing.

### A bare call, and the report

```
$ speclevel
speclevel <verb> <argument>
  init  new  spec  task  fix  check  review  plan  next  go  status  start  ship
  archive  baseline  lane  raise  resolve  claim  done  release  context

3 specifications · 1 in progress · 1 approved

specs/light-lane    heavy  in-progress
specs/verb-surface  heavy  grilled
specs/fix-redirect  light  approved
```

A bare call prints the usage and one summary line per specification, exits 0, and dispatches to no skill. It
never picks a verb, never reads the request and never acts.

`status` with no state prints the same rows plus the count of done tasks per specification, because it is the
report path and a person asking for state wants the progress with it:

```
$ speclevel status
specs/light-lane    heavy  in-progress  12/14 done
specs/verb-surface  heavy  grilled      0/9 done
specs/fix-redirect  light  approved     brief open
```

`status <slug>` with no state prints that one line and exits 0. `status <slug> <state>` keeps the base
transition.

An unknown verb prints the verb list to standard error, exits 2 and writes nothing.

### Free text, resolved through a closed table

A person may not type a command at all: they say "write a spec from our dialogue using the speclevel skill".
The entry accepts that text and maps it to exactly one verb through the table below. The mapping is data,
`src/verbs/phrases.json`, and a test compares the file with these rows one row at a time.

| Intent family | Phrases (as stored) | Verb |
| --- | --- | --- |
| a specification | `write a spec`, `make a spec`, `turn this into a spec`, `spec this out`, `\u0434\u0430\u0432\u0430\u0439 \u0441\u0434\u0435\u043b\u0430\u0435\u043c \u0441\u043f\u0435\u043a\u0443`, `\u043d\u0430\u043f\u0438\u0448\u0438 \u0441\u043f\u0435\u043a\u0443`, `\u0437\u0430\u0441\u043f\u0435\u0446\u0438\u043c` | `spec` |
| a task-sized change | `jira task`, `small task`, `task from the ticket`, `\u0437\u0430\u0434\u0430\u0447\u0430 \u0438\u0437 \u0434\u0436\u0438\u0440\u044b`, `\u0441\u0434\u0435\u043b\u0430\u0439 \u043f\u043e \u0442\u0438\u043a\u0435\u0442\u0443` | `task` |
| a defect | `fix a bug`, `fix this`, `bug fix`, `\u043f\u043e\u0447\u0438\u043d\u0438 \u0431\u0430\u0433`, `\u043f\u043e\u0444\u0438\u043a\u0441\u0438 \u044d\u0442\u043e`, `\u0438\u0441\u043f\u0440\u0430\u0432\u044c \u043e\u0448\u0438\u0431\u043a\u0443` | `fix` |
| continuation | `continue`, `implement`, `carry on`, `\u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0430\u0439`, `\u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0438` | `go` |
| the state | `where are we`, `status`, `what is next`, `\u0433\u0434\u0435 \u043c\u044b`, `\u0441\u0442\u0430\u0442\u0443\u0441`, `\u0447\u0442\u043e \u0434\u0430\u043b\u044c\u0448\u0435` | `status` |
| a review | `review it`, `review the spec`, `\u043f\u0440\u043e\u0432\u0435\u0440\u044c \u0441\u043f\u0435\u043a\u0443` | `review` |

**Matching.** The text is normalised by lower-casing it, collapsing every run of whitespace into one space,
and replacing punctuation with a space. A row matches when its stored phrase, normalised the same way, occurs
in the normalised text as a **whole phrase**: the characters on both sides of the occurrence are either ends
of the text or spaces. Substring matches that cut a word do not count, and `write a spec for billing` matches
the row `write a spec` because the occurrence ends at a word boundary.

**Length and ties.** A matched phrase's length is its character count after normalisation. The longest matching
phrase wins. When two rows match with phrases of equal length, the resolution returns the question and no verb,
rather than the first row of the file.

**Closed table.** A text that matches no row is not guessed: the resolution returns the verb list with one
question and no verb. The table grows only through a retro proposal: a misrouted phrasing becomes a finding
with a rule id, never a quiet edit. A verb that no row names is reached by typing it, which is why `ship`,
`archive`, `raise` and `baseline` appear in no row.

### The slug

The slug is resolved in this order, and the resolution never creates anything:

1. the `--slug` value, when it matches `^[a-z0-9][a-z0-9-]{0,63}$`;
2. otherwise the derivation: take the words of the text that are not in the fixed stop list (`a`, `an`, `the`,
   `this`, `that`, `it`, `for`, `from`, `our`, `and`, `to`, `of`, `in`, `on`, `please`, `let`, `us`), lower-case
   them, join them with hyphens, cut to four words and to 63 characters, and trim a trailing hyphen;
3. when the derivation leaves nothing, the resolution returns the question and asks for a slug.

The derived slug is offered for correction inside that question. It is never created before the answer.

The derivation runs only for a verb whose row requires a slug. A verb whose row takes none or an optional one —
`status`, `check`, `resolve` — resolves no slug and returns null, because a state question names no artifact and
inventing a slug for it would put a path-shaped word into the line where none belongs.

### The lane in the line

The lane is resolved from the verb, not from the text:

| Verb | Lane |
| --- | --- |
| `spec`, `new` with `--kind heavy`, `baseline` | `heavy` |
| `task`, `fix`, `new` with `--kind light` | `light` |
| `go`, `review`, `status`, `next`, `plan`, `ship`, `start`, `archive`, `lane`, `raise`, `claim`, `done`, `release`, `context`, `check` | the `kind` of the named specification when it exists, otherwise null |
| `resolve` itself and any verb with no artifact | null |

The printed line has three forms and no fourth:

- `<verb> <slug>, <lane> lane` when both are resolved, as in `spec billing, heavy lane`;
- `<verb> <slug>` when the slug is resolved and the lane is null, as in `go continue` when no specification of that slug exists yet;
- the bare `<verb>` when neither is, as in `status` with no target.

The word "null" never appears in a line: a verb whose lane is null prints no lane, and a verb whose slug is null
prints no slug.

```
$ speclevel resolve "write a spec for billing"
spec billing, heavy lane
$ speclevel resolve "fix the redirect bug"
fix fix-the-redirect-bug, light lane
$ speclevel resolve "continue"
go continue
$ speclevel resolve "where are we"
status
```

### The adapter: one question, and only about the argument

1. **Typed command.** The person typed `speclevel <verb> <argument>`. The entry runs it and prints the same
   line the verb printed. It asks nothing.
2. **Free text.** The entry calls `speclevel resolve` with the text and the slug the dialogue implies. One row
   matches: it prints the resolved line and, because the verb and the slug were inferred, asks exactly one
   question that carries both:

```
spec billing — ok? (or name another verb)
```

   The answer may be `ok`, a corrected slug, or another verb; the entry runs the verb the answer leaves and
   nothing else.
3. **No row and two rows.** The resolution returns no verb. The entry prints the verb list with the one
   question and stops. It never picks.

The question is allowed in exactly this place. Inside a verb, a missing or unknown argument is an error, not a
question.

### Dispatch and refusal

A verb that dispatches prints the skill name and its argument, and the agent loads exactly that skill:

```
$ speclevel review fix-redirect
review fix-redirect · specs/fix-redirect/brief.md · load speclevel-review
```

A verb whose door precondition fails prints the reason and the verb that fixes it, exits 1 and writes nothing:

```
$ speclevel go billing
go billing: the specification is grilled, not approved · run: speclevel review billing
```

### The door

| Verb | Refuses when | Code | Exit |
| --- | --- | --- | --- |
| `spec` | an `approved` or a `shipped` specification already covers the slug | `R_SPEC_EXISTS` | 1 |
| `task` | the request or the touched paths name an interface, a contract field, authentication, money, a migration or a deletion | `R_HEAVY_TRIGGER` | 1 |
| `raise --kind light` | the specification's facts fire a heavy trigger | `R_HEAVY_TRIGGER` | 1 |
| `fix` | no command that already fails is recorded, with its non-zero exit code | `R_NO_RED_COMMAND` | 1 |

`spec` on a slug that exists and is neither `approved` nor `shipped` is not a refusal: it authors the artifacts
the specification is missing, appends them, and never overwrites an existing artifact unless `--force` is
given. Its report names every path it wrote, as the base `init` report does.

Uncertainty is not a door refusal. An unknown flag, a missing argument or an unknown `--kind` value is
`E_USAGE` and exit 2, because it is a fault of the call and not a fact about the repository.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| the verb | string | The first argument; one row of the table above |
| the argument | string | A slug, a ticket id, a task number, a state or free text, as the row states |
| the flags | per verb | `--kind`, `--branch`, `--commit`, `--base`, `--slug`, `--force`, `--json`, `--dry-run` |
| the repository state | tree | Specifications and statuses, briefs, evidence, the trigger table |
| the data tables | JSON | The verbs, their phrases, the trigger table |

## Outputs

One line per verb in the shape the base contract uses, plus the resolved line and the dispatch line. The JSON
forms of the three new outputs are exact:

```json
{"event":"result","command":"resolve","text":"write a spec for billing","verb":"spec","slug":"billing",
 "lane":"heavy","line":"spec billing, heavy lane","matched":"write a spec","inferred":true,
 "question":null,"verbs":[]}

{"event":"result","command":"status","specs":[{"spec":"light-lane","lane":"heavy","status":"in-progress",
 "done":12,"tasks":14}]}

{"event":"result","command":"next","spec":"light-lane","task":"3","title":"...","wave":1,
 "blockedByOpen":["1"],"skill":null}
```

`resolve` with no matching row returns `verb: null`, `verbs` filled with the table's verbs in help order and
`question` carrying the one sentence. `status <slug>` returns the same `specs` array with one element. A verb
that dispatches carries `"skill": "speclevel-author"` in its result object, so a caller reads the same fact
from either form.

A verb prints nothing on standard output before its payload; stage events, when a verb emits them, come first
as the base contract defines.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `E_USAGE` | exit 2 | The first argument is not a verb of the table, or a verb's argument is missing or unknown, or a flag the row does not accept |
| `R_SPEC_EXISTS` | exit 1 | `spec` targeted a slug that an `approved` or a `shipped` specification already covers |
| `R_HEAVY_TRIGGER` | exit 1 | `task`, or `raise --kind light`, met facts that fire a heavy trigger; the refusal names the rows and the `spec` verb |
| `R_NO_RED_COMMAND` | exit 1 | `fix` targeted a defect with no failing command and exit code recorded |
| `E_SPEC_NOT_FOUND` | exit 2 | A verb named a specification that does not exist |
| `E_TASK_NOT_FOUND` | exit 2 | A verb named a task number that the specification does not define |
| `E_TRANSITION` | exit 1 | A transition targeted a state earlier than the current one |
| `E_IO` | exit 2 | A specification file, an evidence record or a data table could not be read |

# Contract: lanes, artifacts and triggers

## Interface

A specification declares its lane in the `kind` field of its primary artifact's frontmatter. The
primary artifact is the file that carries the lifecycle block: `intent.md` in the heavy lane,
`brief.md` in the light lane. The field takes two values and no others.

| Lane | Required artifacts | Optional artifacts |
| --- | --- | --- |
| `heavy` | `intent.md`, `architecture.md`, at least one file in `contracts/`, `tasks.md`, `grill.md` | `review.md`, `retro.md`, `amendments/rejected/` |
| `light` | `brief.md` | `review.md` |

An absent `kind` reads `heavy` and is reported as `KIND_ABSENT` at `info`, so a specification written
before this format keeps its meaning. The check runs the checker set of the declared lane and nothing
else: the light lane is never asked for an intent, an architecture, a contract file, a task plan or a
question log.

### The trigger table, as data

The lane is decided by one table. The table is data, not prose in a skill and not a branch in a
checker: the shipped file `src/lane/triggers.json` holds it, and a test compares the file with the rows
below, one row at a time. Adding a trigger is an edit of the data and of this table in the same
commit; editing only one of the two fails the test.

| Trigger | Facts it reads | Fires when |
| --- | --- | --- |
| `contract` | the specification directory | `contracts/` holds at least one file |
| `money` | the touched paths, and the behaviour and acceptance text of a light brief | a path or a word matches the `money` pattern list |
| `auth` | the touched paths, and the behaviour and acceptance text of a light brief | a path or a word matches the `auth` pattern list |
| `migration` | the touched paths, and the behaviour and acceptance text of a light brief | a path or a word matches the `migration` pattern list |
| `deletion` | the gated diff and the touched paths | the diff deletes a tracked path, or a path or a word matches the `deletion` pattern list |
| `breadth` | the touched paths | more than five distinct paths are touched |

The pattern lists are data of the same file. They are matched case-insensitively as substrings of a
path segment, or as a word of the brief's `## Behaviour` and `## Acceptance` sections; the
`## Out of Scope` section is never read, because a boundary stated there is the opposite of a trigger.
A word that merely appears in prose is a conservative fact: it can raise a lane that would otherwise
be light, and it can never lower one.

Touched paths come from two sources, and the contract names them because they are not interchangeable:

| Source | Read by | Holds |
| --- | --- | --- |
| the evidence records | `check`, `lane` | the paths a task actually changed, written by the claim family |
| the gated diff | `check --gate`, `lane --base` | the paths and the deletions between a base ref and the working tree |

A fact source that has not been measured is reported as absent, never as empty. `lane` without a base
ref reports the specification-time facts and says that the work facts were not measured; it never
prints a zero that reads as a measurement.

### The rule

```
facts       := { contracts, paths, deletions, words }
triggers    := the rows above that fire on facts
declared    := kind, or heavy when absent
verdict     := heavy when declared is heavy, or when triggers is non-empty, or both
understated := declared is light and triggers is non-empty
```

Escalation is one-directional in the sense that matters: `heavy` is always accepted, whatever the
facts, and may be declared before any fact exists. `light` is accepted only while no trigger fires, so
moving a specification down means changing the facts that raised it, not editing a field.

### The report

`speclevel lane <spec>` prints the declared lane, the facts and the triggers that fired:

```
specs/fix-redirect: light
  facts: no contract file, 2 paths (evidence)
  triggers: none
  verdict: light
```

`--base <ref>` adds the diff facts. `--json` prints one object:

```json
{"event":"result","command":"lane","spec":"fix-redirect","kind":"light","verdict":"light",
 "facts":{"contracts":0,"paths":["src/link.js"],"deletions":[],"words":[],
          "measured":["evidence"]},
 "triggers":[]}
```

The command exits 0 for every verdict, because a verdict is a result and not a fault. An
`understated` verdict is still exit 0: the refusal belongs to `check`, and a person asking for the
facts must not be told that asking was wrong.

### Which checks each lane runs

The lane selects a closed set of checkers. The set is a table, not a sentence, because "the checks common to
both" leaves a reader guessing:

| Checker | `light` | `heavy` |
| --- | --- | --- |
| `discover`, `location` | runs | runs |
| `lifecycle` | runs, reading the brief's frontmatter | runs, reading the intent's frontmatter |
| `review` | runs when a review artifact exists | runs when a review artifact exists |
| `principles` | runs (repository level) | runs (repository level) |
| `derived` | runs over the artifacts the lane has | runs over the artifacts of the suite |
| `kind` | runs | runs |
| `brief` | runs | never |
| `prose` | runs | runs, over the task blocks |
| `intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill` | never | runs |
| `seams` | never | runs, once the seams unit ships it |
| `blockedby` | runs, once the frontier unit ships it | runs, once the frontier unit ships it |
| `gate`, `refs` | runs only with their own flag | runs only with their own flag |

A checker added by a later unit enters this table in the same commit that ships it, with the lanes it runs in;
`check` reads the table and runs nothing outside it, which is what makes "and no other" checkable.
## Inputs

| Input | Type | Source |
| --- | --- | --- |
| `kind` | `heavy` or `light`, or absent | frontmatter of the primary artifact |
| the specification directory | tree | `--specs-dir` and the slug |
| evidence records | JSON files | the claim family wrote them |
| `--base` | git ref, optional | `lane` and `check`; on `check` it is the `--gate` base the base contract defines |
| the trigger table | JSON | shipped with the package, mirrored by this contract |

## Outputs

A `LaneFacts` object and a trigger list, from which the verdict follows mechanically. The `measured`
array states which sources were read, so a reader can tell an empty fact from an absent one. The
verdict is never stored: it is recomputed on every run, because a stored verdict is the preference
this contract exists to remove.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `KIND_ABSENT` | info | The primary artifact declares no `kind`; the lane is read as `heavy` |
| `KIND_UNKNOWN` | critical | `kind` is present and is neither `heavy` nor `light` |
| `KIND_UNDERSTATED` | critical | The declared lane is `light` and at least one trigger fires |
| `E_SPEC_NOT_FOUND` | exit 2 | No specification directory matches the name |
| `E_GIT` | exit 2 | `--base` was given and git could not resolve it, so the diff cannot be read |
| `E_USAGE` | exit 2 | An unknown flag, a missing name, or an unknown `--kind` value given to `new` |
| `E_IO` | exit 2 | A specification file or an evidence record could not be read |

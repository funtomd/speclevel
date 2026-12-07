# Contract: readiness, the frontier and the specification order

## Interface

A wave groups work; it does not gate it. This contract adds a declared blocker to a task block and to the light
lane's brief, makes the plan report the frontier, and gives cross-specification order a place in the graph that
the checker validates.

### The declared blocker

A task block carries `_BlockedBy:` beside the fields the base format already reads:

```
- [ ] 6. Declared blockers and the frontier
  - Files: `src/checker/blockedby.js`, `test/checker/blockedby.test.js`
  - Outputs: `src/checker/blockedby.js`, `test/checker/blockedby.test.js`
  - Inputs: `src/markers.js`, `src/checker/graph.js`
  - _BlockedBy: 1, 5
  - _Type: backend_
  - _Requirements: 1.2, 1.3, 1.4_
  - _Tests: mvp_
```

- The value is a comma-separated list of task numbers of the same specification, or the word `none`.
- A block without the line declares nothing of its own; absent is not an error, because the wave order already
  implies the common case and a line that restates it is noise.
- **The brief** is `brief.md`, the light lane's primary artifact, whose grammar is owned by
  `specs/light-lane/contracts/brief.md`. It declares the same field with ids shaped `<spec>#<task>`, because a
  brief has one task and its meaningful dependencies are in other specifications: `_BlockedBy: store-admin#4`.
  This unit adds that one line to the brief grammar and nothing else of it.
- The declared set is added to the derived set. The derived set is what the base format already computes, and
  the plan reports the union under the one name `blockedBy`. A declared edge pointing at a later wave
  contradicts the order the file states, and a graph that contradicts itself is a critical finding.

### The frontier

The plan gains one key and each task gains one field. What it had, it keeps.

| Level | Before | After |
| --- | --- | --- |
| the plan object | `waves`, `tasks`, `next` | `frontier` is added; `next` keeps its base meaning |
| one task | `number`, `title`, `wave`, `state`, `blockedBy` (derived) | `blockedBy` becomes the union; `blockedByOpen` is added |

```json
{"event":"result","command":"plan","spec":"blocked-frontier","waves":[0,1,2],
 "tasks":[{"number":"3","title":"The frontier plan","wave":1,"state":"open",
           "blockedBy":["1","2"],"blockedByOpen":["2"]}],
 "frontier":["5"],"next":"5"}
```

- `blockedBy` is the union described above, always complete, so a reader never has to recompute it.
- `blockedByOpen` is the subset that is not done yet, so a blocked task says what it waits on.
- `frontier` is every open, non-manual task whose `blockedBy` is entirely done, in wave order and then by task
  number.
- `next` is the first entry of the frontier and keeps its base meaning; it is a key of the plan, never a command.
- **Ordering is numeric.** Every list of task numbers is sorted as integers, so `2` precedes `10`; a string sort
  would put `10` first and would break the byte-equality of two runs over the same tree.
- A manual task is never a frontier member, whatever its blockers; a code task blocked by an open manual task is
  reported with that dependency and is never dispatched.

The executor refuses a task whose declared blocker is open with `D_NOT_READY`, names the open ids and releases
the task. The base condition of that code — "wave predecessors are not all done" — is **extended** here to
declared blockers; the code, its refusal nature and its lack of an exit status are otherwise unchanged, and this
paragraph is the amendment of `contracts/delegation.md` for that one condition.

The base lifecycle rule is strengthened in one place: `claim` refuses a specification whose status is `draft`,
`grilled` or `approved` — that is, earlier than in progress — with `E_NOT_STARTED` and exit 1. A task cannot be
claimed before a branch is recorded, because the branch is where the work will land; creating the branch stays
outside the tool, as the base non-goals state.

### The specification order

The task graph gains one optional top-level key, beside `waves` and `after`:

```json
{
  "dependsOn": ["speclevel-mvp", "light-lane", "verb-surface"],
  "waves": [ { "id": 0, "tasks": ["1", "2"] } ],
  "after": { "2": ["1"] }
}
```

- `dependsOn` names specifications whose merge must precede this one's first wave; it is read by the conductor
  and validated by the check.
- An unknown name is `SPEC_DEP_UNKNOWN` at `critical`; a cycle among specifications is `SPEC_DEP_CYCLE` at
  `critical`. Both name the specification and the line of the key.
- **A valid graph is silent.** Its observable is the absence of a finding: the check prints nothing for it, and
  the order it states is read by the conductor from the file. A graph that is wrong is loud, which is the whole
  reason the field is validated rather than trusted.
- A graph without the key produces nothing, so a specification written before the field keeps its meaning. The
  `dependsOn` of a wave keeps its base meaning and is untouched.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| a task block | text | Its `_BlockedBy:`, its marker, its title, its wave |
| `brief.md` | text | The light lane's primary artifact, whose `_BlockedBy:` is read here |
| the wave graph | JSON | The waves, the `after` edges and the top-level `dependsOn` |
| the specification tree | files | Whether a named specification and task exist |
| the plan | object | Read by the executor after every finished task |

## Outputs

```js
// Readiness — one task in the plan
{ number: "3", title: "The frontier plan", wave: 1, state: "open",
  blockedBy: ["1", "2"], blockedByOpen: ["2"] }

// Plan — the object plan --json prints
{ waves: [0, 1, 2], tasks: [Readiness], frontier: ["5"], next: "5" }
```

Every list of task numbers is sorted numerically and every object has the same keys in the same order, so two
runs over the same tree print identical bytes.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `TASK_BLOCKED_BY_UNKNOWN` | critical | A declared blocker names a task that does not exist, or a brief names a specification or a task that does not exist |
| `TASK_BLOCKED_BY_SELF` | critical | A task declares itself as its own blocker |
| `TASK_BLOCKED_BY_CYCLE` | critical | The declared edges, together with the derived ones, close a cycle |
| `TASK_BLOCKED_BY_FORWARD` | critical | A declared blocker points at a task in a later wave |
| `SPEC_DEP_UNKNOWN` | critical | A top-level `dependsOn` names no specification under the specification root |
| `SPEC_DEP_CYCLE` | critical | The specification dependencies form a cycle |
| `E_NOT_STARTED` | exit 1 | `claim` targeted a specification whose status is `draft`, `grilled` or `approved` |
| `D_NOT_READY` | refusal, no exit code | The executor met a task whose declared blocker is open; it releases the task |
| `E_TASK_NOT_FOUND` | exit 2 | The named task number does not exist |
| `E_SPEC_NOT_FOUND` | exit 2 | No specification directory matches the name |
| `E_USAGE` | exit 2 | A missing argument or an unknown flag on `plan` or `claim` — the base behaviour, restated here because the unit touches both verbs |

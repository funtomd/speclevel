# Architecture: declared blockers and the frontier

## Overview

Two choices decide this unit.

**The declared set is added to the derived one, never instead of it.** The base already computes readiness from
the waves and the `after` edges; a declared blocker names an extra dependency, usually inside a wave or across
specifications. The plan reports one union under one name, so a reader never recomputes it and no task has two
readiness answers.

**Readiness is a plan question and a skill rule, not a check failure.** At authoring time a task is blocked by
an open task by design, so the checker validates only what is static: unknown ids, a self edge, a cycle, an edge
against the wave order. The plan reports the open subset and the executor refuses to start it. This keeps
`check` from being permanently red on a specification nobody has started.

## Components

```
src/
├── markers.js                  # + `_BlockedBy:` on a task block and on the light lane's brief
├── checker/
│   ├── blockedby.js            # declared blockers, cycles, forward edges
│   ├── deps.js                 # the top-level `dependsOn` of a graph
│   └── index.js                # + the two checkers wired into the report
└── commands/
    ├── plan.js                 # + blockedByOpen, frontier, and next as the first frontier entry
    └── claim.js                # + the started refusal
assets/skills/internal/
└── speclevel-execute/SKILL.md  # + the open-blocker refusal
```

Module boundaries are the base ones: the two checkers are pure over text and the graph object, the plan and the
claim read the disk, and the marker module stays the only parser of a task line.

## Data Model

```js
// Readiness — one task in the plan
{ number: "3", title: "The frontier plan", wave: 1, state: "open",
  blockedBy: ["1", "2"], blockedByOpen: ["2"] }

// Plan — the object plan --json prints
{ waves: [0, 1, 2], tasks: [Readiness], frontier: ["5"], next: "5" }

// SpecDeps — the top-level dependsOn of a graph
{ spec: "blocked-frontier", dependsOn: ["speclevel-mvp", "light-lane", "verb-surface"] }
```

Invariants:

- `blockedBy` is the union of the derived and the declared set; `blockedByOpen` is its intersection with the
  not-done set. Both are sorted **numerically**, so `2` precedes `10`, and both carry task numbers as strings,
  because a task's identity is its number.
- `frontier` follows wave order and then task number, which makes the byte-equality claim of R2.4 hold.
- `next` is the first entry of `frontier` and keeps its base meaning, so a serial worker and a parallel one read
  the same object. It is a key of the plan, not a command.
- A manual task is never a frontier member; a code task blocked by an open manual task carries that id in
  `blockedByOpen`.
- A brief's declared ids are `<spec>#<task>`; a task block's are bare task numbers of its own specification.

## Error Model

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `TASK_BLOCKED_BY_UNKNOWN` | critical | A declared blocker names no task, or a brief names a specification or task that does not exist |
| `TASK_BLOCKED_BY_SELF` | critical | A task declares itself |
| `TASK_BLOCKED_BY_CYCLE` | critical | The declared edges, with the derived ones, close a cycle |
| `TASK_BLOCKED_BY_FORWARD` | critical | A declared blocker points at a task in a later wave |
| `SPEC_DEP_UNKNOWN` | critical | A top-level `dependsOn` names no specification under the specification root |
| `SPEC_DEP_CYCLE` | critical | The specification dependencies form a cycle |
| `E_NOT_STARTED` | exit 1 | `claim` targeted a specification whose status is `draft`, `grilled` or `approved` |
| `D_NOT_READY` | refusal, no exit code | The executor met a task whose declared blocker is open; it releases the task |

`D_NOT_READY` is a skill refusal: the executor is an agent asset, the base contract gives its `D_` codes no
process exit status, and this unit keeps that shape. The base condition of the code — wave predecessors not all
done — is extended here to declared blockers, and the contract says so, so the two documents do not ship two
conditions for one code.

## CLI Surface

| Verb | Change in this unit |
| --- | --- |
| `plan <slug>` | the object gains `frontier`, each task gains `blockedByOpen`, and `blockedBy` widens to the union |
| `claim <slug> <n>` | refuses a specification that was never started, with `E_NOT_STARTED` and exit 1 |
| `check [<slug>]` | gains the four blocker findings and the two dependency findings; a valid graph stays silent |
| `next <slug>` | unchanged in this unit; it is the `verb-surface` verb that prints what `plan` gives the executor |

## Seams

### Seam 1: the plan, read by the executor

- **Interface.** `speclevel plan`, its `frontier` and `blockedByOpen`, the execution skill.
- **Catches.** A task started before its declared blocker landed, because the executor asks the plan and the
  plan reports the open ids.
- **Misses.** Two ready tasks whose file sets overlap, because readiness is a task dependency and never a file
  lock; a conductor that dispatches both pays for a merge conflict no check could have predicted.
- **Status.** confirmed

### Seam 2: the graph and the specification set

- **Interface.** `src/checker/deps.js`, the top-level `dependsOn`, the specification tree.
- **Catches.** A dependency that names no specification, and a cycle between specifications, because the tree is
  read through the port the base format defines.
- **Misses.** A dependency that is correct by name and stale in fact, because a name says nothing about whether
  the other specification's tasks are done; that is the conductor's read of the plan, not a checker's.
- **Status.** confirmed

## Contracts

- `contracts/frontier.md` — the declared blocker on a task block and on `brief.md`, the plan's shape with its
  four keys and six task fields, the two readiness refusals, the top-level `dependsOn` with its two findings,
  and the silence of a valid graph.

## Testing

| Level | Files | Proves |
| --- | --- | --- |
| Pure | `test/markers.test.js`, `test/checker/blockedby.test.js`, `test/checker/deps.test.js` | The field's grammar, the four blocker findings at their lines, the two dependency findings, and a graph without the field reporting nothing |
| Command | `test/commands/plan.test.js`, `test/commands/claim.test.js`, `test/commands/check-subset.test.js` | The frontier, the open subset, manual tasks, a brief's single task, numeric ordering, and the started refusal |
| Assets | `test/skill-execute.test.js` | The open-blocker refusal, the ids named, and the task released |
| Fixtures | `test/fixtures/blocked-by/`, `test/fixtures/spec-deps/`, `test/fixtures.test.js` | One fixture per new code, so the catalogue completeness test keeps passing |
| End to end | `test/e2e.test.js` | A blocked task is refused, released by a finished sibling, and dispatched without a wave boundary |

`mvp` throughout: one owning test per behaviour, boundaries enumerated, no fuzz and no golden files.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js plan blocked-frontier --json
```

Expected: `npm test` exits 0; `check` reports zero `critical` findings and exits 0, and this specification's own
graph resolves its three dependencies — `speclevel-mvp`, `light-lane` and `verb-surface` — by name; `plan`
prints one object whose `frontier` lists the ready tasks and whose `next` is its first entry. `next` the command
belongs to `verb-surface` and is not run here; the plan key is what this unit owns.

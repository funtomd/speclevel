# Architecture: {{name}}

How the behaviour in `intent.md` is built: the components that carry it, the data it keeps, the
failures it reports, the checks that prove it (and, for a project that has one, the command surface
it exposes), what it does to existing data. Every section opens with one example line, so the shape is
visible before it is filled.

## Components

| Component | Path | Responsibility |
| --- | --- | --- |
| example module | `src/example.js` | parses its input and returns a result; it touches no file of its own |

A module that reaches the outside world — the filesystem, the network, the clock, the process
environment — receives that access through a port, so every other module stays testable in memory.
Add one row per component; TODO until the table covers the whole tree.

```text
src/
├── example.js        # one line per module, the role in a few words
└── NEEDS CLARIFICATION
```

## Data Model

State what is stored, in which file or table, and which fields each record carries. Name the key,
the value types and what a second run finds after the first one wrote. A model that fits in one
sentence still gets that sentence.

## Error Model

| Code | Condition | Exit |
| --- | --- | --- |
| `E_CONFIG` | the configuration file is unparsable | 2 |

Every failure carries a code, a condition and an exit code: `0` success, `1` a check found a
problem, `2` the input or the environment is wrong. Add one row per refusal; FIXME until every
refusal in the code is listed here.

## Verification

| Command | Proves | When |
| --- | --- | --- |
| `npm test` | NEEDS CLARIFICATION: the behaviour the run proves | before every merge |

One row per check the project runs: the command, what passing it proves, and the moment it runs.
The test command belongs here, never in the command surface.

<!-- Optional: keep this section only when this project has a command line of its own. A project
that ships no CLI deletes this block and loses nothing; the checker requires no command surface.
## CLI Surface

| Command | Meaning | Exit |
| --- | --- | --- |
| `{{name}} run` | NEEDS CLARIFICATION: one row per command and flag | 0 |
-->

## Seams

Every boundary this work's tests sit on, one block per seam: the interface it sits on, what the
tests catch with it, and the blind spot the same seam can still produce. A seam whose status is
`unconfirmed` is a boundary nobody has agreed yet, so no test may be written against it.

### Seam 1: the command surface

- **Interface.** `{{name}} run`, the arguments it accepts and the one table they are read from.
- **Catches.** A call the table refuses, because the command and the check read one table.
- **Misses.** A caller that reads a field the table does not name; the seam ends at the table.
- **Status.** unconfirmed

A specification that writes no tests states the section in one line instead of a block — `none — <reason>` — with
the reason naming what makes every behaviour a unit test. Never write both.

## Data Impact

Which existing data this work reads, rewrites or deletes, and what a reader keeps after an upgrade.
Write that nothing outside the project directory is touched when that is the whole answer; the
section states the impact even when the impact is empty.

## Testing

| Layer | Where | What proves it |
| --- | --- | --- |
| unit | `test/example.test.js` | one test per behaviour, named after the requirement it covers |
| end to end | `test/cli.test.js` | the command form exercised through its real entry point |

Every behaviour a task marks as tested carries one owning test, and no behaviour is asserted by two
files.

## Contracts

Public interfaces live under `contracts/`, one file per domain. Every file is named here, and no
file is named that does not exist:

- `contracts/example.md` — the example interface: one operation, its inputs, its outputs and its
  error table.

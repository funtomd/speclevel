# Architecture: {{name}}

How the behaviour in `intent.md` is built. Refer to requirements by number; never restate a criterion.

## Components

| Component | Path | Responsibility |
| --- | --- | --- |
| example module | `src/example.js` | parses its input and returns a result |

```text
src/
├── example.js        # one line per module, the role in a few words
└── NEEDS CLARIFICATION
```

## Data Model

<!-- An enumeration of fields or values carries (bound: <path>) or (check: <proof>) beside it. -->

What is stored, where, and which fields each record carries.

## Error Model

| Code | Condition | Exit |
| --- | --- | --- |
| `E_CONFIG` | the configuration file is unparsable | 2 |

## Verification

| Command | Proves | When |
| --- | --- | --- |
| `npm test` | NEEDS CLARIFICATION: the behaviour the run proves | before every merge |

<!-- Optional: keep this section only when this project has a command line of its own.
## CLI Surface

| Command | Meaning | Exit |
| --- | --- | --- |
| `{{name}} run` | NEEDS CLARIFICATION: one row per command and flag | 0 |
-->

## Seams

### Seam 1: the command surface

- **Interface.** `{{name}} run`, the arguments it accepts and the table they are read from.
- **Catches.** A call the table refuses, because the command and the check read one table.
- **Misses.** A caller that reads a field the table does not name.
- **Status.** unconfirmed

When the work writes no tests, replace the block with the single line `none — <reason>`.

## Data Impact

Which existing data this work reads, rewrites or deletes, and what a reader keeps after an upgrade.

## Testing

| Layer | Where | What proves it |
| --- | --- | --- |
| unit | `test/example.test.js` | one test per behaviour, named after the requirement it covers |

## Contracts

One file per domain under `contracts/`, each named here in backticks; a specification that touches no interface leaves the directory empty. <!-- A name here is relative to this specification directory: contracts/<domain>.md, never specs/<slug>/contracts/<domain>.md. A (bound: <path>) elsewhere is a repository-root path: `specs/<slug>/contracts/<domain>.md`. -->

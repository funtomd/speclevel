# Contract: the specification format

## Interface

The block structure table every artifact is checked against.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `artifact` | file | The document to validate |

## Outputs

One finding per declared block that disagrees with its row.

## Errors

| Code | Condition |
| --- | --- |
| `E_SHAPE` | A block disagrees with the table |

## Notes

### Block structure per artifact

| Artifact | Block | Required | Identifier |
| --- | --- | --- | --- |
| `intent.md` | frontmatter | status, updated, revision | — |
| `intent.md` | requirement | heading, acceptance criteria, numbered item, check | `requirement:<n>` |
| `intent.md` | section | heading | — |
| `architecture.md` | section | heading | — |
| `contracts/*.md` | interface | interface, inputs, outputs, errors | — |
| `contracts/*.md` | error row | code, condition | `<code>` |
| `tasks.md` | task | marker, number, title, files, outputs, inputs, type, requirements, tests | `task:<n>` |
| `tasks.md` | graph | waves, id, tasks | graph |
| `grill.md` | question | heading, answer, change | — |
| `deviations.md` | entry | heading, task, status, evidence, change, why | — |

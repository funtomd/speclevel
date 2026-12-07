# Contract: payload schemas

## Interface

Every payload the CLI prints or reads has a declared schema, and the command validates its own output
against that schema before printing. A payload that does not match is `E_INTERNAL` with exit 2,
because a malformed payload is the tool's defect and never the caller's.

```js
// src/schema.js
export const SCHEMAS;                    // { [name]: Schema }
export function validate(name, value);    // { ok: true } | { ok: false, reason, path }
```

A schema declares three things and nothing more: the required keys, the type of each, and the allowed
values where a value is a closed set. There is no coercion: a number where a string is declared is a
mismatch, not a repaired payload.

## Inputs

| Schema | Produced by | Consumed by |
| --- | --- | --- |
| `report` | `check --json`, and the last line of `check --json` | the reviewing skill, CI |
| `plan` | `plan --json` | the execution skill |
| `bundle` | `context --json` | the execution skill and any delegation binding |
| `evidence` | `claim`, `done` | `context`, the drift check, the review |
| `runstate` | `check` while it runs | `status`, `check --watch` |
| `lifecycle` | the frontmatter of `intent.md` | `check`, the transition commands, the gate |
| `amendment` | `raise --kind amendment` | the amendment check, the delta review |

## Outputs

The schema table. Types are `string`, `integer`, `boolean`, `array`, `object` or `null`; a union is
written with `/`.

| Schema | Required keys | Allowed values |
| --- | --- | --- |
| `report` | `tool: string`, `version: string`, `ok: boolean`, `checked: array`, `global: array`, `summary: object`; `summary` holds `specs`, `tasks`, `critical`, `warn`, `info` as integers | `checked[].status` is one of the seven lifecycle states |
| `plan` | `command: string`, `spec: string`, `waves: array`, `tasks: array`, `next: string/null`, `drifted: array`; `tasks[]` holds `number`, `title`, `wave`, `state`, `blockedBy` | `state` is `ready`, `blocked` or `already-implemented` |
| `bundle` | `task: string`, `requirements: array`, `architecture: array`, `contracts: array`, `files: array`, `verification: object`; `verification` holds `commands: array` and `checks: array` | — |
| `evidence` | `task: string`, `owner: string`, `claimedAt: string`, `claimCommit: string/null`, `doneAt: string/null`, `files: array` | `task` is a decimal string |
| `runstate` | `command: string`, `startedAt: string`, `pid: integer`, `args: array` | `args[]` are strings |
| `lifecycle` | `status: string`, `updated: string`, `revision: integer` | `status` is one of the seven states; dates are `YYYY-MM-DD` |
| `amendment` | `status: string`, `revision: integer`, `affects: array`, `evidence: string` | `status` is `draft`, `approved`, `applied` or `rejected`; `affects` is non-empty |

A payload that carries an extra key the schema does not declare is valid — forward compatibility is
cheap — but a missing required key, a wrong type or a value outside its closed set is not.

## Errors

| Code | Condition |
| --- | --- |
| `report` | A `report` payload is missing a required key, has a wrong type, or reports a status outside the seven states |
| `plan` | A `plan` payload is missing `drifted`, or a task state is outside `ready`, `blocked`, `already-implemented` |
| `bundle` | A `bundle` payload is missing `verification.commands` or `verification.checks`, or a section is not an array |
| `evidence` | An `evidence` payload is missing `files`, or `task` is not a decimal string |
| `runstate` | A `runstate` payload is missing `pid`, or `pid` is not an integer |
| `lifecycle` | A `lifecycle` payload carries a status outside the seven states, a `revision` that is not an integer, or an `updated` that is not `YYYY-MM-DD` |
| `amendment` | An `amendment` payload carries an empty `affects`, a status outside the four, or a `revision` that is not an integer |

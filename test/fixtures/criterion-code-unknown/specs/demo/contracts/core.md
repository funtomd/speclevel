# Contract: core

## Interface

One command that refuses an invalid priority.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `priority` | string | The priority to validate |

## Outputs

The priority is kept or reset.

## Errors

| Code | Condition | Order | Exit |
| --- | --- | --- | --- |
| `E_INVALID_PRIORITY` | the priority is not low, normal or high | 1 | 2 |

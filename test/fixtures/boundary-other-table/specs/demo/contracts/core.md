# Contract: core

## Interface

One command prints the priority.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `priority` | string | the priority to show |

## Outputs

The priority.

## Errors

| Code | Condition | Order | Exit |
| --- | --- | --- | --- |
| `E_INVALID_PRIORITY` | not low, normal or high | 1 | 2 |

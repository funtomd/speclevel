# Contract: core

## Interface

| Symbol | Meaning |
| --- | --- |
| `count(state)` | Count the tasks |

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `state` | object | The task state to count |

## Outputs

A number of tasks.

## Errors

| Code | Condition | Order | Exit |
| --- | --- | --- | --- |
| `E_EMPTY` | the state is empty | 1 | 2 |

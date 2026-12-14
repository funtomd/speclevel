# Contract: core

## Interface

```js
export function later(state) {
  return state.rows.length;
}
```

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `state` | object | The state to count |

## Outputs

A number of rows.

## Errors

| Code | Condition |
| --- | --- |
| `E_EMPTY` | the state is empty |

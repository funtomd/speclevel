# Contract: example

One public interface per file. This file defines the example operation, the inputs a caller passes,
the outputs a caller may rely on and the failures a caller must handle.

## Interface

```js
// One exported function per contract. The signature is the promise, and a caller may rely on
// nothing beyond it.
export function example(input) {
  // TODO: one line per behaviour the caller may rely on.
  return { ok: true, value: input.value };
}
```

Name who calls this operation, why it is public, and what stays private behind it.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `value` | string | yes | the value the operation parses and returns unchanged |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `ok` | boolean | true when the operation accepted the input |
| `value` | string | the parsed value, present only when `ok` is true |

## Acceptance Matrix

| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |
| validation precedence | empty value is refused before parsing | (check: 1.1) |
| invalid input | padded value is trimmed before parsing | (observable: trimmed value) |
| ordering and independence | one value's change leaves siblings and order unchanged | (observable: unchanged value) |

## Errors

| Code | Condition | Order | Exit | Criterion |
| --- | --- | --- | --- | --- |
| `E_EMPTY_VALUE` | `value` is empty or missing | 1 | 2 | 1.1 |

<!-- A contract with no error condition keeps `## Errors` with one `none` row: | none | no error condition; always succeeds | 0 | -->

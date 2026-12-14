# Contract: core

One command prints an answer in Russian: Привет, это кириллическое предложение.

## Interface

One command.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `input` | string | The text to answer |

## Outputs

The answer.

## Errors

| Code | Condition | Order | Exit |
| --- | --- | --- | --- |
| `E_EMPTY` | the input is empty | 1 | 2 |

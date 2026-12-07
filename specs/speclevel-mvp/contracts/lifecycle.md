# Contract: specification lifecycle

## Interface

A specification carries its own state. The state lives in a YAML frontmatter block at the very top of
`intent.md`, so a reader learns where the work stands without opening another file, and so the state
travels with the spec through branches and merges.

```yaml
---
status: grilled
branch:
started:
shipped:
updated: 2026-12-06
---
```

Seven states, one direction. The ordinal is the only ordering that exists:

| Ordinal | State | Meaning |
| --- | --- | --- |
| 0 | `draft` | Written, not yet questioned |
| 1 | `grilled` | Every open question answered by the owner |
| 2 | `approved` | Passed a semantic review; dispatchable |
| 3 | `in-progress` | Task execution is under way on a named branch |
| 4 | `shipped` | The merged commit is recorded |
| 5 | `archived` | Frozen; skipped by default |
| 6 | `superseded` | Replaced by another specification; carries `superseded_by` |

Transitions are forward only. A transition to the current state is a no-op reported as `unchanged`;
a transition to a lower ordinal is refused. A state may be skipped by the generic `status` command
only when the target requires no field that the command cannot supply — in practice `in-progress`
needs a branch and `shipped` needs a commit, so those two are entered through `start` and `ship`.

The archive is a state, not a directory: an archived specification stays in `specs/<name>/`, because
a second location would break the single-root rule. `check` skips an archived specification unless
`--all` is given; its id still resolves at the reference scan.

The lifecycle describes the specification as a whole. The state of an individual task lives in its
marker inside `tasks.md` — unchecked, claimed, done — and is moved only by `claim`, `done` and
`release`. The two never contradict each other: a specification is `in-progress` while any of its
tasks is claimed, and `shipped` only after every task is done.

### Frontmatter fields

| Field | Type | Required | Written by |
| --- | --- | --- | --- |
| `status` | one of the seven states | always | `status`, `start`, `ship`, the scope-change lane |
| `branch` | string | from `in-progress` onward, except `archived` | `start` |
| `started` | ISO date | no | `start` |
| `shipped` | commit sha, `^[0-9a-f]{7,40}$` | when `status` is `shipped` | `ship` |
| `archived` | ISO date | when `status` is `archived` | the archive transition |
| `verdict` | `APPROVED`, `CHANGES REQUESTED` or `BLOCKED` | no | a review round |
| `reviewed` | ISO date | no | a review round |
| `blockers` | non-negative integer | no | a review round |
| `updated` | ISO date | always | every transition |
| `revision` | integer | always | `amend apply`, starting at 1 |
| `superseded_by` | spec slug | when `status` is `superseded` | the scope-change lane |

The review fields are written by the reviewing skill, never by a command: `check` and the transition
commands read them and refuse to act on an inconsistent value.

The supported YAML subset is flat: one `key: value` pair per line, no nesting, no lists, no quoting
rules beyond a single-line scalar. A frontmatter block that is absent, unterminated or unparsable is
reported as `LIFECYCLE_NO_FRONTMATTER` at `critical`.

An archived specification may have been shipped or abandoned, so `archived` requires no field beyond
`status`; a `shipped` value, when present, must still match the sha pattern.

### Transition guard

One guard serves all three commands:

1. read `status` from the frontmatter;
2. reject an unknown state, both as current and as target;
3. treat a target equal to the current state as a no-op `unchanged` with exit 0 and no write, unless
   the command carries a value that differs from the recorded one (a different `--branch` for
   `start`, a different `--commit` for `ship`), which is `E_TRANSITION`;
4. reject a target ordinal lower than the current one;
5. if the target is `in-progress` and `branch` is empty, refuse;
6. if the target is `shipped` and `shipped` is absent or malformed, refuse;
7. if the target is `archived`, refuse unless every task is done or manual, the mechanical check
   reports no `critical` finding, and `blockers` is absent or zero;
8. write the target state and `updated`, preserving every other field and every other line of the
   file byte for byte.

`start` additionally requires `--branch` and writes `branch` and `started`.
`ship` additionally requires a resolved commit sha and writes `shipped`, and it requires the current
state to be `in-progress`: a specification that was never started cannot be shipped.

## Inputs

| Input | Type | Source |
| --- | --- | --- |
| frontmatter block | text | First three or more lines of `intent.md`, opening and closing on `---` |
| target state | string | Second positional argument of `status`, or implied by `start` and `ship` |
| branch | string | `start --branch` |
| commit | string | `ship --commit`, or the sha that `ship --branch` resolves to |

## Outputs

The frontmatter block after a successful transition, with `status` and `updated` replaced and every
other byte of `intent.md` unchanged. The command prints `<name>: <from> -> <to>`; `--json` prints
`{ "command": "status", "name": "store-admin", "from": "grilled", "to": "approved" }`.

`check` reads the same block and reports the static invariants below. The transition guard itself
runs inside the command that performs the transition, because only that command knows the previous
state.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `LIFECYCLE_NO_FRONTMATTER` | critical | `intent.md` does not start with a frontmatter block, or the block never closes |
| `LIFECYCLE_UNKNOWN_STATUS` | critical | The `status` value is not one of the seven states, or is absent |
| `LIFECYCLE_NO_SUPERSEDED_BY` | critical | The status is `superseded` and `superseded_by` names no specification |
| `LIFECYCLE_NO_BRANCH` | critical | The status is `in-progress` or `shipped` and `branch` is empty |
| `LIFECYCLE_NO_COMMIT` | critical | The status is `shipped` and `shipped` is absent or does not match `^[0-9a-f]{7,40}$` |
| `LIFECYCLE_BAD_DATE` | warn | `started`, `updated` or `archived` is present and does not match `YYYY-MM-DD`, or `updated` is absent |
| `LIFECYCLE_UNKNOWN_VERDICT` | critical | `verdict` is present and is not `APPROVED`, `CHANGES REQUESTED` or `BLOCKED` |
| `LIFECYCLE_BAD_BLOCKERS` | critical | `blockers` is present and is not a non-negative integer |
| `E_ARCHIVE_BLOCKED` | exit 1 | The archive transition found an open task, a `critical` finding, or a non-zero `blockers` |
| `E_TRANSITION` | exit 1 | The target ordinal is lower than the current one, or `ship` is called on a specification that is not `in-progress` |
| `E_NO_BRANCH` | exit 2 | `status` targets `in-progress` with no recorded branch, or `start` is called without `--branch` |
| `E_NO_COMMIT` | exit 2 | `status` targets `shipped` with no recorded commit |
| `E_BAD_STATE` | exit 2 | The target state is not one of the six |
| `E_SPEC_NOT_FOUND` | exit 2 | No specification directory matches the name |

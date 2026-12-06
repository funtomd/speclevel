# Contract: findings and report

## Interface

The checker speaks in findings. A finding is the only currency between a checker and a command, and
the catalogue is the only place where a code and its severity are defined.

```js
// src/findings.js
export const CATALOGUE;                                  // CatalogueEntry[]
export function makeFinding(code, file, line, message);  // Finding
export function createReport();                          // Report, empty
export function addSpecResult(report, specPath, findings);
export function sortReport(report);                      // deterministic order
export function summarize(report);                       // { specs, critical, warn, info }
```

`makeFinding` takes the severity from the catalogue and ignores any severity passed by a caller, so
a checker cannot escalate its own advice.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `code` | string | A code from the catalogue; an unknown code is an internal defect |
| `file` | string | Path relative to the spec directory, for example `tasks.md` |
| `line` | integer or null | 1-based line number; `null` only for a finding about the spec as a whole |
| `message` | string | One sentence, no line breaks, no trailing period required |

## Outputs

```js
// Finding
{ code: "TASK_DUP_NUMBER", severity: "critical", file: "tasks.md", line: 23, message: "..." }

// Report
{
  tool: "speclevel",
  version: "0.1.0",
  ok: false,
  checked: [ { spec: "specs/store-admin", findings: [ /* Finding[] */ ] } ],
  summary: { specs: 1, critical: 2, warn: 3, info: 4 }
}
```

Ordering is part of the contract: `checked` by `spec` ascending, findings by `file`, then `line`
ascending with `null` first, then `code` ascending. The report carries no timestamp, no host name
and no absolute path, so two runs over the same tree produce byte-identical JSON.

Severity policy, applied uniformly:

- `critical` — the machine-readable contract of the specification is broken: a missing artifact, a
  duplicate or gap in numbering, an unknown reference, broken JSON, a cycle, a wave contradiction,
  an untestable criterion, a contract without a condition.
- `warn` — the specification is readable but incomplete: a missing section, a task without metadata,
  an uncovered requirement, an unassigned task, a block order that disagrees with the waves.
- `info` — advice with no action implied: status counters, a redundant edge, a skipped directory.

A ported finding class keeps its severity. In particular an uncovered requirement stays `warn`, so a
fixture that must prove exit code 1 uses a `critical` finding — a duplicate task number, not a
coverage gap.

One ported class changes level on purpose: the in-progress counter moves from `warn` to `info`,
because a claimed task is now a supported state with its own commands and its own owner record. The
class, the code and the counter survive; only the advice changed, from "you forgot to close it" to
"this is what is being worked on".

The format has no checklist artifact of its own. If a specification happens to carry
`checklists/*.md` with `CHK` items, the two checklist codes below still apply; otherwise they are
never emitted.

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| `SPEC_EMPTY` | warn | The spec directory holds none of `intent.md`, `architecture.md`, `tasks.md`, `grill.md` or a non-empty `contracts/` |
| `SPEC_OUTSIDE_ROOT` | critical | A specification artifact exists under a dot-directory of the project root other than `.git` |
| `SPEC_NAME_IGNORED` | info | A spec-shaped directory was skipped because its name starts with `_` or `.` |
| `REF_UNKNOWN_SPEC` | critical | A `spec: <name>` marker names no specification under `specs/` |
| `REF_ARCHIVED_SPEC` | warn | A `spec: <name>` marker names an archived specification |
| `REF_NONE_FOUND` | info | The reference scan with `--refs` found no marker |
| `LIFECYCLE_NO_FRONTMATTER` | critical | `intent.md` does not start with a frontmatter block, or the block never closes |
| `LIFECYCLE_UNKNOWN_STATUS` | critical | The `status` value is absent or is not one of the six lifecycle states |
| `LIFECYCLE_NO_BRANCH` | critical | The status is `in-progress` or `shipped` and `branch` is empty |
| `LIFECYCLE_NO_COMMIT` | critical | The status is `shipped` and `shipped` is absent or does not match `^[0-9a-f]{7,40}$` |
| `LIFECYCLE_BAD_DATE` | warn | `started` or `updated` does not match `YYYY-MM-DD` |
| `INTENT_MISSING` | critical | `intent.md` does not exist |
| `INTENT_NO_SCOPE` | warn | `intent.md` has no `## Scope` section |
| `INTENT_NO_NON_GOALS` | warn | `intent.md` has no `## Non-Goals` section |
| `INTENT_PLACEHOLDER` | critical | A line contains `NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME` or `???` |
| `INTENT_VAGUE_TERM` | info | A line contains a vague adjective and no digit |
| `INTENT_NONE_FOUND` | warn | No heading matches `### Requirement <N>: <title>` |
| `INTENT_NO_AC` | critical | A requirement has no numbered item under `#### Acceptance Criteria` |
| `INTENT_AC_UNTESTABLE` | critical | An acceptance criterion carries no `(check: ...)` reference |
| `ARCH_MISSING` | critical | `architecture.md` does not exist |
| `ARCH_MISSING_SECTION` | warn | One of the sections Components, Data Model, Error Model, CLI Surface, Testing is absent |
| `ARCH_UNREFERENCED_CONTRACT` | critical | A file in `contracts/` is not named in backticks in `architecture.md` |
| `ARCH_UNKNOWN_CONTRACT` | warn | `architecture.md` names a backticked `contracts/<name>.md` path that does not exist |
| `CONTRACTS_EMPTY` | critical | `contracts/` holds no `.md` file |
| `CONTRACT_MISSING_SECTION` | critical | A contract file lacks Interface, Inputs, Outputs or Errors |
| `CONTRACT_NO_ERROR_TABLE` | critical | The `## Errors` section holds no table row |
| `CONTRACT_BAD_TABLE` | critical | The error table header lacks `Code` or `Condition` |
| `CONTRACT_ERROR_NO_CONDITION` | critical | An error row leaves the Condition cell empty |
| `TASK_NO_TASKS` | warn | No line matches `- [ ] N. Title` |
| `TASK_DUP_NUMBER` | critical | A task number repeats |
| `TASK_NUMBER_GAP` | critical | The task numbering has a missing number below its maximum |
| `TASK_NO_FILES` | critical | A task block has no `Files:` line naming a path |
| `TASK_NO_REQUIREMENTS_REF` | warn | A task has no `_Requirements:` line with at least one identifier |
| `TASK_UNKNOWN_REQUIREMENT` | critical | A task references a requirement that `intent.md` does not define |
| `COVERAGE_UNCOVERED_REQUIREMENT` | warn | A requirement is referenced by no task |
| `TASK_MALFORMED_CHECKBOX` | warn | A checkbox line does not match the task grammar |
| `TASK_STATUS` | info | Counters of open, in-progress and done tasks |
| `TASK_IN_PROGRESS` | info | At least one task carries the `[~]` marker; a reported count of claimed work, not a defect |
| `TASK_NO_OWNER` | critical | A task is `[~]` and the task line records no owner |
| `TASK_STALE_OWNER` | warn | A task is `[ ]` or `[x]` and the task line still records an owner |
| `TASK_NO_TYPE` | warn | A task block has no `_Type:` line |
| `TASK_NO_TESTS` | warn | A task block has no `_Tests:` line |
| `GRAPH_NO_HEADING` | warn | The section `## Task Dependency Graph` is absent |
| `GRAPH_NO_JSON` | critical | No JSON object follows the heading |
| `GRAPH_UNCLOSED_JSON` | critical | Braces do not balance inside the graph JSON |
| `GRAPH_INVALID_JSON` | critical | The graph JSON does not parse |
| `GRAPH_UNKNOWN_TASK` | critical | A wave names a task number that does not exist |
| `GRAPH_TASK_IN_MULTIPLE_WAVES` | critical | A task appears in two waves |
| `GRAPH_TASK_UNASSIGNED` | warn | A task appears in no wave |
| `GRAPH_BLOCK_ORDER` | warn | The order of task blocks disagrees with the wave order |
| `GRAPH_AFTER_NOT_OBJECT` | critical | `after` is not an object |
| `GRAPH_AFTER_NOT_ARRAY` | critical | A value of `after` is not an array |
| `GRAPH_AFTER_UNKNOWN_TASK` | critical | `after` names a task number that does not exist |
| `GRAPH_AFTER_SELF` | critical | A task is declared after itself |
| `GRAPH_AFTER_CONTRADICTS_WAVES` | critical | An `after` edge points forward in the wave order |
| `GRAPH_AFTER_CYCLE` | critical | The `after` edges form a cycle |
| `GRAPH_AFTER_REDUNDANT` | info | An `after` edge is already implied by the wave order |
| `GRAPH_WAVE_UNKNOWN_DEPENDS_ON` | warn | `dependsOn` names a wave absent from this file |
| `GRAPH_WAVE_CYCLE` | critical | The `dependsOn` edges form a cycle |
| `GRILL_MISSING` | critical | `grill.md` does not exist |
| `GRILL_TOO_FEW` | critical | `grill.md` holds fewer than three answered questions |
| `GRILL_UNANSWERED` | critical | A question has an empty answer or carries a placeholder marker |
| `GRILL_NO_CHANGE` | warn | A question has no `Change.` paragraph |
| `CHECKLIST_OPEN_ITEMS` | warn | `checklists/*.md` carries unchecked `CHK` items |
| `CHECKLIST_ALL_DONE` | info | Every `CHK` item is checked |

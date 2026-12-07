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
export function addGlobalFindings(report, findings);     // project-level results
export function sortReport(report);                      // deterministic order
export function summarize(report);                       // { specs, critical, warn, info }
```

`makeFinding` takes the severity from the catalogue and ignores any severity passed by a caller, so
a checker cannot escalate its own advice.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `code` | string | A code from the catalogue; an unknown code is an internal defect |
| `file` | string | Path relative to the spec directory, or to the project root for a global finding |
| `line` | integer or null | 1-based line number; `null` only for a finding about a whole artifact |
| `message` | string | One sentence, no line breaks, no trailing period required |
| `block` | string or null | The block identifier the finding came from, as declared in `contracts/spec-format.md` |

## Outputs

```js
// Finding
{ code: "TASK_DUP_NUMBER", severity: "critical", file: "tasks.md", line: 23,
  block: "task:7", message: "..." }   // block is the identifier of the block the finding came from, or null

// Report — the only object `--json` may emit as its final line
{
  tool: "speclevel",
  version: "0.1.0",
  ok: false,                       // true exactly when summary.critical === 0
  checked: [ { spec: "specs/store-admin", status: "grilled", findings: [ /* Finding[] */ ] } ],
  global:  [ /* Finding[] for results that belong to no spec: SPEC_OUTSIDE_ROOT, REF_*, SPEC_EMPTY */ ],
  summary: { specs: 1, tasks: 38, critical: 2, warn: 3, info: 4 }
}
```

`summary.tasks` is the number of task lines the check saw, so the review's opening line
`check: <n> tasks, <c> critical` reads its two numbers from the report instead of counting on its own.

`checked[]` carries `status` because a skipped specification is visible in the report without being
validated: a `draft` or `archived` spec appears with an empty `findings` array while `--all` is
absent. `global[]` is the bucket for every result that belongs to no spec directory — a specification
artifact found under an agent directory, a source-reference marker, or a directory that is not a
specification at all. `summary` counts `checked[]` and `global[]` together, and `summary.specs`
counts only validated specifications.

Ordering is part of the contract: `checked` by `spec` ascending, findings by `file`, then `line`
ascending with `null` first, then `code` ascending; `global` follows the same finding order. The
report carries no timestamp, no host name and no absolute path, so two runs over the same tree
produce byte-identical JSON.

Severity policy, applied uniformly:

- `critical` — the machine-readable contract of the specification is broken: a missing artifact, a
  duplicate or gap in numbering, an unknown reference, broken JSON, a cycle, a wave contradiction,
  an untestable criterion, a contract without a condition, a claimed task without an owner.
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

The placeholder markers are `NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME` and `???`. The list is
fixed in the catalogue and in `contracts/spec-format.md`; a checker may not extend it locally.

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| `SPEC_EMPTY` | warn | The checked directory holds none of the artifact kinds |
| `SPEC_OUTSIDE_ROOT` | critical | A specification artifact exists under a dot-directory of the project root other than `.git` |
| `SPEC_NAME_IGNORED` | info | A spec-shaped directory was skipped because its name starts with `_` or `.` |
| `REF_UNKNOWN_SPEC` | critical | A `spec: <name>` marker names no specification under `specs/` |
| `REF_ARCHIVED_SPEC` | warn | A `spec: <name>` marker names an archived specification |
| `REF_NONE_FOUND` | info | The reference scan with `--refs` found no marker |
| `LIFECYCLE_NO_FRONTMATTER` | critical | `intent.md` does not start with a frontmatter block, or the block never closes |
| `LIFECYCLE_UNKNOWN_STATUS` | critical | The `status` value is absent or is not one of the seven lifecycle states |
| `LIFECYCLE_NO_SUPERSEDED_BY` | critical | The status is `superseded` and `superseded_by` names no specification |
| `LIFECYCLE_NO_BRANCH` | critical | The status is `in-progress` or `shipped` and `branch` is empty |
| `LIFECYCLE_NO_COMMIT` | critical | The status is `shipped` and `shipped` is absent or does not match `^[0-9a-f]{7,40}$` |
| `LIFECYCLE_BAD_DATE` | warn | `updated` is absent, or `started`, `updated` or `archived` does not match `YYYY-MM-DD` |
| `LIFECYCLE_UNKNOWN_VERDICT` | critical | `verdict` is present and is not `APPROVED`, `CHANGES REQUESTED` or `BLOCKED` |
| `LIFECYCLE_BAD_BLOCKERS` | critical | `blockers` is present and is not a non-negative integer |
| `GATE_NOT_APPROVED` | critical | `check --gate` found a specification touched by the diff whose status is neither `approved` nor `shipped` |
| `GATE_OPEN_BLOCKERS` | critical | `check --gate` found a gated specification with `blockers` above zero |
| `INTENT_MISSING` | critical | `intent.md` does not exist |
| `INTENT_NO_SCOPE` | warn | `intent.md` has no `## Scope` section |
| `INTENT_NO_NON_GOALS` | warn | `intent.md` has no `## Non-Goals` section |
| `INTENT_PLACEHOLDER` | critical | A line contains a placeholder marker from the fixed list |
| `INTENT_VAGUE_TERM` | info | A line contains a word from the vague-term list in `contracts/spec-format.md` and no digit |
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
| `TASK_NO_TASKS` | warn | `tasks.md` contains no task line at all, whatever its marker |
| `TASK_DUP_NUMBER` | critical | A task number repeats |
| `TASK_NUMBER_GAP` | critical | The task numbering has a missing number below its maximum |
| `TASK_NO_FILES` | critical | A task block has no `Files:` line naming a path |
| `TASK_NO_REQUIREMENTS_REF` | warn | A task has no `_Requirements:` line with at least one identifier |
| `TASK_UNKNOWN_REQUIREMENT` | critical | A task references a requirement that `intent.md` does not define |
| `COVERAGE_UNCOVERED_REQUIREMENT` | warn | A requirement is referenced by no task |
| `TASK_MALFORMED_CHECKBOX` | warn | A checkbox line does not match the task grammar |
| `TASK_STATUS` | info | Counters of open, claimed and done tasks |
| `TASK_IN_PROGRESS` | info | At least one task carries the `[~]` marker; a reported count of claimed work, not a defect |
| `TASK_NO_OWNER` | critical | A task is `[~]` and the task line records no owner |
| `TASK_STALE_OWNER` | warn | A task is `[ ]` or `[x]` and the task line still records an owner |
| `TASK_NO_TYPE` | warn | A task block has no `_Type:` line |
| `TASK_NO_TESTS` | warn | A task block has no `_Tests:` line |
| `TASK_EVIDENCE_MISSING` | warn | A task is marked done and no `evidence/<task>.json` exists for it |
| `TASK_ALREADY_IMPLEMENTED` | warn | A task is open and every path in its `Outputs:` already exists in the working tree |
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
| `REVIEW_ROUND_OUT_OF_ORDER` | critical | `review.md` lists a round whose number is not greater than the previous one |
| `REVIEW_ROUND_NO_VERDICT` | critical | A review round carries no verdict line |
| `REVIEW_ROUND_INCOMPLETE` | warn | A review round heading carries no date, or the round names no agent |
| `PRINCIPLES_MISSING` | warn | `principles.md` is absent at the repository root |
| `PRINCIPLE_COUNT` | warn | `principles.md` holds fewer than five or more than nine rules |
| `PRINCIPLE_NO_CHECK` | critical | A rule has no `Check:` line |
| `PRINCIPLE_UNKNOWN_CHECK` | critical | A `Check:` line names an unknown mechanical id, or a review rule carries no question |
| `PRINCIPLE_VIOLATED` | critical | A mechanical principle's check failed |
| `DERIVED_MISMATCH` | critical | A stated count of tasks, waves, principles, contracts or finding codes differs from the counted one |
| `TASK_NO_IO` | critical | A task block declares no `Outputs:` or no `Inputs:` |
| `TASK_DUPLICATE_OUTPUT` | critical | Two tasks declare the same output path |
| `GRAPH_FORWARD_CONSUMPTION` | critical | A task consumes a path another task outputs in a later wave, or in the same wave without an `after` edge |
| `GRAPH_UNOWNED_INPUT` | warn | A task consumes a path that no task outputs and no repository file provides |
| `AMENDMENT_NO_EVIDENCE` | critical | An amendment carries no `evidence`, or an empty one |
| `AMENDMENT_BAD_STATUS` | critical | An amendment's `status` is outside `draft`, `approved`, `applied`, `rejected` |
| `AMENDMENT_BAD_ID` | critical | An amendment's file name does not match `NNN-<slug>.md` |
| `AMENDMENT_UNKNOWN_REVISION` | critical | An amendment's `revision` is not the specification's current revision |
| `AMENDMENT_NO_AFFECTS` | critical | An amendment names no task and no contract id in `affects` |
| `AMENDMENT_UNKNOWN_TASK` | critical | `affects` names a task number that `tasks.md` does not define |
| `DEVIATION_OUT_OF_LANE` | warn | A deviation names a contract path or a requirement identifier, so the change belonged to the amendment lane |
| `STRUCTURE_UNDECLARED` | critical | An artifact kind is present with no structural row in `contracts/spec-format.md` |
| `BLOCK_MALFORMED` | critical | A block lacks a required element or carries one its declared structure does not allow |

The `GRAPH_*` family above is defined by this table and by nothing else; a count of it belongs to the
checker, not to a sentence.

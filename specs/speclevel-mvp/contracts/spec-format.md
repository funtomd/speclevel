# Contract: specification format

## Interface

A specification is a directory `specs/<name>/` at the repository root. It contains the artifact
kinds below:

| Path | Holds |
| --- | --- |
| `intent.md` | Frontmatter with the lifecycle state, then what the product is and why, the wish, scope, non-goals, out of scope, numbered requirements |
| `architecture.md` | Components, data model, error model, CLI surface, data impact, testing strategy — the "how" |
| `contracts/<domain>.md` | One public interface per file: interface, inputs, outputs, error table |
| `tasks.md` | Numbered tasks with file lists and metadata, plus the wave graph |
| `grill.md` | Every question asked before the spec, the owner's answer, what it changed |
| `review.md` | One section per review round: number, date, agent, model, blockers as `file:line`, verdict |
| `deviations.md` | One entry per deviation: a local implementation choice that changed no observable behaviour |
| `amendments/NNN-<slug>.md` | One amendment per change that touches a criterion, a contract field, an error code, a boundary or a non-goal |

`specs/` is the only directory where these artifacts may live. A specification artifact found under
any dot-directory of the project root, other than `.git`, is a defect reported as
`SPEC_OUTSIDE_ROOT`. An agent directory such as `.opencode/`, `.claude/` or `.codex/` may hold agent
configuration — instruction files, skills, agent profiles — and never a specification.

Two transient files live beside the artifacts and are not artifacts: `.run.json` (the lock and run
header) and `.run.jsonl` (the stage event log). Both are ignored by `check`, both matter only while a
run is alive, and both are listed in `.gitignore`.

`evidence/<task>.json` holds what a task actually did: the owner, the claim time and commit, the done
time, and the files the task touched. It is written by `claim` and `done`, never by hand, and it is
the only source of a task's real file scope.

### `intent.md` grammar

The file opens with a YAML frontmatter block delimited by `---` on the first line and on a later
line. The block is flat: `key: value`, one pair per line. The lifecycle fields and their rules are
defined in `contracts/lifecycle.md`.

After the frontmatter:

- a `## Scope` section is required;
- a `## Non-Goals` section is required;
- a `## Out of Scope` section is optional;
- requirements are headings `### Requirement <N>: <title>`, numbered from 1 without gaps;
- each requirement carries a `#### Acceptance Criteria` subsection with numbered items `1. ...`,
  `2. ...`;
- every acceptance criterion names the check that can fail it as `(check: <reference>)`, where the
  reference is a test path, a command or a CI job. A criterion without that reference is a wish and
  is reported as `INTENT_AC_UNTESTABLE`.

Two fixed word lists drive two findings, and neither may be extended inside a checker:

- **placeholder markers** — `NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME`, `???`; any occurrence in
  `intent.md` or in a `grill.md` answer is `INTENT_PLACEHOLDER` or `GRILL_UNANSWERED` at `critical`.
- **vague terms** — twenty-five tokens. The sixteen Russian ones are written as Unicode escapes so
  this file stays ASCII, as principle 9 requires; the implementation stores them in the same
  escaped form, and the English nine are listed as written. A line that contains one of them and
  no digit is `INTENT_VAGUE_TERM` at `info`, once per line at most.
  `\u0431\u044B\u0441\u0442\u0440\u043E`, `\u0431\u044B\u0441\u0442\u0440\u044B\u0439`,
  `\u0431\u044B\u0441\u0442\u0440\u0430\u044F`, `\u0431\u044B\u0441\u0442\u0440\u043E\u0435`,
  `\u043D\u0430\u0434\u0451\u0436\u043D\u043E`, `\u043D\u0430\u0434\u0451\u0436\u043D\u044B\u0439`,
  `\u043D\u0430\u0434\u0451\u0436\u043D\u0430\u044F`, `\u0443\u0434\u043E\u0431\u043D\u043E`,
  `\u0443\u0434\u043E\u0431\u043D\u044B\u0439`, `\u0438\u043D\u0442\u0443\u0438\u0442\u0438\u0432\u043D\u043E`,
  `\u043C\u0430\u0441\u0448\u0442\u0430\u0431\u0438\u0440\u0443\u0435\u043C\u043E`, `\u043C\u0430\u0441\u0448\u0442\u0430\u0431\u0438\u0440\u0443\u0435\u043C\u044B\u0439`,
  `\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E`, `\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439`,
  `\u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E`, `\u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u044B\u0439`,
  `fast`, `robust`, `intuitive`, `seamless`, `scalable`, `secure`, `efficient`,
  `user-friendly`, `performant`.

### `tasks.md` grammar

```
- [ ] 7. Imperative title
  - Files: `src/checker/tasks.js`, `test/checker/tasks.test.js`
  - Detail lines.
  - _Type: backend_
  - _Requirements: 7.1, 7.2_
  - _Tests: yes_
```

- The task line starts in column 0 and matches `- [ ] N. Title`; the marker is one of ` `, `~`, `x`,
  and an optional `*` between the marker and the number marks an optional task. Any other character
  in the brackets is `TASK_MALFORMED_CHECKBOX`.
- The marker is the task state: ` ` unchecked, `~` claimed, `x` done. A claimed task line ends with
  `<!-- owner: <id> -->`; the `claim`, `done` and `release` commands are its only writers, and
  `check` reports a claimed task without an owner as `TASK_NO_OWNER` at `critical`, and an owner left
  on an unchecked or done task as `TASK_STALE_OWNER` at `warn`. Task state is independent of the
  specification lifecycle: a spec is `in-progress` while any of its tasks is claimed.
- A title that begins with `[M]` marks manual work — an external account, a human signature, a
  production switch that no agent may perform. A manual task is never claimed, completed or released
  by an agent, it may stay open indefinitely, and any task that depends on it is blocked for as long
  as it stays open. Archive treats it as done-or-acceptable.
- The task block is every following line up to the next task line or the next `## ` heading.
- `Files:` is required and names at least one path; a task without it is reported as
  `TASK_NO_FILES` at `critical`.
- `_Type:` is one of `backend`, `ui`, `docs`.
- `_Tests:` is one of `yes`, `no`, `mvp`, with these meanings: `yes` — locked behaviour, covered by
  owning tests and regression-sensitive; `mvp` — one owning test per behaviour, no fuzz and no golden
  files; `no` — no test file for this task at all.
- `_Requirements:` is a comma-separated list of identifiers shaped `N.M`, where the part before the
  dot is a requirement number from `intent.md` and the part after may carry a lowercase letter.
- `Outputs:` names every path the task creates or rewrites, and `Inputs:` names every path or artifact
  it consumes; both are required, and the word `none` stands for an empty list. A task block without
  either is `TASK_NO_IO` at `critical`. The pair is what makes forward consumption checkable: a task
  may not consume a path that another task outputs later, and two tasks may not claim the same output.

### Derived counts

A number that describes a list is never typed. It is either written as a reference — "see the
catalogue", "the waves below" — or stated in the plain form `<n> tasks`, `<n> waves`, `<n> principles`,
`<n> contracts`, `<n> finding codes`, which the checker recomputes and compares. A mismatch is
`DERIVED_MISMATCH` at `critical`, naming the file, the line and both numbers.

A subset has no single source of truth — the number of `GRAPH_*` codes, of mechanical principles, of
tools in a family — so a subset is always referenced and never counted.

The check reads the specification's own artifacts and nothing else: `intent.md`, `architecture.md`,
`contracts/*.md`, `tasks.md`, `grill.md`, `review.md`. A sample in a README, an example under
`examples/`, and a sentence in a hook are outside its scope, because they describe a different tree.

A `Mode:` line at the top of `tasks.md` declares the test policy of the whole specification, and it
is one of two values: `stabilize` — every behaviour gets an owning test and coverage is a first-class
task; `experiment` — tasks write no new tests, and an existing test that goes red on an intended
behaviour change is quarantined rather than rewritten. Only the presence of `_Tests:` is validated;
the mode is read by the execution skill, not by the checker.

### `## Task Dependency Graph`

The section is followed by a single JSON object:

```json
{
  "waves": [ { "id": 0, "tasks": ["1", "2"], "dependsOn": [0] } ],
  "after": { "9": ["8"] }
}
```

- `waves[].id` is unique; `waves[].tasks` lists existing task numbers; a task belongs to exactly one
  wave.
- A task in wave `N` may start only after every task in the waves listed in `dependsOn`, and after
  every earlier wave when `dependsOn` is absent.
- `after` states intra-wave order: `"9": ["8"]` means task 9 may not start before task 8.
- The order of the task blocks in the file must agree with the wave order.

### `contracts/<domain>.md` grammar

Four level-two sections are required, in any order: `## Interface`, `## Inputs`, `## Outputs`,
`## Errors`. The `## Errors` section holds one or more Markdown tables; every table header includes
the columns `Code` and `Condition`, and every row states a non-empty condition.

### `grill.md` grammar

Each question is a level-three heading `### Q<N>. <text>`, followed by a paragraph that starts with
`**Answer.**` and a paragraph that starts with `**Change.**`. An answer is non-empty and carries no
placeholder marker.

### `review.md` grammar

Each round is a level-two heading `## Round <N> — <date> — <agent> on <model>`, followed by a
verdict line and an optional blocker list:

```markdown
## Round 2 — 2026-12-06 ~21:08 — `spec-review` on `<model id>`

**Verdict: CHANGES REQUESTED** · 12 blockers · 14 non-blockers · 6.4 min

1. `tasks.md:197` — a task installs a skill whose payload a later wave creates — move the payload
   into an earlier wave.
```

Round numbers increase strictly, an earlier round is never edited, the heading carries the date and
the agent, and the block carries one verdict line of the form `**Verdict: <V>**` where `<V>` is
`APPROVED`, `CHANGES REQUESTED` or `BLOCKED`. Everything after the verdict line is free prose.

### The three lanes

A change found mid-flight takes one of three routes, and the route is decided by **what** changed,
never by who raised it:

| Lane | What changed | Artifact | Gate |
| --- | --- | --- | --- |
| Deviation | An implementation choice inside an existing contract; no observable behaviour changes | `deviations.md`, appended | None |
| Amendment | An acceptance criterion, a contract field, an error code, a boundary or a non-goal | `amendments/NNN-<slug>.md` | The amendment's delta only |
| Scope change | A task or a unit should not exist, or is missing | A new specification; the old one becomes `superseded` with `superseded_by` | The new specification's own gates |

The tool names responsibilities, never roles: whoever finds a change raises it, whoever owns the
specification decides the lane and writes the amendment. Nothing in the format assumes how many
actors exist, or that an actor is an agent.

### `deviations.md` grammar

```markdown
## D1 — 2026-12-07

- task: 12
- evidence: `src/checker/tasks.js:41` — the upstream field is absent
- change: read the field defensively
- why: the contract already allows an absent field
```

Each entry is a level-two heading `## D<N> — <date>` followed by five lines: `task`, `status`
(`open` or `accepted`), `evidence`, `change`, `why`. An `open` entry blocks the task it names from
closing; `accepted` is the acknowledgement that unblocks it. An entry records a choice, never a rule: if it changes what a caller observes, it
belongs in an amendment instead and is reported as `DEVIATION_OUT_OF_LANE` at `warn`.

### `amendments/NNN-<slug>.md` grammar

```markdown
---
status: draft
revision: 3
affects: 12, 14, contracts/cli.md#check-errors
evidence: src/cli.js:88 — the table cannot express the refusal
---

# Amendment 001: the exit table needs a refusal code

## Fragments

### `contracts/cli.md` — `speclevel check` errors

- add row: `E_RUN_ACTIVE` …

## New tasks

- [ ] 41. Emit the new refusal
  - Files: …
```

- `NNN` is a zero-padded sequence starting at `001`; the slug is lowercase and hyphenated.
- `status` is one of `draft`, `approved`, `applied`, `rejected`.
- `revision` names the specification revision the amendment applies to.
- `affects` lists task numbers and contract ids (`contracts/<file>.md#<anchor>`); at least one entry
  is required, and every task number must exist.
- `evidence` states a `file:line` or a command output that proves the need. It is part of the
  artifact, not a note beside it: a delta review reads the evidence instead of rediscovering the
  facts, and an amendment without it is invalid.
- `## Fragments` names the exact text it changes; `## New tasks`, when present, uses the task
  grammar so `amend apply` can append the tasks and rewrite the graph.

### Block structure per artifact

`check` validates every file as a whole and every block inside it on its own, so a malformed block is
reported where it sits instead of hiding behind its neighbours. A finding that comes from a block
names the block kind and its identifier as well as the file and the line.

| Artifact | Block kind | Required elements | Identifier |
| --- | --- | --- | --- |
| `intent.md` | frontmatter | `status`, `updated`, `revision` | — |
| `intent.md` | requirement | heading `### Requirement <N>:`, a `#### Acceptance Criteria` subsection, at least one numbered item, every item carrying `(check: …)` | `requirement:<N>` |
| `architecture.md` | section | a `## ` heading whose name is one of the declared sections | `section:<name>` |
| `contracts/*.md` | interface | the four level-two sections Interface, Inputs, Outputs, Errors | `interface` |
| `contracts/*.md` | error row | `Code` and `Condition`, both non-empty | `error:<code>` |
| `tasks.md` | task | marker, number, title, `Files:`, `Outputs:`, `Inputs:`, `_Type:`, `_Requirements:`, `_Tests:` | `task:<n>` |
| `tasks.md` | graph | one JSON object with `waves`, each wave holding `id` and `tasks` | `graph` |
| `grill.md` | question | heading `### Q<N>.`, an `**Answer.**` paragraph, a `**Change.**` paragraph | `grill:Q<N>` |
| `review.md` | round | heading `## Round <N> — <date> — <agent>`, one `**Verdict: <V>**` line | `review:<N>` |
| `deviations.md` | entry | heading `## D<N> — <date>`, `task`, `status`, `evidence`, `change`, `why` | `deviation:<N>` |
| `amendments/*.md` | frontmatter | `status`, `revision`, `affects`, `evidence` | — |
| `amendments/*.md` | fragment | a `### \`<file>\`` subsection under `## Fragments` naming the text it changes | `fragment:<file>` |

An artifact kind that appears with no row in this table is `STRUCTURE_UNDECLARED` at `critical`; a
block that lacks a required element, or carries an element the table does not allow, is
`BLOCK_MALFORMED` at `critical`. The table is the contract: adding a block kind means adding a row and
a fixture, and a checker may not invent one.

### Block skeletons

Every block kind in the structure table has a skeleton under `assets/blocks/<kind>.md`, holding every
required element with a placeholder marker where an author must write. The skeletons are the shape the
tool hands out; the file templates carry the same shapes for a whole file, and a block is added from
its skeleton rather than typed from memory.

`speclevel add <spec> <kind>` appends the skeleton at the place that kind belongs and owns the number
where the kind is numbered. The author never types a number:

| Kind | Placement | Number |
| --- | --- | --- |
| `requirement` | end of the requirements in `intent.md` | next requirement number |
| `task` | end of the named wave's task section; `--wave` is required | next free task number |
| `contract` | new `contracts/<domain>.md` from the interface skeleton | — |
| `error-code` | last row of the `## Errors` table of `contracts/<domain>.md` | the `--code` given |
| `question` | end of `grill.md` | next question number |
| `round` | end of `review.md` | next round number |
| `deviation` | end of `deviations.md` | next deviation number |
| `fragment` | under `## Fragments` of the named amendment | — |

A numbered kind updates the numbering and, for a task, the wave graph in the same write, so the number
exists in both places or in neither.

### Template tokens

A template may contain `{{name}}` and `{{date}}`. Substitution is a single pass: `{{name}}` becomes
the spec slug, `{{date}}` becomes an ISO date. Any other `{{...}}` token is left as written.

## Inputs

| Input | Type | Source |
| --- | --- | --- |
| `specsDir` | string | `--specs-dir` flag, then `.speclevel/config.json`, then `specs` |
| `target` | string or absent | positional argument of `check` |
| `--all` | flag | Validate drafts and archived specifications too |
| specification files | text | Read from disk by the `check` command |

Discovery rules:

- a directory is a specification when its name does not start with `_` or `.` and it holds one of
  `intent.md`, `architecture.md`, `tasks.md`, `grill.md`, `review.md`, `deviations.md`, an `amendments/` file or a non-empty `contracts/`;
- a directory whose name starts with `_` or `.` is never a specification: `specs/_template/` exists
  to be copied, not checked, and is reported only as `SPEC_NAME_IGNORED` at `info`;
- a specification whose status is `draft` or `archived` is skipped unless `--all` is given; a
  directory that holds artifacts but no recognizable frontmatter is still validated, because the
  defect is what it reports;
- a checked directory that holds no artifact at all is `SPEC_EMPTY` at `warn`;
- every dot-directory of the project root except `.git` is scanned for misplaced specification
  artifacts.

### Source references

Code refers to a specification by a stable id written as a comment marker anywhere in a source file:

```
// spec: store-admin
```

The marker is `spec:` followed by a space and a slug. With `--refs`, `check` scans the project,
skipping `.git/`, `node_modules/`, `specs/` and dot-directories, and resolves every id against the
specification set:

- an id with no matching directory is `REF_UNKNOWN_SPEC` at `critical`;
- an id that matches an archived specification is `REF_ARCHIVED_SPEC` at `warn`;
- a scan that finds no marker reports `REF_NONE_FOUND` at `info`.

## Outputs

A parsed `SpecModel`:

```js
{
  dir: "specs/store-admin",
  lifecycle: { status, branch, started, shipped, updated },
  intent:  { requirementIds: Map<string, { title, criteriaCount }> },
  architecture: { contractRefs: string[] },
  contracts: [ { file: "contracts/cli.md", errorRows: [{ code, condition }] } ],
  tasks:   { items: Map<string, { files: string[], type, tests, refs: string[] }>, order: string[] },
  grill:   { questions: [ { id, answered: boolean, hasChange: boolean } ] },
  review:  { rounds: [ { number, date, agent, model, verdict, blockers: string[] } ] }
}
```

Findings produced from this model follow `contracts/findings.md`.

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| `SPEC_EMPTY` | warn | The checked directory holds none of the artifact kinds |
| `SPEC_OUTSIDE_ROOT` | critical | A specification artifact exists under a dot-directory of the project root other than `.git` |
| `SPEC_NAME_IGNORED` | info | A spec-shaped directory was skipped because its name starts with `_` or `.` |
| `REF_UNKNOWN_SPEC` | critical | A `spec: <name>` marker names no specification under `specs/` |
| `REF_ARCHIVED_SPEC` | warn | A `spec: <name>` marker names an archived specification |
| `REF_NONE_FOUND` | info | The reference scan found no marker |

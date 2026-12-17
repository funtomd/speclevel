---
kind: heavy
evidence: optional
source:
status: draft
branch:
started:
shipped:
archived:
verdict:
reviewed:
blockers:
updated: {{date}}
---

<!-- a light specification has no intent. Exact skeleton: replace every placeholder marker below. -->

<!-- Opt-in: keep a `## Fact Register` only for a high-risk or contract-heavy specification (public
API/DTO/events, database schema or migrations, money, auth, permissions, concurrency, data deletion);
it is off by default for ordinary features and light briefs. Where kept, anchor every fact by file and
symbol/token, not by line number: the `source` column names `path#<symbol>` (for example
`src/cli.js#parseArgs`), `cmd: <command>`, `grill: Q<n>` or `unknown: <reason>`, and the `fact` column
backticks the token the checker finds in that file. An older `path:line` source still resolves.

## Fact Register

| fact | source |
| --- | --- |
| the existing command `parseArgs` writes the layout | `src/cli.js#parseArgs` |
| the layout check passes | `cmd: node bin/speclevel.js check specs/<slug> --all` |
| the output directory was chosen by the owner | `grill: Q1` |
| the repository root holds no index | `unknown: the checkout has no index directory` |
-->

<!--
New behaviour is additive: an existing exported signal, method, function or field keeps its
semantics, order and return shape unless the source sentence explicitly asks to change it; prefer a
new field, method or computed (for example `orderedItems`) over redefining the existing collection.
For each existing exported symbol the change touches, state it in the contract or architecture and
carry one preservation criterion: existing callers keep working unchanged — cite the existing test
that already guards it; add one regression assertion only where none exists; never a duplicate copy
test.
When the source names a user-visible control, add one compact table under the requirement, one row
per control, each row naming its proof; no table is required for a UI line or cosmetic detail that
names no control:

| control | label | states | placement | default |
| --- | --- | --- | --- | --- |
| priority picker | Priority | disabled / enabled / error | add form, below text | normal (check: `test/add.test.js` > default priority is normal) |

Only a requirement whose source names a user-visible control carries that table.
-->

# Intent: {{name}}

One line: what this builds, for whom, and what exists once it ships.

## Source Clauses

<!-- In the heavy lane each answer is a criterion id (`1.1`, `2.1`, `2.2`), never a bare requirement number (`1`, `2`); an out of scope quote and a grill answer keep their forms. `new` writes one row per source sentence (never one collapsed row) so every sentence is answered; the contract `## Errors` table's `Criterion` column names the covering criterion id for every error code; edge-matrix cells carry `(observable: ...)` or `(check: ...)` proofs. Behavior categories: ordering and independence (one item's mutation does not change siblings, fields or order; repeated toggles; all-done/remaining transitions; set-to-same-value no-op); atomicity/state preservation on rejected or invalid input; returned id/text preserved; UI/DOM plus data-model contract when UI is affected (element/placement/classes/attributes, element/class/text/order/aria-live updates per state, state-to-view mapping, count/remaining text formatting invariant exact or normalized/trimmed, view-state/rounding edge rules, empty vs all-done vs zero items items.length==0, blank/whitespace submit, last-item transition, unchanged existing behaviour); each row maps to a named test or observable. Tests reuse existing helpers/harness (render/TestBed/DOM), never duplicate; append focused tests at the end of the existing test file, compact diff proportional to the change, assert normalized/trimmed text or DOM where markup pads whitespace; bugfix tests include the failing repro, duplicate/independent items (removing one leaves the other, id preserved), rejected/blank input unchanged, repeated toggles/counters, and UI-flow through the rendered DOM not only store calls. -->

| clause | answer |
| --- | --- |

<!-- Optional: keep only when neighbouring work is deliberately left out, and name where it lives.
## Out of Scope

- ...
-->

<!-- Every requirement that consumes an input carries a boundaries table, one row per input. Treat
`omitted` and an explicit `undefined` as two inputs, each with its own row stating what it does:

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| priority | exact: low / normal / high | E_INVALID_PRIORITY | resets to normal |
| add(text, undefined) | trim | none | resets to normal |

`normalize` is one of `exact: <values>`, `trim`, `trim+lower`, `number`, `none`; `after` is exactly
`unchanged`, `unchanged <target>`, `resets <target>`, `keeps <target>`, `navigates <target>` or
`defaults to <value>` with NO colon after the keyword; every refusal names a
code in the owning contract's `## Errors` table, in the order that table's `Order` column states.
Never write a source path or `file:line` in requirement or criterion prose (`PROSE_PATH` critical);
cite source facts only in `## Verification`, `## Diagnosis`, `(check: ...)` declarations or task
`Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines, and name files or elements in prose.
Rows are real behavioral rows (normalize, refusal, after-state), never filler none/none. One
`## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) in the contract or tasks
records validation precedence, invalid inputs, failed-operation state, ordering and UI flow (UI
only) once, referenced from the other. Every `E_` code a criterion names must appear in a contract's
`## Errors` table with its order and exit, including an existing code named by a preservation
criterion. A criterion that names any `E_` code -
including an existing code named by a preservation requirement - requires a boundaries table on that
requirement (`| input | normalize | refusals (in order) | after |`), or `BOUNDARY_UNSTATED` is reported.

A command proof reads `(check: cmd: <command>)`. An enumeration or closed set names the values in
backticks or carries `(bound: <path>)` or `(check: <proof>)` beside it. A bound path is relative to the repository root
(for a contract, `specs/<slug>/contracts/<file>.md`), not relative to the spec directory. An
edge-matrix cell cites `(check: <criterion id>)` whose criterion test actually exercises that cell.
Every requirement whose acceptance criteria contain a mutating verb (`add`, `remove`, `delete`,
`update`, `change`, `set`, `toggle`, `undo`, `redo`, `restore`, `move`, `reset`, `clear`, `filter`,
`sort`, `create`, `write`, `save`, `select`, or a form of one) carries its edge matrix, including a
requirement about preserved existing behaviour; check every requirement before running `author`. UI
and control requirements and preserved-behaviour requirements are not exempt. Under
`#### Acceptance Criteria`, each criterion is a markdown numbered list item (`1. WHEN ...`,
`2. ...`): the checker derives its id (`1.1`, `1.2`) from the requirement number and list position,
so never prefix a criterion line with its id (`1.1`); `## Source Clauses` answers use those derived
ids. A source clause that contains a pipe writes `\|` inside its table cell. -->


## Scope

- The commands, files and behaviours this specification owns.

## Non-Goals

- none

### Requirement 1: The first command writes the initial layout

As a project author, I want the first command to lay down the initial files, so that a project starts from a known layout.

#### Acceptance Criteria

1. WHEN the first command runs on an empty directory THEN THE SYSTEM SHALL write the documented layout (check: `test/example.test.js` > the first command writes the layout).
2. WHEN the first command runs a second time THEN THE SYSTEM SHALL report each planned file as unchanged (check: `test/example.test.js` > a second run reports each file unchanged).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| TODO | n/a | n/a | n/a | n/a | n/a | n/a |

### Requirement 2: TODO

As a TODO role, I want TODO, so that TODO.

#### Acceptance Criteria

1. WHEN the trigger is named THEN THE SYSTEM SHALL state the observable result (check: TODO).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| TODO | n/a | n/a | n/a | n/a | n/a | n/a |

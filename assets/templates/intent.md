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

<!--
`status` is one of the six lifecycle states, forward only: draft, grilled, approved, in-progress,
shipped, archived. A field is left empty until the state that writes it; `updated` changes on every
transition, and the review fields (`verdict`, `reviewed`, `blockers`) are written by a review round.
`kind` names the lane and this template is the heavy one; a light specification has no intent.
`evidence: optional` (the default when the field is absent) still requires a proof on every
acceptance criterion, but lets a test it names be written by a later task; `evidence: required`
makes a missing test, a task without `_Tests:` and the `## Testing` and `## Seams` sections hard
requirements. `source` is the request this specification answers, pasted verbatim before the first
requirement is written: it is the ground truth a later reader - and the reviewer - compares a
criterion against. A user-visible string that depends on a value is written once, as that value's
name; it is never written out once per value, so a criterion for one reads:

3. WHEN the "<view>" view matches no task THEN THE SYSTEM SHALL show a message naming the "<view>" filter
   (check: `app/src/app/app.spec.ts` > names the active filter in the empty state)

Every clause of `source` is answered in a `## Source Clauses` table by a criterion id, an
`out of scope: "<quote>"` whose words appear in the clause and in `## Out of Scope`, or a `grill: Q<n>`
from `grill.md`:

## Source Clauses

| clause | answer |
| --- | --- |
| the user changes a task's priority | 1.1 |
| export tasks | out of scope: "export" |

Every requirement whose acceptance criteria mutate state carries one edge matrix, one row per
operation, each edge cell either `n/a` or a short behaviour with its proof:

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| undo() | n/a | n/a | restores the middle row (check: `test/undo.test.js` > restores the middle row) | n/a | n/a | n/a |

New behaviour is additive: an existing exported signal, method, function or field keeps its
semantics, order and return shape unless the source sentence explicitly asks to change it; prefer a
new field, method or computed (for example `orderedItems`) over redefining the existing collection.
For each existing exported symbol the change touches, state it in the contract or architecture and
carry one preservation criterion with its own check (existing callers keep working unchanged).
A universal word in a criterion or cell - `all`, `every`, `each`, `any`, `unchanged`, `still` - names
its values in backticks so the existing set rules can check it; prefer naming the exact value over
`all`.
When the source names a user-visible control, add one compact table under the requirement, one row
per control, each row naming its proof; no table is required for a UI line or cosmetic detail that
names no control:

| control | label | states | placement | default |
| --- | --- | --- | --- | --- |
| priority picker | Priority | disabled / enabled / error | add form, below text | normal (check: `test/add.test.js` > default priority is normal) |

Only a requirement whose source names a user-visible control carries that table.
-->

# Intent: {{name}}

This specification builds the behaviour named below for the people who use it, so that a reader
knows what will exist once the work ships, what will not, and how each claim is proven. Replace
every placeholder marker with a real answer before the specification is questioned.

## Source Clauses

| clause | answer |
| --- | --- |

<!-- Optional: keep this section only when the round deliberately leaves neighbouring work out.
Say where that work is tracked instead.
## Out of Scope

- The neighbouring work this specification does not attempt, and where it lives.
-->

<!-- Every requirement that consumes an input carries a boundaries table, one row per input. Treat
`omitted` and an explicit `undefined` as two inputs, each with its own row stating what it does:

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| priority | exact: low / normal / high | E_INVALID_PRIORITY | resets to normal |
| add(text, undefined) | trim | none | resets to normal |

`normalize` is one of `exact: <values>`, `trim`, `trim+lower`, `number`, `none`; `after` is one of
`resets`, `keeps`, `navigates`, `unchanged`, optionally followed by its target; every refusal names a
code in the owning contract's `## Errors` table, in the order that table's `Order` column states. -->

## Scope

- The commands, files and behaviours this specification owns.
- What a reader can verify by running the checks named in the acceptance criteria.

## Non-Goals

- The neighbouring problems this specification leaves untouched, so a reader stops expecting them.

### Requirement 1: The first command writes the initial layout

As a project author, I want the first command to lay down the initial files, so that a project
starts from a known layout.

#### Acceptance Criteria

1. WHEN the first command runs on an empty directory THEN THE SYSTEM SHALL write the documented layout (check: `test/example.test.js` > the first command writes the layout).
2. WHEN the first command runs a second time THEN THE SYSTEM SHALL report each planned file as unchanged (check: `test/example.test.js` > a second run reports each file unchanged).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| NEEDS CLARIFICATION | n/a | n/a | n/a | n/a | n/a | n/a |

### Requirement 2: NEEDS CLARIFICATION

As a NEEDS CLARIFICATION role, I want NEEDS CLARIFICATION, so that NEEDS CLARIFICATION.

#### Acceptance Criteria

1. WHEN the trigger is named THEN THE SYSTEM SHALL state the observable result (check: TBD).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| NEEDS CLARIFICATION | n/a | n/a | n/a | n/a | n/a | n/a |

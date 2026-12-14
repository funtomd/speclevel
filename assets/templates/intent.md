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

<!-- a light specification has no intent. Field and table grammar lives in speclevel-format. -->

# Intent: {{name}}

One line: what this builds, for whom, and what exists once it ships.

## Source Clauses

| clause | answer |
| --- | --- |

<!-- Optional: keep only when neighbouring work is deliberately left out, and name where it lives.
## Out of Scope

- ...
-->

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
| NEEDS CLARIFICATION | n/a | n/a | n/a | n/a | n/a | n/a |

### Requirement 2: NEEDS CLARIFICATION

As a NEEDS CLARIFICATION role, I want NEEDS CLARIFICATION, so that NEEDS CLARIFICATION.

#### Acceptance Criteria

1. WHEN the trigger is named THEN THE SYSTEM SHALL state the observable result (check: TBD).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| NEEDS CLARIFICATION | n/a | n/a | n/a | n/a | n/a | n/a |

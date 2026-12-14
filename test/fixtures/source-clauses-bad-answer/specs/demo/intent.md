---
status: grilled
updated: 2026-12-07
revision: 1
source: The tool prints the answer. The user chooses a view.
---

# Intent: demo

## Source Clauses

| clause | answer |
| --- | --- |
| The tool prints the answer | 1.1 |
| The user chooses a view | 9.9 |
| The user chooses a view | grill: Q7 |

## Scope

The tool prints the answer.

## Non-Goals

Nothing beyond that answer.

### Requirement 1: Print the answer

#### Acceptance Criteria

1. WHEN the tool runs THEN THE TOOL SHALL print the answer (check: cmd: npm test).

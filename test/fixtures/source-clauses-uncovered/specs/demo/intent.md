---
status: grilled
updated: 2026-12-07
revision: 1
source: The tool prints the answer. The user removes a task.
---

# Intent: demo

## Source Clauses

| clause | answer |
| --- | --- |
| The tool prints the answer | 1.1 |
| not a source fragment | 1.1 |

## Scope

The tool prints the answer.

## Non-Goals

Nothing beyond that answer.

### Requirement 1: Print the answer

#### Acceptance Criteria

1. WHEN the tool runs THEN THE TOOL SHALL print the answer (check: cmd: npm test).

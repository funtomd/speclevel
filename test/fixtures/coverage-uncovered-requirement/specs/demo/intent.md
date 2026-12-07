---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).

### Requirement 2: A second behaviour

#### Acceptance Criteria

1. WHEN the second command runs THE TOOL SHALL print a second answer (check: test/demo.test.js).

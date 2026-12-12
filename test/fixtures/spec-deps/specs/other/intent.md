---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: other

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A stored answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL keep the answer (check: test/store.test.js).
2. IF the input is empty THEN THE TOOL SHALL keep nothing (check: test/store.test.js).

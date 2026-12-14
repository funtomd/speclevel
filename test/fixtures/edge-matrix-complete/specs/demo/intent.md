---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

The tool toggles a row's done state.

## Non-Goals

Nothing beyond that toggle.

### Requirement 1: Toggle a row

#### Acceptance Criteria

1. WHEN the user toggles a row THEN THE TOOL SHALL print the row (check: cmd: npm test).

#### Edge Matrix

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| toggle(id) | n/a | n/a | toggles the middle row (check: test/toggle.test.js > toggles the middle row) | toggling twice restores the row (check: test/toggle.test.js > toggles twice) | n/a | a refused id leaves the row unchanged (observable: the row keeps its state) |

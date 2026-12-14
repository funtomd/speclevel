---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

The tool removes a row from the list.

## Non-Goals

Nothing beyond that removal.

### Requirement 1: Remove a row

#### Acceptance Criteria

1. WHEN the user removes a row THEN THE TOOL SHALL print the rest (check: cmd: npm test).

#### Edge Matrix

| operation | empty | exhausted |
| --- | --- | --- |
| remove(id) | n/a | n/a |

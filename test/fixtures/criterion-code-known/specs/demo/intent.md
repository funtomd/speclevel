---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One value is refused with a named error.

## Non-Goals

Nothing beyond that refusal.

### Requirement 1: Validate the priority

#### Acceptance Criteria

1. WHEN the priority is outside low, normal and high THEN THE TOOL SHALL print E_INVALID_PRIORITY (check: cmd: npm test).

#### Boundaries

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| priority | exact: low / normal / high | E_INVALID_PRIORITY | resets to normal |

---
kind: light
type: change
status: shipped
branch: feature/light-demo
started: 2026-12-01
shipped: abc1234
updated: 2026-12-07
verdict: APPROVED
reviewed: 2026-12-07
blockers: 0
---

# Brief: keep the query string across a redirect

State: done

## Behaviour

A request to a moved page keeps its query string, so a filtered list stays
filtered after the redirect.

## Acceptance

Nothing is numbered here.

## Out of Scope

- Redirects between hosts.
- The status code of the redirect.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
```

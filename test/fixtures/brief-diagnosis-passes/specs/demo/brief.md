---
kind: light
type: bug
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

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL
   carry the same query string (check: `test/link.test.js`).
2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL
   keep the request value once (check: `test/link.test.js`).

## Out of Scope

- Redirects between hosts.
- The status code of the redirect.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
```

## Diagnosis

- Command: `npm test -- test/link.test.js`
- Exit: 0
- Observed: `not ok 1 - a redirect keeps the query string`

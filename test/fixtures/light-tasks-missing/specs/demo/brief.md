---
kind: light
type: change
status: shipped
branch: feature/light-demo
started: 2026-12-01
shipped: abc1234
updated: 2026-12-08
verdict: APPROVED
reviewed: 2026-12-08
blockers: 0
agreed_by: alex
agreed_at: 2026-12-08
agreed_words: I agree with the specification
---

# Brief: keep the query string across a redirect

State: done
Questions: none — the change is one line of a router and the owner's table settled it.

## Behaviour

A request to a moved page keeps its query string, so a filtered list stays
filtered after the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL
   carry the same query string (check: `test/link.test.js`).

## Out of Scope

- Redirects between hosts.

## Verification

```bash
npm test
```

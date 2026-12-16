---
kind: light
type: change
evidence: optional
source:
status: draft
branch:
started:
shipped:
updated: {{date}}
verdict:
reviewed:
blockers:
---

# Brief: TODO

State: open
Questions: TODO

## Behaviour

TODO

## Acceptance

1. TODO
2. TODO

## Boundaries

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |

## Out of Scope

- TODO

## Verification

```bash
TODO
```

## Diagnosis

<!-- Only for a bug: name the command that already fails. -->

- Command: TODO
- Exit: TODO
- Observed: TODO

<!-- Exact skeleton: replace every placeholder marker above; do not read tool source or templates.
Minimal worked example (copy the shapes, not the words):
````
# Brief: keep the query string across a redirect
State: open
Questions: none — the change is one line and the files settle every boundary.

## Behaviour
A request to a moved page keeps its query string.

## Acceptance
1. WHEN a request carries a query string THEN THE REDIRECT SHALL keep it (check: `test/link.test.js` > keeps query).

## Boundaries
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| query | trim | none | unchanged |

## Out of Scope
- Redirects between hosts.

## Verification
```bash
npm test
```
````
-->

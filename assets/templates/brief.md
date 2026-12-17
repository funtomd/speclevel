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

## Acceptance Matrix

<!-- One row per applicable category: validation precedence, invalid input, failed operation, ordering (becomes empty / returns to zero / after the last item; cover all-done vs items.length, last-item transition, blank submit, empty state), UI flow only when UI is touched; each row names one concrete observable assertion/test; every non-N/A cell carries an observable or check proof; n/a allowed. -->

| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |

## Boundaries

<!-- Boundary: input/refusals concrete; normalize exactly none | trim | trim+lower | number | exact: <values>; after is unchanged, unchanged <target>, resets <target>, keeps <target>, navigates <target> or defaults to <value>, NO colon after the keyword; e.g. | blank submit | none | none | unchanged p.empty | -->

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

## Acceptance Matrix
| category | concrete assertion/test | proof (observable/check) |
| --- | --- | --- |
| validation precedence | request value wins | (check: 1) |
| invalid input | blank query trims to none | (observable: query absent) |

## Boundaries
| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| padded query | trim | none | keeps the target |
| mixed-case query | trim+lower | none | keeps the request |

## Out of Scope
- Redirects between hosts.

## Verification
```bash
npm test
```
````
-->

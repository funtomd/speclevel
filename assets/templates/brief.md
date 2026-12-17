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

<!-- One row per applicable category: validation precedence, invalid input, failed operation only with a real rejection or failure path, multi-step mutation ordering & independence (becomes empty / returns to zero / after the last item; cover all-done vs items.length, last-item transition, blank submit, empty state; one item's mutation does not change siblings, fields or order; repeated toggles; set-to-same-value no-op), atomicity/state preservation on rejected or invalid input, returned id/text preserved, UI flow only when UI is touched (when UI is affected Behaviour states a compact explicit UI/DOM contract and data-model contract from actual behaviour: element/placement/classes/attributes, DOM contract: element/class/text/order/aria-live updates per state, state-to-view mapping, count/remaining text formatting invariant exact text/format or normalized/trimmed comparison, view-state/rounding edge rules, empty vs all-done vs zero items (items.length==0), blank/whitespace submit, last-item transition, unchanged existing behaviour); whitespace rejection is a validation or blank-submit row, never filler, no dubious rows; each row names one concrete observable assertion/test; every non-N/A cell carries an observable or check proof; n/a allowed; bugfix covers repro failing pre-fix, duplicate/independent items (removing one duplicate leaves the other, id preserved), rejected/blank input leaving state unchanged, repeated toggles/counters, and for a UI-flow bug tick/remove the duplicate through the rendered DOM, not only store calls; tests are modest additions (+5-8 feature-equivalent; light/bugfix keep >=20/17) and assert behavior, not count, leaving baseline lines untouched; inspect existing tests/helpers first and reuse the existing render/TestBed/DOM harness helper, never duplicate an equivalent; append focused tests at the end of the existing test file (new file only when clearly needed); keep the test diff compact and roughly proportional to the behaviour change (no hard line cap cutting coverage; cut setup duplication, keep assertions); compare normalized/trimmed text or DOM structure where markup may pad whitespace. -->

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

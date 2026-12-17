Mode: stabilize

# Tasks: {{name}}

A task is one worker's unit of work and proof. `[M]` marks manual work; `Modifies:` names an `Outputs:` path the task changes; `_Tests:` is required only under `evidence: required`. Tests belong in the implementation task: a small coherent feature (at most five files across two modules) is one task whose `Files:` and `Outputs:` list both the app files and the test files, with `_Tests: yes`; add a separate test-only task only when the tests cover an independently delivered behaviour. Reuse existing test helpers and harness (render/TestBed/DOM), never duplicate an equivalent; append focused tests at the end of the existing test file (new file only when clearly needed); keep the test diff compact and roughly proportional to the behaviour change (cut setup duplication, keep assertions), comparing normalized/trimmed text or DOM structure where markup may pad whitespace and leaving baseline test lines untouched.

- [ ] 1. Write the example module
  - Files: `src/example.js`, `test/example.test.js`
  - Outputs: `src/example.js`, `test/example.test.js`
  - Modifies: none
  - Inputs: none
  - The module parses its input and returns a result object; the owning test covers the accepted value and the refusal.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: mvp_
  - _Verify: `node --test test/example.test.js`_

- [ ] 2. [M] Record the external account
  - Files: `docs/accounts.md`
  - Outputs: `docs/accounts.md`
  - Inputs: `src/example.js`
  - A human signs up for the external account, records the identifier in the note, and the next task may read it. TODO: name the account and where the identifier lives.
  - _Type: docs_
  - _Requirements: 2.1_
  - _Tests: no_

## Task Dependency Graph

```json
{
  "waves": [ { "id": 0, "tasks": ["1", "2"], "dependsOn": [] } ],
  "after": { "2": ["1"] }
}
```

## Constitution Check

<!-- Answer every rule in `principles.md` with `pass` or `waived: <reason>`; each `pass` carries one-line evidence after the colon (or N/A with reason), never a bare number/pass, and a custom register still requires its own ids. -->

- 1. pass: TODO evidence or N/A with reason
- 2. pass: TODO evidence or N/A with reason
- 3. pass: TODO evidence or N/A with reason
- 4. pass: TODO evidence or N/A with reason
- 5. pass: TODO evidence or N/A with reason
- 6. pass: TODO evidence or N/A with reason

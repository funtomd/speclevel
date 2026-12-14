Mode: stabilize

# Tasks: {{name}}

A task is a unit a single worker can finish and prove. Each block names the files it touches, what
it outputs, what it consumes and the tests that prove it. A title that starts with `[M]` marks
manual work — an external account, a signature, a production switch — and no agent claims,
completes or releases it. A manual task may stay open for as long as it must, and any task that
depends on it waits. `_Tests:` is expected only by a specification that declares
`evidence: required` in its primary artifact; the line stays legal in either mode. `Modifies:` is
optional and names the `Outputs:` the task changes rather than creates, so a task that rewrites an
existing file is not read as one whose work is already done.

- [ ] 1. Write the example module
  - Files: `src/example.js`, `test/example.test.js`
  - Outputs: `src/example.js`, `test/example.test.js`
  - Modifies: none
  - Inputs: none
  - The module parses its input and returns a result object; the owning test covers the accepted
    value and the refusal.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: mvp_

- [ ] 2. [M] Record the external account
  - Files: `docs/accounts.md`
  - Outputs: `docs/accounts.md`
  - Inputs: `src/example.js`
  - A human signs up for the external account, records the identifier in the note, and the next
    task may read it. NEEDS CLARIFICATION: name the account and where the identifier lives.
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

A task in a wave starts after every wave it depends on, and after every earlier wave when
`dependsOn` is absent. The `after` map states the order inside a wave, and the block order in this
file follows the waves.

## Constitution Check

Every rule of the project's `principles.md` is answered here, one line per rule id in order. The
author replaces each waiver with the project's own reason, or with `pass`. `- 4. pass` answers rule 4
with no caveat; `- 4. waived: <reason>` is a rule this project does not need, with the reason stated.
A light specification answers only the rules marked `(light)` in `principles.md`; a heavy one answers every rule.

- 1. waived: <reason why this project does not need rule 1>
- 2. waived: <reason why this project does not need rule 2>
- 3. waived: <reason why this project does not need rule 3>
- 4. waived: <reason why this project does not need rule 4>
- 5. waived: <reason why this project does not need rule 5>
- 6. waived: <reason why this project does not need rule 6>

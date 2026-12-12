# Tasks: demo

- [ ] 1. Print the answer
  - Files: `src/demo.js`
  - Outputs: `src/demo.js`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _BlockedBy: 3
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

- [ ] 2. Read the answer
  - Files: `src/reader.js`
  - Outputs: `src/reader.js`
  - Inputs: none
  - The reader consumes the printed answer.
  - _BlockedBy: 9
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 3. Store the answer
  - Files: `src/store.js`
  - Outputs: `src/store.js`
  - Inputs: none
  - The store keeps the answer between runs.
  - _BlockedBy: 3
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

- [ ] 4. Check the answer
  - Files: `src/checker.js`
  - Outputs: `src/checker.js`
  - Inputs: none
  - The checker refuses a stored answer that drifted.
  - _BlockedBy: 5
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 5. Report the answer
  - Files: `src/report.js`
  - Outputs: `src/report.js`
  - Inputs: none
  - The report prints what the checker accepted.
  - _BlockedBy: 4
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

## Task Dependency Graph

```json
{"waves":[{"id":1,"tasks":[1,2]},{"id":2,"tasks":[3,4,5]}]}
```

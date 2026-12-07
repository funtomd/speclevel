# Tasks: demo

- [ ] 1. Print the answer
  - Files: `src/demo.js`
  - Outputs: `src/demo.js`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

- [ ] 2. Read the answer
  - Files: `src/reader.js`
  - Outputs: `src/reader.js`
  - Inputs: `src/demo.js`
  - The reader consumes the command output.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

```json
{"waves":[{"id":1,"tasks":[1]},{"id":2,"tasks":[2]}],"after":{"1":["2"]}}
```

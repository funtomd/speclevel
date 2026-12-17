# Tasks: demo

- [ ] 1. Keep the query string across the redirect

  - Files: `src/a.js`, `src/b.js`, `src/c.js`
  - Outputs: `src/d.js`, `src/e.js`, `src/f.js`
  - Inputs: none
  - The redirect keeps the request's query string across six modules.
  - _Type: backend_
  - _Requirements: 1, 2_
  - _Tests: yes_

## Task Dependency Graph

```json
{
  "waves": [ { "id": 0, "tasks": ["1"], "dependsOn": [] } ],
  "after": {}
}
```

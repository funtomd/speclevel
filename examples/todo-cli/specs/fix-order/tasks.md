Mode: stabilize

# Tasks: fix-order

A task is one unit of work that one executor takes to a verifiable result. Its block names the files
the task touches, what it produces, what it reads and which check proves it.

- [x] 1. The store drops the byte-order mark before it parses
  - Files: `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`
  - Outputs: `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`
  - Inputs: `examples/todo-cli/specs/fix-order/brief.md`
  - The read strips the leading UTF-8 byte-order mark and only then parses the JSON, so a file an
    editor saved with the mark yields the same task list as a file without it; a file without the mark
    reads as it did before, and a broken file still gives `E_STORE_UNREADABLE` and is not rewritten.
    The owning test adds the case with the mark and leaves the earlier cases unchanged.
  - _Type: backend_
  - _Requirements: 1_
  - _Tests: mvp_

## Task Dependency Graph

```json
{
  "waves": [ { "id": 0, "tasks": ["1"] } ],
  "after": {}
}
```

The plan holds one task: the read fix and its test are one unit of work, and it has no dependencies.

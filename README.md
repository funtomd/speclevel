# speclevel

**A spec that is wrong should fail before anyone writes code.**

`speclevel` is a spec-driven development toolkit for people who build software with AI coding
agents. An architect agent turns a wish into a specification; a deterministic, dependency-free
checker tells you whether that specification is structurally sound — before a single line of
code exists.

```bash
npx speclevel check
```

```
specs/store-admin/tasks.md
  CRITICAL  task 3 is referenced twice (tasks.md:23)
  CRITICAL  Requirement 2.8 has no implementing task
  INFO      24 tasks, 4 waves, no cycles
```

## Why another one

Existing spec toolkits check a specification with a language model: the answer costs money,
takes minutes and differs between runs. `speclevel` splits the work:

| Check | Who does it | Cost |
| --- | --- | --- |
| Structure: numbering, coverage, dependency graph, cycles, wave order | `speclevel check`, deterministic | free, milliseconds |
| Meaning: is this the right design at all | a model, once, as a gate | paid, once |

The second check is a review, not a test. The first is a test, and it runs in CI.

Beyond structure, a spec carries the part that decides whether a worker guesses or builds:
**per-domain contracts** (endpoint, request, response, error codes) and a **verification
section** (the exact commands the worker must run before handing the work back). In a controlled
comparison these two artifacts, not the writing style, decided whether an AI worker produced
code that matched the spec.

## Status

Early. The structure checker is ported from a tool used on 200+ specifications; the CLI, the
agent integrations and the documentation are being built.

Licence: MIT.

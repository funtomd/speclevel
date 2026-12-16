# Execution app context (owner correction 2026-12-16)

The autonomous execution app (`speclevel exec`) builds a per-role context packet instead of
injecting the full specification into every prompt:

- **worker**: a minimal task brief built by script from the spec artifacts — the verbatim task
  block, referenced requirements/criteria, relevant contract excerpts and the contract index,
  architecture sections touching the declared write set, matching grill/review notes, write set,
  verify command, planned edit graph, the spec artifact index and on-demand context instructions.
  No full spec guide.
- **focused-reviewer** (risky task): judged scope only — task block, relevant criteria/contracts,
  write set, task diff, worker result, verify receipt, spec artifact index and context
  instructions. No full spec guide.
- **author**: `selectContextForRole({ role: 'author' })` / `buildStageBrief(...)` gives the current
  stage scope (stage, description, artifact paths, existing spec files) plus the spec artifact
  index and context instructions. The existing `src/orchestration/flow-authoring.js` prompts are
  left unchanged for backward compatibility.
- **final-reviewer**: unchanged full review — the full spec guide (all `*.md` files, exactly once)
  plus the changed-files graph, whole-spec diff, tests/checks, spec artifact index and context
  instructions.

Roles can fetch more read-only context with
`speclevel exec context <spec> [--task <n>] [--stage <name>] [--file <rel>] [--section <heading>] [--index] [--json]`
(or the MCP `context` tool when available). The query resolver only allows `*.md` paths inside the
specification directory, rejects traversal and sensitive paths, and writes nothing (no lock, no
status, no event log).

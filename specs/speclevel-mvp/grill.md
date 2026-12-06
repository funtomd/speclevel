# Grill: speclevel MVP

The questions below were asked before the specification was written. Every answer is the owner's
word; the `Change` line names the artefact that the answer moved.

### Q1. How is the spec split?

**Answer.** Four artifacts — intent, architecture, contracts, tasks — because an agent must know
which file answers "what", "how" and "which exact interface".

**Change.** Contracts became a directory, not a section: `contracts/` is a first-class part of the
suite, and `check` validates it as its own artifact.

### Q2. Where do contracts live?

**Answer.** `contracts/<domain>.md`, one file per domain, so a reviewer can judge one interface
without reading the whole spec.

**Change.** Each public interface owns a file. `architecture.md` must reference every file in
`contracts/`, and `check` fails when one is unreferenced.

### Q3. How is the grilling recorded?

**Answer.** A separate `grill.md` with question -> answer -> change, because a section inside intent
cannot prove the questions were asked before the spec.

**Change.** The validator requires the file, requires at least three answered questions, and
rejects an unanswered marker.

### Q4. What is independent validation?

**Answer.** Two layers — a deterministic `check` (structure of every artifact and the links between
them, free, in CI) and a semantic `review` performed by a separate read-only agent that may not edit
the spec and must report blockers as file:line.

**Change.** `check` is a CLI command; `review` is a shipped agent instruction with a fixed verdict
line, not a CLI command. The MVP ships both.

### Q5. Own implementation or an adapter?

**Answer.** Own implementation; the tool must stand on its own and must not depend on another
toolkit's format or runtime.

**Change.** No adapter surface anywhere in the contract set; the spec format is defined by this
repository alone.

### Q6. Who is the product for?

**Answer.** People who build software with AI coding agents — opencode, Claude Code, Codex — on
Node >= 20.

**Change.** Three agent conventions are first-class in `init`, and the package declares
`engines.node` as `>=20`.

### Q7. What is the proof it works?

**Answer.** A real example spec with the code it produced, and a comparison section in the README
with measured numbers, not adjectives.

**Change.** `examples/todo-cli` is a required task with a green `check`, and the README task demands
a numbers table rather than prose.

### Q8. Licensing and language?

**Answer.** MIT; documentation and templates in English, the worked example in Russian.

**Change.** Every template and every documentation string is written in English; only the example
specification under `examples/todo-cli` is written in Russian.

### Q9. Where do specifications live?

**Answer.** The library owns its own top-level folder. Specs live in `specs/<name>/` at the
repository root and nowhere else. No spec artifact may live under `.opencode/`, `.claude/`,
`.codex/` or any agent-specific directory, and the `init` command must write there, not into an
agent folder.

**Change.** `specs/` is the only spec root: `init` lays templates into `specs/_template/`, `new`
writes `specs/<name>/`, and `check` reports any spec artifact found under a dot-directory as a
critical finding.

### Q10. Where does a specification keep its state?

**Answer.** Spec lifecycle, owner's decisions: status lives in a YAML frontmatter block at the top of
intent.md, with the fields status, branch, started, shipped, updated. Allowed states and forward-only
transitions: draft -> grilled -> approved -> in-progress -> shipped -> archived. The commands are
`speclevel status <name> <state>`, `speclevel start <name> --branch <branch>` and
`speclevel ship <name> --commit <sha>`, where `--commit` may be replaced by `--branch` and resolves
HEAD; each is a contract in `contracts/cli.md` with exit codes and an error table. The validator
rejects an unknown status, a transition that goes backwards, in-progress without a branch, and
shipped without a commit.

**Change.** `intent.md` opens with a frontmatter block; `contracts/lifecycle.md` defines the six
states, the ordinal order and the transition guard; `contracts/cli.md` gains three command contracts;
`check` gains five lifecycle codes; the task plan gains a frontmatter module, a guard module and a
command module.

### Q11. What happens to a finished specification, and how does code point at one?

**Answer.** Archived specs are frozen: `check` skips them by default and validates them only with
`--all`. Code references a spec by stable id: the comment marker `spec: <name>` anywhere in the
source; `speclevel check --refs` fails when a referenced id has no spec in `specs/` or in the
archive, and warns when it points at an archived spec.

**Change.** The archive is a state, not a directory, so the single-root rule holds; `check` gains
`--all` and `--refs`; `contracts/spec-format.md` defines the marker grammar and the scan scope;
`check` gains three reference codes.

### Q12. How does a specification actually get executed?

**Answer.** One skill, `execute-spec`, takes the spec name. It reads `tasks.md`, computes the ready
wave, builds a context bundle per task, delegates to subagents or does the work itself, and claims
each task before starting. Task state lives in the `tasks.md` markers: unchecked, in-progress, done.
The commands are `speclevel claim <spec> <task>`, which flips the marker to in-progress and commits
that single line, `speclevel done <spec> <task>`, which marks it done, and `speclevel release
<spec> <task>`, which returns it to unchecked. A claim fails when the task is already claimed and is
not owned by the caller. `speclevel context <spec> <task>` prints a bundle: the intent excerpt that
governs the task, the architecture sections it touches, only the contracts it references, its file
list and its verification commands, with `--out <file>` and `--json`.

**Change.** `contracts/cli.md` gains four command contracts; `contracts/delegation.md` is created;
`contracts/spec-format.md` defines the three markers and the owner record; `findings.md` gains the
owner codes and the in-progress counter becomes `info`; the plan gains the bundle builder, the
marker writer and the execution skill asset.

### Q13. Does the core bind to a harness?

**Answer.** Harness neutrality: the core defines a delegation interface (spawn a worker, wait,
collect the result) but ships no harness binding; it must work with a plain coding agent. A binding
for a specific harness lives in a separate repository and is never referenced from this one.

**Change.** `contracts/delegation.md` fixes the interface and the null-binding fallback;
`src/delegation.js` exists in the plan with no implementation of a binding; a packaging test greps
the repository for any binding name and must find nothing.

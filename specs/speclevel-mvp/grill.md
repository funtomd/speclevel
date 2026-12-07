# Grill: speclevel MVP

The questions below were asked before the specification was written. Every answer is the owner's
word; the `Change` line names the artefact that the answer moved.

### Q1. How is the spec split?

**Answer.** Four artifacts — intent, architecture, contracts, tasks — because an agent must know
which file answers "what", "how" and "which exact interface".

**Change.** Contracts became a directory, not a section: `contracts/` is a first-class part of the
suite, and `check` validates it as its own artifact. The set grew twice after this answer — `grill.md`
(Q3), `review.md` (Q15) and the two lane artifacts (Q21) — so the spec defines the artifact kinds: `intent.md`,
`architecture.md`, `contracts/`, `tasks.md`, `grill.md`, `review.md`.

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
that ref through git; each is a contract in `contracts/cli.md` with exit codes and an error table. The
validator rejects an unknown status, a transition that goes backwards, in-progress without a branch,
and shipped without a commit.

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

**Answer.** Harness neutrality: the core defines a delegation interface (spawn an executor, wait,
collect the result) but ships no harness binding; it must work with a plain coding agent. A binding
for a specific harness lives in a separate repository and is never referenced from this one.

**Change.** `contracts/delegation.md` fixes the interface and the null-binding fallback;
`src/delegation.js` exists in the plan with no implementation of a binding; a packaging test greps
the repository for any binding name and must find nothing.

### Q14. Must a long run announce itself?

**Answer.** A running check is observable: no long operation may block silently. Before any call that
can take more than a second, print one line naming the stage, the target and the start time; on
return, print the outcome and the elapsed time. `check` writes `specs/<name>/.run.json` while it runs
— `{command, startedAt, pid, args}` — and removes it on exit; a second run against a held spec refuses
with `E_RUN_ACTIVE`. `status` prints `reviewing since HH:MM` when a run is active. `--json` emits one
event per stage and `--watch` tails those events. Rationale, measured: a review that produced nothing
for 19 minutes could not be distinguished from a hung process.

**Change.** Requirement 25, the run-state module, the lock and event files in the format contract, the
`E_RUN_ACTIVE` refusal, `--watch`, and the rule that `--json` is newline-delimited rather than one
object.

### Q15. Is the review a command or a skill?

**Answer.** The review must NOT be a CLI command that calls a model: the CLI is deterministic only.
The review is an agent session driven by a skill. Input: the spec name. Steps: run
`speclevel check --json` and print `check: <n> tasks, <c> critical` before anything else; fan out one
read-only pass per artifact — intent, architecture, tasks, grill, each contract file — in parallel,
each seeing only its own file plus the contracts it references, printing a line per pass with start
time and finding count; then one merge pass over the links; then write the verdict to
`specs/<name>/review.md`. The artifact holds rounds appended with number, date, agent and model,
blockers as `file:line`, and the verdict, and is never overwritten. The skill returns exactly one line
`<VERDICT> · <n> blockers · specs/<name>/review.md` so the caller needs no file hunt. The skill updates
the frontmatter and restores the previous status on `CHANGES REQUESTED`. Nothing may run silently.
Rationale, measured: a monolithic review of 1 500 lines took 5.9 minutes and returned JSON into a log
file no agent could consume.

**Change.** `review.md` becomes a sixth artifact with its own grammar and checker; `contracts/review.md`
becomes the skill contract; the return line is stated in `contracts/cli.md`; the plan gains a review
checker and a skill asset.

### Q16. Can a prose verdict block a merge?

**Answer.** Machine verdict and CI gate: the review writes `verdict`, `reviewed` and `blockers` into
the intent frontmatter, and `speclevel check --gate` exits 1 when a spec touched by the diff is not
approved or shipped, or carries open blockers, so CI can block a merge. Rationale: a prose `review.md`
cannot gate a PR.

**Change.** Requirement 27, two lifecycle fields and their findings, two gate findings, `check
--gate` with `--base`, and a frontmatter update in the reviewing skill.

### Q17. How does the tool meet a live repository, and how is work chosen?

**Answer.** Baseline entry: `speclevel baseline <name>` scaffolds intent, architecture, contracts and
tasks by scanning existing code — modules, exported API, schema — because without it the tool cannot
be adopted on a live repo. Plan and execute: `speclevel plan <spec> --json` returns waves, per-task
`blockedBy` and `next`, and the execute-spec skill MUST take its task from the plan and never pick one
by itself. Before work the skill runs preflight — files referenced in tasks that are missing, source
files changed after the spec was approved, a spec older than N days — reporting each and stopping only
on missing files. Task evidence and manual tasks: `claim` and `done` record the files the task
actually touched in the spec's evidence, and the review and diff scope derive from it. A task whose
text starts with `[M]` is manual work an agent cannot do; the agent never claims or completes it, and
a code task that depends on an open `[M]` stops the run.

**Change.** Requirements 28, 29 and 30; two commands; the evidence file in the format contract; the
`[M]` marker in the task grammar; the plan-driven and preflight rules in the delegation contract.

### Q18. What rules does the repository itself enforce?

**Answer.** Project principles, enforceable: a `principles.md` file at the repository root holds 5–9
numbered rules that every spec and every review is judged against. Each rule must carry a `Check:`
line naming how it is verified — `mechanical` with the check id the validator runs, or `review` with
the question the reviewer answers. A rule without a Check line is a validator finding, and the file
may not be a wish list. The validator runs every mechanical principle and reports
`PRINCIPLE_VIOLATED` at critical. The review cites the principle number in a blocker, so a finding is
anchored to a repository rule and not to taste. A spec that contradicts a principle cannot reach
approved. Rationale: a prose constitution is advice an agent may ignore; a numbered rule with a check
is a contract the gate can enforce.

**Change.** Requirement 31, `principles.md` seeded with seven rules, `contracts/principles.md` with
the closed registry of mechanical check ids, and a principles checker in the plan.

### Q19. Can a log be closed while it is empty?

**Answer.** Principle 3 stays as it is: a grilled log must exist and answer at least three questions,
checked mechanically. Add principle 8, review-only, so the log cannot be formally closed while empty:
the grilled log covers the decisions that shaped the scope and the contracts — a log that lists only
trivia does not count; every decision that fixed a boundary, an interface, a data shape or a non-goal
must be in it, with the answer that produced it. The exact question joins the required review rubric
in `contracts/review.md`, and a blocker on it cites `violates principle 8`. The total stays at eight
rules at that moment and grows to nine with the language rule; both figures sit inside the limit of
nine, and the mechanical registry does not change — no new mechanical id.

**Change.** `principles.md` gains rule 8 with a `review` check; `contracts/review.md` gains a
`## Review rubric` section that lists every review-only principle with the question and the citation
form. Rule 9 (`language-boundaries`) arrives later from the language policy, so the file ends at nine
rules: six mechanical, three review.

### Q20. The gate caught the same class twice — what changes in the writing, not the text?

**Answer.** Incremental validation: `speclevel check --file <path>` and `--only <artifact>`
(intent, architecture, contracts, tasks, graph, grill, principles) validate one artifact or one file
in under a second, without a model; the authoring skill runs the matching subset after every block it
writes and may not move to the next block until it is green. Derived values: a number that describes
a list — error codes, principles, tasks, waves, contracts — is never typed by hand; it is omitted
("see the catalogue") or the checker recomputes it and reports `DERIVED_MISMATCH` at critical when the
stated number differs from the counted one. Forward consumption: every task declares `Outputs` and
`Inputs`, and the graph check fails with `GRAPH_FORWARD_CONSUMPTION` when a task consumes something
created in a later wave, or in the same wave without an `after` edge — the exact defect of a task
installing skills whose payloads a later wave creates. The authoring loop is write a block, run its
check, fix, next: it never drafts a whole spec and then validates, and the whole-spec gate must find
no mechanical finding at all — if it does, the loop is broken, not the spec. The repository dogfoods
it: a pre-commit hook runs `speclevel check specs`, and the author's own work is green before every
commit.

**Change.** Requirements 32 to 35; two checkers (`derived`, `forward`) and the `Tree` port that lets
them scan without breaking the checker boundary; `Outputs:`/`Inputs:` in the task grammar; four new
codes; the incremental flags; the authoring skill; and the pre-commit hook.

### Q21. How does a change discovered mid-flight get into the specification?

**Answer.** Three lanes, chosen by what changed and never by who changed it. A **deviation** is an
implementation choice inside an existing contract that changes no observable behaviour: it is appended
to `deviations.md` in the spec folder and gated by nothing. An **amendment** changes an acceptance
criterion, a contract field, an error code, a boundary or a non-goal: it lives in
`amendments/NNN-<slug>.md` and is gated by its delta only. A **scope change** means a task or a unit
should not exist, or is missing: it becomes a new specification, and the old one gets
`status: superseded` with `superseded_by`. Role-agnostic by explicit correction: the tool names
responsibilities, never roles, and assumes no particular set of actors, no number of them, and not
that an actor is an agent. The amendment carries `status`, `revision`, `affects` and `evidence` in its
frontmatter; evidence is part of the artifact so a delta review never rediscovers the facts, and an
amendment without it is invalid. `raise` scaffolds the lane's artifact, `amend apply` bumps the
revision, reopens every affected task that is already done and appends declared new tasks with the
graph updated. An amendment review reads only the amendment, its fragments and its evidence, with two
rounds per revision; the whole-spec review is never re-run for an amendment. The fact that no existing
toolkit does this is why it is designed here rather than borrowed.

**Change.** Requirements 36 to 40; the `deviations.md` and `amendments/` artifacts and their grammars;
two commands; seven findings; the `superseded` state with `superseded_by` and the `revision` field; the
amendment review clause; and four tasks in the plan.

### Q22. What keeps a task or a ship from closing under a known divergence, and what keeps a payload honest?

**Answer.** Two locks and two contracts. A task must not close with a known deviation and a
specification must not ship with a known divergence: `done` refuses while an amendment or an open
deviation names the task, and `ship` and `archive` refuse while any amendment is unapplied. Every
artifact kind declares its structure in `contracts/spec-format.md` — the block kinds it contains and
the required element of each — and `check` validates each file and each block on its own, naming the
block in the finding rather than only the file, so a hallucinated section or a stray row is reported
where it sits. Every machine payload the CLI emits or reads — the report, the plan payload, the
context bundle, the evidence file, the run state, the lifecycle frontmatter, the amendment frontmatter
— has a declared schema with required keys, types and allowed values, and the command validates its own
output before printing; a mismatch is `E_INTERNAL`, because a malformed payload is our defect and never
the caller's. Each block kind and each payload schema carries a fixture, so a drift fails a test
instead of reaching a user.

**Change.** Requirement 41 (structure) and 42 (schemas); the structure table in
`contracts/spec-format.md`; `contracts/schemas.md`; `STRUCTURE_UNDECLARED`, `BLOCK_MALFORMED` and the
`block` field on every finding; `E_AMEND_OPEN` and `E_DEVIATION_OPEN`; and two tasks — the payload
schemas and the structure checker.

### Q23. Where does a block's shape and its number come from?

**Answer.** From the tool, not from memory. The specification has file templates but no block
templates, so whoever adds a requirement, a task, a contract interface, an error row, a grill
question, a review round, a deviation entry or an amendment fragment writes the shape by hand — and
that is where the missing `Outputs:` line, the error row without a condition and the task that drifts
out of the graph come from. Every block kind gets a skeleton under `assets/blocks/<kind>.md` carrying
the same placeholder markers as the file templates, so a fresh block is red until it is filled.
`speclevel add <spec> <kind>` appends the skeleton at the place that kind belongs and owns the number:
`add task --wave <n>` takes the next free number, inserts the block at the end of that wave and adds
it to the graph in the same write; `add requirement` takes the next requirement number;
`add contract <domain>` writes an interface block with an empty error table;
`add error-code <domain> --code X` adds a row whose condition is a placeholder. The author never types
a number, so numbering cannot drift. One test per block kind proves a fresh skeleton is red and the
filled block is green.

**Change.** Requirement 43; the skeletons under `assets/blocks/`; the `add` command with its own error
table; the placement table in `contracts/spec-format.md`; and two tasks — the skeletons and the command.

# Changelog

Notable changes to speclevel, newest first. Versions follow `package.json`.

## Unreleased

### Checks
- Proof references resolve recursively: `(check: N.M)` in a criterion and in an edge-matrix or
  boundary-table cell is allowed and follows criterion N.M's own concrete `(check: <path> > <fragment>)`,
  `(check: cmd: ...)` or `(observable: ...)` with cycle protection; a concrete check must name an
  existing file containing the fragment (open-task `Outputs:` deferral still applies); `cmd:` and
  `observable:` are terminal.
- New `PROOF_REF_UNRESOLVED` for an unknown criterion id, a cycle, a missing file or a missing
  fragment (warn in authoring `check`, critical in `close` and `check --gate` regardless of `evidence:
  optional`); the direct criterion codes (`INTENT_CHECK_UNNAMED`, `INTENT_CHECK_FILE_MISSING`,
  `INTENT_CHECK_TEST_MISSING`) escalate the same way at `close` and `--gate`.

### Skills and templates
- Grill: a recommendation or `out of scope:` entry may not narrow or redefine a source clause; a
  question touching the source takes the inclusive recommendation, its `**Change.**` quotes the
  clause, and autonomous runs never drop a source obligation as a default.
- Author: the `## Source Clauses` table answers every clause with the criteria that cover it; new
  behaviour is additive — an existing exported signal, method, function or field keeps its semantics,
  order and return shape unless the source sentence explicitly asks to change it, prefer a new
  field, method or computed (e.g. `orderedItems`) over redefining the existing collection, and each
  touched existing export gets a preservation criterion with its own check.
- Review: the assertion-quote trace applies to claims with universal words (`all`, `every`, `each`,
  `any`, `unchanged`, `still`) and cells referencing a criterion whose test was added by this change —
  the reviewer quotes `file:line` plus the exact `expect(...)` or assert expression (a paraphrase or
  tick is not accepted), and when the test uses one value the claim names that value or the test
  loops over the declared set. The review also asks for the source quote if an existing export changes
  semantics, order or return shape, requires a closed label set to be one exported constant or array
  imported by the component (not repeated), and requires a unique accessible name on repeated row
  controls (`Priority for <text>`, not the same `aria-label` on every row).
- Intent template: additive API rule and a preservation criterion per touched existing export, a
  compact UI control table (`control | label | states | placement | default`) only where the source
  names a user-visible control, and boundary rows treating `omitted` and explicit `undefined` as two
  inputs.

## 0.3.0 — 2026-12-14

The step-model and verification release: the flow closed the measured holes of 0.2.0 (round count,
weight, lost context in the bundle) and added one-pass review discipline and a human gate at
requirements. See also the `## Migrating to 0.3` section of the README.

### Checks, review and record
- `record --scope` compares against the checker's own scope requirement and refuses before writing
  (`E_RECORD_SCOPE_NARROW`); every honest spelling of `--scope` is accepted.
- `review` opens the text gate by moving a draft to `grilled` under the grill lock; one pass over the
  whole specification; `review --close` refuses `--scope`; `--json` output.
- Acceptance criteria may name the test that proves them (`INTENT_CHECK_UNNAMED`,
  `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`); coverage and test lines are blocking, and
  optional and docs tasks are exempt.
- The rule register is filled and the plan answers it; `--strict` turns every warning into a failure;
  `--gate` refuses to run without `--base`.
- New checkers: boundary tables (`BOUNDARY_UNSTATED`), criterion code names
  (`CRITERION_CODE_UNKNOWN`), contract symbols (`CONTRACT_SYMBOL_UNUSED`), duplicate literal sets and
  error codes (`DUPLICATE_LITERAL_SET`, `DUPLICATE_ERROR_CODE`), mojibake (`ENCODING_MOJIBAKE`),
  unlinked grill changes (`GRILL_CHANGE_UNLINKED`), and `RUN_REDUNDANT_CHECK`.
- `--help` on every verb, with every flag printed.

### Quality artefacts after the blind review
- `SOURCE_CLAUSE_UNCOVERED` (warn): the `## Source Clauses` table of `intent.md` answers every
  sentence of the verbatim `source:` request with a criterion id, an `out of scope: "<quote>"` mirrored
  in `## Out of Scope`, or a `grill: Q<n>`; comparison is tolerant of case, outer quotes and trailing
  punctuation, and an uncovered sentence is quoted in full.
- `EDGE_MATRIX_UNSTATED` (warn): every requirement whose acceptance criteria mutate state carries an
  edge matrix (`operation | empty | exhausted | position | repeat | interleave | failure`) whose edge
  cells are `n/a` or a behaviour with a named `(check: ...)` or `(observable: ...)` proof.
- `CONTRACT_ERROR_NO_CRITERION` (warn): every `E_` code in a contract's `## Errors` table is named by
  an acceptance criterion.
- The `intent.md` template and the requirement block ship both tables as live skeletons; the author,
  grill and review skills carry the derived-state rule (one owning pure function or selector named in
  the contract, no per-value special case) and the source-clause and edge-test review questions.

### Lifecycle, close and claims
- `close --self-review` closes in one command with a recorded reason; every refusal names the next
  call.
- `claim --next` in one call; a specification size guard (`SPEC_TOO_LARGE`); the attempts a task
  leaves; `plan` and `next` keep a task with an open marker ready when its outputs exist.
- `evidence: optional` is the default evidence mode; tests are an option a specification declares.
- The stage walk: `stage <spec>` one stage at a time with per-stage review and one human gate at
  requirements; `check --stage`; `E_STAGES_INCOMPLETE`; the `CLARIFY_OPEN` loop until clean;
  `author --file` writes all blocks in one file.

### Context and bundle
- The task bundle prints the whole requirement with the `(this task owns ...)` marker, the `source:`
  line, `Scope:` and `Modify:` lines, and the decisions recorded in `grill.md`.
- `init` prints a machine note on the result stream; a per-specification run log that the repository
  ignores.

### Robustness and speed
- One command closes (`flow/edges`); a repository's own `.opencode/specs` and `.kiro/specs` are not
  ours (`flow/scan`, the 0.3 change: `SPEC_OUTSIDE_ROOT` only for an explicit path outside the
  configured root); the round is recorded whatever its verdict, `grilled` is reachable, `resolve`
  reads the object, and the templates ship a usable register (`flow/reliability`).
- Tests: families folded into case tables and an in-process CLI bridge — 1010 tests, 966 pass, 44
  skipped, in about 16 seconds (measured 16.4 s in a clean worktree).

## 0.2.0 — 2026-12-12

- Agent detection and the install record; the `record` verb; seams; declared blockers and the
  frontier; the retro and the rejected register; the normal form; set binding.
- `review-light`: the light review mode beside the heavy one; the amend lane; business flow docs.

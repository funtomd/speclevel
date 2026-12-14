# Changelog

Notable changes to speclevel, newest first. Versions follow `package.json`.

## 0.3.0 — 2026-12-14

The step-model and verification release: the flow closed the measured holes of 0.2.0 (round count,
weight, lost context in the bundle) and added one-pass review discipline and a human gate at
requirements. See also the `## Migrating to 0.3` section of the README.

### Checks, review and record
- `record --scope` compares against the checker's own scope requirement and refuses before writing
  (`E_RECORD_SCOPE_NARROW`, `E_RECORD_NO_SCOPE`); every honest spelling of `--scope` is accepted.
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
  unlinked grill changes (`GRILL_CHANGE_UNLINKED`), and `RUN_REDUNDANT_CHECK`, `CLAIM_UNBOUND`,
  `LIFECYCLE_STATUS_DRIFT`.
- `--help` on every verb, with every flag printed.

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
  ours (`flow/scan`, `SPEC_OUTSIDE_ROOT` only for an explicit path outside the configured root);
  the round is recorded whatever its verdict, `grilled` is reachable, `resolve` reads the object, and
  the templates ship a usable register (`flow/reliability`).
- Tests: families folded into case tables and an in-process CLI bridge — 976 tests, 932 pass, 44
  skipped, in about 15 seconds.

## 0.2.0 — 2026-12-12

- Agent detection and the install record; the `record` verb; seams; declared blockers and the
  frontier; the retro and the rejected register; the normal form; set binding.
- `review-light`: the light review mode beside the heavy one; the amend lane; business flow docs.

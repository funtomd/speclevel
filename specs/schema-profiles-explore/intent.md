---
status: grilled
workflow: heavy
updated: 2026-12-07
---

# Intent: schema-profiles-explore

## What it is

Three mechanisms stop being prose and become part of the tool: a **lane** is declared in a data file
instead of being implied by the code, a **profile** decides which verbs a caller sees instead of one
fixed command table, and an **exploration step** decides what to do before any specification exists
instead of being improvised inside a chat.

The first two are data a user edits; the third is one agent skill and one file it writes. Together
they let the same tool serve a one-paragraph change and a contract-heavy feature without a branch in
the checker, and let a user add a third lane — research, proposal, tasks — without touching code.

## Why

The tool knows exactly one shape of specification and one command surface, and both are written in
code: the six artifact kinds sit in the checkers, the verb table sits in the dispatcher, and neither
can be varied by a user who reads the documentation. That is the right default and the wrong ceiling.
A person who wants a lighter lane must delete artifacts and accept findings that describe a
specification he did not intend to write; a person who wants a different workflow must fork.

The wall is also a cost wall for generated work: an architect agent that must choose a lane from prose
reads prose, and two of its readings are both defensible. A lane that is data is a lane a checker can
enforce and two agents can agree on.

The exploration step closes the other gap: the first decision of a project is what to build at all,
and today that decision is unrecorded. A no-stakes step that reads the code, weighs options with their
cost and writes one file outside `specs/` gives the grilling its material and the specification its
evidence, without ever pretending to be the specification.

## Scope

This specification is one deliverable with three units and one boundary: the lane, the profile and the
exploration step ship together, as the owner asked for them in one specification on 2026-12-07, and the
plan keeps each unit dispatchable on its own — the lane first, the profile after it, exploration beside
the profile — so no unit waits for a merge it does not need.

- A lane schema as data: its grammar, its parser, its validation, and the bundled lanes that
  reproduce today's behaviour.
- Lane selection per specification, and the rule that a lane decides which artifacts are required and
  which checkers run.
- A guarantee that no lane can remove the heavy artifact set of the first specification.
- A command profile as data: its grammar, its validation against the verbs the CLI implements, and the
  runtime that refuses a hidden verb.
- An exploration skill, the file it writes, the link from a specification to that file, and the
  refusal to let an exploration artifact live under `specs/`.
- The finding codes these three mechanisms introduce, declared by this specification and registered in
  the one catalogue the tool already has.

## Non-Goals

- No change to the grammar of the six built-in artifacts: `intent.md`, `architecture.md`,
  `contracts/`, `tasks.md`, `grill.md` and `review.md` keep the rules the first specification fixed.
- No edit to the first specification: `specs/speclevel-mvp/` is read by this work and never written.
- No behaviour for `raise`, `amend` or `retro`. The `verb-surface` unit owns them; this specification
  only places their names in a profile and reserves them in the registry, and says so in a finding
  while they are absent.
- No model call in the CLI. Exploration is a skill, exactly as the review and the execution loop are.
- No new runtime dependency, and no YAML library: the subset parser is ours.
- No schema for task lanes and no artifact named `brief.md`: those belong to another unit.
- No schema marketplace, no remote schema, no code generation, no harness binding.

## Out of Scope

- Migrating an existing specification to an explicit `workflow:` field; an absent field means the heavy
  lane, so no file has to change.
- A graphical view of a lane and a UI for editing it.
- Executing a lane's artifacts in a different order from the wave graph of `tasks.md`.

## Requirements

### Requirement 1: A lane of specification is data

#### Acceptance Criteria

1. WHEN a document follows the restricted subset of `contracts/data-files.md` THEN the parser SHALL return its maps, lists and scalars, and reject a tab, a skipped level, a duplicate key and a list item with no parent key, naming the line that carries it; a `#` that follows a value on the same line SHALL remain part of that value, because the subset has no inline comments (check: `test/yaml.test.js`).
2. WHEN the workspace is initialised THEN the bundled data SHALL declare a `light` lane requiring `intent.md`, `tasks.md` and `grill.md`, and a `heavy` lane requiring every one of the six artifact kinds (check: `test/data-files.test.js`).
3. WHEN a project adds a lane file of its own with three artifacts and a specification selects it THEN `check` SHALL validate that specification with no code change and exit 0 on a clean tree (check: `test/e2e.test.js`).
4. WHEN a lane record carries a field outside the closed set of the contract, or omits a required one THEN `check` SHALL report `SCHEMA_INVALID` at critical naming the file and the line (check: `test/schema.test.js`).
5. WHEN `speclevel schema` runs with `--profile expanded` THEN it SHALL print every declared lane with its artifacts and `requires` edges as the object `contracts/data-files.md` quotes, and the verb SHALL be hidden from `default` (check: `test/commands/schema.test.js`, `test/cli.test.js`).
6. WHEN a lane file parses THEN the loader SHALL produce the lane with its artifacts in declared order, each carrying `path`, `kind`, `required`, `requires` and `sections` (check: `test/schema.test.js`).

### Requirement 2: A custom artifact is checked by the sections its lane declares

#### Acceptance Criteria

1. WHEN a custom artifact exists and a section its lane declares is absent THEN `check` SHALL report `SECTION_MISSING` at warn naming the file and the section (check: `test/checker/sections.test.js`).
2. WHEN a custom artifact carries a placeholder marker from the fixed list THEN `check` SHALL report `SECTION_PLACEHOLDER` at critical naming the line (check: `test/checker/sections.test.js`).
3. WHEN a custom artifact declares no sections THEN `check` SHALL report `SCHEMA_NO_SECTIONS` at warn and check only that the artifact exists (check: `test/checker/schema.test.js`).

### Requirement 3: `check` validates the lane data

#### Acceptance Criteria

1. WHEN a `requires` edge names an artifact its lane does not declare THEN `check` SHALL report `SCHEMA_REQUIRES_UNKNOWN` at critical naming the edge (check: `test/checker/schema.test.js`).
2. WHEN the `requires` edges form a cycle THEN `check` SHALL report `SCHEMA_REQUIRES_CYCLE` at critical naming every artifact on the cycle (check: `test/checker/schema.test.js`).
3. WHEN two records of one lane share an id or a path THEN `check` SHALL report `SCHEMA_DUP_ARTIFACT` at critical naming both lines (check: `test/checker/schema.test.js`).
4. WHEN a record's `kind`, the file's `version`, the file's name or a path value leaves the declared vocabulary THEN `check` SHALL report the matching code at critical, and a path that is absolute or resolves outside the specification directory SHALL be `SCHEMA_PATH_OUTSIDE` (check: `test/checker/schema.test.js`).
5. WHEN any of these findings is at critical and `--fail-on=critical` is in force THEN `check` SHALL exit 1 and list the finding in the report's project-level bucket with its file and line (check: `test/commands/check.test.js`).
6. WHEN a record lists its own id in `requires` THEN `check` SHALL report `SCHEMA_REQUIRES_SELF` at critical, separately from a cycle of two or more records (check: `test/checker/schema.test.js`).

### Requirement 4: No lane can lose the heavy artifact set

#### Acceptance Criteria

1. The frame set — the six artifact kinds the first specification fixed — SHALL be a constant in code, never a value read from the data (check: `test/schema.test.js`).
2. WHEN a lane declared `heavy` fails to require one artifact of the frame set with `required: true` THEN `check` SHALL report `SCHEMA_HEAVY_INCOMPLETE` at critical naming the missing artifact, so six declared records with one of them optional do not pass (check: `test/checker/schema.test.js`).
3. WHEN the bundled heavy lane loses an artifact of the frame set THEN the test suite SHALL fail before any release (check: `test/data-files.test.js`).

### Requirement 5: A specification selects its lane

#### Acceptance Criteria

1. WHEN `intent.md` carries `workflow: <lane>` THEN `check` SHALL validate that specification against the named lane, and WHEN the field is absent THEN it SHALL use the heavy lane (check: `test/commands/check.test.js`).
2. WHEN `workflow` names a lane no file declares THEN `check` SHALL report `SCHEMA_UNKNOWN_LANE` at critical and fall back to the heavy lane, so the remaining checks still run (check: `test/checker/schema.test.js`).
3. WHEN the project configuration carries `defaultWorkflow` and the specification has no field THEN the configured lane SHALL be used (check: `test/config.test.js`).
4. WHEN the configuration is read THEN version 1 SHALL remain valid with the two new keys and an unknown key SHALL be ignored rather than refused (check: `test/config.test.js`).

### Requirement 6: `check` obeys the selected lane

#### Acceptance Criteria

1. WHEN a light-lane specification has no `architecture.md` and no `contracts/` THEN `check` SHALL report neither `ARCH_MISSING` nor `CONTRACTS_EMPTY`, and SHALL exit 0 when nothing else fails (check: `test/commands/check.test.js`).
2. WHEN a heavy-lane specification has no `architecture.md` THEN `check` SHALL still report `ARCH_MISSING` at critical; this is the regression keeper for criterion 1 (check: `test/commands/check.test.js`).
3. WHEN `--only` names one of the seven frozen values or an artifact id a declared lane defines THEN only that checker SHALL run and the report SHALL carry `subset`, an id that is neither SHALL be refused as `E_USAGE`, and the incremental mode SHALL validate no data file (check: `test/commands/check.test.js`).
4. WHEN a required artifact of the selected lane has no frozen finding of its own, as `review.md` has none, and the specification has reached the `approved` state THEN `check` SHALL report `SCHEMA_ARTIFACT_MISSING` at critical, and SHALL not report it before that state (check: `test/checker/schema.test.js`).

### Requirement 7: A command profile is data

#### Acceptance Criteria

1. WHEN a profile file follows the grammar of `contracts/data-files.md` THEN the loader SHALL accept it; a file that does not parse or lacks `version`, `name` or `verbs` SHALL be `PROFILE_INVALID` at critical (check: `test/profile.test.js`).
2. The bundled profiles SHALL be `default` and `expanded`, and every verb of `default` SHALL appear in `expanded` (check: `test/data-files.test.js`).
3. WHEN the verb registry is compared with the dispatcher's table THEN the two SHALL name the same verbs, so no verb exists in one place only (check: `test/profile.test.js`).

### Requirement 8: `check` validates the profile data

#### Acceptance Criteria

1. WHEN a profile exposes a verb the CLI does not implement THEN `check` SHALL report `PROFILE_UNKNOWN_VERB` at critical naming the verb and the profile (check: `test/checker/profile.test.js`).
2. WHEN an implemented verb appears in no profile THEN `check` SHALL report `PROFILE_UNREACHABLE_VERB` at critical, so no command becomes invisible (check: `test/checker/profile.test.js`).
3. WHEN no profile named `default` is declared THEN `check` SHALL report `PROFILE_MISSING_DEFAULT` at critical (check: `test/checker/profile.test.js`).
4. WHEN a profile declares a `version` other than 1 THEN `check` SHALL report `PROFILE_VERSION` at critical (check: `test/checker/profile.test.js`).
5. WHEN a profile lists the same verb twice THEN `check` SHALL report `PROFILE_DUP_VERB` at warn (check: `test/checker/profile.test.js`).

### Requirement 9: The active profile drives the command surface

#### Acceptance Criteria

1. WHEN `--profile <name>` is given THEN it SHALL win over the `profile` key of the configuration, and that key SHALL win over the `default` profile (check: `test/cli.test.js`).
2. WHEN a verb outside the active profile is invoked THEN the command SHALL exit 2 with `E_VERB_HIDDEN` naming the profile that exposes it (check: `test/cli.test.js`).
3. WHEN `--help` runs THEN it SHALL print every command the dispatcher implements and SHALL read no file, so it is answered before any filesystem access; a verb a profile hides is still listed there, and the profile refuses it at the call instead (check: `test/cli.test.js`).
4. WHEN the refusal of criterion 2 is requested with `--json` THEN the refusal object SHALL carry the code, the verb and the active profile name (check: `test/cli.test.js`).

### Requirement 10: Exploration is a skill, not a command

#### Acceptance Criteria

1. WHEN `init` runs with any agent convention THEN it SHALL install `explore-spec` beside the execution and the reviewing skills (check: `test/commands/init.test.js`).
2. The command surface SHALL expose no exploration verb in either profile (check: `test/cli.test.js`).
3. The authoring skill asset SHALL contain the two literals `contracts/exploration.md` quotes — the skill name `explore-spec` and the path `.speclevel/explore/` — and a test SHALL assert both (check: `test/commands/init.test.js`).

### Requirement 11: Exploration writes one file outside `specs/`, and the specification links it

#### Acceptance Criteria

1. WHEN the exploration file misses one of its four sections or carries them out of order THEN `check` SHALL report `EXPLORE_BAD_SECTION` at warn naming the section (check: `test/checker/explore.test.js`).
2. WHEN `explore:` names a file that does not exist THEN `check` SHALL report `EXPLORE_LINK_UNKNOWN` at critical, and a value that is not a slug or that escapes the exploration directory SHALL be `EXPLORE_BAD_SLUG` (check: `test/checker/explore.test.js`).
3. WHEN an exploration file exists under `specs/` THEN `check` SHALL report `EXPLORE_INSIDE_SPECS` at critical in the project-level bucket (check: `test/checker/explore.test.js`).
4. WHEN a specification carries an exploration file but no `grill.md` THEN `check` SHALL still report `GRILL_MISSING` at critical (check: `test/commands/check.test.js`).
5. WHEN the exploration file carries a placeholder marker from the fixed list THEN `check` SHALL report `EXPLORE_PLACEHOLDER` at critical naming the line (check: `test/checker/explore.test.js`).

### Requirement 12: One finding registry, declared by the specification that introduces a code

#### Acceptance Criteria

1. Every finding code in this specification's contracts SHALL exist in the single catalogue, and every catalogue code this specification introduces SHALL appear in one of its contracts, proved by a test that reads both tables (check: `test/findings.test.js`).
2. The first specification's directory SHALL not be edited, and that specification SHALL still pass `check` after the change (check: `test/e2e.test.js`).

### Requirement 13: Today's behaviour is preserved

#### Acceptance Criteria

1. WHEN neither `.speclevel/schema/` nor `.speclevel/profiles/` exists and every verb the bundled profiles name is implemented THEN the bundled data SHALL be used and no finding from the new families SHALL appear (check: `test/commands/check.test.js`).
2. WHEN a specification carries no `workflow` field THEN it SHALL be checked against the heavy lane, and a specification that carries the six artifact kinds SHALL keep the verdict it has today; this is the regression keeper for criterion 1 (check: `test/commands/check.test.js`).
3. WHEN `init` runs THEN it SHALL write the data files and the exploration skill, and `--dry-run` SHALL list them and write nothing (check: `test/commands/init.test.js`).

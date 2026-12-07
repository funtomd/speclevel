# Implementation Plan: schema-profiles-explore

Mode: stabilize

## Overview

Bottom-up: the finding catalogue, the YAML subset and the two loaders first, because every checker
reads them; then the four checkers, each pure and each testable against an in-memory tree; then the
bundled lanes and profiles, because they are data the later tasks read; then the commands that wire the
data into `check`, the `schema` verb and the profile-driven surface; then the installation and the
writing; then one end-to-end proof that a third lane needs no code. Every task declares what it creates
and what it consumes, so the graph refuses a task whose input does not exist yet.

## Tasks

- [ ] 1. Finding catalogue of this specification
  - Files: `src/findings.js`, `test/findings.test.js`
  - Outputs: `src/findings.js`, `test/findings.test.js`
  - Inputs: `specs/schema-profiles-explore/contracts/data-files.md`, `specs/schema-profiles-explore/contracts/exploration.md`
  - Every row of both contracts' `## Errors` tables whose Severity cell is `critical`, `warn` or `info` enters the single `CATALOGUE` with exactly that severity; a refusal row has no severity and is not a finding, so it does not enter.
  - `makeFinding` stays the only factory and still takes the severity from the catalogue; no checker writes a severity of its own.
  - `test/findings.test.js` parses both tables, collects the rows carrying a severity, and asserts equality in both directions with the catalogue entries whose code starts `SCHEMA_`, `SECTION_`, `PROFILE_` or `EXPLORE_`; it also proves that no such code appears twice.
  - The paths stay valid after this specification is archived, because the frozen lifecycle keeps an archived specification in its own directory: the archive is a state, not a move, so the test reads the same two files for the life of the repository.
  - The first specification's catalogue table is not read as a source and not edited.
  - _Type: backend_
  - _Requirements: 12.1_
  - _Tests: yes_

- [ ] 2. Restricted YAML subset parser
  - Files: `src/yaml.js`, `test/yaml.test.js`
  - Outputs: `src/yaml.js`, `test/yaml.test.js`
  - Inputs: `specs/schema-profiles-explore/contracts/data-files.md`
  - `parseDocument(text)` returns `{ok: true, value}` or `{ok: false, error: {line, message}}` and never throws; a map becomes an object, a list an array, a scalar a string.
  - Two-space indentation, no tabs; a line whose first non-space character is `#` is a comment; there are no inline comments, so a `#` after a value stays inside that value and `path: x # y` yields the scalar `x # y`; no anchors, no multi-line scalars, no quoting rules; `[]` is the empty list; `key:` with nothing after it and no indented block is the empty string.
  - A duplicate key at one level, an indent that skips a level, a tab anywhere, a list item with no parent key and a stray colon in a key are errors with a 1-based line; a scalar keeps every colon after the first.
  - The idiom `- id: intent` opens a map inside a list, and the following indented lines of the same item attach to it.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 3. Verb registry and profile loader
  - Files: `src/verbs.js`, `src/profile.js`, `test/profile.test.js`
  - Outputs: `src/verbs.js`, `src/profile.js`, `test/profile.test.js`
  - Inputs: `specs/schema-profiles-explore/contracts/data-files.md`
  - `src/verbs.js` is the single registry and it is the dispatcher's own table: `verbs` lists every implemented verb, including `schema`; `isKnown` and `isImplemented` are the only predicates, and there is no second list of names.
  - `parseProfile(text, file)` returns a Profile or a typed error for a file that is not a JSON object with `version`, `name` and a `verbs` array of strings, or whose `name` differs from the file's base name; the object set is closed.
  - `resolveProfile({flag, config, files})` applies the order flag, then the `profile` key, then `default`, and reports which source decided; it reads no file.
  - A duplicate name in `verbs` is preserved by the loader, because the finding belongs to the checker; the loader never deduplicates silently. A name the registry lacks is kept for the same reason.
  - `test/profile.test.js` compares the registry with the dispatcher's table, so a verb added to one and not the other fails the suite.
  - _Type: backend_
  - _Requirements: 7.1, 7.3_
  - _Tests: yes_

- [ ] 4. Configuration keys for the lane and the profile
  - Files: `src/config.js`, `test/config.test.js`
  - Outputs: `src/config.js`, `test/config.test.js`
  - Inputs: `specs/schema-profiles-explore/contracts/data-files.md`
  - `readConfig` keeps `version: 1`; adds optional `profile` and `defaultWorkflow`, each a non-empty string matching `^[a-z][a-z0-9-]{0,31}$`; an unknown key is ignored, not refused.
  - A missing file still yields the defaults; bad JSON, a non-string `specsDir` or a malformed `profile` or `defaultWorkflow` still raise `E_CONFIG`.
  - `resolveSpecsDir` and every existing behaviour are unchanged.
  - _Type: backend_
  - _Requirements: 5.3, 5.4_
  - _Tests: yes_

- [ ] 5. Lane loader and the frame set
  - Files: `src/schema.js`, `test/schema.test.js`
  - Outputs: `src/schema.js`, `test/schema.test.js`
  - Inputs: `src/yaml.js`, `specs/schema-profiles-explore/contracts/data-files.md`
  - `FRAME` is a frozen constant naming `intent`, `architecture`, `contracts`, `tasks`, `grill` and `review`; it is exported for the loader and is never read from a data file.
  - `parseLane(text, file)` returns a Lane or a typed error: the closed record, the id and path patterns, `kind` in `file|dir`, no duplicate id or path, `lane` equal to the base name, one `version: 1`.
  - `resolveLane({workflow, defaultWorkflow, files})` applies the frontmatter field, then the configuration, then `heavy`, and reports the source that decided.
  - The loader is pure: text in, objects out, no filesystem and no process.
  - _Type: backend_
  - _Requirements: 1.4, 1.6, 4.1_
  - _Tests: yes_

- [ ] 6. Lane schema checker
  - Files: `src/checker/schema.js`, `test/checker/schema.test.js`
  - Outputs: `src/checker/schema.js`, `test/checker/schema.test.js`
  - Inputs: `src/schema.js`, `src/findings.js`, `specs/schema-profiles-explore/contracts/data-files.md`
  - Findings: `SCHEMA_INVALID`, `SCHEMA_REQUIRES_UNKNOWN`, `SCHEMA_REQUIRES_SELF`, `SCHEMA_REQUIRES_CYCLE`, `SCHEMA_DUP_ARTIFACT`, `SCHEMA_UNKNOWN_KIND`, `SCHEMA_VERSION`, `SCHEMA_BAD_NAME`, `SCHEMA_PATH_OUTSIDE`, `SCHEMA_NO_SECTIONS`, `SCHEMA_HEAVY_INCOMPLETE`, `SCHEMA_UNKNOWN_LANE`, `SCHEMA_ARTIFACT_MISSING`.
  - A loader failure becomes `SCHEMA_INVALID` at the line the loader reports, so a data file that does not parse produces one finding instead of an exception.
  - A cycle finding names every artifact on the cycle; a duplicate names both lines; a bad path names the segment that leaves the directory; a self-edge is `SCHEMA_REQUIRES_SELF`, reported once and before the cycle check so a one-record cycle is not also reported as a cycle.
  - A missing required artifact keeps its frozen code where the catalogue reports its absence (`INTENT_MISSING`, `ARCH_MISSING`, `CONTRACTS_EMPTY`, `GRILL_MISSING`); `SCHEMA_ARTIFACT_MISSING` covers `review.md` and custom ids only, and `review.md` is required from the `approved` state onward and not before, so no specification that passes today starts failing.
  - A lane declared `heavy` is measured on `required: true`, not on the presence of a record: six records with one of them optional is `SCHEMA_HEAVY_INCOMPLETE`.
  - The checker takes the parsed lanes, the specification state and a `Tree`; it imports no `node:fs`.
  - _Type: backend_
  - _Requirements: 2.3, 3.1, 3.2, 3.3, 3.4, 3.6, 4.2, 5.2, 6.4_
  - _Tests: yes_

- [ ] 7. Universal section checker for a custom artifact
  - Files: `src/checker/sections.js`, `test/checker/sections.test.js`
  - Outputs: `src/checker/sections.js`, `test/checker/sections.test.js`
  - Inputs: `src/schema.js`, `src/findings.js`
  - Findings: `SECTION_MISSING` at warn per declared section and `SECTION_PLACEHOLDER` at critical per line.
  - A heading counts only as a level-two heading with exactly the declared title, in any order; a declared section may appear once.
  - The placeholder list is imported from the module that already holds it; a second copy of the list is a defect.
  - Built-in ids are not section-checked, because their own checkers own them; a `dir` artifact is presence-checked by the schema checker.
  - Pure: `{id, file, sections, text}` in, findings out.
  - _Type: backend_
  - _Requirements: 2.1, 2.2_
  - _Tests: yes_

- [ ] 8. Profile checker
  - Files: `src/checker/profile.js`, `test/checker/profile.test.js`
  - Outputs: `src/checker/profile.js`, `test/checker/profile.test.js`
  - Inputs: `src/profile.js`, `src/verbs.js`, `src/findings.js`
  - Findings: `PROFILE_INVALID`, `PROFILE_VERSION`, `PROFILE_UNKNOWN_VERB`, `PROFILE_UNREACHABLE_VERB`, `PROFILE_MISSING_DEFAULT`, `PROFILE_DUP_VERB`.
  - The unreachable rule compares every registry verb against the union of the declared profiles, so a verb no profile lists is critical; a name the registry lacks is critical in every profile that lists it.
  - The checker reads the parsed profiles and the registry; it takes no `Tree` and imports no `node:fs`.
  - _Type: backend_
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
  - _Tests: yes_

- [ ] 9. Exploration checker and the misplaced-file scan
  - Files: `src/checker/explore.js`, `test/checker/explore.test.js`
  - Outputs: `src/checker/explore.js`, `test/checker/explore.test.js`
  - Inputs: `src/findings.js`, `specs/schema-profiles-explore/contracts/exploration.md`
  - Findings: `EXPLORE_BAD_SECTION`, `EXPLORE_PLACEHOLDER`, `EXPLORE_LINK_UNKNOWN`, `EXPLORE_BAD_SLUG`, `EXPLORE_INSIDE_SPECS`.
  - The file grammar is the four level-two headings in this order — `## Question`, `## Options`, `## Recommendation`, `## Read` — plus the `Option`, `Cost` and `Risk` column titles of the options table; a heading out of order is the same finding as a missing one; the link is a slug resolved under `.speclevel/explore/`.
  - The misplaced scan walks `specs/` through the `Tree` and reports one finding per Markdown file carrying all four headings; it reports nothing for a file that carries three.
  - The placeholder list is imported, never copied; the checker imports no `node:fs`.
  - _Type: backend_
  - _Requirements: 11.1, 11.2, 11.3, 11.5_
  - _Tests: yes_

- [ ] 10. Bundled lanes and profiles
  - Files: `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `assets/profiles/default.json`, `assets/profiles/expanded.json`, `test/data-files.test.js`
  - Outputs: `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `assets/profiles/default.json`, `assets/profiles/expanded.json`, `test/data-files.test.js`
  - Inputs: `src/schema.js`, `src/profile.js`, `specs/schema-profiles-explore/contracts/data-files.md`
  - `light` requires `intent`, `tasks` and `grill`; `heavy` requires the whole frame set with `contracts` after `architecture`; both declare every artifact of their lane in the order a reader uses.
  - `default` lists the human surface and keeps `claim`, `done` and `release`, because the execution skill calls them; `expanded` contains every verb of `default` plus `raise`, `amend`, `retro`, `baseline` and `schema`.
  - The test parses every bundled file through the loaders, asserts that `heavy` requires every id of `FRAME`, that `expanded` contains `default`, and fails when one frame artifact is removed from `heavy`.
  - _Type: backend_
  - _Requirements: 1.2, 4.3, 7.2_
  - _Tests: yes_

- [ ] 11. The `schema` command
  - Files: `src/commands/schema.js`, `test/commands/schema.test.js`
  - Outputs: `src/commands/schema.js`, `test/commands/schema.test.js`
  - Inputs: `src/schema.js`, `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `specs/schema-profiles-explore/contracts/data-files.md`
  - With no argument it prints one line per lane: the lane id, the file it came from and its artifact ids in declared order; with a lane it prints that lane's records with `path`, `kind`, `required`, `requires` and `sections`.
  - `--json` prints exactly the object `contracts/data-files.md` quotes — `event`, `command`, `lane` (the requested lane or null), and `lanes`, each with `lane`, `source`, `file` and `artifacts` — and nothing else on that line; the test asserts that shape key by key rather than a truncated prefix.
  - An unknown lane is `E_SCHEMA_NOT_FOUND` at exit 2; an unreadable or unparsable file is `E_DATA_FILE` at exit 2, because this command acts on the data instead of validating it.
  - It writes nothing, and every step that can take more than a second announces itself before it blocks.
  - _Type: backend_
  - _Requirements: 1.5_
  - _Tests: yes_

- [ ] 12. `check` obeys the lane and validates the data
  - Files: `src/checker/index.js`, `src/commands/check.js`, `test/commands/check.test.js`
  - Outputs: `src/checker/index.js`, `src/commands/check.js`, `test/commands/check.test.js`
  - Inputs: `src/schema.js`, `src/checker/schema.js`, `src/checker/sections.js`, `src/checker/profile.js`, `src/checker/explore.js`, `src/config.js`, `src/findings.js`, `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `assets/profiles/default.json`, `assets/profiles/expanded.json`
  - For each specification, resolve the lane from `workflow`, then `defaultWorkflow`, then `heavy`, and run only the checkers the lane declares: a required artifact's own frozen checker when the lane requires it, the section checker for a custom artifact, nothing for an artifact the lane omits.
  - Validate both data-file kinds on a whole run, put those findings in `global[]` with a project-relative path, and never raise `E_DATA_FILE`: a file that does not parse is `SCHEMA_INVALID` or `PROFILE_INVALID` at critical, and the run falls back to the bundled data for that lane or profile so the rest of the report still exists.
  - `--only` and `--file` keep the frozen incremental mode: one checker, one `subset` report, and no data file validated. `--only` accepts the seven frozen values and any artifact id a declared lane defines; a value that is neither is `E_USAGE`.
  - Resolve the `explore:` link of each specification and run the misplaced-file scan once per run; a specification with an exploration file and no `grill.md` still reports `GRILL_MISSING`.
  - `--fail-on`, `--gate`, `--base`, `--all`, `--file` and `--watch` keep their frozen meaning; a tree without project data files produces no finding from the new families.
  - _Type: backend_
  - _Requirements: 3.5, 5.1, 6.1, 6.2, 6.3, 11.4, 13.1, 13.2_
  - _Tests: yes_

- [ ] 13. The active profile drives the command surface
  - Files: `src/cli.js`, `src/exit.js`, `test/cli.test.js`
  - Outputs: `src/cli.js`, `src/exit.js`, `test/cli.test.js`
  - Inputs: `src/profile.js`, `src/verbs.js`, `src/config.js`, `src/commands/schema.js`, `assets/profiles/default.json`, `assets/profiles/expanded.json`
  - `--profile <name>` is global and wins over the configuration key, which wins over `default`; an unknown name is `E_PROFILE_NOT_FOUND` at exit 2.
  - A verb outside the active profile exits 2 with `E_VERB_HIDDEN`, and the message names the profile that exposes it; `--json` emits `{ "event": "error", "code": "E_VERB_HIDDEN", "verb": "...", "profile": "..." }`.
  - `--help` prints the dispatcher's full table and reads no file, so it is answered before the Node check and before any filesystem access; a verb the active profile hides stays listed there and refuses at the call, and the test asserts the same output with and without `--profile`.
  - `schema` is dispatched lazily like every other command, so a tree without the module still answers `--help`; invoking it under `default` exits 2 with `E_VERB_HIDDEN`.
  - _Type: backend_
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 10.2_
  - _Tests: yes_

- [ ] 14. `init` installs the data, the exploration skill and the authoring pointer
  - Files: `src/commands/init.js`, `src/agents/conventions.js`, `assets/skills/explore-spec.md`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `test/commands/init.test.js`
  - Outputs: `src/commands/init.js`, `src/agents/conventions.js`, `assets/skills/explore-spec.md`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `test/commands/init.test.js`
  - Inputs: `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `assets/profiles/default.json`, `assets/profiles/expanded.json`, `specs/schema-profiles-explore/contracts/exploration.md`
  - `init` writes `.speclevel/schema/light.yaml`, `.speclevel/schema/heavy.yaml`, `.speclevel/profiles/default.json` and `.speclevel/profiles/expanded.json`, and installs `explore-spec` beside the execution and the reviewing skills for every selected convention.
  - `--dry-run` lists every planned file as `created`, `unchanged`, `replaced` or `skipped` and writes nothing; the managed instruction block and `--force` keep their frozen behaviour.
  - The skill asset carries the algorithm of `contracts/exploration.md`, the four headings, the one return line and the refusal to write under `specs/`; it names no external toolkit, as principle 2 requires.
  - The three authoring skills name the exploration step before the first grill question and the lane read before the first artifact is written; each carries the two literals `contracts/exploration.md` quotes verbatim — `explore-spec` and `.speclevel/explore/` — and points at the skill rather than repeating its algorithm.
  - `test/commands/init.test.js` asserts the installed file set per convention, both literals in every installed authoring skill, that the installed copy equals the asset, and that `--dry-run` writes nothing.
  - _Type: backend_
  - _Requirements: 10.1, 10.3, 13.3_
  - _Tests: yes_

- [ ] 15. README: the three mechanisms in the user's terms
  - Files: `README.md`
  - Outputs: `README.md`
  - Inputs: `assets/schema/heavy.yaml`, `assets/profiles/expanded.json`, `specs/schema-profiles-explore/contracts/data-files.md`, `specs/schema-profiles-explore/contracts/exploration.md`
  - One section per mechanism: a lane file with a copyable example and the finding that fires when the heavy set is cut, a profile with its two bundled names and the refusal of a hidden verb, and the exploration step with its file, its one-line return and the refusal to write under `specs/`.
  - Every claim names the command that demonstrates it, so a reader can run the demonstration; no sentence names an external toolkit, as principle 2 requires.
  - The README stays English and gains no number describing a list of tasks, waves or contracts.
  - _Type: docs_
  - _Requirements: 10.3_
  - _Tests: no_

- [ ] 16. End to end: a third lane without code
  - Files: `test/e2e.test.js`
  - Outputs: `test/e2e.test.js`
  - Inputs: `src/cli.js`, `src/commands/init.js`, `src/commands/check.js`, `assets/schema/light.yaml`, `assets/schema/heavy.yaml`, `assets/profiles/default.json`, `assets/profiles/expanded.json`
  - In a temporary git repository: `init`, then a project lane `.speclevel/schema/research-first.yaml` with a custom `research` artifact carrying declared sections, then a specification selecting it; `check` exits 0 with no critical finding and no code change.
  - Break each data class in turn — an unknown `requires` id, a cycle, a duplicate id, a path that leaves the directory, a `heavy` lane missing one frame artifact, a profile exposing an unknown verb — and assert exit 1 with the code and the line.
  - An exploration file written under `specs/` exits 1 with `EXPLORE_INSIDE_SPECS`; an `explore:` link to a missing file exits 1 with `EXPLORE_LINK_UNKNOWN`; a specification with an exploration file and no `grill.md` still exits 1 with `GRILL_MISSING`.
  - In the repository itself, `check specs/speclevel-mvp --fail-on=critical` exits 0 and `git status --porcelain specs/speclevel-mvp` is empty, so the first specification is proved unchanged.
  - _Type: backend_
  - _Requirements: 1.3, 12.2_
  - _Tests: yes_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4"] },
    { "id": 1, "tasks": ["5", "6", "7", "8", "9"], "dependsOn": [0] },
    { "id": 2, "tasks": ["10"], "dependsOn": [1] },
    { "id": 3, "tasks": ["11", "12"], "dependsOn": [2] },
    { "id": 4, "tasks": ["13", "14", "15", "16"], "dependsOn": [3] }
  ],
  "after": {
    "6": ["5"],
    "7": ["5"],
    "16": ["13", "14"]
  }
}
```

## Notes

Spec-level dependencies: `speclevel-mvp` and `verb-surface`. The machine-readable line is
`Spec dependsOn: ["speclevel-mvp", "verb-surface"]`. Declared here rather than inside the wave graph,
because the frozen format reserves the graph's `dependsOn` for wave ids. Both dependencies are satisfied
by the mainline text: each specification's text lives in the base branch before wave 0, so the plan
carries no branch of its own for them.

- `speclevel-mvp` — every `src/` and `assets/` path this plan edits is created by that specification,
  and its implementation is in flight, not in this branch. It merges first; this branch is cut after it,
  and no task here creates a module from nothing.

- The `verb-surface` unit introduces the verbs `raise`, `amend` and `retro`, and it edits the same files
  this specification edits: `src/cli.js`, `src/verbs.js`, `src/exit.js` and `src/findings.js`. That is
  both a contract dependency and a file overlap, so the unit merges first and this branch is cut after
  it. No other unit is named: nothing here consumes its contract or shares a file with it, and if the
  conductor finds another overlap, the order is that unit first.
- That order is what makes the profiles honest: `src/verbs.js` is the dispatcher's own table, so once
  `verb-surface` has merged, `raise`, `amend` and `retro` are implemented verbs and the bundled
  `expanded` profile may name them without any finding. There is no reserved class and no transitional
  warning; a tree where the dispatcher lacks one of those verbs is a tree where the declared dependency
  was not honoured, and `PROFILE_UNKNOWN_VERB` says so at critical. No task here implements those three
  verbs, documents their behaviour or tests it.
- Review order: the whole specification first, then waves ascending, then the `after` edges inside a
  wave. Inside wave 0 the diffs are independent; inside wave 1 only `6` and `7` wait for `5`.
- `src/findings.js` is edited by task 1 only; every checker consumes it.
- `src/schema.js` is created by task 5 and read by tasks 6, 7, 10, 11 and 12; a second parser of a lane
  file anywhere is a defect the review rejects.
- `src/profile.js` and `src/verbs.js` are created by task 3 and read by tasks 8, 10, 13 and 16; the verb
  registry is the only list of verb names, and `src/cli.js` dispatches from it.
- `src/config.js` is edited by task 4 only, before any reader exists, so no command reads a key it does
  not know.
- `src/checker/index.js` and `src/commands/check.js` are edited by task 12 only; the checkers of tasks 6
  to 9 stay pure and are called from there.
- `src/cli.js` and `src/exit.js` are edited by task 13 only.
- `src/commands/init.js` and `src/agents/conventions.js` are edited by task 14 only.
- `specs/speclevel-mvp/` is read and never written: the frozen contract files are not edited, and task 16
  proves the directory is unchanged.
- Every backend task uses built-in `node:` modules only; tests run as `node --test --test-concurrency=4`
  and the concurrency is never raised.
- Language: every file this specification writes is English, as principle 9 states and its mechanical
  check enforces; no file names an external toolkit, as principle 2 requires.
- No worker runs `init` against the repository root: the data files this specification ships land in
  `assets/`, and the project copies are written only inside a temporary directory or by a fixture.

## Seams

- Every data-file checker takes the `Tree` port, so the grammar findings of tasks 6, 7 and 9 are provable
  against an in-memory tree and no test needs a temporary directory or a real filesystem write.
- The verb registry is injected into profile resolution and into the help renderer, so a hidden verb and
  the fixed help text are testable without spawning a process.
- The project root reaches every reader through `--dir`, so a fixture project is a directory and not an
  environment variable; nothing in tasks 5 to 16 reads a process environment for a path.
- The exploration root and the specified root are both derived from one resolution of `--dir`, so the
  link check, the misplaced scan and the specification check cannot disagree about where the project is.
- `src/commands/schema.js` reads through the same `Tree`, so its output is asserted in memory and it has
  no path of its own to special-case.

## Verification

Before handing a task back, a worker runs these commands from the repository root and gets the stated
result:

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js --profile expanded schema
node bin/speclevel.js --help
```

Expected: `npm test` exits 0 with no failing test; `check` prints a summary with zero `critical`
findings and exits 0; `schema` lists the bundled lanes under `expanded` and exits 2 with
`E_VERB_HIDDEN` without it; `--help` lists every implemented command and prints the same text with and
without an added `--profile expanded`. A red line is a reason not to hand the task back, never a reason
to rewrite the test.

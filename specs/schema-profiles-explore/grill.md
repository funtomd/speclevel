# Grill: schema-profiles-explore

The questions below were asked before this specification was written, in the round of 2026-12-07. Each
answer is the owner's word, recorded here in English and labelled with the round and the question number;
the `Change` paragraph names the artefact the answer moved. Decisions that could not be put to the owner
are listed at the end in the `asked: assumed - <reason>` form, never as answers.

### Q1. Which artifacts does each lane require?

**Answer.** asked: owner, round 2026-12-07 - question 1. The light lane carries `intent.md`, `tasks.md` and
`grill.md`; the heavy lane carries all six artifact kinds. `architecture.md`, `contracts/` and
`review.md` are optional in the light lane, and `grill.md` is always required because principle 3 is
mechanical.

**Change.** The bundled `light` lane requires three artifacts and `heavy` requires the frame set; the
section checkers only run for the artifacts a lane declares, so a light specification without
`architecture.md` and `contracts/` is valid.

### Q2. Does the lane decide which checks run?

**Answer.** asked: owner, round 2026-12-07 - question 2. Yes: the required artifacts and the set of checkers come
from the lane, so a light specification without `architecture.md` and `contracts/` no longer yields
`ARCH_MISSING` or `CONTRACTS_EMPTY`, and `--only` accepts an artifact id from the schema instead of only
the built-in checkers.

**Change.** `check` resolves the lane before it chooses a checker, and the `--only` vocabulary becomes
the union of the artifact ids the declared lanes define.

### Q3. How does a specification choose its lane, and what does an absent choice mean?

**Answer.** asked: owner, round 2026-12-07 - question 3. A `workflow:` field in the `intent.md` frontmatter, absent
means the heavy lane, so no existing specification changes. The project default is an optional
`defaultWorkflow` key in `.speclevel/config.json`, and the configuration version stays 1.

**Change.** The lane resolution order is the frontmatter field, then the configuration, then `heavy`;
`src/config.js` gains two optional keys and no version bump.

### Q4. How is an artifact checked when it has no built-in grammar?

**Answer.** asked: owner, round 2026-12-07 - question 4. A closed record — `id`, `path`, `kind`, `required` or
`optional`, `requires[]`, `sections[]` — plus a universal section checker: the declared sections must be
present and no placeholder marker may appear. Own grammar only for the six built-ins, and that is what
makes a third lane possible without code.

**Change.** The lane record is closed and the section checker is a separate module; a lane of research,
proposal and tasks is checked the moment its file exists.

### Q5. Where do the data files live, and in which format?

**Answer.** asked: owner, round 2026-12-07 - question 5. `.speclevel/schema/<lane>.yaml` and
`.speclevel/profiles/<name>.json`, with the built-ins in `assets/schema/` and `assets/profiles/`, and
`version: 1` in each file. The YAML is a restricted subset with its own grammar and our own parser,
because there is no dependency budget; profiles are JSON. With no files present, behaviour is unchanged.

**Change.** The contract fixes both grammars, the parser is a task of its own, and the bundled files
reproduce today's behaviour for a project that never writes one.

### Q6. What proves that no lane can lose the heavy artifact set?

**Answer.** asked: owner, round 2026-12-07 - question 6. The guarantee is a constant in code that references the first
specification; a lane declared `heavy` must cover that set or the finding is critical — otherwise the
check compares data with data and proves nothing.

**Change.** The frame set is a constant in the lane loader and is never read from a data file; a `heavy`
lane missing one artifact is `SCHEMA_HEAVY_INCOMPLETE`.

### Q7. Which verbs stay in the default profile?

**Answer.** asked: owner, round 2026-12-07 - question 7. Everything except `raise`, `amend`, `retro`, `baseline` and
`schema`. `claim`, `done` and `release` stay in `default`, because the execution skill calls them, and
`expanded` is `default` plus the five hidden verbs.

**Change.** The two bundled profiles are data, and the difference between them is exactly five verb names.

### Q8. How is a profile selected, and what happens when a hidden verb is called?

**Answer.** asked: owner, round 2026-12-07 - question 8. A `profile` key in `.speclevel/config.json`, with
`--profile <name>` overriding it; a hidden verb returns `E_VERB_HIDDEN` at exit 2 naming `expanded`, and
`--help` lists the visible verbs only. `check` proves that every visible verb exists and that every
hidden one is reachable through `expanded`.

**Change.** The CLI gains one global flag and one refusal; the profile checker gains the reachability
rule. The help text is the one place where this answer could not be implemented as written: `--help` is
answered before any filesystem access, so it prints the dispatcher's table and a hidden verb refuses at
the call — recorded as a deviation at the end of this file, with the answer above left as the owner gave
it.

### Q9. Is exploration a separate skill or a step inside the authoring skill?

**Answer.** asked: owner, round 2026-12-07 - question 9. A separate skill, `explore-spec`, next to `review-spec` and
`execute-spec`; it runs before a specification exists, takes the wish and a slug, and is installed by the
same convention as the other two.

**Change.** `init` installs a third skill per convention and the authoring skill points at it, because a
step inside the authoring skill has no input before a specification exists.

### Q10. What does the exploration step leave, and where?

**Answer.** asked: owner, round 2026-12-07 - question 10. One file, `.speclevel/explore/<slug>.md`, with a fixed
grammar — the question, the options with their cost and risk, the recommendation, the files read —
outside `specs/`. An optional `explore:` field in `intent.md` links it, and a finding is reported when an
exploration file appears under `specs/`. Grilling stays mandatory and exploration never replaces it.

**Change.** The exploration contract fixes the four sections and the one-line return; `check` resolves the
link and scans `specs/` for a misplaced file; a specification with an exploration file and no `grill.md`
still fails.

### Q11. Where do the new finding codes live?

**Answer.** asked: owner, round 2026-12-07 - question 11. In this specification's contracts,
`contracts/data-files.md` and `contracts/exploration.md`. The first specification's findings contract is
not touched; the registry in code stays single, and the review checks that it covers both contracts.

**Change.** The frozen specification is read and never written, the contract files declare every new code
with its severity, and a test compares the tables with the catalogue in both directions.

### Q12. Which test mode and which coverage does this specification take?

**Answer.** asked: owner, round 2026-12-07 - question 12. `Mode: stabilize`; the grammars and the checkers carry
`_Tests: yes`, the skills and the documentation carry `_Tests: no`.

**Change.** The plan opens with `Mode: stabilize`, every parser and checker task owns its test file, and
the documentation task writes none.

## Assumed, not asked

`asked: assumed - <reason>` is the only form used here. Three of these depend on the second
specification, which is written in parallel and could not be read; the fourth is the scope boundary.

- `asked: assumed - the unit that owns the three verbs sits at specs/verb-surface/`; the owner's
  correction named the unit `verb-surface` and set the dependency to it, and only the directory path is
  inferred from the naming rule every specification in this repository follows.
- `asked: assumed - the verb surface of that unit includes raise, amend and retro`; this specification
  does not describe their behaviour, does not test it and does not document it, and it names the three
  only in the bundled expanded profile, where their presence is honest because that unit merges first.
- `asked: assumed - brief.md and the task lanes belong to that unit` and are not artifacts of any lane
  this specification declares; no lane file, contract or task here mentions them.
- `asked: assumed - the scope boundary is this directory`: the owner's brief of 2026-12-07 asks for the
  three mechanisms in one specification with one requirement block per mechanism, so the lane, the
  profile and the exploration step ship here as three units and not as three specifications; the plan
  keeps each unit separately dispatchable, the lane first and the profile after it.
- `asked: assumed - deviation from question 8 on the help text`: the answer says `--help` lists the
  visible verbs only, and that cannot be implemented without reading a profile file before the frozen
  entry-point gate, which forbids any filesystem access before `--help` is answered. The help text
  therefore prints the dispatcher's full table, and a hidden verb stays listed there and refuses at the
  call with `E_VERB_HIDDEN`; the rule of the answer holds for the call, not for the help text. The
  answer itself stays as the owner gave it.

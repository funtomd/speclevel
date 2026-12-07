# Architecture: schema-profiles-explore

## Overview

The tool gains two data files and one skill, and the checkers learn to read the data before they run.
The key choice: **the lane decides which checkers run, and the code decides what a lane may not say.**
A schema can declare a new artifact, its path and its sections, and the universal section checker will
check it; a schema cannot declare away an artifact of the heavy set, because that set is a constant in
code. Data may add; only code may shrink the frame.

The second choice: **the profile decides what a caller sees, not what exists.** The dispatcher keeps
its full table; the profile filters the surface and refuses a hidden verb with `E_VERB_HIDDEN`. That
keeps one command surface, one verb registry, and two views of it.

The third choice: **exploration writes data, not a specification.** It is a skill with a file and a
grammar, outside `specs/`, and the checker knows the difference between an exploration file and an
artifact: a misplaced exploration file is a finding, and a missing one changes nothing.

The fourth: **the catalogue stays single.** This specification's codes are declared in its own contract
files and registered in the same `CATALOGUE`; a test reads the contract tables and compares them to
the registry in both directions, so neither side can drift and the first specification's contract is
never edited.

## Components

```
speclevel/
├── src/
│   ├── yaml.js                   # restricted YAML subset: parse a document into maps and lists
│   ├── schema.js                 # lane records: parse, closed-field check, frame set, resolution
│   ├── profile.js                # profile records: parse, closure, verb resolution
│   ├── verbs.js                  # one registry: every verb the dispatcher implements
│   ├── config.js                 # + profile and defaultWorkflow keys, version 1 unchanged
│   ├── cli.js                    # + --profile, hidden-verb refusal, --help filtered by profile
│   ├── exit.js                   # + E_VERB_HIDDEN, E_DATA_FILE, E_SCHEMA_NOT_FOUND, E_PROFILE_NOT_FOUND
│   ├── commands/
│   │   ├── init.js               # + write the data files and install explore-spec
│   │   ├── check.js              # + lane-driven dispatch, --only from the schema, data-file findings
│   │   └── schema.js             # new verb: print the declared lanes
│   ├── checker/
│   │   ├── index.js              # reads the lane first, then runs the checkers the lane declares
│   │   ├── schema.js             # lane findings: edges, cycles, duplicates, heavy set, missing artifact
│   │   ├── sections.js           # custom artifact: declared headings, placeholder markers
│   │   ├── profile.js            # profile findings: unknown verb, unreachable verb, no default
│   │   └── explore.js            # exploration file grammar, the link, and the misplaced file scan
│   ├── findings.js               # + the codes this specification declares, one catalogue
│   └── agents/conventions.js     # + explore-spec as a shipped skill per convention
├── assets/
│   ├── schema/
│   │   ├── light.yaml            # intent, tasks, grill
│   │   └── heavy.yaml            # the six artifact kinds
│   ├── profiles/
│   │   ├── default.json          # the human surface
│   │   └── expanded.json         # default + raise, amend, retro, baseline, schema
│   └── skills/explore-spec.md    # the exploration skill, installed by init
└── test/
    ├── yaml.test.js, schema.test.js, profile.test.js, data-files.test.js
    ├── checker/{schema,sections,profile,explore}.test.js
    ├── commands/{schema,check,init}.test.js
    └── cli.test.js, e2e.test.js, findings.test.js
```

Module boundaries, unchanged in spirit and extended by one rule:

- `src/yaml.js`, `src/schema.js` and `src/profile.js` are pure: text in, objects out, no filesystem, no
  process, no throw that names a path the caller did not pass.
- `src/checker/*` still never touches the filesystem. The three data-file checkers receive the `Tree`
  port, as the principles checker already does, so a grammar finding is provable against an in-memory
  tree and no module under `src/checker/` imports `node:fs`.
- `src/schema.js` owns the frame set as a constant. No other module reads it from data, and no data file
  can add to or remove from it.
- `src/verbs.js` is the single registry of every verb name. `src/cli.js` dispatches from it, the profile
  checker validates against it, and `--help` filters it. A verb name typed twice in the repository is a
  defect the review rejects.
- `src/commands/*` remain the only modules that read and write the disk and decide an exit code.
- `assets/` is data and text: the two lanes, the two profiles and the three skill assets. No logic.

## Data Model

```js
// Lane — one schema file, parsed
{
  lane: "heavy",
  source: "bundled" | "project",
  file: ".speclevel/schema/heavy.yaml",
  artifacts: [
    { id: "intent", path: "intent.md", kind: "file", required: true, requires: [], sections: [] },
    { id: "contracts", path: "contracts", kind: "dir", required: true, requires: ["architecture"], sections: [] }
  ]
}

// Profile — one profile file, parsed
{ name: "default", source: "bundled" | "project", file: ".speclevel/profiles/default.json",
  verbs: ["init", "new", "check", "status", "start", "ship", "plan", "context", "claim", "done", "release"] }

// VerbRegistry — one list, and the dispatcher's table is the same list
{ verbs: ["init", "new", "check", "schema", "status", "start", "ship", "plan", "context",
          "baseline", "claim", "done", "release",
          "raise", "amend", "retro"] }   // added by the verb-surface unit, which lands first

// FrameSet — a constant, not data
["intent", "architecture", "contracts", "tasks", "grill", "review"]

// Resolution — what a run decided, and why
{ lane: Lane, laneSource: "frontmatter" | "config" | "default",
  profile: Profile, profileSource: "flag" | "config" | "default" }

// ExploreFile — one exploration file, parsed
{ slug: "store-admin", file: ".speclevel/explore/store-admin.md",
  sections: ["Question", "Options", "Recommendation", "Read"],
  options: [ { option, cost, risk } ], recommendation: "..." }

// CustomArtifact — what the section checker receives
{ id: "research", file: "research.md", sections: ["Question", "Evidence", "Decision"], text: "..." }
```

Invariants:

- A lane's `artifacts` keep declared order, and the `requires` edges are acyclic. The order is what
  `speclevel schema` prints and what a reader uses; it never reorders a wave.
- A required artifact is *missing* only when the lane requires it and the specification's state allows
  it to exist: `review.md` is required from `approved` onward, everything else from `draft` onward. The
  rule lives with the lifecycle, because only the lifecycle knows the state.
- `light` requires `intent`, `tasks` and `grill`; `heavy` requires the frame set. Both are data, and
  the frame set is the only thing a `heavy` lane is measured against.
- A data finding carries the path relative to the project root; a specification finding carries the path
  relative to the specification directory. The two never mix in one bucket.
- A verb a profile names that the registry does not hold is `PROFILE_UNKNOWN_VERB` at critical; a verb
  the registry holds that no profile names is `PROFILE_UNREACHABLE_VERB` at critical. There is no third
  class: the `verb-surface` unit adds its three verbs to the dispatcher in its own merge, which is why
  that unit lands before this one, and the registry is the dispatcher's own table rather than a second
  list that could drift.
- An absent `workflow` resolves to `heavy` through `defaultWorkflow` and then the constant default, so
  every specification written before this change is validated exactly as it was.

## Error Model

Two families, as before, plus a third kind of result that is neither: a **data finding**.

**Execution errors** — printed to stderr as `<CODE>: <description>`, exit 2.

| Code | Condition |
| --- | --- |
| `E_VERB_HIDDEN` | The verb exists and the active profile does not expose it; the message names the profile that does |
| `E_DATA_FILE` | A command that must act on a schema or a profile file — the `schema` verb, or the dispatcher resolving `--profile` or the `profile` key — cannot read or parse it; `check` never raises it and reports `SCHEMA_INVALID` or `PROFILE_INVALID` instead |
| `E_SCHEMA_NOT_FOUND` | `schema <lane>` names a lane no file declares |
| `E_PROFILE_NOT_FOUND` | `--profile` or the `profile` key names a profile no file declares |
| `E_USAGE` | `--only` names a value that is neither one of the seven frozen values nor an artifact id a declared lane defines, or another flag value is outside its vocabulary |

**Check findings** — stdout, severity from the catalogue, exit decided by `--fail-on`. The new families
are declared in this specification's contracts, not in the first specification's catalogue, and the
registry is one. The severity rule is the existing one: critical where a machine-readable contract
breaks — an edge to a missing artifact, a cycle, a duplicate, a lane that cannot produce the frame, a
verb no profile exposes, a reference to a file that does not exist, an exploration artifact under
`specs/`; warn where the contract holds but the work is incomplete — a missing section, a lane with
nothing to check; no finding at all for a behaviour that is correct but unusual.

A data finding and a specification finding both land in the existing `Report`: data findings in
`global[]`, because they belong to no specification directory, and lane findings about one
specification in `checked[]` beside its other findings.

## CLI Surface

| Form | Change |
| --- | --- |
| `speclevel --help` | Lists every command the dispatcher implements and reads no file, so it stays ahead of the Node check and of every filesystem access; a hidden verb is listed there and refuses at the call, and `--profile` does not change the text |
| `speclevel --version` | Unchanged |
| `speclevel schema [<lane>]` | New; hidden from `default`; prints lanes as the object `contracts/data-files.md` quotes |
| every existing command | Unchanged unless named below |

| Flag or key | Meaning |
| --- | --- |
| `--profile <name>` | Global; selects the profile for this process |
| `.speclevel/config.json` → `profile` | Fallback profile, `default` last |
| `.speclevel/config.json` → `defaultWorkflow` | Lane used when `workflow` is absent |
| `check --only <value>` | One of the seven frozen values (`intent`, `architecture`, `contracts`, `tasks`, `graph`, `grill`, `principles`) or any artifact id a declared lane defines; the run covers that one checker, reports `subset`, and validates no data file |
| `check` | Reads the lane of each specification before choosing its checkers; validates both data-file kinds on a whole run, and never raises `E_DATA_FILE` |

`init` gains the two data directories and one skill asset; `--dry-run` lists them like every other file.
The bundle is copied, never generated, so a project can read the lane it runs under.

## Contracts

- `contracts/data-files.md` — the lane grammar, the profile grammar, the verb registry rule, the
  selection order, the `schema` verb and the codes both data kinds introduce.
- `contracts/exploration.md` — the exploration skill, the four-section file grammar, the optional link
  from `intent.md`, the refusal to write into `specs/` and the codes the step introduces.

Each file owns exactly one interface, so a reviewer judges the lane without reading the profile. The
first specification's contracts are read as the frame and are not edited; a code this specification
introduces lives in one of the two files above.

## Data Impact

`data impact: none` for every external store. What this specification writes and why no migration is
needed:

| Data | Shape | Change risk | Handling |
| --- | --- | --- | --- |
| `.speclevel/schema/*.yaml` | one lane per file, `version: 1` | a later grammar would need a version | a reader accepts only `version: 1` and reports `SCHEMA_VERSION`; the files are small, regenerable and never the source of truth |
| `.speclevel/profiles/*.json` | `{version, name, verbs}` | none within version 1 | a reader accepts only `version: 1` and rejects a key outside the object set, because a silently ignored key would hide a verb |
| `.speclevel/config.json` | two new optional keys | none | version stays 1; an unknown key is ignored, an absent key means the constant default |
| `.speclevel/explore/<slug>.md` | one Markdown file per experiment | none; deletable | never authoritative, never read by a command other than `check` through its link |
| `intent.md` frontmatter | two new optional fields | none | the writer still rewrites only known keys and preserves every other byte |

Rollback is the removal of a data file or the revert of one commit; no command writes more than one
file and its own commit, and `check` writes nothing at all.

## Testing Strategy

Built-in `node:test` with `node:assert/strict`, `node --test --test-concurrency=4`, no library, as the
first specification fixed. Levels:

| Level | Files | Proves |
| --- | --- | --- |
| Parser | `test/yaml.test.js` | the subset accepts what the grammar shows, keeps `#` inside a value, and rejects a tab, a bad indent, a duplicate key and a list item with no parent key |
| Loaders | `test/schema.test.js`, `test/profile.test.js` | the closed record, the frame constant, resolution order, and the registry compared with the dispatcher's table |
| Data files | `test/data-files.test.js` | the bundled lanes and profiles satisfy their own grammar, `light` and `heavy` hold what they promise, `expanded` contains `default` |
| Checkers | `test/checker/{schema,sections,profile,explore}.test.js` | every code at its line, and no finding on a clean tree, against an in-memory tree |
| Catalogue | `test/findings.test.js` | every code of both contracts is in the catalogue and every new catalogue code is in one of them |
| Commands | `test/commands/{schema,check,init}.test.js`, `test/cli.test.js` | lane-driven dispatch, the `--only` vocabulary and its `subset` report, `--profile`, `E_VERB_HIDDEN`, the fixed `--help` text, `init` payload |
| End to end | `test/e2e.test.js` | a third lane declared by a fixture project runs with no code change; the first specification still passes; a misplaced exploration file exits 1 |

Boundaries are enumerated explicitly — an empty lane, a self-edge, a two-node cycle, a lane that keeps
five of six frame artifacts or keeps six with one optional, a profile with a duplicate verb or a wrong
version, an escaping slug — with no fuzz and no golden report file.

## Verification

Before handing a task back, a worker runs these commands from the repository root and gets the stated
result:

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js --profile expanded schema
node bin/speclevel.js --profile default --help
```

Expected: `npm test` exits 0 with no failing test; `check` prints a summary with zero `critical`
findings and exits 0; `schema` prints the bundled lanes; `--help` lists no `raise`, `amend`, `retro`,
`baseline` or `schema` with or without `--profile`, and `--profile expanded schema` works while
`schema` alone exits 2 with `E_VERB_HIDDEN`. A red line is a reason not to hand the task back, never a
reason to rewrite the test.

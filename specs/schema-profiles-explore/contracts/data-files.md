# Contract: lane schema and command profile as data

## Interface

Two data-file kinds describe the workflow, and one command prints them. Both files carry
`version: 1` and are read from the project first, then from the package.

| File | Format | Holds |
| --- | --- | --- |
| `.speclevel/schema/<lane>.yaml` | the restricted YAML subset below | one lane: its artifacts, their order, which are required and what requires what |
| `.speclevel/profiles/<name>.json` | JSON | one profile: the verbs a caller sees |

A project file wins over the bundled file of the same name, so a project can replace `heavy` without
deleting anything and can add `research-first` beside it. With no project file at all the bundled set
in `assets/schema/` and `assets/profiles/` is used, and today's behaviour is unchanged.

### The restricted YAML subset

Only what a lane needs, so the parser is ours and needs no dependency:

- a document is a map at the top level; a map entry is `key: value`, one per line;
- indentation is two spaces per level; a tab anywhere is a parse error;
- a value is a scalar (the trimmed text after the colon, which may be empty), a nested map opened by
  an empty value, or a list opened by `- ` on the following indented lines;
- a list item is either a scalar or a map whose first entry follows the dash on the same line:
  `- id: intent`;
- a line whose first non-space character is `#` is a comment; there are no inline comments, so a `#`
  after a value is part of that value: `path: x # y` is the scalar `x # y`; no anchors, no aliases,
  no multi-line scalars, no quoting rules and no tags;
- an empty value with no nested block is the empty string, and `[]` is the empty list.

Anything outside this list is `SCHEMA_INVALID` (or `PROFILE_INVALID` for the JSON file) at critical
with the file and the line, because a silently ignored line would change the lane without telling
anyone.

### Lane record

```yaml
version: 1
lane: heavy
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: contracts
    path: contracts
    kind: dir
    required: true
    requires:
      - architecture
    sections: []
```

The record set is closed: `id`, `path`, `kind`, `required`, `requires`, `sections`. A field outside
that set, or a missing one of the first five, is `SCHEMA_INVALID`.

| Field | Type | Rule |
| --- | --- | --- |
| `id` | string | `^[a-z][a-z0-9-]{0,31}$`, unique in the lane; the six built-in ids are `intent`, `architecture`, `contracts`, `tasks`, `grill`, `review` |
| `path` | string | relative to the specification directory; no leading `/`, no `..` segment, no backslash; unique in the lane |
| `kind` | `file` or `dir` | a `dir` artifact is present when the directory holds at least one `.md` file |
| `required` | boolean | `true` means the lane cannot be satisfied without the artifact |
| `requires` | list of ids | every id must be declared in the same lane; the edges form no cycle and no self-edge |
| `sections` | list of strings | level-two heading titles checked in a custom `file` artifact; ignored for a built-in id and for a `dir` |

`lane` must equal the file's base name, and the base name must match the id pattern. A lane whose
`lane` value is `heavy` must require every artifact of the frame set with `required: true`, so six
records with one of them optional do not satisfy it; that set is a constant in code — `intent`,
`architecture`, `contracts`, `tasks`, `grill`, `review` — and never a value read from these files, so
editing the data cannot weaken the guarantee.

### Profile file

```json
{ "version": 1, "name": "default", "verbs": ["init", "new", "check", "status"] }
```

The object set is closed: `version`, `name`, `verbs`. `name` must equal the file's base name and match
`^[a-z][a-z0-9-]{0,31}$`. `verbs` is an array of strings, each naming a verb of the command surface;
a repeated name is `PROFILE_DUP_VERB` at warn, because the array is a set.

A verb is valid in a profile when the dispatcher implements it. The registry is one module and it is the
dispatcher's own table, so the two cannot drift; a name outside it is `PROFILE_UNKNOWN_VERB` at
critical, because a profile that promises a verb the CLI does not have would fail at the call instead of
at the check. The `verb-surface` unit adds its three verbs to the dispatcher in its own merge and lands
before this specification, so a profile written here names implemented verbs only.

### Selection at run time

| Question | Order of precedence |
| --- | --- |
| Which lane does a specification use? | `workflow:` in the `intent.md` frontmatter, then `defaultWorkflow` in `.speclevel/config.json`, then `heavy` |
| Which profile does a process use? | `--profile <name>`, then `profile` in `.speclevel/config.json`, then `default` |
| Which profile does `--help` use? | none: `--help` prints every command the dispatcher implements and reads no file, because the frozen entry-point contract answers it before any filesystem access; a hidden verb is listed there and refuses at the call with `E_VERB_HIDDEN` |

`workflow` and `explore` are two optional flat frontmatter fields; an unknown key elsewhere in the
block is still preserved byte for byte, so this contract extends the block without editing the frozen
lifecycle contract.

`check --only <value>` accepts the seven frozen values — `intent`, `architecture`, `contracts`, `tasks`,
`graph`, `grill`, `principles` — and any artifact id a declared lane defines; it runs exactly that one
checker, reports `subset`, and validates no data file. `--file` behaves the same way. A value that is
neither a frozen value nor a lane artifact id is `E_USAGE` at exit 2, and a whole run, which is `check`
without `--only` or `--file`, validates both data-file kinds.

### `speclevel schema [<lane>]`

| Form | Prints |
| --- | --- |
| `speclevel schema` | every declared lane, with the file it came from and its artifacts in declared order |
| `speclevel schema <lane>` | that lane's records with `path`, `kind`, `required`, `requires` and `sections` |
| either, with `--json` | the object quoted below |

```js
// the only shape `schema --json` may print, as its last line
{
  event: "result",
  command: "schema",
  lane: "heavy" | null,          // the requested lane, or null when none was named
  lanes: [                        // every lane when `lane` is null, otherwise exactly one
    {
      lane: "heavy",
      source: "bundled" | "project",
      file: ".speclevel/schema/heavy.yaml",
      artifacts: [
        { id: "intent", path: "intent.md", kind: "file",
          required: true, requires: [], sections: [] }
      ]
    }
  ]
}
```

The verb is hidden from the `default` profile and prints nothing else. It reads the data files and
writes nothing; an unreadable or unparsable file is `E_DATA_FILE` at exit 2, because this command acts on
the data rather than validating it.

## Inputs

| Input | Type | Source | Meaning |
| --- | --- | --- | --- |
| lane files | text | `.speclevel/schema/*.yaml`, then `assets/schema/*.yaml` | One document per file, as above |
| profile files | text | `.speclevel/profiles/*.json`, then `assets/profiles/*.json` | One object per file |
| `workflow` | string | flat frontmatter of `intent.md` | Lane id for one specification |
| `explore` | string | flat frontmatter of `intent.md` | Exploration slug for one specification |
| `defaultWorkflow` | string | `.speclevel/config.json` | Lane id when the field is absent |
| `profile` | string | `.speclevel/config.json` | Profile id when the flag is absent |
| `--profile` | string | command line | Profile id for the process |
| `--dir` | path | command line | Project root; the base of `.speclevel/` and of the specification directories |
| frame set | constant | code | The six built-in artifact ids of the first specification |

Reading is pure apart from the tree it is handed: the loaders take text, and the checkers take the
`Tree` port, so every grammar finding is provable against an in-memory tree.

## Outputs

```js
// Lane — one schema file
{ lane: "heavy", source: "bundled" | "project", file: ".speclevel/schema/heavy.yaml",
  artifacts: [ { id, path, kind, required, requires, sections } ] }

// Profile — one profile file
{ name: "default", source: "bundled" | "project", file: ".speclevel/profiles/default.json",
  verbs: ["init", "new", "check"] }

// Resolution — what a run decided
{ lane: Lane, profile: Profile, laneSource: "frontmatter" | "config" | "default",
  profileSource: "flag" | "config" | "default" }
```

A data-file finding lands in the report's project-level bucket with the file path relative to the
project root, and the report summarises it like any other finding. A whole run — `check` without
`--only` or `--file` — validates both data-file kinds, because they describe the container rather than
one artifact; the incremental mode validates neither, so it stays one checker and one `subset`.

## Errors

### Lane schema and custom artifacts

| Code | Severity | Condition |
| --- | --- | --- |
| `SCHEMA_INVALID` | critical | The file does not parse under the restricted subset, or a record carries a field outside the closed set or lacks a required one |
| `SCHEMA_VERSION` | critical | `version` is absent or is not `1` |
| `SCHEMA_BAD_NAME` | critical | The file's base name or the `lane` value does not match the lane id pattern, or the two differ |
| `SCHEMA_UNKNOWN_KIND` | critical | A record's `kind` is neither `file` nor `dir` |
| `SCHEMA_DUP_ARTIFACT` | critical | Two records of one lane share an `id` or a `path` |
| `SCHEMA_REQUIRES_UNKNOWN` | critical | A `requires` edge names an id the same lane does not declare |
| `SCHEMA_REQUIRES_SELF` | critical | A record lists its own id in `requires` |
| `SCHEMA_REQUIRES_CYCLE` | critical | The `requires` edges form a cycle |
| `SCHEMA_HEAVY_INCOMPLETE` | critical | A lane whose `lane` value is `heavy` does not require every id of the frame set with `required: true` |
| `SCHEMA_PATH_OUTSIDE` | critical | A `path` is absolute, carries a `..` segment, carries a backslash, or resolves outside the specification directory |
| `SCHEMA_NO_SECTIONS` | warn | A custom `file` artifact declares no sections, so only its presence is checked |
| `SCHEMA_UNKNOWN_LANE` | critical | `workflow` or `defaultWorkflow` names a lane no file declares |
| `SCHEMA_ARTIFACT_MISSING` | critical | A required artifact is absent and its id is one the frozen catalogue does not report as missing — `review.md`, from the `approved` state onward, and any custom id; a missing `tasks.md` and every other frozen artifact keep the verdict they have today |
| `SECTION_MISSING` | warn | A custom artifact lacks a level-two heading its lane declares |
| `SECTION_PLACEHOLDER` | critical | A custom artifact carries a placeholder marker from the fixed list the format contract declares |

### Profile

| Code | Severity | Condition |
| --- | --- | --- |
| `PROFILE_INVALID` | critical | The file is not valid JSON, or is not an object with `version`, `name` and a `verbs` array of strings, or its `name` differs from the file's base name or fails the id pattern |
| `PROFILE_VERSION` | critical | `version` is present and is not `1`; an absent `version` is `PROFILE_INVALID`, so one defect has exactly one code |
| `PROFILE_UNKNOWN_VERB` | critical | A profile exposes a verb the dispatcher does not implement |
| `PROFILE_UNREACHABLE_VERB` | critical | An implemented verb appears in no declared profile, so no profile exposes it |
| `PROFILE_MISSING_DEFAULT` | critical | No declared profile is named `default` |
| `PROFILE_DUP_VERB` | warn | `verbs` lists the same name twice |

### Execution

| Code | Exit | Condition |
| --- | --- | --- |
| `E_DATA_FILE` | 2 | A command that must act on a schema or profile file — the `schema` verb, or the dispatcher resolving `--profile` or the `profile` key — cannot read or parse it; `check` never raises this code and reports a finding instead |
| `E_SCHEMA_NOT_FOUND` | 2 | `schema <lane>` names a lane no file declares |
| `E_PROFILE_NOT_FOUND` | 2 | `--profile` or the `profile` key names a profile no file declares |
| `E_VERB_HIDDEN` | 2 | The verb exists and the active profile does not expose it; the message names the profile that does |
| `E_USAGE` | 2 | `--only` names a value that is neither one of the seven frozen values nor an artifact id a declared lane defines, or another flag value is outside its vocabulary |

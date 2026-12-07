# Contract: project principles

## Interface

`principles.md` at the repository root holds five to nine numbered rules that every specification and
every review is judged against. A prose constitution is advice an agent may ignore; a numbered rule
carrying a `Check:` line is a contract the validator can enforce — the same move as "a requirement
that cannot fail a named check is a wish".

Grammar:

```markdown
1. **Zero runtime dependencies** — the package declares none and installs nothing.
   Check: mechanical no-dependencies
```

- A rule is a line matching `<n>. **<title>** — <statement>`, numbered from 1 without gaps; the
  statement may wrap onto following lines.
- The rule block runs to the next rule, and it must contain exactly one line matching
  `Check: mechanical <id>` or `Check: review <question>`. A block without it, or with a mechanical id
  outside the registry, is a defect.
- The file must hold between five and nine rules.

The mechanical check registry is closed and lives in this contract. A `Check:` line naming any other
id is a specification defect, because the validator would silently skip it. Six ids exist; adding a
rule that needs a seventh means editing this table first:

| Check id | Runs | Passes when |
| --- | --- | --- |
| `no-dependencies` | `package.json` | neither `dependencies` nor `devDependencies` is declared |
| `no-provenance` | the repository tree | no file names an external harness or a foreign toolkit, the test file that holds the names excluded |
| `grilled-log` | `grill.md` | the file exists and answers at least three questions |
| `error-conditions` | every `contracts/*.md` | every error-table row states a non-empty condition |
| `spec-root` | the project tree | no specification artifact exists outside `specs/`, the worked example under `examples/`, and the bundled template set under `assets/templates/` |
| `language-boundaries` | the repository tree | no character in U+0400–U+04FF appears outside `README.ru.md`, `docs/idea.ru.md` and the worked example under `examples/` |

### Forbidden names, as data

The `no-provenance` check reads this closed list; a name matters only as a whole word bounded by
whitespace, punctuation or a path separator, so an ordinary phrase that contains one as a substring
does not trip it. Two files are excluded from the scan and from their own rule: this contract, which
holds the names as data, and the packaging test, which asserts the list.

```
orca
kiro
spec-kit
check-spec
validator-source
harness-dashboard
```

A name added here starts failing on the next run; a name removed here stops being checked, so the list
is the single place where the boundary is decided.

The validator runs every mechanical principle and reports `PRINCIPLE_VIOLATED` at `critical` with the
principle number and the underlying check id, so a violation points at a repository rule rather than
at a taste.

A `review` rule is answered by the reviewing skill: when a blocker touches it, the blocker names the
number — `violates principle 4` — and that citation is what anchors the finding. A specification that
contradicts a principle cannot reach `approved`: the review returns `CHANGES REQUESTED` and the
frontmatter status stays where it was.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `principles.md` | text | Rules and their checks, at the repository root |
| the repository | files | What the mechanical checks read |
| `contracts/*.md` | text | The error tables the `error-conditions` check walks |

## Outputs

Findings only; this checker never writes a file. A passing run emits nothing, a failing one emits one
`PRINCIPLE_VIOLATED` per principle with the number, the title and the underlying check id:
`principle 1 (Zero runtime dependencies) — no-dependencies — package.json declares dependencies`.

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| `PRINCIPLES_MISSING` | warn | `principles.md` is absent at the repository root |
| `PRINCIPLE_COUNT` | warn | The file holds fewer than five or more than nine rules |
| `PRINCIPLE_NO_CHECK` | critical | A rule has no `Check:` line |
| `PRINCIPLE_UNKNOWN_CHECK` | critical | A `Check:` line names a `mechanical` id outside the registry, or a `review` rule with no question |
| `PRINCIPLE_VIOLATED` | critical | A mechanical principle's check failed |

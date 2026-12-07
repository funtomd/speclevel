# Contract: the exploration step

## Interface

Exploration is an agent skill, never a command: it weighs options, and the CLI stays deterministic.
The skill is installed by `init` under each agent convention, beside `execute-spec` and the reviewing
skill, and it takes two arguments — a wish and a slug.

It runs before a specification exists and before the first grill question. It reads the repository and
the wish, names the options it found with the cost and the risk of each, recommends one, and writes a
single file outside `specs/`. It writes no second file, edits no source file and never produces a
specification artifact: no `intent.md`, no `architecture.md`, no `tasks.md`, no `grill.md`, no
contract, no `review.md`, anywhere.

**The skill algorithm.**

1. Take the wish and the slug; refuse when either is absent.
2. Read the repository read-only: the tree, the manifests, the existing specifications under `specs/`
   and the files the wish names. Print one line per read that takes more than a second, with its
   start time, and its outcome with the elapsed time when it returns.
3. Write the candidate options into a table: each option names what would be built, what it costs
   (work, artefacts, risk) and which facts support it.
4. Recommend exactly one option and say which fact decided it. A recommendation without a fact is not
   a recommendation.
5. Write `.speclevel/explore/<slug>.md` and nothing else. A request to write anywhere under `specs/`
   is refused and the refusal names the path.
6. Return exactly one line and nothing else:
   `EXPLORED · <n> options · .speclevel/explore/<slug>.md`.

The step has no stakes and no gate: nothing in the tool reads its output except the authoring skill
and the optional link from `intent.md`. It never substitutes for the grilling and never for the
specification, and a specification without an exploration file is valid.

**What the authoring skill must carry.** The three installed authoring skills are text installed by
`init`, so the two literals a test asserts are fixed here rather than invented by a worker: every
authoring skill asset SHALL contain the skill name `explore-spec` and the path `.speclevel/explore/`,
verbatim. The test compares the installed file with the asset and looks for those two strings; nothing
else about the wording is contractual, so the prose may improve without breaking a test.

### The exploration file

Path: `.speclevel/explore/<slug>.md`, where the slug matches `^[a-z][a-z0-9-]{0,63}$`. The project root
is the base, so the file sits beside `.speclevel/config.json` and never inside a specification.

```markdown
# Exploration: the slug

## Question

What is actually being decided, in one paragraph.

## Options

| Option | Cost | Risk |
| --- | --- | --- |
| What would be built | Work, artefacts, time | What breaks if it is wrong |

## Recommendation

One option, named exactly as the table names it, and the fact that decided it.

## Read

- `path/to/file` — why it was read
```

The four level-two headings are the grammar, in this order. `## Options` holds one table with the three
column titles `Option`, `Cost` and `Risk`; `## Recommendation` names one row of that table. A file
carrying all four headings under `specs/` is an exploration artifact in the wrong place.

### The link from a specification

`intent.md` may carry one optional flat frontmatter field:

```yaml
explore: store-admin
```

The value is a slug, resolved against `.speclevel/explore/<slug>.md` of the same project. When the
field is present, `check` validates the file's grammar and its existence; when it is absent, nothing
is checked and nothing is reported. A link never changes the lifecycle, never adds an artifact to a
lane and never satisfies the grill requirement.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| wish | text | The owner's words, as given; the skill paraphrases nothing away |
| slug | string | Name of the exploration file and of the future specification |
| repository | read-only tree | Manifests, sources, existing specifications |
| `explore` | string | Optional frontmatter field of `intent.md`, read by `check` |
| `--dir` | path | Project root that holds `.speclevel/explore/` |

## Outputs

- `.speclevel/explore/<slug>.md`, one file, with the four sections above.
- One return line, `EXPLORED · <n> options · .speclevel/explore/<slug>.md`.
- Findings when `check` reads a link or scans for a misplaced file, declared in the error table below;
  a refusal is not a finding and carries no severity.

## Errors

| Code | Kind | Severity | Condition |
| --- | --- | --- | --- |
| `EXPLORE_WRITE_REFUSED` | refusal | — | The skill was asked to write a path under `specs/`, or any second file; it writes nothing and names the path |
| `EXPLORE_NO_INPUT` | refusal | — | The wish or the slug is absent; the skill asks for it and writes nothing |
| `EXPLORE_BAD_SECTION` | finding | warn | The file misses `## Question`, `## Options`, `## Recommendation` or `## Read`, carries them out of that order, or its options table lacks one of the three column titles |
| `EXPLORE_PLACEHOLDER` | finding | critical | The file carries a placeholder marker from the fixed list the format contract declares |
| `EXPLORE_LINK_UNKNOWN` | finding | critical | `explore:` names a slug with no file under `.speclevel/explore/` |
| `EXPLORE_BAD_SLUG` | finding | critical | The `explore:` value does not match the slug pattern or escapes the exploration directory |
| `EXPLORE_INSIDE_SPECS` | finding | critical | A Markdown file under `specs/` carries all four exploration headings |

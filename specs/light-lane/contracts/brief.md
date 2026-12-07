# Contract: the brief

## Interface

A light specification is one file. It answers the four questions the heavy suite answers in five
artifacts, at the weight the change deserves: what the product does now and what it must do instead,
how a reviewer knows, what is not covered, and which commands prove it. A defect adds a fifth: the
command that fails today.

````markdown
---
kind: light
type: change
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
verdict:
reviewed:
blockers:
---

# Brief: keep the query string across a redirect

State: open

## Behaviour

A request to a moved page keeps its query string, so a filtered list stays filtered after the
redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same
   query string (check: `test/link.test.js`).
2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL keep the request
   value once (check: `test/link.test.js`).

## Out of Scope

- Redirects between hosts.
- The status code of the redirect.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
```
````

### The blocks

The placeholder marker of this contract is `NEEDS CLARIFICATION`, the first entry of the base format's fixed list: every field a template or a skeleton leaves to the author carries it, and a brief created from the template is reported as `BRIEF_NO_STATE` and `BRIEF_AC_UNTESTABLE` until the author replaces them.


| Block | Required | Holds |
| --- | --- | --- |
| frontmatter | yes | `kind`, `type`, the lifecycle fields and the verdict fields of the base contract |
| `# Brief: <title>` | yes | One line naming the change in the terms of the product |
| `State:` | yes | `open`, `claimed` or `done`, with the owner comment when claimed |
| `## Behaviour` | yes | What a user or a caller observes after the change, with no path and no code |
| `## Acceptance` | yes | Numbered criteria, each ending with `(check: <reference>)` |
| `## Out of Scope` | yes | What the change does not do, one line per boundary |
| `## Verification` | yes | The exact commands the worker runs, in a fenced block, with the result they must see |
| `## Diagnosis` | when `type` is `bug` | The command that already fails, its exit code and the observed output |

The title is prose and states an effect, not a file. `type` is `change` or `bug`; an absent `type`
reads `change`. The list above is closed: six or more required sections would be the heavy suite in
one file, which is the thing the lane exists to avoid.

A declared blocker is not part of this contract, and that is a declared dependency rather than an omission:
`blocked-frontier` owns the `_BlockedBy:` field, adds it to a task block and to this brief, and declares this
specification in its graph's `dependsOn`. Until that unit lands, a brief has no such line and this grammar is
complete without it.

### The state line

`State:` is the light lane's task marker. One brief is one task, its id is `1`, and the state line is
the only place the task's own state lives, beside the specification's lifecycle, which stays in the
frontmatter. The base invariant holds unchanged: a specification is in progress while its task is
claimed, and shipped only after its task is done; a divergence is `BRIEF_STATE_MISMATCH`.

The three commands of the task family move that one line, exactly as they move a marker in a task
plan: `claim` writes `claimed` and appends `<!-- owner: <id> -->`, `done` writes `done` and drops the
owner, `release` returns it to `open`. The write touches one line and commits it **with `evidence/1.json`**,
which is the base claim family's own rule — a marker line never travels alone — so the light lane records its
single task exactly as the heavy lane records a task, and that evidence file is part of the same commit.

### The diagnostic block

```markdown
## Diagnosis

- Command: `npm test -- test/link.test.js`
- Exit: 1
- Observed: `not ok 1 - a redirect keeps the query string`
```

`Exit` is the code the command returned when the author ran it. A diagnostic gate that accepts a
command which passes has proved nothing, so a zero exit is a critical finding and a claim refusal, not
a warning. `Observed` is the failing line as the command printed it; it is what tells the next reader
that the command fails for the stated reason and not for a missing dependency.

### The prose rule

A brief and a task block describe behaviour. A path belongs in the file, output and input lines of a task
block, in the verification and diagnosis blocks of a brief, and in the `(check: <reference>)` of an acceptance
item; anywhere else it is `PROSE_PATH`. The check reference is a carrier on purpose: the base format requires
every criterion to name its check, and a test path is the ordinary value, so a criterion that named no path
could not satisfy both rules.

A fenced block belongs in the verification and diagnosis blocks only; anywhere else it is `PROSE_CODE`. The
reason is singular: the scope of the work comes from the evidence record, which the claim family writes from
the diff, and a path copied into prose is a second, stale copy of the same fact.

The rule applies to the task blocks of the heavy lane as well, and to the `## Behaviour` and `## Acceptance`
sections of a brief. It does not apply to the plan's overview, to a specification's notes, to a review round,
to a retro or to a rejected record: those are evidence artifacts, and an evidence artifact that names no line
is not evidence.

### What a path-shaped token is

`PROSE_PATH` fires on a token that names a file, and it must not fire on ordinary words that merely contain a
dot. A token is path-shaped when it matches one of these three forms, and it is read both bare and inside
backticks:

1. it contains a directory separator, `/` or `\`, and is not a URL - a token carrying a scheme such as
   `https://` or the built-in form `node:fs` is not path-shaped;
2. it ends with one of the closed extension list, `.md .markdown .txt .js .mjs .cjs .ts .tsx .jsx .json
   .jsonl .yaml .yml .sql .py .go .rs .java .cs .sh .ps1 .vue .css .html`;
3. it begins with `./`, `../` or `~/`.

Four negative cases are named so that the checker cannot be tuned by taste: a requirement id such as `4.6`, a
version such as `v1.2.3`, an abbreviation such as `e.g.`, and a file extension name used as a word (`` `.md` ``
alone, with no stem). None of them is path-shaped, and a test asserts both the positive and the negative
cases.
## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `brief.md` | text | The single artifact of the light lane |
| the template | text | Taken from the project template set, then from the package |
| the trigger table | JSON | Read for the lane facts and for the words of the behaviour section |
| the owner id | string | `--owner` or the environment variable, as the base contract defines |

## Outputs

```js
// BriefModel — what a brief parses into
{
  file: "brief.md",
  kind: "light", type: "bug",
  lifecycle: { status, branch, started, shipped, updated, verdict, reviewed, blockers },
  state: "claimed", owner: "agent-3",
  title: "keep the query string across a redirect",
  acceptance: [ { id: "1", text: "...", check: "test/link.test.js" } ],
  sections: { behaviour: "...", outOfScope: ["..."], verification: ["npm test"] },
  diagnosis: { command: "npm test -- test/link.test.js", exit: 1, observed: "not ok 1 ..." }
}
```

A brief that fails to parse yields findings and a partial model; the checker never throws on a
malformed file, because the file it is judging is the input of a person who is still writing it.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `BRIEF_MISSING` | critical | A light specification has no `brief.md` |
| `BRIEF_NO_TITLE` | critical | No `# Brief: <title>` heading opens the body |
| `BRIEF_NO_STATE` | critical | The state line is absent, or names a value outside `open`, `claimed` and `done` |
| `BRIEF_MISSING_SECTION` | critical | One of the required blocks is absent; the message names it |
| `BRIEF_NO_AC` | critical | The acceptance section holds no numbered item |
| `BRIEF_AC_UNTESTABLE` | critical | An acceptance item carries no `(check: ...)` reference |
| `BRIEF_TYPE_UNKNOWN` | critical | `type` is present and outside `change` and `bug` |
| `BRIEF_STATE_MISMATCH` | warn | The state is `claimed` while the specification is not in progress, or `done` while it is not shipped |
| `BRIEF_DIAGNOSIS_MISSING` | critical | `type` is `bug` and the diagnosis block is absent, or holds no command |
| `BRIEF_DIAGNOSIS_PASSES` | critical | The diagnosis records an exit code of zero, so nothing fails |
| `BRIEF_DIAGNOSIS_NO_OUTPUT` | warn | The diagnosis records no observed output line |
| `PROSE_PATH` | critical | A path-shaped token appears outside the carriers this contract allows |
| `PROSE_CODE` | critical | A fenced block appears outside the verification and diagnosis blocks |
| `E_DIAGNOSIS_MISSING` | exit 1 | `claim` met a bug brief whose diagnosis is missing or records a passing command |
| `E_NOT_STARTED` | exit 1 | `claim` met a specification whose status is earlier than in progress |

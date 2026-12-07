# Architecture: the light lane

## Overview

Three choices decide this unit.

**The lane is data, and the verdict is derived.** A trigger table shipped as JSON decides the lane; a
stored verdict does not exist, because a stored verdict is a preference with a timestamp. Every
consumer reads the same table, so the declaration and the check cannot disagree.

**The lane changes the required artifact set, not the tool.** Discovery, the report, the exit codes,
the claim family and the plan stay one code path. The lane selects which checkers run and which
artifacts are demanded. A second path per lane would drift within a week, and the drift would land
exactly on the checks that matter.

**The brief is prose with a small machine-readable frame.** A title, a state line and six blocks; the
lifecycle block at the top of the same file, so a light specification never needs a second file to say
where it stands. The base invariant holds unchanged: a specification is in progress while its single
task is claimed, and shipped only after it is done.

## Components

```
src/
├── lanes.js                    # table load, facts, verdict (pure)
├── lane/triggers.json          # the table, shipped as data
├── markers.js                  # + the brief's `State:` line
├── checker/
│   ├── kind.js                 # KIND_* over the declared lane and the facts
│   ├── brief.js                # the brief grammar, the state line, the diagnosis block
│   ├── prose.js                # PROSE_PATH, PROSE_CODE
│   ├── index.js                # + lane-aware dispatch, + the new subsets
│   ├── discover.js             # + a directory holding only a brief
│   ├── location.js             # + the brief as an artifact
│   ├── lifecycle.js            # + the primary artifact of the lane
│   └── gate.js                 # + diff facts for the lane verdict
└── commands/
    ├── lane.js                 # the facts and the verdict, as a report
    ├── new.js                  # + `--kind`
    ├── claim.js                # + the state line, + the door of the diagnosis
    ├── transition.js           # + the primary artifact
    └── plan.js                 # + the single task of a brief
assets/
├── templates/{brief,intent,architecture}.md
└── blocks/{behaviour,acceptance,out-of-scope,verification,diagnosis,brief-state}.md
```

Module boundaries, as the base format states them:

- `src/lanes.js` is pure: facts in, a verdict out. It reads no disk and imports no command; the facts
  arrive as an object because the thing that reads the evidence and the diff is a command.
- `src/checker/*` keeps the base rule: no `node:fs`, no `node:child_process`, no `console`; a
  checker that must see the tree receives the port the base format defines.
- `src/markers.js` stays the single parser and the single writer of a task line, and becomes the same
  for the brief's state line: one shape, one rewrite, one commit.

## CLI Surface

| Command | Change in this unit |
| --- | --- |
| `speclevel new <slug> --kind light` | writes the brief and nothing else; `--kind heavy` keeps the base skeleton and adds the lane field |
| `speclevel lane <slug>` | new form: prints the declared lane, the facts with their sources and the triggers that fired, and exits 0 for every verdict |
| `speclevel check [<path>] --only=brief\|kind\|prose` | the subset vocabulary gains three names; an unknown name stays `E_USAGE` |
| `speclevel check --gate --base <ref>` | the lane facts of a gated diff include the paths it touches and the paths it deletes |
| `speclevel plan <slug>` | a light specification yields one task: number `1`, the brief's title, wave `0`, its state, an empty `blockedBy`, and `next` while it is open |
| `speclevel claim`, `done`, `release` | move the brief's state line and commit it with `evidence/1.json`, as the base family commits a marker with its evidence |
| `speclevel status`, `start`, `ship`, `archive` | act on the lane's primary artifact: the brief's frontmatter for a light specification |

The `lane` form is the one addition to the base command table, and `--help` lists it; everything else is a flag or
a behaviour of an existing verb, which is why this unit needs no verb table and the surface specification still
follows it.
## Data Model

```js
// LaneFacts — what the table is evaluated against
{ contracts: 0, paths: ["src/link.js"], deletions: [], words: [], measured: ["evidence"] }

// Trigger — one fired row
{ id: "money", fact: "src/billing/total.js", source: "evidence" }

// LaneVerdict
{ declared: "light", verdict: "heavy", understated: true, triggers: [Trigger] }

// BriefModel — what a brief parses into
{ file: "brief.md", kind: "light", type: "bug",
  lifecycle: { status, branch, started, shipped, updated, verdict, reviewed, blockers },
  state: "claimed", owner: "agent-3", title: "...",
  acceptance: [{ id: "1", text: "...", check: "test/link.test.js" }],
  sections: { behaviour, outOfScope, verification },
  diagnosis: { command, exit, observed } }
```

Invariants:

- A verdict is never stored. `kind` in the frontmatter is a declaration; the verdict is recomputed.
- A trigger's `source` is one of `spec`, `evidence` or `diff`; a verdict carries the sources it
  measured, so an unmeasured fact is never read as an empty one.
- One brief is one task, numbered `1`, and its state is the `State:` line, never the lifecycle status,
  which describes the specification.
- The frontmatter block lives at the top of the primary artifact: the intent in the heavy lane, the
  brief in the light lane.

## Error Model

**Execution errors** — printed to stderr as `<CODE>: <description>`; exit 2 for a fault, exit 1 for a
refusal.

| Code | Condition | Exit |
| --- | --- | --- |
| `E_DIAGNOSIS_MISSING` | A bug brief records no command, or records one that exits zero | 1 |
| `E_NOT_STARTED` | A claim targeted a specification whose status is earlier than in progress | 1 |
| `E_GIT` | `--base` could not be resolved, so the diff facts cannot be read | 2 |
| `E_USAGE` | An unknown flag, an unknown `--kind`, an unknown `--only`, a missing name | 2 |
| `E_SPEC_NOT_FOUND` | `lane`, `plan` or a transition named a specification that does not exist | 2 |
| `E_IO` | A specification file, an evidence record or a data table could not be read | 2 |

**Check findings** — the command succeeded, the specification did not; routed by `--fail-on`. The
codes this unit adds live in the `## Errors` table of the contract that owns the interface, and the
catalogue in `src/findings.js` is their union with the base catalogue.

The severity rule is the base one. A new class keeps the severity of its twin: `BRIEF_AC_UNTESTABLE`
is critical like `INTENT_AC_UNTESTABLE`, and `BRIEF_STATE_MISMATCH` is a warn like a stale owner
record.

## Seams

### Seam 1: the trigger table, read by the check and by the gate

- **Interface.** `src/lane/triggers.json`, `src/lanes.js`, `speclevel lane`, `speclevel check`.
- **Catches.** A light declaration whose contract directory exists, whose paths or words name a
  payment, auth, migration or deletion class, or whose touched paths exceed the breadth limit, because
  one table answers the report and the check.
- **Misses.** A heavy domain whose paths and words match no row, and a trigger reachable only through
  a dependency of the touched files rather than through them. The table is data, so the miss is closed
  by a row, not by a code change.
- **Status.** confirmed

### Seam 2: the brief, written by the author and read by the executor

- **Interface.** `brief.md`, `src/checker/brief.js`, `src/markers.js`, the state line.
- **Catches.** A criterion with no check, a state line that disagrees with the lifecycle, a bug with
  no failing command, a path copied into prose.
- **Misses.** A criterion whose cited check exists and cannot fail, because the checker reads the
  reference and never runs it; that gap belongs to the review.
- **Status.** confirmed

### Seam 3: the lane and the checker dispatch

- **Interface.** `src/checker/index.js`, the `kind` field, the discovery rule.
- **Catches.** A light specification asked for a heavy artifact, and a heavy specification that would
  skip a heavy check because its lane was misread.
- **Misses.** A specification whose declaration is raised after its tasks were dispatched against the
  light set; the lane is read at check time and no task carries the lane it ran under.
- **Status.** confirmed

## Contracts

- `contracts/lanes.md` — the `kind` field, the required artifact set of each lane, the trigger table as
  data, the `lane` report and the escalation rule.
- `contracts/brief.md` — the brief grammar, its state line, its diagnostic block, the prose rule and
  the claim refusals that guard it.

## Testing Strategy

Built-in `node:test` with `node:assert/strict`, run as `node --test --test-concurrency=4`, never above
four.

| Level | Files | Proves |
| --- | --- | --- |
| Pure | `test/lanes.test.js` | The table equals its contract row for row; the same facts give the same verdict; a heavier declaration is never a finding |
| Checkers | `test/checker/{kind,brief,prose}.test.js` | Each new finding at its line, and no false positive on a clean specification of either lane |
| Commands | `test/commands/{lane,new,claim,transition}.test.js`, the extended base files | The lane report, the lane skeleton, the one-line state write, the diagnosis refusal |
| Assets | `test/templates.test.js` | A template and a skeleton per kind, each with a placeholder where the author must decide |
| Fixtures | `test/fixtures/**`, `test/fixtures.test.js` | One fixture per new code, the catalogue walked, sets of codes compared and never message text |
| End to end | `test/e2e.test.js` | A light specification created, claimed, checked and shipped; a heavy one still green |

Boundaries are enumerated and never generated: an empty brief, a passing diagnosis, a state
disagreement, a path in prose, a fenced block in prose, a light declaration before and after the facts
change, a heavy declaration with no trigger. No fuzz and no golden files.

## Verification

```bash
npm test
node bin/speclevel.js check specs --fail-on=critical
node bin/speclevel.js lane light-lane
node bin/speclevel.js new smoke --kind light --specs-dir "$(mktemp -d)/specs"
```

Expected: `npm test` exits 0; `check` reports zero `critical` findings; `lane` prints the heavy verdict
of this specification with no trigger fired; `new` writes one brief and no other artifact.

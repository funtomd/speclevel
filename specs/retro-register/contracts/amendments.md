# Contract: the retro and the rejected register

## Interface

Two records, one purpose: what the work taught is written where the next round reads it, and a decision that was
refused does not have to be argued again.

### The retro

`retro.md` sits beside the specification's artifacts and is written after a wave or after a session:

```markdown
# Retro: retro-register

## Finding 1

- **Kind.** mechanical
- **Evidence.** `tasks.md:41` — two task blocks declared the same output path; the check printed
  `TASK_DUPLICATE_OUTPUT`.
- **Proposal.** checker rule `TASK_DUPLICATE_OUTPUT_ACROSS_WAVES`

## Finding 2

- **Kind.** judgement
- **Evidence.** `review.md:12` — the round accepted a misses line that named nothing.
- **Proposal.** reviewer standard "does a seam's misses line name a blind spot this seam can produce?"
```

| Field | Required | Holds |
| --- | --- | --- |
| `## Finding <N>` | yes | One finding per heading, numbered from 1 without gaps |
| `- **Kind.**` | yes | `mechanical` or `judgement`, and nothing else |
| `- **Evidence.**` | yes by convention | A `file:line` citation and the observation that produced it; its absence is the warn of R1.3, not a malformed block |
| `- **Proposal.**` | yes | `checker rule <ID>` for a mechanical finding, `reviewer standard <question>` for a judgement one |
| `- **Applied.**` | no | The date a person applied the proposal, written by `amend apply` and by nothing else |

These four lines are the whole block. `Applied.` belongs to it from the start, so a stamped finding is still a
well-formed finding and a checker written from this grammar accepts what the command writes.

The split is the point. A mechanical lesson becomes a rule the checker runs and is worth nothing until the rule
exists, so a mechanical finding without a rule id is invalid. A judgement lesson becomes a question the reviewer
answers, because no checker can decide it, and a judgement finding that proposes a rule id is proposing a check
that cannot be written. A rule id is upper case with underscores, the shape the finding catalogue uses, so a
proposal can be applied by adding one row to the catalogue and one fixture beside it.

**Where a judgement proposal lands.** Its destination is a `Check: review <question>` rule in `principles.md`,
which is where the base review rubric draws its questions. The band is five to nine rules and this unit neither
adds nor removes one: a proposal names the question, and the owner decides at application time whether it
replaces a rule or waits for room. The proposal is still valid without a slot, because it is a proposal.

A retro proposes and applies nothing. The `retro` verb prints the proposals, and a person or the specification's
owner applies them — a new rule is a change of the tool with its own test, and a new standard is a change of the
rubric.

### The `retro` verb

`speclevel retro <slug>` prints one line per finding:

```
retro-register#1  mechanical  open      checker rule TASK_DUPLICATE_OUTPUT_ACROSS_WAVES
  add: one row to the finding catalogue, and one fixture beside it
retro-register#2  judgement   applied   reviewer standard "does a seam's misses line name a blind spot?"
```

- The columns are the finding's number, its kind, `open` or `applied`, and its proposal.
- For a mechanical proposal it prints the two edits a new rule needs — the catalogue row and the fixture path —
  and writes neither.
- A specification with no retro prints nothing and exits 0; an unknown specification is `E_SPEC_NOT_FOUND` and
  exit 2. With `--json` the same rows come as one object with a `findings` array.

### Applying one

`speclevel amend apply <slug> <n>` writes `- **Applied.** <date>` into finding `n`, rewrites that one line, and
commits exactly one path — the retro file — in one commit.

- An index that names no finding, or one already applied, is `E_USAGE` and exit 2.
- A working tree that carries a change other than that file is `E_DIRTY` and exit 1, the base claim family's own
  rule: a command that commits one path never sweeps another change into its commit.
- Git absent, the directory not a repository, or a failed commit is `E_GIT` and exit 2, and the file is restored
  to its previous content, so a half-applied stamp cannot survive.
- For a mechanical finding it also prints the catalogue row and the fixture path, and writes neither, because
  the tool does not write code.

### The rejected register

Every refused amendment, deviation or proposal lands in one file under the specification's
`amendments/rejected/` directory:

```markdown
# Rejected: three lanes

- **Requested.** A third lane for defects, with its own gate and its own artifact.
- **Refused.** 2026-12-07, by the owner.
- **Reason.** A third lane needs a third rule for choosing it, and the rule is the part that has to stay
  decidable; a defect is a light task whose brief carries a diagnosis.
- **Reopen when.** A defect class appears that cannot be expressed as one acceptance criterion plus one failing
  command.
```

| Field | Required | Holds |
| --- | --- | --- |
| `# Rejected: <slug>` | yes | The refused change in one line |
| `- **Requested.**` | yes | What was asked for, in the words that were used |
| `- **Refused.**` | yes | The ISO date and who refused |
| `- **Reason.**` | yes | Why it was refused; a refusal without a reason is an opinion with a date |
| `- **Reopen when.**` | yes when one is known | The condition that would change the answer; its absence is a warning, because some refusals are final for a reason that is the non-goal itself |

### The two readers

The register is read before a proposal, not after. The grill skill reads every record of the specification before
it asks its first question, and refuses a change already refused without new evidence, naming the record. The
review reads the same records before its pass, and reports the same class as a blocker that names the record it
repeats. New evidence is the only thing that lifts the ban, and it has to be written in the new proposal with its
own citation.

The grill's refusal is `G_REJECTED_REPROPOSED`. It is a **skill refusal**, not a finding: no catalogue entry
carries it, `makeFinding` never mints it, and it has no process exit status, because the grill is an agent asset.

### How the phrase table grows

The phrase table of the verb surface is closed. A phrasing that misroutes is recorded as a **mechanical** retro
finding whose rule id is `RESOLVE_TO_<VERB>` with the verb upper-cased — `RESOLVE_TO_STATUS` for a phrase that
should have resolved to `status` — and the table is edited only when that proposal is applied. A misroute
therefore leaves a rule behind instead of a quiet edit, and the next session can see why the row exists.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| `retro.md` | text, optional | The findings of one specification |
| `amendments/rejected/*.md` | text, optional | One refusal per file |
| the finding catalogue | data | What a proposed mechanical rule id is compared against |
| `grill.md` or a brief | text | What the grill skill reads before it asks |

## Outputs

```js
// RetroModel
{ findings: [ { id: "1", kind: "mechanical", evidence: "tasks.md:41", applied: null,
                proposal: { kind: "rule", id: "TASK_DUPLICATE_OUTPUT_ACROSS_WAVES" } } ] }

// Refusal — one record of the register
{ file: "amendments/rejected/three-lanes.md", slug: "three-lanes",
  requested: "...", date: "2026-12-07", by: "the owner", reason: "...", reopen: "..." }
```

Both models are read-only results. No checker writes either file; the only write in this contract is the one line
`amend apply` stamps, and it is committed alone.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `RETRO_BAD_KIND` | critical | A finding's kind is neither `mechanical` nor `judgement` |
| `RETRO_NO_RULE_ID` | critical | A mechanical finding proposes no checker rule id |
| `RETRO_NO_STANDARD` | critical | A judgement finding proposes no reviewer standard |
| `RETRO_NO_EVIDENCE` | warn | A finding carries no `file:line` citation |
| `RETRO_NO_FINDINGS` | warn | The retro holds no finding block |
| `AMENDMENT_NO_TITLE` | critical | A rejected record carries no `# Rejected: <slug>` heading |
| `AMENDMENT_NO_REASON` | critical | A rejected record states no reason, carries no date, or names no author; any one of the three is enough |
| `AMENDMENT_NO_REOPEN` | warn | A rejected record names no condition that would reopen it |
| `E_USAGE` | exit 2 | `amend apply` named an index that does not exist or is already applied, or a flag its row does not accept |
| `E_DIRTY` | exit 1 | `amend apply` found a change other than the retro file in the working tree |
| `E_GIT` | exit 2 | `amend apply` ran where git is absent, the directory is not a repository, or the commit failed; the file is restored |
| `E_SPEC_NOT_FOUND` | exit 2 | `retro` or `amend apply` named a specification that does not exist |
| `G_REJECTED_REPROPOSED` | skill refusal, no exit status | The grill proposed a change the register already refuses, with no new evidence; the refusal names the record |

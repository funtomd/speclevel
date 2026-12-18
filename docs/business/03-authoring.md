# 3. Authoring: block by block, grilled, checked, reviewed

Sources: `assets/skills/internal/speclevel-author/SKILL.md`,
`assets/skills/internal/speclevel-light/SKILL.md`,
`assets/skills/internal/speclevel-format/SKILL.md`,
`assets/skills/internal/speclevel-grill/SKILL.md`,
`assets/skills/internal/speclevel-review/SKILL.md`, `src/commands/add.js`,
`src/checker/index.js`, `src/checker/grill.js`, `src/checker/kind.js`.

## 3.1 The loop that outranks the rest

Every block is written, then one whole-specification check reads them together, and the findings are
fixed in the block that owns each one before the check runs again. A turn per block is not this
procedure; a subset is a narrowing tool for one finding, never a step of the loop.

```mermaid
flowchart TD
  N["new spec --kind heavy, --kind light or --kind bug"] --> S["Verb opens the lane's skill: speclevel-author for spec, speclevel-light for task and fix"]
  S --> B["Write every block once from the blocks.txt scaffold"]
  B --> ALL["One whole-specification check: check --all"]
  ALL --> CR{"Critical findings?"}
  CR -->|"yes"| F["One fix turn in the block that owns the finding"]
  F --> ALL
  CR -->|"no: ordinary warnings and info are advisory"| GR["finalize: records the warn count, the mechanical APPROVED text round, agent stages and approval; proof parity refuses unresolved proofs; human stage and independent review follow"]
  CR -->|"only the three quality-critical warnings"| Q["ONE targeted fix pass on the owning cells; one more check; no second pass"]
  Q --> GR
```

Proof parity: unresolved proof findings are never accepted at any gate. `PROOF_REF_UNRESOLVED`,
`INTENT_CHECK_FILE_MISSING` and `INTENT_CHECK_TEST_MISSING` are critical in the authoring check;
`INTENT_CHECK_UNNAMED` warns at the authoring check; all four block `finalize` and are critical
at `close` and `check --gate`, so the same content passes or fails alike in check, finalize,
close and the merge gate.

Fill `blocks.txt` ONCE in a single write directly from the scaffold; NEVER run word-count commands
and NEVER edit blocks just to trim length (the word guidance is advisory; `check` does not enforce
it). Write terse on the first draft; do not deliberate over wording or re-audit every rule; go
straight to author -> check -> finalize.

A `check --all` that exits 0 with warnings or info is a successful authoring pass: call `finalize`
immediately. Ordinary warnings and info never rewrite blocks or re-run author/check for warnings.
Only the three quality-critical warnings - `CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED`
and `EDGE_MATRIX_UNSTATED`, each an ordinary warning that never becomes closing-critical - allow
exactly ONE targeted fix pass: edit only the owning cells, sections or criteria the findings name
(never rewrite whole artifacts), run one more check, then finalize even if warnings remain (no
second fix pass). Only a non-zero exit (critical) reopens exactly one fix turn. The warn count is
recorded visibly by `finalize` (round line, stdout and JSON) and by the flow, never hidden; the
flow's `warnings` policy stays `record` by default and blocks only when a project sets
`flow.warnings: block`.

| Lane | The artifact set | The one check |
| --- | --- | --- |
| heavy | intent, architecture, contracts, tasks and their waves, grill log | `speclevel check specs/<slug> --all` |
| light | brief first (Behaviour, Acceptance, Boundaries, Out of Scope, Verification; Diagnosis for a bug), the plan second | `speclevel check specs/<slug> --all` |

The templates carry headings and placeholders only: the grammar of every artifact block lives in the
`speclevel-format`, `speclevel-author` and `speclevel-light` skills, never in a second copy inside an
artifact.

`new <slug> --source "<the request>"` records the request verbatim; when it holds quotes, commas,
parentheses or JSON, `--source-file <path>` reads it from a file and `--source -` reads stdin, each
stripping a leading UTF-8 BOM. Every
artifact is read as UTF-8 with a leading BOM stripped, so a BOM-led file parses like a clean one.

A light brief carries `## Boundaries` as a first-class section: one four-column table,
`| input | normalize | refusals (in order) | after |`, for every input that may be refused (an older
brief that keeps the table under `## Acceptance` still passes). Rows are real behavioral rows
(normalize, refusal, after-state), never filler none/none; input and refusals carry concrete values,
and the `normalize` column is exactly `none`, `trim`, `trim+lower`, `number` or `exact: <values>`.
The `after` column is exactly `unchanged`, `unchanged <target>`, `resets <target>`,
`keeps <target>`, `navigates <target>` or `defaults to <value>` (also `defaults <value>`), with no
colon after the keyword (`unchanged: ...` fires `BOUNDARY_UNSTATED`). One compact
`## Acceptance Matrix` (`| category | concrete assertion/test | proof (observable/check) |`) records
validation precedence (which rule wins on conflict), invalid inputs (empty, blank, whitespace, case,
padding, wrong type), failed-operation state unchanged, ordering stability across add, toggle,
becomes empty / returns to zero / after the last item, all-done and remaining transitions (cover
all-done vs items.length, the last-item transition, blank submit and the empty state), and UI flow
when UI is touched (never a UI row in a non-UI spec). It appears ONCE in a contract or the brief
behaviour, referenced from the task and never duplicated; every row names one concrete observable
assertion/test, replacing duplicated prose or filler rather than adding bulk. Every non-N/A matrix
or edge cell carries `(observable: ...)` or `(check: ...)`; `n/a` allowed. In the light lane deletion
trigger keywords (`delete`, `remove`, `purge`, `truncate`, `destroy`, `unlink`, `wipe` plus a data
object) fire `KIND_UNDERSTATED` even for UI transitions: describe a UI state transition as becomes
empty / returns to zero / after the last item, and use the heavy lane when deleting persisted data
is genuinely in scope. The brief's other sections are `## Behaviour`, `## Acceptance`,
`## Out of Scope`, `## Verification` and, for a bug, `## Diagnosis`. A bug scaffold and its skill
require the reported reproduction, boundary variants (trim, blank, duplicates), invalid-input state
unchanged, repeated or ordered transitions, and UI flow when affected, as general categories; its
`## Diagnosis` fields and boundaries table are valid on the first check and need no format loop.

`--only=<artifact>` accepts the fourteen artifact ids (`intent`, `architecture`, `contracts`,
`tasks`, `graph`, `grill`, `principles`, `amendments`, `deviations`, `brief`, `kind`, `prose`,
`seams`, `retro`) and any artifact id a declared lane defines; it narrows that one check to a single
artifact when a finding needs isolating.

A fresh specification is `draft`, and a plain `check` skips drafts and archives; that is why the loop's
one check carries `--all`. The flag widens what is validated; it never weakens a checker.

A field left for the author carries a placeholder marker: `NEEDS CLARIFICATION`, `TBD`, `TODO`,
`FIXME` or `???`. The skeleton is deliberately red, and a block is green only when every marker
inside it holds a real answer. A count of a list is recounted by the checker, never typed by hand.

## 3.2 The grill round

The grill is the author's first step, not a quality gate: on the heavy lane the tool enforces that
`grill.md` exists and holds at least three answered questions; on the light lane the round is the
brief's own changed lines. Whether the questions were the right ones is the review's judgement.

```mermaid
flowchart TD
  R["Read intent, architecture, contracts, tasks, earlier grill, or the brief and its plan"] --> A{"Does a file answer it?"}
  A -->|"yes"| NO["Never ask it"]
  A -->|"no"| Q["Ask, at most four per round"]
  Q --> REC["Recommended answer first, with its one-line reason"]
  REC --> ANS["Owner accepts or names another"]
  ANS --> CH{"Does the answer change something?"}
  CH -->|"no"| STOP["G_ANSWER_NO_EFFECT: not a decision, re-ask or move to Out of Scope"]
  CH -->|"yes"| W["Write the round where the lane keeps it"]
  W --> HV{"Lane"}
  HV -->|"heavy"| G["grill.md: Q, Recommended, Answer, Change; at least three answered"]
  HV -->|"light"| LB["Changed brief lines, or the exact line: Questions: none"]
  G --> AGAIN{"A branch still open?"}
  LB --> AGAIN
  AGAIN -->|"yes"| Q
  AGAIN -->|"no"| DONE["Round closed"]
```

A round that exceeds four questions stops with `G_UNBOUNDED_ROUND`; the answer is never recorded as
the person's own. A recommendation must preserve every source clause; an exclusion quotes the clause
it limits. In the light lane an answer that edits no line of the brief stops the step with
`G_ANSWER_NO_EFFECT`. A light round that asked nothing is legal and writes the exact line
`Questions: none — <reason>.` immediately after `State:`; the heavy lane's `grill.md` instead needs
at least three answered questions, which is why `status <spec> grilled` refuses a heavy log that has
none (`R_GRILL`). A `**Change.**` line names the requirement, criterion or contract line it changed,
otherwise `GRILL_CHANGE_UNLINKED`.

## 3.2a Behavior categories, light UI contract and scaffold hints

The first-pass scaffold carries the hints that keep authoring free of quality warnings: `## Source
Clauses` emits one row per source sentence with its criterion linkage (never one collapsed row);
the contract `## Errors` table carries the `Criterion` column pre-hinted so every error code names
its covering criterion id; the edge matrix shows cells with `(observable: ...)` or `(check: ...)`
proofs; and `finalize` records the warn count. Blocks stay within their caps (heavy at or below
4096 bytes, light and bug at or below 2560 bytes).

The acceptance matrix uses general behavior categories, never benchmark-specific names:
multi-step mutation ordering & independence (one item's mutation does not change siblings, fields
or order; repeated toggles; all-done/remaining transitions; set-to-same-value no-op);
atomicity/state preservation on rejected or invalid input; returned id/text preserved; and the UI
contract when UI is affected (element/class/text/order/aria-live updates per state). Each applicable
row maps to a named test or observable. A failed-operation/atomicity row appears only when the
behaviour has a real rejection or failure path; whitespace rejection is a validation or blank-submit
row, never filler; no dubious rows. In the light lane `## Behaviour` states the explicit
DOM/placement/attribute contract when UI is affected, and boundaries distinguish all-done/empty vs
items.length==0, the last-item transition and blank submit, keeping all-done, last-item, blank and
empty coverage without unrelated pre-existing-behavior assertions widening the diff. When UI is
affected, `## Behaviour` states a compact explicit UI/DOM contract plus a data-model contract derived
from actual behaviour: element/placement/classes/attributes (for example `aria-live`), a
state-to-view mapping (what renders in each state), a count/remaining text formatting invariant
(exact text/format, or a normalized/trimmed comparison), view-state/rounding edge rules, an explicit
distinction between empty, all-done and zero items (`items.length==0`), blank/whitespace submit, the
last-item transition, and unchanged existing behaviour. Bugfix tests are proportionate and
helper-based: cover the reported repro that fails pre-fix, boundary variants, duplicate/independent
items, removing one duplicate leaves the other, rejected/blank input leaving state unchanged, id
preserved, and repeated toggles or counters; when the bug is a UI-flow bug, tick/remove the duplicate
through the rendered DOM, not only store calls. Tests are a modest addition (+5-8 feature-equivalent
cases; light and bugfix suites keep >=20/17), assert behavior not count, and leave baseline lines
untouched. Inspect existing tests and helpers first and reuse an existing render/TestBed/DOM harness
helper; never duplicate an equivalent; append focused tests at the end of the existing test file
(add a new file only when clearly needed); keep the test diff compact and roughly proportional to the
behaviour change (no arbitrary hard line cap that cuts coverage: cut setup duplication, keep
assertions); assert normalized/trimmed text or DOM structure where markup may pad whitespace,
consistent with the stated text-format invariant. The reviewer flags duplicate helper/harness setup
when an existing equivalent exists, and tests that miss exercising the UI at the layer where the bug
or feature manifests.

## 3.3 Blocks are appended by the tool, not typed into place

`add <spec> <kind>` appends one skeleton of the chosen kind and owns its number; every decision stays a
placeholder, so the new block is red until an author fills it.

```mermaid
flowchart LR
  ADD["add spec KIND"] --> K["requirement, task, contract, error-code, question, round, deviation, fragment"]
  K --> P["Place the skeleton and assign the next number"]
  P --> T{"Kind is task?"}
  T -->|"yes"| W["Insert at the end of its wave and add its number to the graph"]
  T -->|"no"| F["Append to the owning file"]
  W --> RED["The block is red under check until filled"]
  F --> RED
```

A task block carries `Files:`, `Outputs:`, `Inputs:` and optionally `Modifies:`, `_Type`, `_Tests`,
`_Requirements`. Path lines accept backticked paths (preferred) or the same bare comma-separated
list, and `none` (or an empty value) declares an empty list. `_Requirements:` lists bare
`## Acceptance` item numbers from the brief (`1, 2, 3`), never `1.1`. A path belongs in those
carriers and nowhere else; a path copied into behaviour prose
is `PROSE_PATH` at critical. A slash token is path-shaped only when its last segment carries a known
extension, it contains a backslash, it starts with `./`, `../` or `~/`, it has three or more segments,
or the tree holds that path; a two-word pair such as `disabled/enabled` is prose (write
`enabled or disabled`). Brief and intent body prose names files and elements and never cites a
source path or `file:line`; source facts are cited only in `## Verification`, `## Diagnosis`,
`(check: ...)` declarations or task `Files:`/`Outputs:`/`Inputs:`/`Modifies:` lines. Numbered
acceptance items under `## Acceptance` (light brief) or
`#### Acceptance Criteria` (heavy intent) are never algorithm prose; only numbered procedure steps
outside acceptance headings fire `ALGORITHM_IN_PROSE`.

A light brief's `## Constitution Check` answers only the rules marked `(light)` — rules 1, 3 and 4 in
the shipped register — with one-line evidence after the colon (`- 1. pass: <evidence>`, `- 3. pass:
<evidence>`, `- 4. pass: <evidence>`), changing a line to `waived: <reason>` only when that rule
truly does not apply; a heavy plan answers every rule. Each principle carries one-line evidence or
`N/A` with reason, never bare numbers or bare `pass`; the checker still accepts legacy `- 1. pass`
lines, and the scaffold writes evidence placeholders for the six shipped rules (`- 1. pass:` through
`- 6. pass:`), while a custom register requires its own rule ids.

`_Tests:` is required only by a specification whose primary artifact declares `evidence: required`;
in the default `optional` mode the line may be omitted, and when it is present it must read `yes`,
`no` or `mvp`. The mode lives in the frontmatter of `intent.md` or `brief.md` and is absent by
default, which reads as `optional`, so a specification written before the mode existed keeps passing.
Every acceptance criterion still names its proof in one of three forms: `(check: <file> > <text>)`,
`(check: cmd: <command>)` or `(observable: <text>)`. Write a concrete check as
`(check: path/to/file.test.ts > test name)`; never wrap the whole check value in backticks. The
proof parser trims whitespace and strips matching surrounding backticks or quotes around the whole
value and around the file token, so `file > test name`, `file` > test name and
`file > test name` all resolve to the same clean path and fragment. A criterion may name another
criterion's proof as a bare id `(check: N.M)`, or as comma-separated criterion ids in one token
(`(check: 2.2, 2.4)`); every id is followed recursively with cycle protection, and any id that does
not resolve is `PROOF_REF_UNRESOLVED`. Edge-matrix and boundary cells accept the same forms, bare or
comma-separated criterion ids included, and every chain must end in a concrete check, a command or
an observable. A concrete check must name an existing file whose text contains the fragment — an
escaped quote in the test title (`item\'s`) matches the unescaped fragment (`item's`) — except a
path an open task declares in `Outputs:` (that deferral ends when the task is done; approval-time
checks — `finalize`, `close`, `check --gate` and `record` — never defer: the proof file must exist
before approval); a `(check: cmd: ...)` whose local script file does not exist is
`INTENT_CHECK_CMD_FILE_MISSING` critical at approval, while a command naming no local file (for
example `npm test`) passes; `observable:` is terminal. An unknown criterion id, a cycle, a missing
file or a missing fragment is `PROOF_REF_UNRESOLVED`, and a missing file, missing fragment, missing
cmd script or unnamed check is `INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING`,
`INTENT_CHECK_CMD_FILE_MISSING` or `INTENT_CHECK_UNNAMED`; `PROOF_REF_UNRESOLVED`,
`INTENT_CHECK_FILE_MISSING`, `INTENT_CHECK_TEST_MISSING` and `INTENT_CHECK_CMD_FILE_MISSING` are
critical in every phase — authoring `check`, `finalize`, `close` and `check --gate` — regardless of
`evidence`; `INTENT_CHECK_UNNAMED` is an authoring warning that `finalize` blocks as a blocking proof finding
and `close` and `check --gate` treat as critical, so a check or finalize can never accept a
specification that close rejects. Under
`optional` the `## Testing` and `## Seams` sections of `architecture.md` and the `_Tests:` task
line are not required, while under `required` they are; `--strict` still fails on any other
warning of either mode.

The heavy lane carries two structured tables beside the criteria. Under `#### Acceptance Criteria`,
each criterion is a markdown numbered list item (`1. WHEN ...`, `2. ...`); the checker derives its
id (`1.1`, `1.2`) from the requirement number and list position, so a criterion line never carries
its id as a prefix (`1.1 WHEN ...`), and `## Source Clauses` answers use those derived ids. The
`## Source Clauses` table in
`intent.md` answers every sentence of the verbatim `source:` request with a criterion id, an
`out of scope: "<quote>"` whose words appear in the clause and in `## Out of Scope`, or a
`grill: Q<n>` from `grill.md`; in the heavy lane the answer is a criterion id (`1.1`), never a bare
requirement number (`1`, `2`); every clause is answered with the criteria that cover it, never with a
silent default, and an unanswered sentence or an invalid row is `SOURCE_CLAUSE_UNCOVERED` at warn.
A clause containing a pipe writes `\|` inside its table cell — inside or outside backticks — and
resolves. Clause comparison strips trailing punctuation before quote removal and removes only a
matching surrounding quote or backtick pair, so a sentence ending in inline code keeps its closing
backtick (``default `normal`.``) and still matches.
Every requirement whose acceptance criteria contain a mutating verb (`add`, `remove`, `delete`,
`update`, `change`, `set`, `toggle`, `undo`, `redo`, `restore`, `move`, `reset`, `clear`, `filter`,
`sort`, `create`, `write`, `save`, `select` or a form of one), including UI/control requirements and
preserved-behaviour requirements, carries an edge matrix
(`| operation | empty | exhausted | position | repeat | interleave | failure |`) whose edge cells
are `n/a`, `-`, an em dash, or a 2-4 word behaviour with a short proof reference — a concrete
`(check: ...)`, an `(observable: ...)` or a bare or comma-separated criterion id resolved recursively
to one; an unknown id, cycle, missing file or missing fragment is `PROOF_REF_UNRESOLVED` at critical in every phase — the full test citation lives
once, on the criterion; an edge-matrix cell cites the criterion whose test actually exercises that
cell; a missing table or column or an unproved cell is `EDGE_MATRIX_UNSTATED` at warn. A lean heavy
specification stays at or below 2200 words (target 1500-2200) and a light brief at most 600: this
word guidance is advisory and `check` does not enforce it. Fill `blocks.txt` ONCE in one single
write directly from the scaffold; write terse on the first draft; NEVER run word-count commands and
NEVER edit blocks just to trim length; do not deliberate over wording or re-audit every rule; go
straight to author -> check -> finalize (or the defined warning/critical paths). Cut duplication,
never Source Clauses, the edge matrix, acceptance matrix, boundaries, criteria proofs, error tables
or grill Decisions; the acceptance matrix replaces duplicated prose/filler rather than adding bulk. A
contract's `## Errors` table carries a `Criterion` column and every error row names the criterion id
that covers it; every error code a contract's `## Errors` table declares must be named by a
criterion, or `CONTRACT_ERROR_NO_CRITERION` warns on the requirement section; every `E_` code a criterion names —
including an existing code named by a preservation criterion — must appear in a contract's `## Errors`
table with its order and exit. An `E_` code appearing only inside a `(check: ...)` or
`(observable: ...)` proof does not require a boundaries table; one in the criterion body does,
including an existing code named by a preservation criterion, or `BOUNDARY_UNSTATED` is reported.
A contract with no error condition keeps `## Errors` with one `none` row, `| none | no error condition; always succeeds | 0 |`. An
enumeration or closed-set paragraph names the values in backticks or carries `(bound: <path>)` or
`(check: ...)` beside it, otherwise `CLAIM_UNBOUND`; a paragraph that names only values already
anchored by a `(bound: ...)` or `(check: ...)` paragraph in the same artifact does not warn, while
values unanchored anywhere still do. A command proof is `(check: cmd: <command>)`. A
`(bound: <path>::<symbol>)` for a path declared in the plan's `Outputs:` is valid at authoring while
the file does not exist yet; once the file exists its exports are checked as before. A bound path is
relative to the repository root (`specs/<slug>/contracts/<file>.md`), while `architecture.md`'s
`## Contracts` section names `contracts/<domain>.md` relative to the specification directory; the
prefixed spelling `specs/<slug>/contracts/<domain>.md` is also accepted there and normalized for
reference matching (`ARCH_UNREFERENCED_CONTRACT`, `ARCH_UNKNOWN_CONTRACT`). Boundary-table rows
treat `omitted` and an explicit `undefined` as two inputs, and refusal precedence is stated in the
acceptance criterion text (and/or the contract's order), not only in a boundary matrix or grill. New
behaviour is additive: an existing exported signal, method, function or field keeps its semantics,
order and return shape unless the source sentence explicitly asks to change it; prefer a new field,
method or computed (e.g. `orderedItems`) over redefining the existing collection. A preservation
criterion says existing callers keep working unchanged, cites the existing test that already guards
it, and adds one regression assertion only where none exists — never a duplicate copy test. The
intent template adds a compact `control | label | states | placement | default` table only where the
source names a user-visible control, not for every UI line or cosmetic detail. Derived state has one
owning pure function or selector named in the contract, never a per-value special case and never a
value computed twice.

## 3.4 Review: the semantic half

`review spec` opens the reviewing skill. Towards the artifacts it is a door: the skill appends one
round in `review.md`, and `review spec --scope` copies the round's verdict, blockers, reviewer and
date into the frontmatter; the only state the command moves is a `draft` to `grilled`. The skill runs
`check --json` first, then one read-only pass: on the heavy lane every artifact and every contract in
one read, and on the light lane the brief, its plan, the diff against the recorded branch and the
previous rounds, judging each file and the links between them together. The review asks for the
source quote when an existing export changes semantics, order or return shape, requires a closed
label set to be one exported constant or array imported by the component, and requires a unique
accessible name on repeated row controls (`Priority for <text>`, not the same `aria-label` on every
row).

```mermaid
flowchart TD
  RV["review spec"] --> P{"Status?"}
  P -->|"not a lifecycle state"| X1["E_REVIEW_STATE"]
  P -->|"draft"| G["Move to grilled (the grill lock applies on the heavy lane)"]
  P -->|"grilled or later"| C1["check --json: one line with the critical count"]
  G --> C1
  C1 --> PASS["One read-only pass: every artifact and contract on heavy, brief, plan, diff and rounds on light"]
  PASS --> MERGE["Inside that pass: a requirement no task cites, a contract no section names"]
  MERGE --> W["Append Round N to review.md"]
  W --> VD{"Verdict"}
  VD -->|"APPROVED"| AP["No blocker; the human's agreement is the next step"]
  AP --> REC["review spec --scope --agreed-by ID (or record spec --scope): copies the round and its fields; moves grilled to approved"]
  VD -->|"CHANGES REQUESTED"| CR["Blockers cited file:line; the author returns to the block"]
  VD -->|"BLOCKED"| BL["An artifact could not be read; nothing is judged"]
```

A blocker without a line number is dropped (`UNCITED_BLOCKER_DROPPED`) instead of reported. A round
never rewrites an earlier round. The verdict alone does not approve: the normal path is
`review spec --scope --agreed-by <id>` (or `record spec --scope --agreed-by <id>`), which copies
the round's verdict, blockers, reviewer and date into the frontmatter and moves `grilled ->
approved` on `APPROVED` with zero blockers under the attestor (`--agreed-by`, or the git identity
the command falls back to). Recording stores the content-bound `spec_digest` in the primary
frontmatter; a round marked `- mechanical: true` cannot be recorded as approval by `record` or
`review --scope` (`E_RECORD_MECHANICAL_ROUND`). `status spec approved` is the manual path for a round
written by hand; it needs a round, an `APPROVED` verdict, zero blockers and an attestor, and stamps
the current `spec_digest` too. `start` refuses a specification that is neither `approved` nor
already `in-progress`; editing a specification after approval requires `speclevel stage <spec>
<stage> --reopen --note "<why>"` first, which resets status to `grilled` on an `approved` or
`in-progress` specification and clears `verdict`, `reviewed`, `reviewer`, `blockers`, `scope`,
`agreed_by`, `agreed_at` and `spec_digest` before re-authoring and re-approving.

## 3.4a Finalize: one honest mechanical clean round

An autonomous authoring pass ends with one call:

```sh
speclevel finalize demo --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"
```

`finalize` refuses a status other than `draft` or `grilled`, refuses a red tree (the same full
`check --all` `start` runs, with no critical finding allowed and the closing-critical proof codes
blocking too), and then records the round the same way `record` and `review --scope` do: one
`## Round N — <date> — <reviewer>` block in `review.md` with `kind: text`, `- mechanical: true`,
the reviewer and the check line, every `stage-<name>` field as `agent`, and the frontmatter fields
`verdict`, `reviewed`, `blockers`, `reviewer`, `scope`, `spec_digest`, `status: approved`,
`agreed_by` and `agreed_at`; the `spec_digest` is the SHA-256 over the normative content
(`intent.md` or `brief.md`, `architecture.md`, `tasks.md`, `grill.md`, `contracts/*.md`, with
volatile lifecycle fields and task markers excluded, `review.md` never included), and proof files
and `cmd:` scripts must exist before approval. It appends no human round and never sets a stage to
`human`: a human-required stage
(`requirements` by default, every stage under `stages: walk`) stays pending, `start` refuses
`E_STAGES_INCOMPLETE`, and the human records the stage with
`speclevel stage <demo> <stage> --human --note "<why>"`. The mechanical text round records the
check line with its warn count (`0 critical · N warn`), and `finalize` prints it in stdout and
JSON: a warning-only pass finalizes in the same call, with no another author or check turn. A
status at or past `approved` is refused: after approval nothing is re-authored, re-checked or
re-finalized; editing the approved text requires `speclevel stage <spec> <stage> --reopen --note
"<why>"` first (status returns to `grilled` and the approval fields, including `spec_digest`, are
cleared). `start` and `exec start` enforce the bound approval: a changed specification is
`E_APPROVAL_STALE` / `approval-stale`, and a mechanical-only or missing ordinary approval is
`E_INDEPENDENT_REVIEW` / `independent-review-required` whenever `spec_digest` is present, until an
independent non-mechanical `APPROVED` round is recorded (`speclevel review`); `review` and `stage`
stay available for that independent gate and a manual walk.

## 3.5 What the author never does

- It never runs a subset as a step of the loop; a subset only isolates one finding.
- It never writes a block on top of a finding it has not fixed in the block that owns it.
- It never states a count of a list it could reference.
- It never leaves a placeholder inside a block it calls finished.
- It never writes a file the verb did not open, and it never loads itself: a verb names it.

## 3.6 The lock behind the flow

- The approval gate enforces the flow drawn above: `review spec --scope --agreed-by <id>` (or
  `record spec --scope --agreed-by <id>`) copies the round's verdict, blockers, reviewer and date
  into the frontmatter and moves `grilled -> approved` on `APPROVED` with zero blockers; `status spec
  approved` is the manual path for a round written by hand and applies the same locks — `review.md`
  holds a round, the frontmatter says `verdict: APPROVED` and `blockers` is zero, and the
  specification has reached `grilled` — with an attestor (`--agreed-by`, or the git identity). The
  recording step (`review --scope` or `record`) writes the three fields from the round and leaves
  the state to the approval gate, so a verdict with no round cannot become an approval.
- The start gate is separate: `start` runs the in-process `check` and refuses on a critical finding.
  See [08-gates-and-enforcement.md](08-gates-and-enforcement.md) for every lock, its code and the
  pattern the two widely used spec-driven kits follow.

## 3.7 Authoring closure: code facts, the Fact Register and the pre-review audit

Before `review` is called, authoring closes every question the review would otherwise find. Codebase
facts and targeted context come from a codebase indexing tool when one is available; when no index
or tool is present, the fallback is direct `file:line` reads, tests or CLI help, and every claim
carries its citation. Nothing is invented: an unchecked claim is asked of the owner or marked
unknown, and every claim is a checked fact with a citation.

The `## Fact Register` is opt-in: it is off by default for ordinary feature specifications and
light briefs, and a high-risk or contract-heavy specification (public API/DTO/events, database
schema or migrations, money, auth/permissions, concurrency, data deletion) keeps one `## Fact
Register` table under that heading in `intent.md`. The table has the two-column header
`| fact | source |`, and every row anchors its fact by file and symbol or token, not by line
number, so a later edit that moves lines does not invalidate it:

| shape | meaning |
| --- | --- |
| `path#<symbol>` | an existing repository file and a symbol or token expected inside it (the preferred anchor) |
| `path:line` | an existing repository file and a 1-based line inside it (legacy; still resolves) |
| `cmd: <command>` | a non-empty command whose observed output the author judges |
| `grill: Q<n>` | a question in `grill.md` that exists and has a non-empty, non-placeholder answer |
| `unknown: <reason>` | an explicitly unverified fact with a non-empty reason, never a guess |

Before `review`, the pre-review closure audit answers the defect classes the review rubric would
otherwise raise: closed-set cross references between contracts and code (`guards`, `check ids`,
`events`, `statuses`), a no-op promise against a side-effecting statement, task ownership of new
parsers, fields and entities, code-fact citations, and stale references after edits. A review blocker is authoring defect of the closure audit, recorded with its finding class in the next measurement; `review` stays an independent read-only protective gate and is never weakened or given tolerance for blockers.

The deterministic closure checks guard the mechanical classes on a specification that carries a Fact
Register and report six findings: `FACT_CITATION_UNRESOLVED` (critical),
`CLOSED_SET_BINDING_MISMATCH` (critical), `CLOSED_SET_UNCHECKED` (warn),
`STALE_CRITERION_REFERENCE` (critical), `CONTRACT_SYMBOL_UNOWNED` (critical) and
`NOOP_SIDE_EFFECT_CONFLICT` (critical). The pre-registered measurement of the next fresh
specification, with its measurement fields and recorded baselines, is in
[authoring-closure-bench.md](../authoring-closure-bench.md).

The second-round closure audit adds six questions to the author skill's pre-review pass: verify
each Fact Register cited symbol or token really says what the fact claims; check every JSON key set
names all keys and binds to its owning object or array; check every input placeholder states its
resolution rule; check every CLI behaviour claim cites the deciding code or test line; check every
new verb-table row names its neighbour position and every row field; and check task references and
acceptance criteria cover each other both ways. Where an input resolution rule or a JSON key set is
still open, the grill round asks it and records it as a decision, the author copies that decision
into the criterion or contract, and no rule is invented.

The authoring pass itself is one session: fill the scaffolded block file once, run `check --all`
once, fix only the critical findings it names in the owning block (exit 0 with warnings or info is
already a pass: call `finalize` immediately; ordinary warnings never rewrite blocks or re-run
author/check for warnings; the three quality-critical warnings allow exactly ONE targeted fix pass
and one more check, then finalize even if warnings remain; only a critical reopens exactly one fix
turn), then record the mechanical round and the agent stage bookkeeping with one `finalize` call and
stop; the human approves the required stage and the independent review precedes `exec`.

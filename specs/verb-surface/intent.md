---
kind: heavy
status: grilled
branch:
started:
shipped:
updated: 2026-12-08
---

# Intent: the verb surface

## What it is

A person who works with coding agents has many skills installed, and the model that chooses among them is
the least reliable part of the day: it loads a reviewer to write, an author to fix, or an executor to plan,
and it does so confidently. This unit replaces that choice with a command.

`speclevel <verb> <argument>` is the single source of truth for the person and for the agent. Every verb is
enumerated in one table with its argument, its preconditions, its artifact and its exit codes. A bare call
prints the usage and a summary of the current state and decides nothing. An unknown verb is a usage error
that lists the verbs. Inside a verb the only question that may be asked is about the argument; the verb
itself is never inferred.

A person may also not type a command at all. The one user-facing skill accepts free text, resolves it through
a closed table of phrases to verbs, prints the command it resolved, and asks exactly one question when the
verb or the slug came from the text rather than from the person's own command. Every other skill of the
library is internal and is reached only when a verb names it.

This is the second of the six units the second specification was split into. It follows the light lane
because the third specification (schema as data, command profiles) depends on this surface by name.

## Why

Two lanes and six skills multiply one bad choice. A surface of verbs removes it: a verb is stated, not
inferred, and a wrong request is refused at the door instead of after a branch of work. The phrase table keeps
the door usable for a person who speaks in sentences while keeping the resolution mechanical: a phrase outside
the table is a question, never a guess, and a phrase that matches two rows is a question too.

A surface that guesses is also unauditable. When the tool decides the lane from a sentence, neither the person
nor a test can see the decision; when it decides from a row of a table, both can. That is the whole argument
for this unit, and it is why the table and the phrase list are data rather than prose.

## Scope

- one data table of verbs, read by the dispatch, and the dispatch itself;
- the bare call, the unknown verb and an observable consequence of reading the table;
- the closed phrase table and the resolution it drives, with its one printed line and its one question;
- the door: the preconditions of the verbs this unit introduces, each refusal naming the verb that fixes it;
- one user-facing skill and the internal axis for every other skill, with the format text as an internal
  reference;
- the namespace block in `AGENTS.md` and `CLAUDE.md`, and the collision refusal at install time;
- the deterministic fallback: the state report and the recommended step.

## Non-Goals

The base non-goals stand unchanged. In addition:

- **A guess.** No verb is chosen from a sentence that the table does not carry, and a phrase matching two
  rows is a question.
- **A second door.** Exactly one skill is user-invocable, and it only resolves and confirms; every other
  skill is loaded because a verb named it.
- **The lane rule, the brief, the frontier, the seams, the retro, the register and the lightweight review.**
  Each is another unit; this one adds their verbs as rows and refuses nothing they accept.
- **A second copy of the verb list.** The dispatch reads the table; a command module holds no list of verbs.
- **Growing the phrase table outside a retro proposal.** Question 10 of the round: a misroute leaves a rule
  behind, not a quiet edit.

## Out of Scope

- Shell completion, aliases beyond `implement`, and a man page.
- Localisation of the verb names.
- A graphical or web entry.
- A profile that hides verbs; the third specification adds profiles against this table, not here.
- Rewriting the lanes or the mechanisms the other units own.

## Decisions from grilling

| Question | The owner's answer | What it changed |
| --- | --- | --- |
| 3 | The lightweight review is its own unit | this unit adds `review` as a row and leaves the mode to its own specification |
| 4 | The verb surface goes second, right after the light lane | this unit is second of six, and the third specification can name it |
| 6 | Units run one at a time | the table, the phrases, the skills and the installer land in one pass |
| 7 | Each unit owns the fixtures for the codes it introduces | this unit adds no catalogue code, so it owes no fixture |
| 8 | `mvp` test scope throughout | every task declares `_Tests: mvp` |
| 9 | One round, sliced per unit | this file carries the decisions that shaped it and cites the rest by number |
| 10 | The phrase table is closed except through a retro proposal | the resolution refuses an unknown phrase instead of growing itself |
| 12 | Cross-specification order lives in a top-level `dependsOn` | the graph of this unit carries it |

## Changes to the base format

| Base requirement | What changes here | Requirement |
| --- | --- | --- |
| R1 `--help` | lists the verbs of the table instead of a hand-kept list | 1.1 |
| R2 `init` | installs the entry, the five internal skills and the instruction block; refuses a collision | 5.1, 5.2, 5.3 |
| R12 reviewing instruction | becomes an internal reference reached through a verb | 5.4 |
| R13 agent skills | every skill is namespaced; one entry is user-invocable, the rest internal | 3.1, 5.4 |
| R23 `execute-spec` | moves into the namespace and keeps its algorithm | 5.4 |
| R26 review | moves into the namespace; the lightweight mode arrives with its own unit | 5.4 |
| R29 `plan` | `next` prints what the plan gives the executor | 6.2 |
| R18 `status` | with no state, prints the report instead of a usage error | 6.1 |

## Requirements

### Requirement 1: One table, and the dispatch reads it

**User Story:** As a person or an agent, I want the command surface stated once, so that what runs is what the
table says and nothing else.

#### Acceptance Criteria

1. WHEN the table is read IT SHALL hold one JSON row per verb, and the contract's table SHALL be compared with it as a set of verbs and, for each verb, its argument, preconditions, artifact, skill and exit codes; an alias SHALL appear as an array on its own verb's row and on no other row (check: `test/verbs.test.js`).
2. IF the first argument is not a verb of the table THEN THE CLI SHALL print the verb list to stderr, exit 2 and change nothing (check: `test/cli.test.js`).
3. WHEN `speclevel` runs with no verb THE CLI SHALL print the usage and a per-specification summary, exit 0, and dispatch to no skill (check: `test/cli.test.js`).
4. WHEN a row is added to the table without a code change THE CLI SHALL accept that verb, and WHEN a row is removed THE CLI SHALL answer it as an unknown verb although its module still exists (check: `test/verbs.test.js`).
5. WHEN a verb dispatches to a skill ITS OUTPUT SHALL name the skill and its argument, in text and in JSON (check: `test/verbs.test.js`).
6. WHEN a verb carries an argument and the argument is missing or names nothing THEN THE CLI SHALL refuse with `E_USAGE` and exit 2, and SHALL NOT ask (check: `test/cli.test.js`).

### Requirement 2: Free text resolves through a closed table

**User Story:** As a person who types a sentence, I want it to become one visible command or one question,
never a guess.

#### Acceptance Criteria

1. WHEN the mapping is read IT SHALL be data in the verb contract, one row per intent family to one verb, and the shipped file SHALL equal those rows one row at a time (check: `test/phrases.test.js`).
2. WHEN a text matches one row THE RESOLUTION SHALL return that verb, a slug and a lane: the slug is the `--slug` value when given and otherwise derived by the rule this contract states, and the lane is the lane of the verb's artifact, the `kind` of the specification a verb acts on, or null when the verb has neither (check: `test/commands/resolve.test.js`).
3. WHEN a text resolves THE CLI SHALL print one line before anything acts: `<verb> <slug>, <lane> lane` when a lane exists and `<verb> <slug>` when it is null (check: `test/commands/resolve.test.js`).
4. IF a text matches no row THEN THE RESOLUTION SHALL return the verb list with one question and no verb (check: `test/phrases.test.js`).
5. IF a text matches two rows whose matched phrases have the same length THEN THE RESOLUTION SHALL return one question and no verb, and SHALL never take the first match; a phrase matches when it occurs whole in the normalised text, and its length is its character count (check: `test/phrases.test.js`).
6. WHEN `implement` is given as a verb or as a phrase IT SHALL resolve to `go` (check: `test/commands/resolve.test.js`).

### Requirement 3: The entry asks once, about the argument

**User Story:** As the owner, I want the entry to confirm what it inferred and never to argue about which verb
I meant.

#### Acceptance Criteria

1. WHEN the skills are installed EXACTLY ONE SHALL be user-invocable, and every other skill SHALL carry the internal invocation flag and state that it is reached only through a verb (check: `test/skills-internal.test.js`).
2. WHEN the entry is given free text IT SHALL resolve it through the command and SHALL NOT classify the text itself (check: `test/skills.test.js`).
3. IF the verb or the slug was inferred THEN THE ENTRY SHALL ask exactly one question carrying both, and SHALL create nothing until it is answered (check: `test/skills.test.js`).
4. WHEN the human typed the command himself THE ENTRY SHALL act immediately, print the resolved line and ask nothing (check: `test/skills.test.js`).

### Requirement 4: The door refuses and names the verb that fixes it

**User Story:** As a coordinator, I want a wrong request stopped before a branch exists, with the next command
in front of me.

#### Acceptance Criteria

1. IF `spec` targets a slug that an `approved` or a `shipped` specification already covers THEN THE CLI SHALL refuse with `R_SPEC_EXISTS` and exit 1 (check: `test/verbs.test.js`).
2. IF `task` targets a change whose facts fire a heavy trigger THEN THE CLI SHALL refuse with `R_HEAVY_TRIGGER`, name the rows that fired and point at the `spec` verb (check: `test/verbs.test.js`).
3. IF `fix` targets a defect with no failing command recorded beside its exit code THEN THE CLI SHALL refuse with `R_NO_RED_COMMAND` and exit 1 (check: `test/verbs.test.js`).
4. IF a verb's door precondition fails THEN THE CLI SHALL print the reason and the verb that fixes it, exit 1 and write nothing; a missing or unknown argument is not a door refusal and stays `E_USAGE` with exit 2 (check: `test/verbs.test.js`).
5. IF `raise --kind light` targets a specification whose facts fire a heavy trigger THEN THE CLI SHALL refuse with `R_HEAVY_TRIGGER` and exit 1, so the lane cannot be lowered while the facts raise it (check: `test/commands/raise.test.js`).

### Requirement 5: The installer, the namespace and the collision

**User Story:** As an owner of a project, I want the agent to be told the rule once and the install to be loud
when a name is already taken.

#### Acceptance Criteria

1. WHEN `init` runs THE CLI SHALL write the namespace block into `AGENTS.md` and into `CLAUDE.md` in every project, whatever convention it installed, and SHALL leave every byte outside the block unchanged (check: `test/commands/init.test.js`).
2. WHEN the block is read IT SHALL state the verbs, that specification work goes through them, that the internal skills are never loaded without a verb naming them, and that writing a specification by hand is not allowed (check: `test/commands/init.test.js`).
3. IF a skill directory or a binary entry of the same name exists and was not written by this tool THEN THE CLI SHALL refuse with `E_SKILL_COLLISION` and exit 1, and SHALL replace the skill only under `--force` (check: `test/commands/init.test.js`).
4. WHEN the format text is installed IT SHALL be an internal reference reached by a verb, not a second user-facing skill (check: `test/skills-internal.test.js`).

### Requirement 6: The deterministic fallback

**User Story:** As a person who doubts the model's choice, I want the state and the next step from a command,
so that I never have to argue with an agent to learn where the work stands.

#### Acceptance Criteria

1. WHEN `status` runs with no state THE CLI SHALL print one line per specification with its lane, its status and the count of its done tasks, and exit 0 (check: `test/commands/next.test.js`).
2. WHEN `next <slug>` runs THE CLI SHALL print the task the plan would give the executor, with its wave and its open blockers (check: `test/commands/next.test.js`).
3. WHEN either command runs IT SHALL make no model call and no network access (check: `test/commands/next.test.js`).

### Requirement 7: The authoring skill writes the lane's artifact

**User Story:** As an author, I want the same skill to write a suite or a brief depending on the verb that
called it, so that the block loop is one procedure and not two.

#### Acceptance Criteria

1. WHEN `spec` dispatches to the authoring skill IT SHALL write the heavy suite and run the heavy subset after each block (check: `test/skill-author.test.js`).
2. WHEN `task` or `fix` dispatches to it IT SHALL write the brief and run the brief subset after each block (check: `test/skill-author.test.js`).
3. WHEN a block is written THE SKILL SHALL run that block's subset before it writes the next one, and SHALL NOT draft the whole artifact first (check: `test/skill-author.test.js`).
4. WHEN the skill writes a task IT SHALL describe the behaviour and leave every path to the file and output lines (check: `test/skill-author.test.js`).

### Requirement 8: The grill skill writes the round

**User Story:** As the owner, I want the questions asked once and written down with my answers, so that an
assumption never reaches a specification disguised as a decision.

#### Acceptance Criteria

1. WHEN the grill writes its round IT SHALL write each question with its recommended answer and the owner's answer into `grill.md` in the heavy lane; in the light lane each answer SHALL be a changed brief line instead (check: `test/skill-grill.test.js`).
2. IF a round asks more questions than the bound, or an answer changes nothing in the light lane THEN THE SKILL SHALL report `G_UNBOUNDED_ROUND` or `G_ANSWER_NO_EFFECT` and name the question (check: `test/skill-grill.test.js`).

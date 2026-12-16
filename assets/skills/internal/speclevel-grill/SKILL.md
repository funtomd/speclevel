---
name: speclevel-grill
description: Run the clarify loop - scan the whole specification for ambiguity, ask a bounded round of questions with a recommended answer, apply every answer to the text, and repeat until a full scan finds nothing.
invocation: internal
---

# Grill a specification

The grill is the author's first step: before a specification or a brief is written, it asks the owner
the questions the files cannot answer, and it writes the answers down as decisions. Ambiguity is a
loop, not a one-time question: the clarify pass runs as many rounds as it takes until no ambiguity is
left. It is an internal reference, reached only through a verb: the author loads it when it opens a
block, and a person never loads it by name. It writes no specification of its own, because the
answers go to the artifact the lane keeps and the author writes the rest.

## The clarify loop

Five steps, repeated until one full scan finds nothing:

1. **Scan** the whole specification for ambiguity: undefined or overloaded terms; a behaviour that
   promises "the right thing" without saying what right means; a boundary (empty, one, many, unknown
   id, a wrong type) that is not named; an error that has no code; an order that is not stated; a
   user-visible string whose content is left open; two criteria that could be read differently. The
   eight ambiguity classes are:
   1. an undefined term;
   2. an overloaded term;
   3. a behaviour that promises "the right thing" without saying what right means;
   4. an unnamed boundary: empty, one, many, unknown id, a wrong type;
   5. an error with no code;
   6. an order that is not stated;
   7. a user-visible string whose content is left open;
   8. two criteria that could be read differently.
2. **Ask** at most four questions per round, each with a `**Recommended.**` answer and the reason it
   is recommended. A round is one `speclevel add <spec> question` per question, so a second round is
   simply more questions.
3. **Answer**: the answer is the human's; in an autonomous run the recommended answer stands and is
   marked as such (`Answer (recommended).`), never passed off as the owner's word, and the existing
   `GRILL_ANSWER_IS_RECOMMENDATION` finding stays as a guard against a copy-pasted recommendation
   pretending to be an answer.
4. **Apply**: every answer that moves a requirement, a criterion, a contract or a task edits the text
   in the same round; `**Change.**` names the line it moved. An answer that changes behaviour is
   copied into the contract's error table or the criterion as well: `grill.md` records it and is
   never its only carrier.
5. **Repeat**: scan again. The loop ends when one full scan finds nothing.

Why the loop repeats: ambiguity found before the task plan costs a question; the same word found during implementation costs a round and a wrong test.

The mechanical rule: a question whose answer is empty, still carries a template placeholder, or
still holds the clarification marker is `CLARIFY_OPEN`, a critical finding at its line; the same
marker anywhere in the four specification artifacts is the same finding at its line. On the heavy
lane the `clarify` stage cannot be recorded as `agent` while a `CLARIFY_OPEN` remains, and the
refusal prints the next command, `speclevel add <spec> question`, or the line with the marker.

## The loop, as commands

The grill is the loop's first step, and the loop it feeds is short. The heavy lane, in order:

```text
speclevel new <slug>
speclevel spec <slug>                        # this round, then the author writes every block
speclevel check specs/<slug> --all           # one whole-specification check
speclevel review <slug>                      # the reviewing agent writes the round
speclevel start <slug> --branch <branch>
speclevel claim <slug> --next --owner <id>   # per task: claim, work, done
speclevel done <slug> <task>
speclevel review <slug> --close --owner <name>  # optional closing round, once every task is done
speclevel close <slug>                       # the last step, which writes the closing round if absent
```

The light lane runs the same loop at its own weight: one brief, one plan, one review round, and
`close` as the last step there too. `close` runs the check itself, so no trailing `check` follows it.
`close` writes the closing round itself from the last APPROVED text round; an explicit closing round
is optional. When no second reviewer exists, `close <slug> --self-review --reason "<why>"` closes the
specification in one call and records the reason.

Four verbs stand outside the loop. `plan` is asked once at the start for the wave picture. `status`
moves only a state the loop does not move on its own. `check` runs only as `check --all`, never per
block and never as a substitute for reading a finding. `record` is for a round written by hand. A
second `check` is a defect of the run, not a step.

## Read before the first question

The skill reads the specification's own answers and its brief before it asks its first question, so a
question the files already answer is never asked. Read once, and hold the line that answers:

- the heavy lane: `intent.md`, `architecture.md`, every file under `contracts/`, `tasks.md` and an
  earlier `grill.md` - an answer recorded there is a decision already taken, and a later round asks
  only what that round left open;
- the light lane: `brief.md` and `tasks.md` - the behaviour, the acceptance items, the boundaries and
  the verification commands are the answers the brief already gives.

A fact that stands in those files is never asked. Ask only where the files leave two defensible
choices and the wrong one would change the work: a scope boundary, an interface, a data shape, a
non-goal. A question whose answer is recoverable by reading one more line is a reading defect, not a
question.

Code facts are looked up before they are asked: use a codebase indexing tool when such a tool or index
is available, and when no index or tool is present use the fallback of direct file:line reads, tests
or CLI help, citing the source. Every claim is a checked fact with a citation and nothing is
invented; a fact that cannot be verified is asked of the owner or marked unknown with a reason, never
guessed. When the source leaves an input resolution rule or an exact JSON key set open, the grill
asks it and records it as a decision before the text is written, and the answer is copied into the
criterion or contract it changes; no rule is invented by the author. A new-behaviour answer is
copied into the criterion or contract it changes as well as into the log: the decision lives in the
normative artifact and never only in `grill.md`.

## The bound

A round asks at most four questions, and every question carries a recommended answer.

- The recommended answer comes first, marked `**Recommended.**`, with the one-line reason it is
  proposed; the owner accepts it or names another, and the recommended answer is never recorded as
  his. In an autonomous run the recommendation stands and is recorded with the
  `**Answer (recommended).**` marker.
- A recommended answer introduces no user-visible string, error code, number or threshold the request
  does not contain. When the request fixes a property, the question is not asked and the property is
  restated as it stands; copy the request does not fix is a question for the owner, never a
  recommendation. An unmarked answer that repeats the recommendation, word for word or in its
  opening words, decided nothing, and `check` reports it as `GRILL_ANSWER_IS_RECOMMENDATION`. An
  answer explicitly marked `**Answer (recommended).**` is the recommendation standing as the
  autonomous decision, not a copy pretending to be the owner's.
- The heavy lane asks at least three questions in its first round, because the log's own check needs
  three answered questions in the file, and no round asks a fifth.
- The light lane asks only what the change leaves open, and a round of none is legal: the brief's
  no-questions line is that outcome, written below.
- A round is bounded; a later round is asked only when a fresh scan still finds ambiguity, and an
  answer already recorded is never asked again. A later round carries new questions only.

A round that exceeds four questions stops and reports `G_UNBOUNDED_ROUND`, naming the question that
exceeded the bound. Split the round, or drop the question it names, and ask again.

When the source names an action a user performs - "lets an existing task's priority be changed", "the
user chooses a view" - the recommended answer is the inclusive one: name the control (element, label,
default, reset) and record it as a criterion. A recommendation must preserve every source clause; an
exclusion quotes the clause it limits. A non-goal may exclude a user-visible control only with a
grill question that quotes the source clause.

## Where the round is written

The round is written where the lane keeps it, and one record per round is written.

**The heavy lane writes `grill.md`.** Each question is one block: the heading `### Q<N>. <text>`, a
`**Recommended.**` paragraph, the owner's `**Answer.**` paragraph (or `**Answer (recommended).**`
for a recommendation standing in an autonomous run) and a `**Change.**` paragraph naming the file and
the line the answer changed. Keep each of the four to one short line: the question, the recommended
answer, the owner's answer, and what moved. Numbering continues from the highest number the file
already holds, and an existing question is never renumbered or rewritten. The answer carries no
placeholder marker: a marker left in an answer is an unanswered question, and the checker reads it
as one.

**The light lane writes changed brief lines.** Each answer edits at least one line of the brief - a
`## Behaviour` or `## Acceptance` line, an `## Out of Scope` boundary, a `## Verification` command -
and the round ends when `speclevel check` reads the brief green. An answer that edits nothing is not
a light-lane answer, and the refusal below is what it reports.

**A light round that asked nothing writes the no-questions line**, on the line after `State:`, in this
exact form, with one space, U+2014 EM DASH and one space, and a full stop at the end:

```markdown
Questions: none — the files settle every boundary and the change is one line.
```

The changed lines and the no-questions line are the two legal outcomes of a light round, and the
skill never writes both: a brief that carries the line and the changed lines for the same round
records two different rounds.

## An answer that changes nothing is not a decision

Every answer must change something. In the light lane an answer that changes no line of the brief
stops the step with `G_ANSWER_NO_EFFECT`, naming the question: an answer that changes nothing is not
a decision, and recording it would carry an assumption into the brief disguised as the owner's word.
Re-ask the question with a concrete proposal, or move the point into `## Out of Scope` with its own
line, and do not record the answer as a change. The heavy lane's `**Change.**` paragraph carries the
same rule, because the log's own check reads a question with no change paragraph.

Both refusals stop the step and name the question, and neither carries an exit code, because the
skill is an agent asset and not a command.

## The rejected register

Every decision the specification has refused is one record under `amendments/rejected/`, and the skill
reads every record of the specification before it asks its first question: a question the register
answers was already answered by a refusal.

When a round ends with a decision that was rejected, the record is written in the register's grammar:
one file holding the heading `# Rejected: <slug>` with the change in one line, the `Requested.` line in
the words that were used, `Refused.` with the ISO date and the author of the refusal, `Reason.` with why
the change was refused, and `Reopen when.` with the condition that would change the answer, where one is
known.

A proposal that repeats a refused change with no new evidence stops the step with
`G_REJECTED_REPROPOSED`, naming the record it repeats. New evidence is the only thing that lifts the
ban, and the new proposal carries it with its own citation.

A phrasing that misroutes is not a record but a mechanical retro finding whose rule id is
`RESOLVE_TO_<VERB>`, the verb upper-cased. The skill never edits the phrase table itself: the table
changes when that proposal is applied.

## What it never does

- It never asks a question the files already answer.
- It never asks more than the round's bound allows.
- It never records an answer the owner did not give, and never records a recommended answer as his.
- It never writes a specification or a brief of its own; the author writes the block from the round.
- It never loads itself: a verb names it, and the author runs it as its first step.

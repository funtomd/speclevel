---
name: speclevel-grill
description: Compact grilling checklist - read the files first, ask at most four questions per round with the recommended answer first, apply every answer to the owning artifact, and keep the rejected register.
invocation: internal
---

# Grill a specification

The grill is the author's first step: before a heavy specification or light brief is written, it asks
the owner only the questions the files cannot answer and records the answers as decisions. It is an
internal reference, reached only through a verb; a person never loads it by name and it never loads
itself. It writes no specification of its own.

## The clarify loop

Repeat until one full scan of the specification finds no ambiguity:

1. **Scan** for ambiguity: undefined or overloaded terms, vague behaviour, unnamed boundaries
   (empty, one, many, unknown id, wrong type), errors without a code, unstated order, open
   user-visible strings, criteria that read two ways.
2. **Ask** at most four questions in a round, each first carrying `**Recommended.**` with a one-line
   reason. A recommendation introduces no user-visible string, code, number or threshold the request
   does not contain; when the request fixes a property, do not ask it — restate it. When the source
   names an action a user performs, the recommended answer is the inclusive one: name the control
   (element, label, default, reset) and record it as a criterion. A recommendation preserves every
   source clause; an exclusion quotes the clause it limits, and a non-goal excludes a user-visible
   control only with a question quoting that clause.
3. **Answer**: the answer is the human's. In an autonomous run the recommendation stands, marked
   `**Answer (recommended).**`, never passed off as the owner's or repeated unmarked
   (`GRILL_ANSWER_IS_RECOMMENDATION`).
4. **Apply**: every answer moves a requirement, criterion, contract or task in the same round. An
   answer that changes nothing is not a decision (`G_ANSWER_NO_EFFECT`): re-ask concretely or move
   the point to `## Out of Scope`.
5. **Repeat** only when a fresh scan still finds ambiguity. The heavy lane asks at least three
   answered questions in its first round; a light round may ask none. A round past four questions
   stops with `G_UNBOUNDED_ROUND`, naming the question that exceeded the bound.

## Read before the first question

Read the specification's own files once before asking: heavy reads `intent.md`, `architecture.md`,
every file under `contracts/`, `tasks.md` and an earlier `grill.md`; light reads `brief.md` and
`tasks.md`. A fact that stands in those files is never asked; a question whose answer is recoverable
by reading one more line is a reading defect.

Code facts are looked up before they are asked: a codebase indexing tool when one is available,
otherwise direct `file:line` reads, tests or CLI help, citing the source. Every claim is a checked
fact with a citation, and nothing is invented — ask of the owner or mark it unknown with a reason,
never guess. When an input resolution rule or an exact JSON key set is open, the grill asks it and
records it as a decision before the text is written, and the answer is copied into the criterion or
contract it changes; no rule is invented by the author. A new-behaviour answer is copied into the
criterion or contract it changes as well as into the log: the decision lives in the normative
artifact and never only in `grill.md`.

## Where the round is written

**Heavy lane: `grill.md`.** One block per question: `### Q<N>. <text>`, `**Recommended.**`, the
owner's `**Answer.**` (or `**Answer (recommended).**`) and `**Change.**` naming the requirement,
criterion or contract line it changed (`GRILL_CHANGE_UNLINKED` otherwise). Numbering continues from
the highest existing question; old questions are never rewritten.

**Light lane: changed brief lines.** Each answer edits at least one line of the brief (behaviour,
acceptance, boundary or verification). A round that asked nothing writes the exact no-questions line
on the line after `State:`:

```markdown
Questions: none — the files settle every boundary and the change is one line.
```

The changed lines and that line are the two legal outcomes; never write both.

## The rejected register

Read every record under `amendments/rejected/` before the first question. When a round ends with a
decision that was rejected, write one record: heading `# Rejected: <slug>`, the change in one line,
and the fields `Requested.`, `Refused.` (ISO date and author), `Reason.` and `Reopen when.`. A
proposal repeating a refused change with no new evidence stops the step with
`G_REJECTED_REPROPOSED`, naming the record; only new evidence lifts the ban. A misrouted phrasing is
a mechanical retro finding `RESOLVE_TO_<VERB>`; the skill never edits the phrase table itself.

## After the round

Both lanes close the same way: after the last task, optional
`review <slug> --close --owner <name>` comes before `close <slug>`, which writes the closing round
itself from the last APPROVED text round.

## What it never does

- Never asks a question the files already answer or asks past the round's bound.
- Never records a recommended answer as the owner's own.
- Never writes a specification or brief of its own; the author writes the block from the round.
- Never loads itself: a verb names it.

# Idea: task lanes and the command surface (English edition)

This is the second wish for speclevel, after the first specification (`specs/speclevel-mvp/`) laid the
frame. The Russian edition is [`idea-task-lanes.ru.md`](idea-task-lanes.ru.md); both describe the same
wish, and [`../specs/task-lanes/`](../specs/task-lanes/) is the specification written from it.

## What it asks for

The library must serve different kinds of work, not only large specifications. A small Jira-sized fix
or a bug does not deserve a full triad with contracts, but it must not lose its acceptance either.
And a person must always know exactly what they are invoking, whatever other skills live in their
project.

## Decisions that shaped it

1. **Two lanes, not three.** The heavyweight lane keeps intent, architecture, contracts and tasks. The
   lightweight lane is a single `brief.md`. A bug is a lightweight task with its own gate.
2. **The lane is chosen by a rule the tool applies**, from facts: a contract, money, authentication, a
   migration, a deletion, or more than five touched files means heavyweight. Escalating upward is
   always allowed; going downward requires changing the facts.
3. **The lightweight task lives at `specs/<slug>/brief.md`** — same tree, same checker, same
   lifecycle, same plan; only the required files and checks differ by kind.
4. **The lightweight review is one pass** over the brief and the diff, ending in `APPROVED` or
   `CHANGES REQUESTED`.
5. **Retro is an artifact.** After a wave it proposes; a mechanical finding becomes a checker rule, a
   judgement finding becomes a reviewer standard. Proposals only.
6. **One command surface.** `speclevel <verb> <argument>` is the only entry for a human and an agent
   alike: `new`, `spec`, `task`, `fix`, `check`, `review`, `plan`, `next`, `go`, `status`, `ship`,
   `archive`, `retro`, `baseline`, `raise`, `amend apply`. A bare call prints usage and state and
   never routes; an unknown verb exits 2. Free text reaches the same verbs through a closed, tested
   mapping table, and a resolved command is printed before it acts.
7. **Per-task `blockedBy` and the frontier.** Work is offered only when its blockers are closed, not
   by wave as a whole.
8. **`## Seams` in the heavyweight lane.** Each seam names what it catches and what it misses; tests
   are not written on an unconfirmed seam.
9. **Briefs carry no file paths.** Behaviour, acceptance, out of scope; paths live in the evidence.
10. **A rejected-changes register.** Every refused amendment or deviation lands in
    `amendments/rejected/` with the reason, and the grill and review read it before proposing again.

## What it deliberately leaves out

- Fetching work from an issue tracker: the tracker integration belongs to the user's own tooling.
- A third lane for bugs: a bug is a lightweight task with a different gate, not another shape.
- Guessing the verb: ambiguity is one question, never a silent choice.

## What it borrows, and what it refuses

Borrowed from a studied skill system: the frontier-only dispatch, seams as a specification section,
briefs without paths, a register of refusals, and a diagnostic gate that requires a failing command
before a bug is investigated. Refused: persisting decisions only in a transcript, a review without a
verdict, commits without worktree isolation, and a tool that stops at the artifact and never
dispatches.

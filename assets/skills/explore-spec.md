---
name: explore-spec
description: Weigh the options of a wish before a specification exists - read the repository read-only, name each option with its cost and its risk, recommend one on a fact, and write the one file under `.speclevel/explore/`.
invocation: internal
---

# Explore a wish before it becomes a specification

The step between a wish and a specification. It takes two arguments, the wish and the slug. It is
reached from the authoring skill before the first round of questions, and it is never an entry: a
person does not load it by name, and it produces no specification artifact.

## The algorithm

1. Take the wish and the slug; refuse when either is absent, and write nothing.
2. Read the repository read-only: the tree, the manifests, the existing specifications under `specs/`
   and the files the wish names. Print one line per read that takes more than a second, with its
   start time, and its outcome with the elapsed time when it returns.
3. Write the candidate options into a table: each option names what would be built, what it costs
   (work, artifacts, risk) and which facts support it.
4. Recommend exactly one option and say which fact decided it. A recommendation without a fact is not
   a recommendation.
5. Write `.speclevel/explore/<slug>.md` and nothing else. A request to write anywhere under `specs/`
   is refused, and the refusal names the path.
6. Return exactly one line and nothing else:
   `EXPLORED · <n> options · .speclevel/explore/<slug>.md`.

## The file

The slug matches `^[a-z][a-z0-9-]{0,63}$`, and the project root is the base of the path, so the
file sits beside `.speclevel/config.json` and never inside a specification.

````markdown
# Exploration: the slug

## Question

What is actually being decided, in one paragraph.

## Options

| Option | Cost | Risk |
| --- | --- | --- |
| What would be built | Work, artifacts, time | What breaks if it is wrong |

## Recommendation

One option, named exactly as the table names it, and the fact that decided it.

## Read

- `path/to/file` — why it was read
````

The four level-two headings are the grammar, in this order. `## Options` holds one table with the
three column titles `Option`, `Cost` and `Risk`; `## Recommendation` names one row of that table.

## What it never does

- It never writes under `specs/`. A file carrying all four headings inside the specification tree
  would be an exploration artifact in the wrong place, and the refusal names the path.
- It writes no second file, edits no source file and produces no specification artifact: no
  `intent.md`, no `architecture.md`, no `tasks.md`, no `grill.md`, no contract, no `review.md`.
- It never substitutes for the round of questions and never for the specification; a specification
  without an exploration file is valid.
- It names no external toolkit: everything it needs is in the repository it read.

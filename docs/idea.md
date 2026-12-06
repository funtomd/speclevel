# Idea: speclevel (English summary)

The original wish for this product was written in Russian, as the owner dictated it. A Russian
edition of this
file is kept at [`idea.ru.md`](idea.ru.md); both describe the same wish, and the specification was
written from it. This file exists so the repository stays readable in English.

## What it asks for

A public tool for people who build software with AI coding agents. It turns a wish into a
specification, checks that specification deterministically and for free before any code exists, and
hands it to workers together with the contracts and the checks they must run.

Three things were meant to make it measurably different from the tools that came before:

1. the structural check is a local script, not a model pass — no cost, milliseconds, the same answer
   for the same file;
2. per-domain contracts — endpoint, request, response, error-code table — are a mandatory artifact;
3. a "verification before handover" section states the exact commands a worker must run and the
   result it must see.

## What the MVP covers

- A CLI `speclevel` on npm, Node >= 20, zero dependencies: `init` lays out the templates and the
  agent integration, `new <name>` creates a specification, `check` validates one or all of them and
  returns a documented exit code.
- A specification format in which every artifact answers one question: `intent.md` what and why,
  `architecture.md` how, `contracts/` which exact interface, `tasks.md` which work, `grill.md` which
  decisions were taken, `review.md` what the review found.
- A validator for task numbering, two-way coverage, the wave graph with `after` edges, references to
  requirements that do not exist, the verification section and the contract sections.
- Agent skills for opencode, Claude Code and Codex: `init` detects the agent and installs the right
  convention.
- One worked example — a full specification in Russian, the code generated from it, and its
  `DEVIATIONS.md`.
- CI that runs the check on the example and on the repository itself.

## What it deliberately leaves out

- Code generation and worker orchestration: the core defines a harness-neutral delegation interface
  and ships no binding, so it never runs a worker itself. No queues and no gate server.
- Grilling as a quality gate: the tool enforces that a decision log exists and answers at least three
  questions; whether the questions were the right ones is the review's judgement, not a check.
- Foreign specification formats and adapters for them.
- A web interface.

## Acceptance the owner named

`npx speclevel check` passes on the example and fails with a line address on a deliberately broken
copy; the validator is covered by fixtures; `init` works for three agents on a clean directory; and
the README answers "why not the others" with numbers from a reproducible comparison.

The specification that answers this wish lives in
[`../specs/speclevel-mvp/`](../specs/speclevel-mvp/). The decisions taken while turning the wish into
that specification are recorded in its `grill.md`.

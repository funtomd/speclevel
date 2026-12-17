# Idea: speclevel (English edition)

The original wish for this product was written in Russian, as the owner dictated it. The Russian
edition is kept at [`idea.ru.md`](idea.ru.md); both describe the same wish and the specification was
written from it. This file exists so the repository stays readable in English.

> **Status note (2026-12-17).** This is the original wish and stays as written; where it describes
> an earlier plan, the shipped V12 behaviour supersedes it. Execution is no longer limited to a
> harness-neutral interface with no binding: `speclevel run`, `speclevel exec` and `speclevel flow`
> drive workers through configured runner roles (see README and `docs/business/10-orchestration.md`,
> `docs/execution.md`, `docs/business/11-flow.md`). Free text is routed by the agent's general
> decision table with a one-line confirmation, and `speclevel resolve` is the deterministic helper.

## What it asks for

A public tool for people who build software with AI coding agents. It turns a wish into a
specification, checks that specification deterministically and for free before any code exists,
hands each worker the slice it needs together with the contracts and the commands it must run, and
records how the specification changed as the work met reality.

## What makes it different

1. The structural check is a local script, not a model pass: no cost, milliseconds, the same answer
   for the same file.
2. Per-domain contracts — endpoint, request, response, error-code table — are a mandatory artifact.
3. A "verification before handover" section names the exact commands a worker must run and the
   result it must see.
4. A change discovered mid-flight is a first-class delta, not a rewrite: a small amendment with its
   own evidence and its own review scope, so improving one criterion does not cost a whole new
   specification.

## What the MVP covers

**Authoring.** `new` creates a specification from the templates; every artifact and every block has
a skeleton with placeholder markers, and `add` appends a block at the right place with the number
and the graph updated by the tool, never typed by the author.

**Checking.** `check` validates each file and each block against a declared structure, runs the
mechanical principles, counts derived values instead of trusting typed ones, and proves that no task
consumes something produced in a later wave. `--file` and `--only` validate one artifact in
milliseconds, `--json` emits a schema-checked report, `--gate` fails CI on an unapproved or blocked
specification.

**Execution.** `plan` gives waves, dependencies and the next ready task; `context` assembles the
bundle one task needs; `claim`, `done` and `release` move task markers and record which files the
task touched; `baseline` scaffolds a specification from an existing codebase; the `speclevel-execute`
skill drives the whole round.

**Lifecycle.** Each specification carries its status, its branch and its release commit in the
frontmatter, and source code points at it by a stable id, so a reference survives the archive.

**Change.** Three change routes chosen by what changed: a deviation (implementation choice, no behaviour
change), an amendment (behaviour, contract or boundary change, reviewed as a delta and applied with
the affected tasks reopened), or a scope change (a new specification, the old one superseded).

**Principles.** A project-wide file of numbered rules, each carrying the check that enforces it.

**Review.** A read-only agent skill that judges the specification or a delta, writes its verdict to
`review.md` and returns one line to whoever asked.

**Observability.** No long operation runs silently: every stage announces itself before it blocks.

Plus agent skills for opencode, Claude Code and Codex, one worked example, and CI that runs the
check on the example and on the repository itself.

## What it deliberately leaves out

- Code generation and worker orchestration: the core defines a harness-neutral delegation interface
  and ships no binding, so it never runs a worker itself. No queues and no gate server.
- Grilling as a quality gate: the tool enforces that a decision log exists and answers at least three
  questions; whether the questions were the right ones is the review's judgement, not a check.
- Foreign specification formats and adapters for them.
- A web interface.

## Acceptance the owner named

`npx speclevel check` passes on the example and fails with a line address on a deliberately broken
copy; the validator is covered by fixtures for every finding and every block kind; `init` works for
three agents on a clean directory; and the README answers "why not the others" with numbers from a
reproducible comparison.

The specification that answers this wish is a planning artefact kept outside the repository. The
decisions taken while turning the wish into that specification are recorded in its `grill.md`.

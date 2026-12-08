# Principles

Nine rules this repository is judged against. Every rule carries a `Check:` line, because a rule
without a check is advice an agent may ignore. `speclevel check` runs the mechanical ones; the review
answers the others and cites the number. Six are mechanical and three are review.

1. **Zero runtime dependencies** — the package declares none and installs nothing.
   Check: mechanical no-dependencies

2. **No external harness or toolkit is named** — behaviour is described, never the tool it came from.
   Check: mechanical no-provenance

3. **Every specification carries a grilled decision log** — questions, answers and what each answer
   changed, written before the spec.
   Check: mechanical grilled-log

4. **Requirements describe observable behaviour** — a criterion states what a user or a caller can
   observe, never a function, a module or a data structure.
   Check: review Does any acceptance criterion name an implementation detail instead of an observable effect?

5. **No silent long operation** — every step that can block prints a line with its start time before
   it blocks, and its outcome with the elapsed time when it returns.
   Check: review Does every step that can take more than a second announce itself before it blocks?

6. **Every error code has a stated condition** — a code without the condition that produces it is a
   wish with a number.
   Check: mechanical error-conditions

7. **Specifications live in `specs/` and nowhere else** — an agent directory holds configuration,
   never a specification; the exceptions are the worked example under `examples/` and the bundled
   template set under `assets/templates/`, which is what the package scaffolds from. A project's own
   copy under `specs/_template/` is written only by the explicit opt-in of `speclevel init --templates`
   and is skipped by discovery, never a second home for a specification.
   Check: mechanical spec-root

8. **The grilled log covers the decisions that shaped the scope and the contracts** — a log that
   lists only trivia does not count; every decision that fixed a boundary, an interface, a data shape
   or a non-goal must be in it, with the answer that produced it.
   Check: review Does the grilled log record every decision that fixed a scope boundary, an interface, a data shape or a non-goal - or does it only list questions that changed nothing?

9. **The repository is written in English** — code, CLI messages, specifications, contracts,
   templates and skills are English; only `README.ru.md` beside the English `README.md`, the Russian
   originals of the wishes beside their English versions in `docs/` (`docs/*.ru.md`), and the worked
   example are localised.
   Check: mechanical language-boundaries

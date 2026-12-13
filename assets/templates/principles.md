# Principles

Nine rules: one for each slot of the specification contract. A rule is one numbered line and exactly
one `Check:` line — `mechanical <id>` names a validator check, `review <question>` is asked of the
reviewer. Replace a slot's statement with this project's own and keep its check, or point the check
at another id; the checker reports a rule with no check, a rule whose statement is still an unfilled
slot, and a file with fewer than five or more than nine rules.

1. **Dependencies** — a dependency is a promise this project keeps maintaining, so it carries only the ones it will.
   Check: review Does the change add a dependency this project has not agreed to keep?

2. **Permissions and roles** — every action names who may take it, and the check asks the role rather than the caller.
   Check: review Does the change let a caller do what its role does not allow?

3. **Error conditions** — every code states the condition that raises it, so a caller tells a refusal from a fault.
   Check: review Does every error state the condition that raises it, and its exit?

4. **State transitions** — a state moves forward on a named event and never by hand.
   Check: review Does the change reach a state without naming the event that moves it there?

5. **Budgets** — performance, accessibility and translation are numbers this project measured, not hopes.
   Check: review Does the change stay inside the project's measured performance, contrast and translation budgets?

6. **Observability** — every step that can block announces its start and its outcome, so a failure is seen rather than guessed.
   Check: review Can a failure in this change be seen in the run's own output?

7. **Data and migrations** — stored data changes forward only, through a migration that runs on the largest existing set.
   Check: review Does the change rewrite or delete stored data without a forward migration?

8. **Rollout and rollback** — a change ships behind a switch it can be turned off with, and the rollback is written before the ship.
   Check: review Can this change be rolled back without losing data or time?

9. **Language** — the repository is written in one language, with a named exception for each localised file.
   Check: review Is the artifact in the project's language, or a file the language rule names?

# Principles

<!-- Register version: 1 -->

Six rules: one for each slot of the specification contract. A rule is one numbered line and exactly
one `Check:` line — `mechanical <id>` names a validator check, `review <question>` is asked of the
reviewer. A rule may also carry an optional `Scope: <glob>[, <glob>...]` line naming the paths it
applies to, so an agent reads only the rules its own files touch; a rule without one is project-wide.
Replace a slot's statement with this project's own and keep its check, or point the check
at another id; the checker reports a rule with no check, a rule whose statement is still an unfilled
slot, and a file with fewer than five or more than nine rules. The grammar accepts five to nine
rules, so a project that needs a rule this register leaves out — observability, data and migrations,
and language are the three we left out — adds it as a further line, numbered six or seven, with its
own question.

A rule marked `(light)` after its title is part of the light lane's floor: a light specification
answers every marked rule, and a heavy one answers all of them. The marker is optional — a rule
without it is heavy-only — and a project may move it to the rules its own light work must answer.

1. **Dependencies** (light) — <state this project's dependency rule>
   Check: review Does the change add a dependency this project has not agreed to keep?

2. **Permissions and roles** — <state who may act, and in which role>
   Check: review Does the change let a caller do what its role does not allow?

3. **Error conditions** (light) — <state the error rule this project keeps>
   Check: review Does every error state the condition that raises it, and its exit?

4. **State transitions** (light) — <state the states and the events that move them>
   Check: review Does the change reach a state without naming the event that moves it there?

5. **Budgets** — <state this project's performance, contrast and translation budgets>
   Check: review Does the change stay inside the project's measured performance, contrast and translation budgets?
   <!-- Scope: app/src/app/** -->

6. **Rollout and rollback** — <state how a change is rolled out and rolled back>
   Check: review Can this change be rolled back without losing data or time?

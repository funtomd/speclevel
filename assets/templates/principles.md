# Principles

Nine rules: one for each slot of the specification contract. A rule is one numbered line and exactly
one `Check:` line — `mechanical <id>` names a validator check, `review <question>` is asked of the
reviewer. Replace a slot's statement with this project's own and keep its check, or point the check
at another id; the checker reports a rule with no check, a rule whose statement is still an unfilled
slot, and a file with fewer than five or more than nine rules.

1. **Dependencies** — <state this project's dependency rule>
   Check: review Does the change add a dependency this project has not agreed to keep?

2. **Permissions and roles** — <state who may act, and in which role>
   Check: review Does the change let a caller do what its role does not allow?

3. **Error conditions** — <state the error rule this project keeps>
   Check: review Does every error state the condition that raises it, and its exit?

4. **State transitions** — <state the states and the events that move them>
   Check: review Does the change reach a state without naming the event that moves it there?

5. **Budgets** — <state this project's performance, contrast and translation budgets>
   Check: review Does the change stay inside the project's measured performance, contrast and translation budgets?

6. **Observability** — <state what the run announces and records>
   Check: review Can a failure in this change be seen in the run's own output?

7. **Data and migrations** — <state this project's data and migration rule>
   Check: review Does the change rewrite or delete stored data without a forward migration?

8. **Rollout and rollback** — <state how a change is rolled out and rolled back>
   Check: review Can this change be rolled back without losing data or time?

9. **Language** — <state the project's language rule>
   Check: review Is the artifact in the project's language, or a file the language rule names?

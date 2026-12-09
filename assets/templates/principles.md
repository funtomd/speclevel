# Principles

Seven rules: six slots, one for each principle of the specification contract, and one worked
example. A rule is one numbered line and exactly one `Check:` line — `mechanical <id>` names a
validator check, `review <question>` is asked of the reviewer. Replace a slot's statement with this
project's own and keep its check, or point the check at another id; the checker reports a rule with
no check, and a file with fewer than five or more than nine rules.

1. **Dependencies** — NEEDS CLARIFICATION: what this project may install, and what it never will.
   Check: review Does the change add a dependency this project has not agreed to?

2. **Provenance** — NEEDS CLARIFICATION: the outside tools this project refuses to name in its own files.
   Check: review Does the change name a tool this project does not use?

3. **The grilled log** — NEEDS CLARIFICATION: what a specification records before it is approved.
   Check: review Does the specification carry its question round before it is approved?

4. **Error conditions** — NEEDS CLARIFICATION: how a contract states the case that raises a code.
   Check: review Does every error row state the condition that raises it?

5. **The specification root** — NEEDS CLARIFICATION: where a specification lives, and where it may not.
   Check: review Does an artifact live outside the specification root?

6. **One language** — NEEDS CLARIFICATION: the language this repository is written in.
   Check: review Is the artifact written in the project's language?

7. **Visible behaviour** — a criterion states what a caller observes, so a green check means the
   behaviour exists rather than that a file does.
   Check: review Does the criterion name an observable effect?

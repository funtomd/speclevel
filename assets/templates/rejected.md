<!-- One record of the rejected register, `amendments/rejected/<slug>.md`. The heading names the change
that was refused, `Requested` states it, `Refused` carries the date and the author of the refusal,
`Reason` says why, and `Reopen when` names the condition that would reopen it. A record with no reason,
no date or no author is critical; a record with no reopen line is a warning, so write `never` when
nothing would reopen it. -->

# Rejected: retro-applies-itself

- **Requested.** `retro apply` should also write the checker rule and the fixture its mechanical finding proposes.
- **Refused.** 2026-12-11 by the architect of the retro-register unit
- **Reason.** A catalogue row and its fixture are code, and a command that writes them makes the tool a code generator, which the base format excludes.
- **Reopen when.** The format admits generated checker rules, or a rule id can be declared without code.

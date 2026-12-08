---
description: Run one speclevel verb from a Claude Code command - typed or in free text - and let the entry skill resolve it, print the line and dispatch it.
argument-hint: <verb> [argument]
---

# /speclevel

`$ARGUMENTS` is the verb and its argument, exactly as the person typed them.

1. Read the first word of `$ARGUMENTS`. If the `speclevel` table carries it as a verb, run
   `speclevel <verb>` with the rest of the argument, print the line the command printed, and ask
   nothing: the person already chose the verb.
2. Otherwise hand the whole of `$ARGUMENTS` to `speclevel resolve` and follow the entry skill with
   its answer: print the resolved line, ask its one question, and create nothing until that answer.
3. Load the skill the verb's row names and no other; the internal skills are reached only through a
   verb.

This command carries no verb list of its own: the table is the only list, and a word it does not
carry is answered by the table's own list, exactly as the command line answers it.

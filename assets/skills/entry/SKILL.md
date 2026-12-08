---
name: speclevel
description: The entry to speclevel specification work - resolve a request or a typed command to one verb, print the line the resolution printed, ask at most one question before anything is created, and load the internal skill the verb names.
invocation: user
---

# speclevel

The entry to specification work. One request comes in, one verb or one question comes out, and the
verb's own skill does the work. This skill writes no specification file itself: the line is printed
before the file exists, which is what makes the route auditable.

## The request

Read the request as it was given. Do not improve the wording and do not split it. There are two
shapes, and they take two different routes.

### A typed command

If the person typed `speclevel <verb> <argument>`, run that command and print the line it printed.
Ask nothing: he already chose the verb, and a question here is an argument about his own words. A
missing or wrong argument is the command's usage error, not a question.

### Free text

Otherwise call `speclevel resolve` with the text and the slug the dialogue implies. The resolution is
the only mapping of a sentence to a verb: classify nothing yourself, and do not pick a verb from the
wording.

```bash
speclevel resolve "write a spec for billing"
```

One row matches: the command prints one resolved line, and because the verb and the slug were
inferred you print that line and then ask exactly one question that carries both:

```text
spec billing - ok? (or name another verb)
```

Wait for the answer before you act. The answer is `ok`, a corrected slug, or another verb, and only
then does the verb run. The entry creates nothing until the question is answered, because a created
file is a decision and the decision is the person's.

When no row matches, or two rows match with phrases of equal length, the resolution returns no verb.
Then print the verb list the command returned with its one question and stop. Never pick a verb of
your own.

## Dispatch, and the batch

A resolved line names a verb, and the row of the verb names the skill that answers it. Load the
skill the verb's row names and no other: the internal skills are reached only through a verb, and
loading two of them is two rules where the surface has one. A person who asks about state is answered
by the verb, not by a reading of the files.

When the verb is `start`, the command prints its transition and then the work batch: one header, one
row per ready task with its files, its bundle and the line that claims it. Print that output exactly
as the command printed it: do not summarise it, rewrap it, indent it or drop the bundle.

When the person then asks for work, run the claim line of the first row and read the bundle that line
carries. Never choose a task of your own, never reorder the rows and never re-derive the wave: the
command already decided which tasks are open, and a second decision in the skill is a second rule.

## Reading is not moving

`list`, `show` and `status <slug>` with no state are how you tell a person where the work stands.
They read the tree and write nothing. `start`, `claim`, `done`, `release` and `close` are how the
work moves, and each of them runs only when the person asked for that move. The two sets are never
interchanged: a question about state is answered with a read-only verb, and a verb that writes waits
for the request to move.

## The two sentences

The human never runs a lifecycle command, and the entry never invents his decision. Two sentences are
recorded, and nothing stands in for either one:

1. "I agree with the specification" - only after this sentence does the entry run the status command
   that approves, passing his own words in the attestation. Without it the entry does not approve,
   whatever the review verdict says.
2. "begin" - only after this sentence does the entry run `start`. Without it the entry does not
   start, whatever the specification's status says.

## What it never does

- It never classifies the text itself; the resolution is the only mapping.
- It never creates a file, a branch or a directory on a guess.
- It never loads an internal skill without a verb naming it.
- It never approves or starts on its own judgement.

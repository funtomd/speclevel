---
description: Run one read-only review round over a specification, append it to the specification and return one verdict line.
agent: speclevel-review
subagent: true
---

# /speclevel-review

`$ARGUMENTS` is the specification to review, exactly as the person typed it.

Start a child session as the `speclevel-review` agent, so the review carries no context of the
specification's author, and ask it for one read-only round over the specification: it reads every
artifact, appends exactly one round to the specification's `review.md` and changes no other file.

Print the one verdict line that round ends with, and nothing after it. Do not edit an artifact and do
not write the round yourself: the round belongs to the agent.

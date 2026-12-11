# Review: fix-order

The round log of this example. There is one round: the `light` mode exists so a small change gets one
pass and one verdict, and a second round here would mean the pass did not cope.

## Round 1 — 2026-12-11 — speclevel-review

- kind: close
- reviewer: example-reviewer

**Verdict: APPROVED** · mode light · 0 blockers · 1.4 min

One pass read the brief and the plan together, the diff of the fix and the previous rounds (there are
none), and asked the four questions of the mode. The acceptance item names the visible effect and is
checked by the command that fails today, so its check can fail; the behaviour is stated as the effect,
not as the implementation; the verification block runs the same command the item names, not something
beside it; and the fix stays inside the brief's boundary — the read strips the mark, and neither the
task shape nor the write moves.

No blockers: `examples/todo-cli/specs/fix-order/brief.md:62` records the failing command, its exit
code and the message it printed, and `examples/todo-cli/specs/fix-order/brief.md:32` names the same
command as its check.

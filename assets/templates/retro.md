<!-- A retro records the numbered findings a round leaves for the next one. Each finding is a
`## Finding <N>` heading and four bold lines: kind, evidence, proposal and applied. `Kind` is
`mechanical` or `judgement`, and the proposal follows from it: a mechanical finding names a `checker
rule` id (and the fixture that produces it), a judgement finding names a `reviewer standard` question.
`Evidence` is a file:line. The applied line is optional: it appears once a person ships the proposal,
and `retro apply` stamps it. A missing evidence line is advice, a kind outside the pair is not. -->

# Retro: retro-register

## Finding 1

- **Kind.** mechanical
- **Evidence.** `src/checker/index.js:165` maps one artifact to one checker, so a record under the rejected subdirectory would be parsed as an amendment.
- **Proposal.** checker rule `RETRO_ONE_CHECKER`
- **Applied.** 2026-12-11 — commit `3c9f2a1`

## Finding 2

- **Kind.** judgement
- **Evidence.** `assets/skills/internal/speclevel-review/SKILL.md:44` ranks a blocker without reading the register first.
- **Proposal.** reviewer standard "Does the blocker repeat a change the register already refused, and does it bring new evidence?"
- **Applied.** 2026-12-11 — commit `3c9f2a1`

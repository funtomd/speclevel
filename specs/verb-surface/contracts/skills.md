# Contract: the skill set and the namespace

## Interface

A person who works with coding agents has many skills installed, and the model that chooses among them is the
least reliable part of the day. So the library exposes one entry and hides everything else behind the verbs.

| Skill | Name | Invocation | Reached by |
| --- | --- | --- | --- |
| the entry | `speclevel` | `user` | the person, by name, with free text or with a typed command |
| the format reference | `speclevel-format` | `internal` | `spec`, `task`, `fix`, `new` |
| the author | `speclevel-author` | `internal` | `spec`, `task`, `fix` |
| the grill | `speclevel-grill` | `internal` | the author, as its first step |
| the executor | `speclevel-execute` | `internal` | `go` |
| the reviewer | `speclevel-review` | `internal` | `review` |

The axis is the frontmatter field `invocation`, with two values: `user` and `internal`. The entry carries `user`
and is the only skill of the library that does. Every other skill carries `internal` and says in its own text
that it is reached only through a verb. A test walks the installed skills and fails when a second skill claims
`user`, when an internal skill carries the entry's name, or when a verb names a skill that does not exist.

The names are namespaced with the product name so that a skill of another library cannot collide with one of
ours, and so that a model reading a list of a hundred skills has one candidate and not six. The base format
shipped the format text as a user-facing skill named after the product; here that text becomes
`speclevel-format`, internal like the rest, because the verb is the door and a second user-facing skill would be
a second door.

### The entry

1. **Read the request** as it was given. Do not improve the wording and do not split it.
2. **Typed command.** If the person typed `speclevel <verb> <argument>`, run it, print the line the verb
   printed, and ask nothing.
3. **Free text.** Otherwise call `speclevel resolve` with the text and the slug the dialogue implies. One row
   matches: print the resolved line and, because the verb and the slug were inferred, ask exactly one question
   that carries both. The answer may be `ok`, a corrected slug, or another verb.
4. **No row.** Print the verb list with the one question and stop. The entry never picks a verb.
5. **Dispatch.** When the verb names a skill, load that skill and no other.

The entry writes no specification file itself. The verb's dispatch and the internal skill do the work, which is
what makes the route auditable: the line was printed before the file existed.

### The namespace block

`init` writes one managed block into **both** instruction files of every project — `AGENTS.md` and
`CLAUDE.md` — and creates a file that does not exist yet, whatever convention it installed. The block is
delimited by its own markers so that a change of convention never loses it, and the convention decides only
where the skills are installed, never which instruction file can hold the rule: a project that carries one of
the two files today ends `init` with both, because an agent may be any of the three and a rule that depends on
a detected directory is a rule that deleting a directory can lose.

```markdown
<!-- speclevel:entry:start -->
## Specifications

Specification work goes through the verbs of `speclevel`: `spec`, `task`, `fix`, `go`, `review`,
`plan`, `next`, `status`. Run the verb; when it names a skill, load that skill and no other. The
`speclevel-*` skills are internal and are never loaded without a verb naming them. Writing a
specification, a brief or a task plan by hand is not allowed.

<!-- speclevel:entry:end -->
```

A second run replaces only the text between the markers. A file without them receives the block after its last
line. The block is identical in both files, because the agent may be any of the three.

### Collisions

A skill name is a shared resource. Before `init` writes a skill it reads the target directory: a directory
called `speclevel` or `speclevel-*` whose `SKILL.md` is not one this tool wrote is a collision, and the command
refuses with `E_SKILL_COLLISION` and exit 1. A `package.json` that already declares a `speclevel` binary
pointing elsewhere is the same refusal. `--force` replaces a colliding skill and names it in the report; it
never replaces a binary entry, because that entry belongs to another package.

### The two skill refusals

A skill is an agent asset, not a command, so a refusal it reports carries no exit code: it stops the step and
names what stopped it. The grill skill introduces two.

| Code | Condition |
| --- | --- |
| `G_UNBOUNDED_ROUND` | A grill round asked more questions than the round's bound allows; the refusal names the question that exceeded it |
| `G_ANSWER_NO_EFFECT` | In the light lane an answer changed no line of the brief; the refusal names the question, because an answer that changes nothing is not a decision |

A third, `G_REJECTED_REPROPOSED`, arrives with the unit that owns the rejected register; it is named here so
that the three refusals of the grill live in one table.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| the request | string | The person's sentence, verbatim, or a typed command |
| the resolution | JSON | The verb, the slug, the lane and the question, from `speclevel resolve` |
| the convention | row | The skills directory, the agents directory and the two instruction files |
| an existing skill directory | tree | Read before a write, for the collision refusal |

## Outputs

The installed layout:

```
<skillsDir>/speclevel/SKILL.md            the entry, invocation: user
<skillsDir>/speclevel-format/SKILL.md     internal
<skillsDir>/speclevel-author/SKILL.md     internal
<skillsDir>/speclevel-grill/SKILL.md      internal
<skillsDir>/speclevel-execute/SKILL.md    internal
<skillsDir>/speclevel-review/SKILL.md     internal
AGENTS.md                                 the managed block, between its markers
CLAUDE.md                                 the same block
```

`init` reports one line per planned and written path with its status, as the base contract defines.

## Errors

| Code | Severity or exit | Condition |
| --- | --- | --- |
| `E_SKILL_COLLISION` | exit 1 | A skill directory or a binary entry of the same name exists and was not written by this tool |
| `E_USAGE` | exit 2 | An unknown `--agent` value, an unknown flag, or an unexpected positional argument |
| `E_CONFIG` | exit 2 | `.speclevel/config.json` does not parse, or sets a non-string `specsDir` |
| `E_IO` | exit 2 | A read or a write failed on a skill file, an instruction file or the skills directory |
| `E_INTERNAL` | exit 2 | An uncaught exception reached the command boundary |
| `G_UNBOUNDED_ROUND` | refusal | A grill round exceeded its question bound; the refusal names the question |
| `G_ANSWER_NO_EFFECT` | refusal | A light-lane answer changed no brief line; the refusal names the question |
| `G_REJECTED_REPROPOSED` | refusal | The grill proposed a change the rejected register already refuses, with no new evidence |

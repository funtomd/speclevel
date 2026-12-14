// The three `start` paths the converge pass found missing from the batch: the same-branch no-op
// that still prints, the foreign branch's base `E_TRANSITION` with no output, and `R_CHECK` when
// the specification's own check reports a critical finding (contracts/cli.md, contracts/lifecycle.md).
// Every refusal is asserted twice: the error it raises and the file it leaves untouched.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run } from '../../src/commands/transition.js';

const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** - a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** - every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** - a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const INTENT_BODY = `# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
`;

const TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1]}]}
\`\`\`
`;

const GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** The command prints one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.
**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.
**Change.** The architecture names the path.
`;

const ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

The answer as one line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

// The review ledger the heavy lane requires from `approved` on: without it a green fixture is no
// longer green, and the only critical a case plants must stay the first one reported.
const REVIEW = `# Review: demo

## Round 1 — 2026-12-06 — spec-review

- agent: spec-review
- model: test
- date: 2026-12-06
- kind: close
- reviewer: spec-review
- verdict: APPROVED

**Verdict: APPROVED** · 0 blockers
`;

function intent(status, overrides = {}) {
  const fields = {
    status,
    branch: '',
    started: '',
    shipped: '',
    archived: '',
    updated: '2026-12-06',
    revision: 1,
    'stage-intent': 'agent',
    'stage-requirements': 'human',
    'stage-clarify': 'agent',
    'stage-design': 'agent',
    'stage-contracts': 'agent',
    'stage-tasks': 'agent',
    ...(status === 'approved' || status === 'in-progress' ? {
      agreed_by: 'test', agreed_at: '2026-12-06',
    } : {}),
    ...overrides,
  };
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(value === '' ? `${key}:` : `${key}: ${value}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${INTENT_BODY}`;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A green heavy specification: every artifact the checkers require is present — the review ledger
// included, because the lane requires it from `approved` on — so the only critical a case can see is
// the one it plants.
function project(status, overrides = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-start-refusals-'));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', intent(status, overrides));
  write(dir, 'specs/demo/tasks.md', TASKS);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/review.md', REVIEW);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

cases("a repeated start on the same branch is a no-op that still prints the batch (+2)", {
  "a repeated start on the same branch is a no-op that still prints the batch": async () => {
  const dir = project('in-progress', { branch: 'feature/store', started: '2026-12-06' });
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    const code = await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out });

    assert.equal(code, 0);
    const stdout = sink.lines.join('');
    assert.match(stdout, /^demo: in-progress -> in-progress$/m);
    assert.match(stdout, /^wave 1 \u00b7 1 open$/m);
    assert.match(stdout, /^  claim: speclevel claim demo 1$/m);
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before,
      'the no-op writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a start on a foreign branch is E_TRANSITION with nothing on stdout and no write": async () => {
  const dir = project('in-progress', { branch: 'feature/store', started: '2026-12-06' });
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/other'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_TRANSITION');
        assert.equal(error.exit, 1);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start refuses with R_CHECK when the check reports a critical finding, and writes nothing": async () => {
  const dir = project('approved');
  // The heavy lane requires architecture.md; its absence is a critical finding.
  rmSync(path.join(dir, 'specs/demo/architecture.md'));
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'R_CHECK');
        assert.equal(error.exit, 1);
        assert.match(error.description, /ARCH_MISSING/);
        assert.match(error.description, /speclevel check specs\/demo/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before,
      'a red specification is not started');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a start on an approved specification whose check is green opens the batch (+2)", {
  "a start on an approved specification whose check is green opens the batch": async () => {
  const dir = project('approved');
  try {
    const sink = capture();
    const code = await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.match(sink.lines.join(''), /^demo: approved -> in-progress$/m);
    assert.match(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'),
      /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a start accepts a specification whose lane falls back to the bundled heavy lane": async () => {
  // No `.speclevel/`: `heavy` is declared only by the bundle, so `start` resolves it as `check` does.
  const dir = project('approved', { workflow: 'heavy' });
  try {
    const sink = capture();
    const code = await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.match(sink.lines.join(''), /^demo: approved -> in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a start accepts a lane selected by the configured default workflow": async () => {
  // No `workflow` and no `.speclevel/schema/`: the config's lane is declared only by the bundle.
  const dir = project('approved');
  try {
    write(dir, '.speclevel/config.json', '{"version":1,"defaultWorkflow":"heavy"}\n');
    const sink = capture();
    assert.equal(await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }), 0);
    assert.match(sink.lines.join(''), /^demo: approved -> in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The frozen claim whose span names a path that exists nowhere and no task outputs: the paragraph
// is bound, so it is not `CLAIM_UNBOUND`, and the binding resolves nowhere, which is the critical
// `BINDING_UNRESOLVED` (contracts/normal-form.md, "Shape 1" and "## Errors").
const UNRESOLVED_CLAIM = 'The set of values is `red`, `green` and `blue` (check: `docs/absent.md`).';
const CLAIMED_INTENT = INTENT_BODY.replace(
  'One visible behaviour behind one command.',
  `One visible behaviour behind one command.\n\n${UNRESOLVED_CLAIM}`,
);

// One plan of the two-plan tree: `demo` consumes `src/shared.js`, which `other` outputs, and
// `other` consumes `src/demo.js`, which `demo` outputs, so one tree holds both ordered pairs and
// a targeted run sees only its own consumer's (contracts/normal-form.md, "Shape 4"). `declared` is
// the sibling slug the plan's Notes name; `null` leaves the plan with no declaration at all.
function planText(name, { inputs, outputs, declared = null }) {
  const notes = declared === null ? '' : `\n## Notes\n\nSpec dependsOn: ${declared}\n`;
  return `# Tasks: ${name}

- [ ] 1. Print the answer
  - Files: \`${outputs}\`
  - Outputs: \`${outputs}\`
  - Inputs: \`${inputs}\`
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1]}]}
\`\`\`
${notes}`;
}

// One green heavy specification under `specs/<name>`, written the way `project()` writes the demo
// one: every artifact the lane requires from `approved` on, so the only critical a case sees is the
// one it plants. `started` decides whether the normal form's cut-off judges the unit.
function greenSpec(dir, name, { started = '2026-12-15', tasks = TASKS, intentBody = INTENT_BODY } = {}) {
  write(dir, `specs/${name}/intent.md`, intent('approved', { started }).replace(INTENT_BODY, intentBody));
  write(dir, `specs/${name}/tasks.md`, tasks);
  write(dir, `specs/${name}/architecture.md`, ARCHITECTURE);
  write(dir, `specs/${name}/contracts/core.md`, CONTRACT);
  write(dir, `specs/${name}/grill.md`, GRILL);
  write(dir, `specs/${name}/review.md`, REVIEW.replace('Review: demo', `Review: ${name}`));
}

function pairProject({ demoDeclared = null, otherDeclared = null, started = '2026-12-15', demoIntent = INTENT_BODY } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-start-refusals-'));
  write(dir, 'principles.md', PRINCIPLES);
  greenSpec(dir, 'demo', {
    started,
    intentBody: demoIntent,
    tasks: planText('demo', { inputs: 'src/shared.js', outputs: 'src/demo.js', declared: demoDeclared }),
  });
  greenSpec(dir, 'other', {
    started,
    tasks: planText('other', { inputs: 'src/demo.js', outputs: 'src/shared.js', declared: otherDeclared }),
  });
  return dir;
}

cases("start refuses with R_CHECK when the plan owes a declaration, and writes nothing (+2)", {
  "start refuses with R_CHECK when the plan owes a declaration, and writes nothing": async () => {
  // `demo` consumes a path `other` outputs and declares no sibling: the pair is the consumer's
  // obligation, so the project-level critical the normal form raises at `specs/demo/tasks.md` is
  // what refuses the start.
  const dir = pairProject();
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'R_CHECK');
        assert.equal(error.exit, 1);
        assert.match(error.description, /OWNERSHIP_UNDECLARED/);
        assert.match(error.description, /speclevel check specs\/demo/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before,
      'a unit that owes a declaration is not started');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a declared unit starts while the sibling that owes the other pair is the one refused": async () => {
  // One tree, two pairs: `demo` declares `other`, so its own pair is silent and it opens; `other`
  // declares nothing, so its own start is the refusal — a targeted run compares the consumer it
  // names and no sibling's pair (contracts/normal-form.md, "Shape 4").
  const dir = pairProject({ demoDeclared: 'other' });
  try {
    const sink = capture();
    assert.equal(await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }), 0);
    assert.match(sink.lines.join(''), /^demo: approved -> in-progress$/m);

    const otherBefore = readFileSync(path.join(dir, 'specs/other/intent.md'), 'utf8');
    const otherSink = capture();
    await assert.rejects(
      run('start', ['other', '--branch', 'feature/store'], { dir, out: otherSink.out }),
      (error) => {
        assert.equal(error.code, 'R_CHECK');
        assert.match(error.description, /OWNERSHIP_UNDECLARED/);
        return true;
      },
    );
    assert.deepEqual(otherSink.lines, []);
    assert.equal(readFileSync(path.join(dir, 'specs/other/intent.md'), 'utf8'), otherBefore);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a unit started before the cut-off starts whatever its text carries": async () => {
  // Both criticals are planted — the unresolved binding and the undeclared pair — and neither is
  // read: a unit started before the constant is not judged (contracts/normal-form.md, "The
  // cut-off").
  const dir = pairProject({ started: '2026-12-01', demoIntent: CLAIMED_INTENT });
  try {
    const sink = capture();
    const code = await run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.match(sink.lines.join(''), /^demo: approved -> in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("start refuses with R_CHECK when a binding resolves nowhere, and writes nothing (+1)", {
  "start refuses with R_CHECK when a binding resolves nowhere, and writes nothing": async () => {
  // The span exists, so the claim is bound; the path it names is absent from the tree and output by
  // no task, which is `BINDING_UNRESOLVED` (contracts/normal-form.md, "## Errors").
  const dir = project('approved', { started: '2026-12-15' });
  write(dir, 'specs/demo/intent.md', intent('approved', { started: '2026-12-15' })
    .replace(INTENT_BODY, CLAIMED_INTENT));
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'R_CHECK');
        assert.equal(error.exit, 1);
        assert.match(error.description, /BINDING_UNRESOLVED/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before,
      'a resolved-nowhere binding is not started');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an archive accepts a specification whose lane falls back to the bundled heavy lane": async () => {
  // The archive runs the same pass as `start`: with no `.speclevel/` the lane resolves from the
  // bundled files, never SCHEMA_UNKNOWN_LANE (contracts/lifecycle.md).
  const dir = project('shipped', {
    workflow: 'heavy',
    branch: 'feature/store',
    shipped: 'abcdef1',
    agreed_by: 'test',
    agreed_at: '2026-12-06',
  });
  write(dir, 'specs/demo/tasks.md', TASKS.replace('- [ ] 1.', '- [x] 1.'));
  try {
    const sink = capture();
    const code = await run('archive', ['demo'], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.match(sink.lines.join(''), /^demo: shipped -> archived$/m);
    assert.match(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'),
      /^status: archived$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

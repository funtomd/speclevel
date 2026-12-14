// `check` scans the root the project configures and no other directory of the tree, so a repository
// that hosts another tool's `.opencode/specs/**` keeps its own `specs/` checkable: `check` exits 0,
// `start` opens and `close` closes. A path pointed at outside that root is reported as
// `SPEC_OUTSIDE_ROOT` — never silently skipped — and a configured `specsDir` is the root `check`,
// `new`, `list`, `claim`, `start` and `close` all read.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as checkRun } from '../../src/commands/check.js';
import { run as closeRun } from '../../src/commands/close.js';
import { run as listRun } from '../../src/commands/list.js';
import { run as newRun } from '../../src/commands/new.js';
import { run as transitionRun } from '../../src/commands/transition.js';

const CLEAN = fileURLToPath(new URL('../fixtures/clean', import.meta.url));
const CONFIG = '{"version":1,"specsDir":"%s","agents":["opencode"]}\n';

// The register a project that opted into the two mechanical rules keeps. A project that runs this
// one has said its own root is the only place a specification lives.
const PRINCIPLES_MECHANICAL = `# Principles

1. **One root** \u2014 a specification lives in the specification root.
   Check: mechanical spec-root

2. **Grilled log** \u2014 every specification answers its questions.
   Check: mechanical grilled-log

3. **Visible behaviour** \u2014 a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

4. **Announced steps** \u2014 a blocking step announces itself.
   Check: review Does the step print its start?

5. **One language** \u2014 the repository is written in English.
   Check: review Is the artifact in English?
`;

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-outside-'));
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(runner, name, dir, argv, json = true) {
  const sink = capture();
  const code = await runner(name, argv, { dir, json, out: sink.out });
  const events = json ? sink.lines.map((line) => JSON.parse(line)) : [];
  return { code, payload: events[events.length - 1], stdout: sink.lines.join('') };
}

// The clean corpus specification is the one that must stay green: copied as `specs/<slug>` beside
// another tool's tree, it reports no finding of its own and no `SPEC_OUTSIDE_ROOT`.
function cleanProject(specsDir = 'specs') {
  const dir = project();
  cpSync(path.join(CLEAN, 'specs', 'demo'), path.join(dir, specsDir, 'demo'), { recursive: true });
  cpSync(path.join(CLEAN, 'principles.md'), path.join(dir, 'principles.md'));
  return dir;
}

// A repository that hosts another tool's specifications: 53 directories of `.opencode/specs/**` is
// the live shape, one is the same shape.
function foreignTree(dir) {
  write(dir, '.opencode/specs/activity-year/tasks.md', '# Tasks: activity-year\n');
  write(dir, '.opencode/specs/activity-year/intent.md', '# Intent: activity-year\n');
  write(dir, '.kiro/specs/other/brief.md', '# Brief: other\n');
}

cases("a bare check of specs/ reports no SPEC_OUTSIDE_ROOT beside another tool's tree (+2)", {
  "a bare check of specs/ reports no SPEC_OUTSIDE_ROOT beside another tool's tree": async () => {
  const dir = cleanProject();
  try {
    foreignTree(dir);

    const { code, payload } = await command(checkRun, 'check', dir, ['specs', '--all']);
    assert.equal(code, 0, JSON.stringify(payload.report?.global));
    assert.deepEqual(payload.report.global.filter((finding) => finding.code === 'SPEC_OUTSIDE_ROOT'), []);
    assert.deepEqual(payload.report.checked.map((entry) => entry.spec), ['specs/demo']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path pointed at outside the root is reported, naming what it holds": async () => {
  const dir = cleanProject();
  try {
    foreignTree(dir);

    const { code, payload } = await command(checkRun, 'check', dir, ['.opencode/specs/activity-year']);
    assert.equal(code, 1);
    assert.deepEqual(
      payload.report.global.map((finding) => [finding.code, finding.file]),
      [
        ['SPEC_OUTSIDE_ROOT', '.opencode/specs/activity-year/intent.md'],
        ['SPEC_OUTSIDE_ROOT', '.opencode/specs/activity-year/tasks.md'],
      ],
    );
    assert.match(payload.report.global[0].message, /lives outside specs\//);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a project that has only specs/ reports exactly what it reported before": async () => {
  const dir = cleanProject();
  try {
    const { code, payload } = await command(checkRun, 'check', dir, ['specs', '--all']);
    assert.equal(code, 0);
    assert.equal(payload.report.global.length, 0, 'no project-level finding at all');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a configured specsDir is the root check, new and list read (+2)", {
  "a configured specsDir is the root check, new and list read": async () => {
  const dir = cleanProject('specs-v2');
  try {
    write(dir, '.speclevel/config.json', CONFIG.replace('%s', 'specs-v2'));
    // A stray `specs/` directory is not the root, so it is neither checked nor listed.
    write(dir, 'specs/legacy/tasks.md', '# Tasks: legacy\n');

    const checked = await command(checkRun, 'check', dir, ['--all']);
    assert.equal(checked.code, 0);
    assert.deepEqual(checked.payload.report.checked.map((entry) => entry.spec), ['specs-v2/demo']);
    assert.deepEqual(checked.payload.report.global.filter((finding) => finding.code === 'SPEC_OUTSIDE_ROOT'), []);

    const created = await command(newRun, 'new', dir, ['extra'], false);
    assert.equal(created.code, 0);
    assert.equal(existsSync(path.join(dir, 'specs-v2', 'extra', 'intent.md')), true);
    assert.equal(existsSync(path.join(dir, 'specs', 'extra', 'intent.md')), false, 'not the stray root');

    const listed = await command(listRun, 'list', dir, []);
    assert.equal(listed.code, 0);
    assert.deepEqual(
      listed.payload.specs.map((row) => row.spec),
      ['specs-v2/demo', 'specs-v2/extra'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the project's own root rule follows the configured root": async () => {
  const dir = cleanProject('specs-v2');
  try {
    write(dir, '.speclevel/config.json', CONFIG.replace('%s', 'specs-v2'));
    write(dir, 'principles.md', PRINCIPLES_MECHANICAL);

    const { code, payload } = await command(checkRun, 'check', dir, ['--all']);
    assert.equal(code, 0);
    assert.deepEqual(payload.report.global.filter((finding) => finding.code === 'PRINCIPLE_VIOLATED'), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start and close succeed in a checkout that hosts another tool's specs": async () => {
  const dir = approvedProject();
  try {
    foreignTree(dir);

    const started = await command(transitionRun, 'start', dir, ['demo', '--branch', 'feature/demo']);
    assert.equal(started.code, 0, started.stdout);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);

    const closed = await command(closeRun, 'close', dir, ['demo']);
    assert.equal(closed.code, 0, closed.stdout);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The live case, reduced: a specification is approved, started and closed while another tool's tree
// sits in the same checkout. Both verbs run the in-process check, so either refusal shows here.
const INTENT = `---
kind: heavy
status: approved
agreed_by: alex
agreed_at: 2026-12-08
branch:
started:
shipped:
archived:
updated: 2026-12-08
revision: 1
verdict: APPROVED
reviewed: 2026-12-08
blockers: 0
stage-intent: agent
stage-requirements: human
stage-clarify: agent
stage-design: agent
stage-contracts: agent
stage-tasks: agent
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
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

## Verification

\`\`\`bash
npm test
\`\`\`
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

One line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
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

const TASKS_DONE = `# Tasks: demo

- [x] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":["1"]}]}
\`\`\`
`;

const REVIEW = `# Review: demo

## Round 2 \u2014 2026-12-09 \u2014 spec-review

- agent: spec-review
- model: test
- date: 2026-12-09
- kind: close
- reviewer: spec-review

- verdict: APPROVED

**Verdict: APPROVED** \u00b7 0 blockers
`;

const EVIDENCE = `${JSON.stringify({
  task: '1',
  owner: 'alex',
  claimedAt: '2026-12-08T10:00:00.000Z',
  claimCommit: 'abcdef1',
  doneAt: '2026-12-08T11:00:00.000Z',
  files: ['src/demo.js', 'specs/demo/tasks.md'],
}, null, 2)}\n`;

function approvedProject() {
  const dir = project();
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/tasks.md', TASKS_DONE);
  write(dir, 'specs/demo/evidence/1.json', EVIDENCE);
  write(dir, 'specs/demo/review.md', REVIEW);
  write(dir, 'principles.md', PRINCIPLES_MECHANICAL);
  return dir;
}

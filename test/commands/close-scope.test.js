// The close scope gate: both `check <spec>` and `close` judge one specification's own critical
// findings (its checked entry plus global findings whose file is the specification directory or
// under it) and ignore unrelated project-level findings (Requirement 3, contracts/closure.md).

import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as closeRun } from '../../src/commands/close.js';
import { run as checkRun } from '../../src/commands/check.js';
import { CliError } from '../../src/exit.js';

const CHECK_SOURCE = fileURLToPath(new URL('../../src/commands/check.js', import.meta.url));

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

const INTENT = `---
kind: heavy
status: in-progress
agreed_by: alex
agreed_at: 2026-12-08
branch: feature/demo
started: 2026-12-08
shipped:
archived:
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: cmd: npm test).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: cmd: npm test).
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

const EVIDENCE = `${JSON.stringify({
  task: '1',
  owner: 'alex',
  claimedAt: '2026-12-08T10:00:00.000Z',
  claimCommit: 'abcdef1',
  doneAt: '2026-12-08T11:00:00.000Z',
  files: ['src/demo.js', 'specs/demo/tasks.md'],
}, null, 2)}\n`;

const REVIEW = `# Review: demo

## Round 2 — 2026-12-09 — spec-review

- agent: spec-review
- model: test
- date: 2026-12-09
- kind: close
- reviewer: spec-review
- verdict: APPROVED

**Verdict: APPROVED** · 0 blockers
`;

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

// A specification that passes every closing check: all artifacts, one closed and evidenced task,
// and a closing round written by an agent other than the task's owner.
function cleanProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-close-scope-'));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/tasks.md', TASKS_DONE);
  write(dir, 'specs/demo/evidence/1.json', EVIDENCE);
  write(dir, 'specs/demo/review.md', REVIEW);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function closeCommand(dir, argv) {
  const sink = capture();
  return { code: await closeRun('close', argv, { dir, out: sink.out }), stdout: sink.lines.join('') };
}

async function checkCommand(dir, argv) {
  const sink = capture();
  const code = await checkRun('check', argv, { dir, json: true, out: sink.out });
  const events = sink.lines.map((line) => JSON.parse(line));
  return { code, report: events[events.length - 1].report };
}

// The same project-level finding mechanism close.test.js uses: the principles forbid dependencies
// and package.json declares one, which is a global critical on a file outside specs/demo.
function addUnrelatedGlobalFinding(dir) {
  write(
    dir,
    'principles.md',
    PRINCIPLES.replace('Check: review Does the artifact live outside the root?', 'Check: mechanical no-dependencies'),
  );
  write(dir, 'package.json', JSON.stringify({ name: 'demo', dependencies: { left: '1.0.0' } }));
}

cases('close ignores global findings outside the specification (+2)', {
  'close ignores global findings': async () => {
  const dir = cleanProject();
  try {
    addUnrelatedGlobalFinding(dir);

    const projectRun = await checkCommand(dir, ['--fail-on=none']);
    const unrelated = projectRun.report.global.filter((finding) => finding.severity === 'critical');
    assert.ok(unrelated.length > 0, 'the fixture produces a project-level critical finding');
    assert.equal(unrelated.every((finding) => !String(finding.file).startsWith('specs/demo')), true);

    const specRun = await checkCommand(dir, ['specs/demo', '--fail-on=none']);
    assert.equal(specRun.report.summary.critical, 0, 'the spec-scoped check ignores the unrelated global finding');
    assert.equal(
      specRun.report.global.some((finding) => finding.severity === 'critical'),
      false,
      'no unrelated global critical reaches the spec-scoped summary',
    );

    const closed = await closeCommand(dir, ['demo']);
    assert.equal(closed.code, 0, closed.stdout);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  'the unrelated global finding is still reported by the project-scoped run': async () => {
  const dir = cleanProject();
  try {
    addUnrelatedGlobalFinding(dir);
    const projectRun = await checkCommand(dir, ['--fail-on=none']);
    assert.equal(
      projectRun.report.global.some((finding) => finding.file === 'principles.md' && finding.severity === 'critical'),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases('close refuses spec criticals (+2)', {
  'close refuses spec criticals from the checked entry': async () => {
  const dir = cleanProject();
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'grill.md'), { force: true });
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_CLOSE_CHECK');
      assert.equal(error.exit, 1);
      assert.match(error.description, /GRILL_MISSING/);
      assert.match(error.description, /grill\.md GRILL_MISSING/);
      return true;
    });
    assert.deepEqual(sink.lines, []);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  'close refuses spec criticals from a global finding under the specification directory': async () => {
  const dir = cleanProject();
  try {
    write(dir, 'specs/demo/exploration.md', '## Question\n\n## Options\n\n## Recommendation\n\n## Read\n');
    const specRun = await checkCommand(dir, ['specs/demo', '--fail-on=none']);
    assert.equal(specRun.report.summary.critical > 0, true, 'the spec-scoped check keeps its own global finding');
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_CHECK');
      assert.match(error.description, /EXPLORE_INSIDE_SPECS/);
      assert.match(error.description, /specs\/demo\/exploration\.md/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases('hotfix coordination: one predicate serves both paths (+1)', {
  'hotfix coordination': async () => {
  const source = readFileSync(CHECK_SOURCE, 'utf8');
  assert.match(source, /function globalOfSpec\(globals,\s*relative\)/);
  assert.match(
    source,
    /function globalOfSpec\(globals,\s*relative\)\s*\{[\s\S]*?replace\(\/\\\\\/g,\s*'\/'\)[\s\S]*?replace\(\/\\\/\+\$\/,\s*''\)[\s\S]*?return file === base \|\| file\.startsWith\(prefix\);[\s\S]*?\n\}/,
    'the helper keeps only findings whose file equals the specification directory or sits under it',
  );
  assert.match(
    source,
    /report\.global = globalOfSpec\(report\.global,\s*spec\.relative\);\s*summarize\(report\);/,
    'assertCheckIsGreen applies the helper before summarizing',
  );
  assert.match(
    source,
    /result\.report\.global = globalOfSpec\(result\.report\.global,\s*target\);\s*summarize\(result\.report\);/,
    'the specification-scoped check applies the helper before summarizing',
  );
  assert.equal(
    (source.match(/globalOfSpec\(/g) ?? []).length,
    3,
    'one helper definition and two call sites: no third inline predicate',
  );
},
});

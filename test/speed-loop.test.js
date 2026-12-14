// The documented loop, walked end to end on a real two-task specification, with every specification
// tool call counted: `new` -> `spec` (the author's door, where "author every block" lives) -> one
// `check --all` -> `review` (the agent writes the round) -> `start` -> per task `claim` (prints the
// bundle) / work / `done`. The proof is that the loop reaches `approved` and closes both tasks with
// the call count the speed loop promises, and that `record` and a second `context` call are not part
// of it.
//
// Every `speclevel` invocation is recorded; `git` and the file writes the author and the worker make
// are not tool calls, so the count is the number of times the agent had to call the tool.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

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
status: draft
updated: 2026-12-09
revision: 1
stage-intent: agent
stage-requirements: human
stage-clarify: agent
stage-design: agent
stage-contracts: agent
stage-tasks: agent
---

# Intent: demo

## Scope

Two visible behaviours behind one command.

## Non-Goals

Nothing beyond those behaviours.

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
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Print the empty-input error
  - Files: \`src/empty.js\`
  - Outputs: \`src/empty.js\`
  - Inputs: none
  - The command prints E_EMPTY for empty input.
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1,2]}]}
\`\`\`
`;

const ARCHITECTURE = `# Architecture: demo

## Components

Two command modules.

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

const ROUND = `# Review: demo

## Round 1 \u2014 2026-12-09 \u2014 speclevel-review

**Verdict: APPROVED** \u00b7 0 blockers

The specification is consistent; no blocker was found.
`;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

function frontmatterValue(text, field) {
  return new RegExp(`^${field}:\\s*(.*)$`, 'm').exec(text)?.[1] ?? null;
}

test('the documented loop reaches approved and a done task in ten tool calls on a two-task spec', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-speed-loop-'));
  const calls = [];
  const run = (args) => {
    calls.push(args.join(' '));
    return runCli([...args, '--dir', dir], {
      cwd: dir,
      env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
    });
  };
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    write(dir, 'principles.md', PRINCIPLES);
    assert.equal(run(['init']).status, 0, 'init sets the project up');
    calls.length = 0; // `init` is project setup, not a step of the loop.

    // 1. new -> the skeleton, then the author's door opens the heavy suite.
    const created = run(['new', 'demo']);
    assert.equal(created.status, 0, created.stderr);
    const authored = run(['spec', 'demo']);
    assert.equal(authored.status, 0, authored.stderr);

    // The author fills every block; the skeleton's example contract and placeholders are replaced.
    rmSync(path.join(dir, 'specs', 'demo'), { recursive: true, force: true });
    write(dir, 'specs/demo/intent.md', INTENT);
    write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
    write(dir, 'specs/demo/tasks.md', TASKS);
    write(dir, 'specs/demo/grill.md', GRILL);
    write(dir, 'specs/demo/contracts/core.md', CONTRACT);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'author the specification']);

    // 2. one whole-specification check.
    const checked = run(['check', 'specs/demo', '--all']);
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /0 critical/, 'the one check finds no critical');

    // 3. review opens the gate and moves the draft to grilled.
    const door = run(['review', 'demo']);
    assert.equal(door.status, 0, door.stderr);
    assert.equal(read(dir, 'specs/demo/intent.md').includes('status: grilled'), true);

    // The reviewing agent writes the round; the same verb copies it and reaches approved.
    write(dir, 'specs/demo/review.md', ROUND);
    const recorded = run(['review', 'demo', '--scope', 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md', '--agreed-by', 'alex']);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.match(recorded.stdout, /status approved$/m, 'review recorded the APPROVED round itself');
    assert.equal(frontmatterValue(read(dir, 'specs/demo/intent.md'), 'status'), 'approved');

    // 4. start opens the work.
    const started = run(['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(started.status, 0, started.stderr);

    // 5. per task: claim (prints the bundle), work, done.
    for (const [task, file] of [['1', 'src/demo.js'], ['2', 'src/empty.js']]) {
      const claimed = run(['claim', 'demo', task, '--owner', 'agent-1']);
      assert.equal(claimed.status, 0, claimed.stderr);
      assert.match(claimed.stdout, /^## Task - specs\/demo\/tasks\.md$/m, 'claim prints the bundle');
      write(dir, file, `export const answer = ${task};\n`);
      git(dir, ['add', '-A']);
      git(dir, ['commit', '-q', '-m', `work on task ${task}`]);
      const done = run(['done', 'demo', task, '--owner', 'agent-1']);
      assert.equal(done.status, 0, done.stderr);
    }

    assert.match(read(dir, 'specs/demo/tasks.md'), /^- \[x\] 1\. Print the answer$/m);
    assert.match(read(dir, 'specs/demo/tasks.md'), /^- \[x\] 2\. Print the empty-input error$/m);

    // The loop: new, spec (the author's door), check --all, review (door), review (record), start,
    // then claim/work/done twice. Ten tool calls: "author every block" is work, not a call.
    assert.equal(calls.length, 10, `the loop needs ten tool calls: ${calls.join(' | ')}`);
    assert.deepEqual(calls.map((call) => call.split(' ')[0]), [
      'new', 'spec', 'check', 'review', 'review', 'start', 'claim', 'done', 'claim', 'done',
    ]);
    assert.equal(calls.some((call) => call.startsWith('record')), false, 'the loop needs no record');
    assert.equal(calls.some((call) => call.startsWith('context')), false, 'the loop needs no separate context');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

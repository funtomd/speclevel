// The incremental mode: `--file` and `--only` run one checker, print only its
// findings and take no lock (Requirement 32).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run } from '../../src/commands/check.js';
import { CliError } from '../../src/exit.js';

const INTENT = `---
status: draft
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;

// No wave graph and no `_Type:` line, so the tasks checker owns exactly one warn
// while a full run would also report the missing graph.
const TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints one line.
  - _Requirements: 1.1_
  - _Tests: yes_
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-subset-'));
  const spec = path.join(dir, 'specs', 'demo');
  mkdirSync(spec, { recursive: true });
  writeFileSync(path.join(spec, 'intent.md'), INTENT);
  writeFileSync(path.join(spec, 'tasks.md'), TASKS);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

function lastReport(lines) {
  return JSON.parse(lines[lines.length - 1]).report;
}

async function check(dir, argv) {
  const sink = capture();
  const code = await run('check', argv, { dir, json: true, out: sink.out });
  return { code, lines: sink.lines, report: lastReport(sink.lines) };
}

async function usageError(argv, dir) {
  await assert.rejects(
    () => run('check', argv, { dir, json: true, out: () => {} }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_USAGE');
      assert.equal(error.exit, 2);
      return true;
    },
  );
}

test('--only=tasks runs one checker, sets subset and reports no graph finding', async () => {
  const dir = project();
  try {
    const { code, report } = await check(dir, ['--only=tasks', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(code, 0);
    assert.equal(report.subset, 'tasks');
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
    assert.ok(codes.includes('TASK_NO_TYPE'));
    assert.equal(codes.some((entry) => entry.startsWith('GRAPH_')), false);
    // The subset validates a draft, because that is when an author runs it.
    assert.equal(report.checked[0].status, 'draft');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--file infers the artifact from the path', async () => {
  const dir = project();
  try {
    const { code, report } = await check(dir, ['--file', 'specs/demo/tasks.md']);

    assert.equal(code, 0);
    assert.equal(report.subset, 'tasks');
    assert.equal(report.checked[0].findings.some((finding) => finding.code === 'TASK_NO_TYPE'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--file plus a contradicting --only is E_USAGE', async () => {
  const dir = project();
  try {
    await usageError(['--file', 'specs/demo/tasks.md', '--only=graph'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--only accepts exactly the seven artifacts of the contract', async () => {
  const dir = project();
  try {
    await usageError(['--only=amendments', 'specs/demo'], dir);
    await usageError(['--only=deviations', 'specs/demo'], dir);
    await usageError(['--only=review', 'specs/demo'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--file must name a specification artifact', async () => {
  const dir = project();
  try {
    writeFileSync(path.join(dir, 'README.md'), '# Demo\n');
    await usageError(['--file', 'README.md'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the incremental mode takes no lock', async () => {
  const dir = project();
  try {
    await check(dir, ['--only=tasks', 'specs/demo']);
    const spec = path.join(dir, 'specs', 'demo');

    assert.equal(existsSync(path.join(spec, '.run.json')), false);
    assert.equal(existsSync(path.join(spec, '.run.jsonl')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

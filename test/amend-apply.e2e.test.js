// Proofs for `amend apply` end to end (Requirement 1.1): the same amendment applied twice, once in a
// project whose git index does not hold the specification directory and once where it does. The tree
// half is identical; the commit half is what the contract's commit rule decides.
//
// Both projects are built in an OS temp directory and spawn the real binary, so nothing here reads
// or writes this checkout. The regression keeper is the critical count: applying an amendment must
// not make the tree redder than it already was (the defect measured on 2026-12-10), and the revision
// rule's exemption for applied records must stay an integer-only exemption.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../src/checker/index.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SPEC = path.join('specs', 'demo');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    [
      '-c', 'user.name=Amend E2E',
      '-c', 'user.email=amend@example.test',
      '-c', 'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

const INTENT = [
  '---',
  'status: grilled',
  'updated: 2026-12-07',
  'revision: 1',
  '---',
  '',
  '# Intent: demo',
  '',
  '## Scope',
  '',
  'One visible behaviour behind one command.',
  '',
  '## Non-Goals',
  '',
  'Nothing beyond that behaviour.',
  '',
  '### Requirement 1: A visible answer',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).',
  '2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).',
  '',
].join('\n');

const ARCHITECTURE = [
  '# Architecture: demo',
  '',
  '## Components',
  '',
  'One command module.',
  '',
  '## Data Model',
  '',
  'No stored data.',
  '',
  '## Error Model',
  '',
  'One error code.',
  '',
  '## CLI Surface',
  '',
  'One command.',
  '',
  '## Testing',
  '',
  'The demo test.',
  '',
  'The command is specified in `contracts/core.md`.',
  '',
].join('\n');

const GRILL = [
  '# Grill: demo',
  '',
  '### Q1. What is printed?',
  '',
  '**Answer.** The answer line.',
  '**Change.** The command prints one line.',
  '',
  '### Q2. What happens on empty input?',
  '',
  '**Answer.** The empty-input code is printed.',
  '**Change.** The error table gained the code.',
  '',
  '### Q3. Where does the contract live?',
  '',
  '**Answer.** Under the contracts directory.',
  '**Change.** The architecture names the path.',
  '',
].join('\n');

// Task 1 is done, so applying the amendment has a line to reopen.
const TASKS = [
  '# Tasks: demo',
  '',
  '- [x] 1. Print the answer',
  '  - Files: `src/demo.js`',
  '  - Outputs: `src/demo.js`',
  '  - Inputs: none',
  '  - The command prints the answer or the empty-input error.',
  '  - _Type: backend_',
  '  - _Requirements: 1.1, 1.2_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{"waves":[{"id":1,"tasks":[1]}]}',
  '```',
  '',
].join('\n');

const CONTRACT = [
  '# Contract: core',
  '',
  '## Interface',
  '',
  'One command that prints an answer.',
  '',
  '## Inputs',
  '',
  '| Input | Type | Meaning |',
  '| --- | --- | --- |',
  '| `input` | string | The text to answer |',
  '',
  '## Outputs',
  '',
  'The answer as one line.',
  '',
  '## Errors',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_EMPTY` | The input is empty |',
  '',
].join('\n');

// An approved amendment against revision 1, which is where the fixture stands.
const AMENDMENT = [
  '---',
  'status: approved',
  'revision: 1',
  'affects: 1',
  'evidence: test/demo.test.js:12',
  '---',
  '',
  '# Amendment 001: demo',
  '',
].join('\n');

// A record that claims the exempt status but does not hold a number: the exemption is about the
// value's currency, never about whether the field is a number at all.
const BAD_REVISION = [
  '---',
  'status: applied',
  'revision: three',
  'affects: 1',
  'evidence: test/demo.test.js:12',
  '---',
  '',
  '# Amendment 002: a broken record',
  '',
].join('\n');

// Build one throwaway project. `tracked` decides the project's whole difference: when it is true the
// base commit carries the specification directory, so the index holds it.
function project(tracked) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-amend-e2e-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'Amend E2E']);
  git(dir, ['config', 'user.email', 'amend@example.test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);

  write(dir, 'README.md', '# Demo\n');
  write(dir, path.join(SPEC, 'intent.md'), INTENT);
  write(dir, path.join(SPEC, 'architecture.md'), ARCHITECTURE);
  write(dir, path.join(SPEC, 'grill.md'), GRILL);
  write(dir, path.join(SPEC, 'tasks.md'), TASKS);
  write(dir, path.join(SPEC, 'contracts', 'core.md'), CONTRACT);
  write(dir, path.join(SPEC, 'amendments', '001-demo.md'), AMENDMENT);

  git(dir, ['add', tracked ? '-A' : 'README.md']);
  git(dir, ['commit', '-qm', 'base']);
  return dir;
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function read(dir, ...parts) {
  return readFileSync(path.join(dir, ...parts), 'utf8');
}

function commitCount(dir) {
  return Number(git(dir, ['rev-list', '--count', 'HEAD']).trim());
}

// The repository-relative paths the commit at HEAD carries, sorted.
function commitPaths(dir) {
  return git(dir, ['show', '--name-only', '--format=', 'HEAD'])
    .trim()
    .split('\n')
    .sort();
}

// The specification's critical count, read through the checker the tool runs itself.
function criticals(dir) {
  return checkTree({ rootDir: dir, specsDir: 'specs' }).report.summary.critical;
}

// The three files, as the applied state writes them.
function assertApplied(dir) {
  assert.match(read(dir, SPEC, 'intent.md'), /^revision: 2$/m);
  assert.match(read(dir, SPEC, 'intent.md'), new RegExp(`^updated: ${today()}$`, 'm'));
  assert.match(
    read(dir, SPEC, 'tasks.md'),
    /^- \[ \] 1\. Print the answer <!-- reopened-by: 001 -->$/m,
  );
  assert.match(read(dir, SPEC, 'amendments', '001-demo.md'), /^status: applied$/m);
}

function inProject(tracked, body) {
  const dir = project(tracked);
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("an untracked specification directory is applied with no commit and the one notice (+2)", {
  "an untracked specification directory is applied with no commit and the one notice": () => {
  inProject(false, (dir) => {
    assert.equal(git(dir, ['ls-files', '--', SPEC]), '', 'the index holds none of the tree');
    const commits = commitCount(dir);
    const before = criticals(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '001', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, 'amend apply demo 001: applied, no commit (none of the three files is tracked)\n');
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the payload is one line');
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'amend',
      spec: 'demo',
      revision: { from: 1, to: 2 },
      reopened: [1],
      added: [],
    });

    assert.equal(commitCount(dir), commits, 'the history gains no commit');
    assertApplied(dir);
    assert.equal(criticals(dir), before, `applying the amendment makes the tree no redder (before: ${before})`);
  });
},
  "a tracked specification directory is applied in exactly one commit of the three paths": () => {
  inProject(true, (dir) => {
    assert.notEqual(git(dir, ['ls-files', '--', SPEC]), '', 'the index holds the tree');
    const commits = commitCount(dir);
    const before = criticals(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '001', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'amend',
      spec: 'demo',
      revision: { from: 1, to: 2 },
      reopened: [1],
      added: [],
    });

    assert.equal(commitCount(dir), commits + 1, 'exactly one commit appears');
    assert.deepEqual(commitPaths(dir), [
      'specs/demo/amendments/001-demo.md',
      'specs/demo/intent.md',
      'specs/demo/tasks.md',
    ]);
    assert.equal(
      git(dir, ['log', '-1', '--format=%B']).trim(),
      'amend apply demo 001: revision 1 -> 2',
    );

    assertApplied(dir);
    assert.equal(criticals(dir), before, `applying the amendment makes the tree no redder (before: ${before})`);
  });
},
  "an applied record whose revision is not an integer still exits with its finding": () => {
  for (const tracked of [false, true]) {
    inProject(tracked, (dir) => {
      assert.equal(cli(dir, ['amend', 'apply', 'demo', '001']).status, 0);
      write(dir, path.join(SPEC, 'amendments', '002-bad.md'), BAD_REVISION);

      const result = cli(dir, ['check', SPEC, '--json']);
      assert.equal(result.status, 1, result.stderr);
      const report = JSON.parse(result.stdout.trimEnd().split('\n').pop()).report;
      const codes = report.checked[0].findings.map((finding) => finding.code);
      assert.ok(codes.includes('AMENDMENT_UNKNOWN_REVISION'), codes.join(', '));
    });
  }
},
});

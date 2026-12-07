// Proofs for `plan` (Requirements 29.1-29.9, 30.2): the wave blocks, the blocked-by set of every
// task, the three states, `next` and `drifted`, the JSON payload and the two refusals.
//
// Every case builds a throwaway project in an OS temp directory and spawns the real binary against
// it, so the command's own path resolution and its exit codes are exercised, not a stand-in.
//
// The fixture is one specification of six tasks across three waves: a manual task in wave 0, one
// `after` edge inside a wave (6 after 5), one across waves (5 after 1, the manual), and one open
// task whose `Outputs:` all exist as real files (3, the drift).

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validate } from '../../src/schema.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SPEC = path.join('specs', 'demo');

function tasksText(marker4 = ' ') {
  return [
    'Mode: stabilize',
    '',
    '# Tasks: demo',
    '',
    '- [ ] 1. [M] Owner review',
    '  - Files: `notes/owner.md`',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - _Type: docs_',
    '  - _Requirements: 1.1_',
    '  - _Tests: no_',
    '',
    '- [x] 2. Base loader',
    '  - Files: `src/base.js`',
    '  - Outputs: `src/base.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.2_',
    '  - _Tests: yes_',
    '',
    '- [ ] 3. Drifted writer',
    '  - Files: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Outputs: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.3_',
    '  - _Tests: yes_',
    '',
    `- [${marker4}] 4. Next step`,
    '  - Files: `src/next.js`',
    '  - Outputs: `src/next.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.4_',
    '  - _Tests: yes_',
    '',
    '- [ ] 5. Waits for the owner',
    '  - Files: `src/waits.js`',
    '  - Outputs: `src/waits.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.5_',
    '  - _Tests: yes_',
    '',
    '- [ ] 6. After the waiter',
    '  - Files: `src/after.js`',
    '  - Outputs: `src/after.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.6_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{',
    '  "waves": [',
    '    { "id": 0, "tasks": ["1", "2"] },',
    '    { "id": 1, "tasks": ["3", "4"], "dependsOn": [0] },',
    '    { "id": 2, "tasks": ["5", "6"], "dependsOn": [1] }',
    '  ],',
    '  "after": {',
    '    "5": ["1"],',
    '    "6": ["5"]',
    '  }',
    '}',
    '```',
    '',
    'The waves above are read in ascending order.',
    '',
  ].join('\n');
}

// A project with the fixture and the two files task 3 declares as its outputs.
function project(marker4 = ' ') {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-'));
  mkdirSync(path.join(dir, SPEC), { recursive: true });
  writeFileSync(path.join(dir, SPEC, 'tasks.md'), tasksText(marker4));
  mkdirSync(path.join(dir, 'src', 'drifted'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'drifted', 'a.js'), 'export const a = 1;\n');
  writeFileSync(path.join(dir, 'src', 'drifted', 'b.js'), 'export const b = 2;\n');
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args, '--dir', dir], { cwd: dir, encoding: 'utf8' });
}

function inProject(marker4, body) {
  const dir = project(marker4);
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Every path under the project, so "writes nothing" is compared against the whole tree.
function listing(dir) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        found.push(`${relative}/`);
        walk(full);
      } else {
        found.push(relative);
      }
    }
  };
  walk(dir);
  return found.sort();
}

function payloadOf(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');
  return JSON.parse(result.stdout);
}

test('plan prints one block per wave, the blocked-by set of every task and the next task', () => {
  inProject(' ', (dir) => {
    const result = cli(dir, ['plan', 'demo']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, [
      'wave 0',
      '1 ready wave 0 blocked-by none Owner review',
      '2 ready wave 0 blocked-by none Base loader',
      'wave 1',
      '3 already-implemented wave 1 blocked-by 2 Drifted writer',
      '4 ready wave 1 blocked-by 2 Next step',
      'wave 2',
      '5 blocked wave 2 blocked-by 1,2,3,4 Waits for the owner',
      '6 blocked wave 2 blocked-by 1,2,3,4,5 After the waiter',
      'next: 4',
      'drifted: 3',
      '',
    ].join('\n'));
  });
});

test('--json is one validated payload whose waves ascend and whose next skips the drifted task', () => {
  inProject(' ', (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));

    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'plan');
    assert.equal(payload.spec, 'specs/demo');
    assert.deepEqual(validate('plan', payload), { ok: true });

    assert.deepEqual(payload.waves, [0, 1, 2]);
    assert.deepEqual(payload.tasks.map((task) => task.number), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(payload.tasks.map((task) => task.wave), [0, 0, 1, 1, 2, 2]);

    // The manual task is in wave 0 and names nothing, so no wave set holds it: a task in a later
    // wave carries the non-manual tasks of every lower wave, and the manual one only through the
    // `after` edge that names it (5 after 1) or through a chain that does (6 after 5).
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(byNumber.get(4).blockedBy, [2]);
    assert.deepEqual(byNumber.get(5).blockedBy, [1, 2, 3, 4]);
    assert.deepEqual(byNumber.get(6).blockedBy, [1, 2, 3, 4, 5]);
    assert.ok(!byNumber.get(4).blockedBy.includes(1), 'the manual task is absent from a plain set');

    assert.equal(byNumber.get(3).state, 'already-implemented');
    assert.equal(byNumber.get(4).state, 'ready');
    assert.equal(byNumber.get(5).state, 'blocked');
    assert.equal(byNumber.get(6).state, 'blocked');

    assert.equal(payload.next, '4');
    assert.deepEqual(payload.drifted, ['3']);
  });
});

test('next is null when no unchecked task is ready', () => {
  inProject('x', (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));

    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, ['3']);
    assert.deepEqual(payload.waves, [0, 1, 2]);
    assert.deepEqual(validate('plan', payload), { ok: true });
  });
});

test('an unknown specification is E_SPEC_NOT_FOUND and a missing name is E_USAGE', () => {
  inProject(' ', (dir) => {
    const missing = cli(dir, ['plan', 'absent']);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(missing.stdout, '');

    const unnamed = cli(dir, ['plan']);
    assert.equal(unnamed.status, 2);
    assert.match(unnamed.stderr, /^E_USAGE: /);
    assert.equal(unnamed.stdout, '');
  });
});

test('the command writes nothing, on a success and on a refusal alike', () => {
  inProject(' ', (dir) => {
    const before = listing(dir);

    assert.equal(cli(dir, ['plan', 'demo']).status, 0);
    assert.equal(cli(dir, ['plan', 'demo', '--json']).status, 0);
    assert.equal(cli(dir, ['plan', 'absent']).status, 2);

    assert.deepEqual(listing(dir), before);
  });
});

// Proofs for `plan` (Requirements 29.1-29.9, 30.2): the wave blocks, the blocked-by set of every
// task, the three states, `next` and `drifted`, the JSON payload and the two refusals.
//
// Every case builds a throwaway project in an OS temp directory and spawns the real binary against
// it, so the command's own path resolution and its exit codes are exercised, not a stand-in.
//
// The fixture is one specification of six tasks across three waves: a manual task in wave 0, one
// `after` edge inside a wave (6 after 5), one across waves (5 after 1, the manual), and a writer
// (3) whose `Outputs:` can be materialised as real files. Each case chooses its markers and which
// output files exist, so the two rules this command owns — a manual task blocks every later task,
// and drift is only an open non-manual task — are proven one at a time.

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

// The files the fixture can create: the manual task's own output, and the two the writer declares.
const OWNER_OUTPUT = 'docs/owner.md';
const DRIFTED_OUTPUTS = ['src/drifted/a.js', 'src/drifted/b.js'];

// The six-task fixture. Task 2 is done throughout; every other marker comes from `markers`, open
// when the case does not name it.
function tasksText(markers = {}) {
  const marker = (number) => markers[number] ?? ' ';
  return [
    'Mode: stabilize',
    '',
    '# Tasks: demo',
    '',
    `- [${marker(1)}] 1. [M] Owner review`,
    '  - Files: `docs/owner.md`',
    `  - Outputs: \`${OWNER_OUTPUT}\``,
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
    `- [${marker(3)}] 3. Drifted writer`,
    '  - Files: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Outputs: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.3_',
    '  - _Tests: yes_',
    '',
    `- [${marker(4)}] 4. Next step`,
    '  - Files: `src/next.js`',
    '  - Outputs: `src/next.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.4_',
    '  - _Tests: yes_',
    '',
    `- [${marker(5)}] 5. Waits for the owner`,
    '  - Files: `src/waits.js`',
    '  - Outputs: `src/waits.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.5_',
    '  - _Tests: yes_',
    '',
    `- [${marker(6)}] 6. After the waiter`,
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

// A project with the fixture and exactly the output files the case names.
function project({ markers = {}, outputs = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-'));
  mkdirSync(path.join(dir, SPEC), { recursive: true });
  writeFileSync(path.join(dir, SPEC, 'tasks.md'), tasksText(markers));
  for (const relative of outputs) {
    const full = path.join(dir, ...relative.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, 'export const value = 1;\n');
  }
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args, '--dir', dir], { cwd: dir, encoding: 'utf8' });
}

function inProject(options, body) {
  const dir = project(options);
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

test('an open manual task in wave 0 blocks every later task and keeps next off them', () => {
  // The manual task's own output exists, so this case also proves that it is not drift.
  inProject({ outputs: [OWNER_OUTPUT] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, [
      'wave 0',
      '1 ready wave 0 blocked-by none Owner review',
      '2 ready wave 0 blocked-by none Base loader',
      'wave 1',
      '3 blocked wave 1 blocked-by 1,2 Drifted writer',
      '4 blocked wave 1 blocked-by 1,2 Next step',
      'wave 2',
      '5 blocked wave 2 blocked-by 1,2,3,4 Waits for the owner',
      '6 blocked wave 2 blocked-by 1,2,3,4,5 After the waiter',
      'next: none',
      '',
    ].join('\n'));
  });
});

test('a manual task joins blockedBy, and only an open non-manual task is drifted', () => {
  inProject({ outputs: [OWNER_OUTPUT, ...DRIFTED_OUTPUTS] }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));

    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'plan');
    assert.equal(payload.spec, 'specs/demo');
    assert.deepEqual(validate('plan', payload), { ok: true });

    assert.deepEqual(payload.waves, [0, 1, 2]);
    assert.deepEqual(payload.tasks.map((task) => task.number), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(payload.tasks.map((task) => task.wave), [0, 0, 1, 1, 2, 2]);

    // Every task of a lower wave is a dependency, the manual one included: it may stay open for
    // ever, and the plan is what keeps the agent away from the work that waits for it.
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(byNumber.get(3).blockedBy, [1, 2]);
    assert.deepEqual(byNumber.get(4).blockedBy, [1, 2]);
    assert.deepEqual(byNumber.get(5).blockedBy, [1, 2, 3, 4]);
    assert.deepEqual(byNumber.get(6).blockedBy, [1, 2, 3, 4, 5]);

    // The manual task's output exists, and it is not drift; the open writer's outputs exist, and
    // that is drift — even though its own dependencies are open, so it is never `next`.
    assert.equal(byNumber.get(1).state, 'ready');
    assert.equal(byNumber.get(3).state, 'already-implemented');
    assert.equal(byNumber.get(4).state, 'blocked');

    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, ['3']);
  });
});

test('a claimed task whose outputs exist waits on its dependencies and is never drifted', () => {
  // Both wave-0 tasks are done, so the writer's dependencies are met: the marker alone decides.
  inProject({ markers: { 1: 'x', 3: '~' }, outputs: DRIFTED_OUTPUTS }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    assert.deepEqual(byNumber.get(3).blockedBy, [1, 2]);
    assert.equal(byNumber.get(3).state, 'ready');
    assert.ok(!payload.drifted.includes('3'), 'a claimed task is work in flight, not drift');
    assert.deepEqual(payload.drifted, []);

    // Claimed work is never handed out again, so the first open ready task after it is `next`.
    assert.equal(byNumber.get(4).state, 'ready');
    assert.equal(payload.next, '4');
  });
});

test('next is null when every ready task is done or claimed', () => {
  inProject({ markers: { 1: 'x', 3: 'x', 4: 'x', 5: '~' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));

    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, []);
    assert.deepEqual(payload.waves, [0, 1, 2]);
    assert.deepEqual(validate('plan', payload), { ok: true });
  });
});

test('an unknown specification is E_SPEC_NOT_FOUND and a missing name is E_USAGE', () => {
  inProject({}, (dir) => {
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

test('a scaffold directory is not a specification, even when it holds a tasks.md', () => {
  inProject({}, (dir) => {
    // The bundled scaffold is copied, never planned: its placeholder task would reach the execution
    // skill as work. The underscore and the dot are the discovery rule, not a missing directory.
    for (const name of ['_template', '_anything', '.draft']) {
      const scaffold = path.join(dir, 'specs', name);
      mkdirSync(scaffold, { recursive: true });
      writeFileSync(path.join(scaffold, 'tasks.md'), tasksText());

      const result = cli(dir, ['plan', name, '--json']);
      assert.equal(result.status, 2, `${name} is not a specification`);
      assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
      assert.equal(result.stdout, '');
    }
  });
});

test('a directory that holds no artifact is not a specification', () => {
  inProject({}, (dir) => {
    const empty = path.join(dir, 'specs', 'empty');
    mkdirSync(empty, { recursive: true });
    writeFileSync(path.join(empty, 'README.md'), 'not a specification artifact\n');

    const result = cli(dir, ['plan', 'empty']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(result.stdout, '');
  });
});

test('the command writes nothing, on a success and on a refusal alike', () => {
  inProject({ outputs: [OWNER_OUTPUT, ...DRIFTED_OUTPUTS] }, (dir) => {
    const before = listing(dir);

    assert.equal(cli(dir, ['plan', 'demo']).status, 0);
    assert.equal(cli(dir, ['plan', 'demo', '--json']).status, 0);
    assert.equal(cli(dir, ['plan', 'absent']).status, 2);

    assert.deepEqual(listing(dir), before);
  });
});

// Proofs for `plan` (Requirements 29.1-29.9, 30.2, 4.6): the wave blocks, the blocked-by set of
// every task, the three states, `next` and `drifted`, the JSON payload, the two refusals and the
// single task a light brief yields.
//
// Every case builds a throwaway project in an OS temp directory and spawns the real binary against
// it, so the command's own path resolution and its exit codes are exercised, not a stand-in.
//
// The heavy fixture is one specification of six tasks across three waves: a manual task in wave 0,
// one `after` edge inside a wave (6 after 5), one across waves (5 after 1, the manual), and a writer
// (3) whose `Outputs:` can be materialised as real files. Each case chooses its markers, which
// output files exist and which evidence records exist, so the rules this command owns — a manual
// task blocks every later task, and drift is a done task with no evidence record — are proven one at
// a time. The light fixture is one brief: its title is the task's title, its state line the task's
// state.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkBlockedBy } from '../../src/checker/blockedby.js';
import { validate } from '../../src/schema.js';
import { createMemoryTree } from '../../src/tree.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SPEC = path.join('specs', 'demo');
const LIGHT_SPEC = path.join('specs', 'briefed');

// The brief of the light lane: one file with the four required blocks, its title and its state
// line. `state: null` writes the file without the line, which is the half-written case; `blockedBy`
// writes the declared set on the line the brief grammar reserves for it, in the place of the
// `Questions:` line this fixture carries none of.
function briefText(state = 'open', blockedBy = null) {
  const lines = [
    '---',
    'kind: light',
    'type: change',
    'status: draft',
    'branch:',
    'started:',
    'shipped:',
    'updated: 2026-12-07',
    'verdict:',
    'reviewed:',
    'blockers:',
    '---',
    '',
    '# Brief: keep the query string across a redirect',
    '',
  ];
  if (state !== null) {
    lines.push(`State: ${state}`, '');
  }
  if (blockedBy !== null) {
    lines.push(`_BlockedBy: ${blockedBy}`, '');
  }
  lines.push(
    '## Behaviour',
    '',
    'A request to a moved page keeps its query string.',
    '',
    '## Acceptance',
    '',
    '1. WHEN a redirect happens THEN THE SYSTEM SHALL carry the query string (check: `test/link.test.js`).',
    '',
    '## Out of Scope',
    '',
    '- Redirects between hosts.',
    '',
    '## Verification',
    '',
    '```bash',
    'npm test',
    '```',
    '',
  );
  return lines.join('\n');
}

// The files the fixture can create: the manual task's own output, and the two the writer declares.
const OWNER_OUTPUT = 'docs/owner.md';
const DRIFTED_OUTPUTS = ['src/drifted/a.js', 'src/drifted/b.js'];

// The six-task fixture. Task 2 is done unless a case moves it; every other marker comes from
// `markers`, open when the case does not name it. `blockedBy` writes the declared set of the task it
// names, beside the derived one the waves state.
function tasksText(markers = {}, blockedBy = {}) {
  const marker = (number) => markers[number] ?? (number === 2 ? 'x' : ' ');
  const declared = (number) => (blockedBy[number] === undefined ? [] : [`  - _BlockedBy: ${blockedBy[number]}`]);
  return [
    'Mode: stabilize',
    '',
    '# Tasks: demo',
    '',
    `- [${marker(1)}] 1. [M] Owner review`,
    '  - Files: `docs/owner.md`',
    `  - Outputs: \`${OWNER_OUTPUT}\``,
    '  - Inputs: none',
    ...declared(1),
    '  - _Type: docs_',
    '  - _Requirements: 1.1_',
    '  - _Tests: no_',
    '',
    `- [${marker(2)}] 2. Base loader`,
    '  - Files: `src/base.js`',
    '  - Outputs: `src/base.js`',
    '  - Inputs: none',
    ...declared(2),
    '  - _Type: backend_',
    '  - _Requirements: 1.2_',
    '  - _Tests: yes_',
    '',
    `- [${marker(3)}] 3. Drifted writer`,
    '  - Files: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Outputs: `src/drifted/a.js`, `src/drifted/b.js`',
    '  - Inputs: none',
    ...declared(3),
    '  - _Type: backend_',
    '  - _Requirements: 1.3_',
    '  - _Tests: yes_',
    '',
    `- [${marker(4)}] 4. Next step`,
    '  - Files: `src/next.js`',
    '  - Outputs: `src/next.js`',
    '  - Inputs: none',
    ...declared(4),
    '  - _Type: backend_',
    '  - _Requirements: 1.4_',
    '  - _Tests: yes_',
    '',
    `- [${marker(5)}] 5. Waits for the owner`,
    '  - Files: `src/waits.js`',
    '  - Outputs: `src/waits.js`',
    '  - Inputs: none',
    ...declared(5),
    '  - _Type: backend_',
    '  - _Requirements: 1.5_',
    '  - _Tests: yes_',
    '',
    `- [${marker(6)}] 6. After the waiter`,
    '  - Files: `src/after.js`',
    '  - Outputs: `src/after.js`',
    '  - Inputs: none',
    ...declared(6),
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

// A project with the fixture, exactly the output files the case names and the evidence records the
// case names. Task 2 is done throughout, so it carries a record unless a case withholds it: the
// plan's `drifted` list names a done task whose record is absent.
function project({ markers = {}, blockedBy = {}, outputs = [], evidence = ['2'] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-'));
  mkdirSync(path.join(dir, SPEC), { recursive: true });
  writeFileSync(path.join(dir, SPEC, 'tasks.md'), tasksText(markers, blockedBy));
  for (const relative of outputs) {
    const full = path.join(dir, ...relative.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, 'export const value = 1;\n');
  }
  for (const number of evidence) {
    const full = path.join(dir, SPEC, 'evidence', `${number}.json`);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify({ task: String(number), owner: 'tester', files: [] })}\n`);
  }
  return dir;
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function inProject(options, body) {
  const dir = project(options);
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A project holding the light specification — one brief and one plan — and its own cleanup. The
// plan is the work the brief describes: two tasks across two waves, so the plan's waves, its rows
// and its `next` all come from the graph rather than from the brief's title.
function lightTasksText(markers = {}) {
  const marker = (number) => markers[number] ?? ' ';
  return [
    '# Tasks: briefed',
    '',
    `- [${marker(1)}] 1. Carry the query string`,
    '  - Files: `src/link.js`',
    '  - Outputs: `src/link.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: yes_',
    '',
    `- [${marker(2)}] 2. Keep the target parameter`,
    '  - Files: `src/query.js`',
    '  - Outputs: `src/query.js`',
    '  - Inputs: `src/link.js`',
    '  - _Type: backend_',
    '  - _Requirements: 1.2_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"],"dependsOn":[0]}]}',
    '```',
    '',
  ].join('\n');
}

function briefProject({ state = 'open', blockedBy = null, markers = {}, tasks = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-brief-'));
  mkdirSync(path.join(dir, LIGHT_SPEC), { recursive: true });
  writeFileSync(path.join(dir, LIGHT_SPEC, 'brief.md'), briefText(state, blockedBy));
  writeFileSync(
    path.join(dir, LIGHT_SPEC, 'tasks.md'),
    tasks === null ? lightTasksText(markers) : tasks,
  );
  return dir;
}

function inBriefProject(options, body) {
  const dir = briefProject(options);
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

cases("an open manual task in wave 0 blocks every later task and keeps next off them (+2)", {
  "an open manual task in wave 0 blocks every later task and keeps next off them": () => {
  // The manual task's own output exists, so this case also proves that it is not drift.
  inProject({ outputs: [OWNER_OUTPUT] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, [
      'wave 0',
      '1 ready wave 0 blocked-by none Owner review',
      '2 done wave 0 blocked-by none Base loader',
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
},
  "a manual task joins blockedBy, and drift is a done task whose evidence is missing": () => {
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

    // The manual task's output exists and the writer's outputs exist, and neither is drift: no
    // evidence record stands behind an open task, so there is nothing to disagree with.
    assert.equal(byNumber.get(1).state, 'ready');
    assert.equal(byNumber.get(3).state, 'blocked');
    assert.equal(byNumber.get(4).state, 'blocked');

    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, []);
    // Nothing may be handed out, so the frontier is empty: the writer's open blocker holds it out.
    assert.deepEqual(payload.frontier, []);
    assert.deepEqual(byNumber.get(3).blockedByOpen, [1]);
  });
},
  "a fresh plan with no claim and no evidence prints no drifted line": () => {
  inProject({ markers: { 2: ' ' }, evidence: [], outputs: [OWNER_OUTPUT, ...DRIFTED_OUTPUTS] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /^drifted:/m);
    assert.deepEqual(payloadOf(cli(dir, ['plan', 'demo', '--json'])).drifted, []);
  });
},
});


// The defect this case exists for: a brand-new specification whose outputs already existed in the
// repository was reported as `drifted: 1,2` before anyone claimed anything. With no evidence there
// is nothing for a marker to disagree with, so the plan prints no `drifted:` line at all.

// The other direction: the marker says finished and no record stands behind it, which is the one
// disagreement drift names. Task 1 is manual and never carries a record, so it is never drift.
cases("a done task with no evidence file is named as drifted (+2)", {
  "a done task with no evidence file is named as drifted": () => {
  inProject({ evidence: [] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^drifted: 2$/m);
    assert.deepEqual(payloadOf(cli(dir, ['plan', 'demo', '--json'])).drifted, ['2']);
  });

  // The record removes the disagreement, and with it the line.
  inProject({ evidence: ['2'] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);
    assert.doesNotMatch(result.stdout, /^drifted:/m);
  });
},
  "an open task whose outputs already exist stays ready and is the next task": () => {
  inProject({ markers: { 1: 'x' }, evidence: ['1', '2'], outputs: [...DRIFTED_OUTPUTS] }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    assert.equal(byNumber.get(3).state, 'ready');
    assert.deepEqual(byNumber.get(3).blockedByOpen, []);
    assert.deepEqual(payload.drifted, [], 'an existing output is not a marker-and-evidence disagreement');
    assert.ok(payload.frontier.includes('3'));
    assert.equal(payload.next, '3');
  });
},
  "a declared edge inside a wave joins the union, names its open subset and holds its task out": () => {
  // Tasks 3 and 4 share wave 1, so the wave order derives nothing between them; task 3 declares 4.
  const dir = project({ markers: { 1: 'x' }, blockedBy: { 3: '4' } });
  try {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(validate('plan', payload), { ok: true });

    assert.deepEqual(byNumber.get(3).blockedBy, [1, 2, 4]);
    assert.deepEqual(byNumber.get(3).blockedByOpen, [4]);
    assert.equal(byNumber.get(3).state, 'blocked');
    assert.deepEqual(byNumber.get(4).blockedBy, [1, 2]);
    assert.deepEqual(byNumber.get(4).blockedByOpen, []);
    assert.equal(byNumber.get(4).state, 'ready');

    assert.deepEqual(payload.frontier, ['4']);
    assert.equal(payload.next, '4');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // The same edge with the sibling finished releases the task that declared it.
  inProject({ markers: { 1: 'x', 4: 'x' }, blockedBy: { 3: '4' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(byNumber.get(3).blockedByOpen, []);
    assert.equal(byNumber.get(3).state, 'ready');
    assert.ok(payload.frontier.includes('3'), 'the finished declared blocker releases task 3');
  });
},
});

// The defect this case exists for: a task whose outputs already exist was reported as
// `already-implemented`, so `next` answered `none` for any task that changes existing code while
// `claim` accepted the same task. A task with an open marker stays `ready` — the drift is a `check`
// warning, `TASK_ALREADY_IMPLEMENTED`, and never finished work.


cases("a declared list is sorted numerically, so 2 precedes 10 (+2)", {
  "a declared list is sorted numerically, so 2 precedes 10": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-order-'));
  try {
    const spec = path.join(dir, 'specs', 'ordered');
    mkdirSync(spec, { recursive: true });
    writeFileSync(path.join(spec, 'tasks.md'), `# Tasks: ordered

- [ ] 3. Third step
  - Files: \`src/third.js\`
  - Outputs: \`src/third.js\`
  - Inputs: none
  - _BlockedBy: 10, 2
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Second step
  - Files: \`src/second.js\`
  - Outputs: \`src/second.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 10. Tenth step
  - Files: \`src/tenth.js\`
  - Outputs: \`src/tenth.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["3","2","10"]}]}
\`\`\`
`);

    const payload = payloadOf(cli(dir, ['plan', 'ordered', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(byNumber.get(3).blockedBy, [2, 10]);
    assert.deepEqual(byNumber.get(3).blockedByOpen, [2, 10]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next is null when every ready task is done or claimed": () => {
  inProject({ markers: { 1: 'x', 3: 'x', 4: 'x', 5: '~' }, evidence: ['1', '2', '3', '4'] }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));

    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, []);
    assert.deepEqual(payload.waves, [0, 1, 2]);
    assert.deepEqual(payload.frontier, []);
    assert.deepEqual(validate('plan', payload), { ok: true });
  });

  // A fully done specification has nothing to hand out either.
  inProject({ markers: { 1: 'x', 2: 'x', 3: 'x', 4: 'x', 5: 'x', 6: 'x' }, evidence: ['1', '2', '3', '4', '5', '6'] }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    assert.deepEqual(payload.frontier, []);
    assert.equal(payload.next, null);
    assert.deepEqual(payload.drifted, []);
  });
},
  "a done task is reported as done, never ready and never blocked": () => {
  inProject({ markers: { 1: 'x', 2: 'x', 3: 'x', 4: 'x', 5: 'x', 6: 'x' }, evidence: ['1', '2', '3', '4', '5', '6'] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);

    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /\bready\b/, 'no finished task is offered again');
    assert.match(result.stdout, /^1 done wave 0 blocked-by none Owner review$/m);
    assert.match(result.stdout, /^next: none$/m);

    const payload = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    assert.deepEqual(payload.tasks.map((task) => task.state), Array(6).fill('done'));
    assert.equal(payload.next, null);
  });
},
});


// Item 6 of the lifecycle cleanup: a finished task is never offered as ready, and a fully closed
// plan hands out nothing.

cases("a claimed task whose outputs exist waits on its dependencies and is never drifted (+2)", {
  "a claimed task whose outputs exist waits on its dependencies and is never drifted": () => {
  // Both wave-0 tasks are done, so the writer's dependencies are met: the marker alone decides.
  inProject({ markers: { 1: 'x', 3: '~' }, evidence: ['1', '2'], outputs: DRIFTED_OUTPUTS }, (dir) => {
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
},
  "an unknown specification is E_SPEC_NOT_FOUND and a missing name is E_USAGE": () => {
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
},
  "a scaffold directory is not a specification, even when it holds a tasks.md": () => {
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
},
});



cases("a directory that holds no artifact is not a specification (+2)", {
  "a directory that holds no artifact is not a specification": () => {
  inProject({}, (dir) => {
    const empty = path.join(dir, 'specs', 'empty');
    mkdirSync(empty, { recursive: true });
    writeFileSync(path.join(empty, 'README.md'), 'not a specification artifact\n');

    const result = cli(dir, ['plan', 'empty']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(result.stdout, '');
  });
},
  "the command writes nothing, on a success and on a refusal alike": () => {
  inProject({ outputs: [OWNER_OUTPUT, ...DRIFTED_OUTPUTS] }, (dir) => {
    const before = listing(dir);

    assert.equal(cli(dir, ['plan', 'demo']).status, 0);
    assert.equal(cli(dir, ['plan', 'demo', '--json']).status, 0);
    assert.equal(cli(dir, ['plan', 'absent']).status, 2);

    assert.deepEqual(listing(dir), before);
  });
},
  "a light plan is built from its two-task graph, not from the brief title": () => {
  inBriefProject({}, (dir) => {
    const result = cli(dir, ['plan', 'briefed']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, [
      'wave 0',
      '1 open wave 0 blocked-by none Carry the query string',
      'wave 1',
      '2 open wave 1 blocked-by 1 Keep the target parameter',
      'next: 1',
      '',
    ].join('\n'));

    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'plan');
    assert.equal(payload.spec, 'specs/briefed');
    assert.deepEqual(payload.waves, [0, 1]);
    assert.deepEqual(payload.tasks.map((task) => task.number), [1, 2]);
    assert.deepEqual(payload.tasks.map((task) => task.wave), [0, 1]);
    assert.deepEqual(payload.tasks.map((task) => task.state), ['open', 'open']);
    assert.deepEqual(payload.tasks.map((task) => task.title), [
      'Carry the query string',
      'Keep the target parameter',
    ]);
    assert.ok(
      !payload.tasks.some((task) => task.title.includes('keep the query string across a redirect')),
      'the brief title is no task',
    );
    assert.equal(payload.next, '1');
    assert.deepEqual(payload.drifted, []);
    assert.deepEqual(validate('plan', payload), { ok: true });
  });
},
});


// The light lane: one brief, one plan, and the heavy plan untouched beside it.


cases("a light plan carries its marker state and hands out the first open task in wave order (+2)", {
  "a light plan carries its marker state and hands out the first open task in wave order": () => {
  inBriefProject({ markers: { 1: 'x' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.deepEqual(payload.tasks.map((task) => task.state), ['done', 'open']);
    assert.equal(payload.next, '2');
  });

  inBriefProject({ markers: { 1: 'x', 2: '~' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.next, null, 'a claimed task is never handed out again');
  });
},
  "a light task whose dependency is still open is never next": () => {
  // Task 2 waits for task 1, so a claimed task 1 must never leave task 2 on offer while the row
  // itself carries `blockedBy: [1]`: the payload would contradict itself and a dispatcher would
  // start dependent work early.
  inBriefProject({ markers: { 1: '~' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(byNumber.get(2).blockedBy, [1]);
    assert.equal(payload.next, null);
  });

  inBriefProject({ markers: { 1: ' ' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.next, '1', 'the first eligible task is the answer');
  });

  inBriefProject({ markers: { 1: 'x' } }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.next, '2', 'a finished dependency releases the task that waited for it');
  });

  // A manual block is never moved by the tool, so it never holds the task that waits for it back.
  inBriefProject({
    tasks: lightTasksText().replace('- [ ] 1. Carry', '- [ ] [M] 1. Carry'),
  }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.next, '2');
  });
},
  "a light task the graph assigns nowhere is still handed out": () => {
  inBriefProject({
    markers: { 1: 'x', 2: 'x' },
    tasks: `${lightTasksText({ 1: 'x', 2: 'x' })}
- [ ] 3. Unassigned work
  - Files: \`src/extra.js\`
  - Outputs: \`src/extra.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
`,
  }, (dir) => {
    // The payload schema declares `wave` an integer, so a text-form plan is the carrier for a task
    // the graph assigns nowhere — exactly as the heavy lane documents.
    const result = cli(dir, ['plan', 'briefed']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^wave none$/m);
    assert.match(result.stdout, /^3 open wave none blocked-by none Unassigned work$/m);
    assert.match(result.stdout, /^next: 3$/m);
  });
},
});



cases("a light plan attaches the brief's declared set to the first block in wave order (+2)", {
  "a light plan attaches the brief's declared set to the first block in wave order": () => {
  const siblingTasks = `# Tasks: briefed

- [ ] 1. Carry the query string
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Keep the target parameter
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

- [ ] 3. Follow the pair
  - Files: \`src/follow.js\`
  - Outputs: \`src/follow.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.3_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]},{"id":1,"tasks":["3"]}]}
\`\`\`
`;

  // The brief's first block in wave order is 1; `briefed#2` joins it as 2, and `other#9` names
  // another specification, so it joins no list of this object.
  inBriefProject({ blockedBy: 'briefed#2, other#9', tasks: siblingTasks }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));
    assert.deepEqual(validate('plan', payload), { ok: true });

    assert.deepEqual(byNumber.get(1).blockedBy, [2]);
    assert.deepEqual(byNumber.get(1).blockedByOpen, [2]);
    assert.deepEqual(byNumber.get(2).blockedBy, []);
    assert.deepEqual(byNumber.get(2).blockedByOpen, []);
    assert.deepEqual(byNumber.get(3).blockedBy, [1, 2]);

    assert.deepEqual(payload.frontier, ['2']);
    assert.equal(payload.next, '2', 'the block its declared blocker holds is not handed out');
  });

  // A brief with no declared line declares nothing: block 1 is still the first answer.
  inBriefProject({ tasks: siblingTasks }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    assert.equal(payload.next, '1');
    assert.deepEqual(payload.frontier, ['1', '2']);
  });
},
  "the graph's listing order settles the carrier, and plan and check name the same block": () => {
  // Wave 0 lists 2 before 1 while the file writes 1 first: "the first block in wave order" is the
  // graph's own listing order, so the brief's declared set attaches to 2, not to the file's first.
  const reordered = `# Tasks: briefed

- [ ] 1. First in the file
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. First in the graph
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

- [ ] 3. Later
  - _Type: backend_
  - _Requirements: 1.3_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["2","1"]},{"id":1,"tasks":["3"]}]}
\`\`\`
`;

  inBriefProject({ blockedBy: 'briefed#1', tasks: reordered }, (dir) => {
    const payload = payloadOf(cli(dir, ['plan', 'briefed', '--json']));
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    assert.deepEqual(byNumber.get(2).blockedBy, [1], 'the graph lists 2 first in wave 0');
    assert.deepEqual(byNumber.get(1).blockedBy, [], 'the file lists 1 first, which is not the rule');
    assert.deepEqual(payload.frontier, ['1']);
  });

  // The checker reads the same carrier: declaring 1 on the brief is an ordinary blocker there, and
  // only 2 — the graph's first block of wave 0 — is the self edge.
  const tree = createMemoryTree({ 'specs/briefed/tasks.md': reordered });
  const findingsFor = (declared) => checkBlockedBy({
    text: reordered,
    spec: 'specs/briefed',
    tree,
    brief: briefText('open', declared),
  });
  assert.deepEqual(findingsFor('briefed#1'), []);
  assert.deepEqual(
    findingsFor('briefed#2').map((finding) => finding.code),
    ['TASK_BLOCKED_BY_SELF'],
  );
},
  "a light task carries the same keys as a heavy task": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-both-'));
  try {
    mkdirSync(path.join(dir, SPEC), { recursive: true });
    writeFileSync(path.join(dir, SPEC, 'tasks.md'), tasksText());
    mkdirSync(path.join(dir, LIGHT_SPEC), { recursive: true });
    writeFileSync(path.join(dir, LIGHT_SPEC, 'brief.md'), briefText('open'));
    writeFileSync(path.join(dir, LIGHT_SPEC, 'tasks.md'), lightTasksText());

    const heavy = payloadOf(cli(dir, ['plan', 'demo', '--json']));
    const light = payloadOf(cli(dir, ['plan', 'briefed', '--json']));

    assert.deepEqual(Object.keys(light.tasks[0]).sort(), Object.keys(heavy.tasks[0]).sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a heavy specification keeps the waves, the order and next of the heavy plan (+1)", {
  "a heavy specification keeps the waves, the order and next of the heavy plan": () => {
  // The proof that the light branch left the heavy path byte-identical: the same fixture as the
  // first case, asserted against its whole text form.
  inProject({ outputs: [OWNER_OUTPUT] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, [
      'wave 0',
      '1 ready wave 0 blocked-by none Owner review',
      '2 done wave 0 blocked-by none Base loader',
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
},
  "a heavy specification keeps the waves, the order and next of the heavy plan": () => {
  // The proof that the light branch left the heavy path byte-identical: the same fixture as the
  // first case, asserted against its whole text form.
  inProject({ outputs: [OWNER_OUTPUT] }, (dir) => {
    const result = cli(dir, ['plan', 'demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, [
      'wave 0',
      '1 ready wave 0 blocked-by none Owner review',
      '2 done wave 0 blocked-by none Base loader',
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
},
});

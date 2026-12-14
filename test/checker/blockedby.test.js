import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { checkBlockedBy } from '../../src/checker/blockedby.js';
import { createMemoryTree } from '../../src/tree.js';

// `code:line` pairs in report order, so a finding's file, line and code are all pinned.
function triples(findings) {
  return findings.map((finding) => `${finding.file}:${finding.line}:${finding.code}`);
}

function waves(json) {
  return `## Task Dependency Graph\n\n\`\`\`json\n${json}\n\`\`\`\n`;
}

cases("a declared blocker in a later wave is a forward edge (+2)", {
  "a declared blocker in a later wave is a forward edge": () => {
  const text = [
    '# Plan',
    '',
    '- [ ] 1. First',
    '  - _BlockedBy: 2_',
    '',
    '- [ ] 2. Second',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1"] }, { "id": 1, "tasks": ["2"] } ] }'),
  ].join('\n');

  // The forward edge is also a cycle through the wave order: task 2 already waits on task 1.
  assert.deepEqual(triples(checkBlockedBy({ text })), [
    'tasks.md:3:TASK_BLOCKED_BY_CYCLE',
    'tasks.md:3:TASK_BLOCKED_BY_FORWARD',
  ]);
},
  "a task that declares itself is critical": () => {
  const text = [
    '- [ ] 1. One',
    '  - _BlockedBy: 1_',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1"] } ] }'),
  ].join('\n');

  assert.deepEqual(triples(checkBlockedBy({ text })), ['tasks.md:1:TASK_BLOCKED_BY_SELF']);
},
  "two tasks that wait on each other are a cycle": () => {
  const text = [
    '- [ ] 1. One',
    '  - _BlockedBy: 2_',
    '- [ ] 2. Two',
    '  - _BlockedBy: 1_',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1", "2"] } ] }'),
  ].join('\n');

  const findings = checkBlockedBy({ text });
  assert.deepEqual(triples(findings), ['tasks.md:1:TASK_BLOCKED_BY_CYCLE']);
  assert.match(findings[0].message, /tasks 1, 2/);
},
});



cases("a cycle that runs through the wave order is one cycle and its forward edges (+2)", {
  "a cycle that runs through the wave order is one cycle and its forward edges": () => {
  const text = [
    '- [ ] 1. One',
    '  - _BlockedBy: 2_',
    '- [ ] 2. Two',
    '  - _BlockedBy: 3_',
    '- [ ] 3. Three',
    '  - _BlockedBy: 1_',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1"] }, { "id": 1, "tasks": ["2"] }, { "id": 2, "tasks": ["3"] } ] }'),
  ].join('\n');

  const findings = checkBlockedBy({ text });
  assert.deepEqual(triples(findings), [
    'tasks.md:1:TASK_BLOCKED_BY_CYCLE',
    'tasks.md:1:TASK_BLOCKED_BY_FORWARD',
    'tasks.md:3:TASK_BLOCKED_BY_FORWARD',
  ]);
  assert.match(findings[0].message, /tasks 1, 2, 3/);
},
  "a declared blocker that names no task is critical": () => {
  const text = [
    '- [ ] 1. One',
    '  - _BlockedBy: 9_',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1"] } ] }'),
  ].join('\n');

  assert.deepEqual(triples(checkBlockedBy({ text })), ['tasks.md:1:TASK_BLOCKED_BY_UNKNOWN']);
},
  "a brief blocked by an unknown specification is unknown": () => {
  const tree = createMemoryTree({ 'specs/demo/tasks.md': TASKS });
  const findings = checkBlockedBy({
    text: TASKS,
    spec: 'specs/demo',
    tree,
    brief: briefOf('store-admin#4_'),
  });

  assert.deepEqual(triples(findings), ['brief.md:7:TASK_BLOCKED_BY_UNKNOWN']);
},
});


// The light lane's half of the family: the brief's ids are read through the tree and never as task
// numbers of its own plan.
const PLAN = '- [ ] 1. One\n\n- [ ] 2. Two\n';
const TASKS = `${PLAN}\n${waves('{ "waves": [ { "id": 0, "tasks": ["1"] }, { "id": 1, "tasks": ["2"] } ] }')}`;

function briefOf(value) {
  return [
    '# Brief: a change',
    '',
    'State: open',
    '',
    'Questions: none — one command, one branch, nothing to ask.',
    '',
    `_BlockedBy: ${value}`,
    '',
    '## Behaviour',
  ].join('\n');
}


cases("a brief id that is not shaped <spec>#<task> is the same unknown finding (+2)", {
  "a brief id that is not shaped <spec>#<task> is the same unknown finding": () => {
  const tree = createMemoryTree({ 'specs/demo/tasks.md': TASKS });
  const findings = checkBlockedBy({
    text: TASKS,
    spec: 'specs/demo',
    tree,
    brief: briefOf('4_'),
  });

  assert.deepEqual(triples(findings), ['brief.md:7:TASK_BLOCKED_BY_UNKNOWN']);
},
  "a brief id that resolves to the block carrying the declared set is the self edge": () => {
  const tree = createMemoryTree({ 'specs/demo/tasks.md': TASKS });
  const findings = checkBlockedBy({
    text: TASKS,
    spec: 'specs/demo',
    tree,
    brief: briefOf('demo#1_'),
  });

  assert.deepEqual(triples(findings), ['brief.md:7:TASK_BLOCKED_BY_SELF']);
},
  "an edge the waves already imply and a brief id of another specification produce nothing": () => {
  const text = [
    '- [ ] 1. One',
    '- [ ] 2. Two',
    '  - _BlockedBy: 1_',
    '',
    waves('{ "waves": [ { "id": 0, "tasks": ["1"] }, { "id": 1, "tasks": ["2"] } ] }'),
  ].join('\n');
  const tree = createMemoryTree({
    'specs/demo/tasks.md': text,
    'specs/other/tasks.md': '- [ ] 2. Their task\n',
  });

  assert.deepEqual(
    checkBlockedBy({ text, spec: 'specs/demo', tree, brief: briefOf('other#2_') }),
    [],
  );
},
});



// The carrier inside one wave is the graph's own listing order, not the file's: wave 0 lists 2 before
// 1, so 2 carries the brief's declared set even though the file writes 1 first — the same block
// `plan` names (test/commands/plan.test.js, "the graph's listing order settles the carrier").
const REORDERED = [
  '- [ ] 1. First in the file',
  '- [ ] 2. First in the graph',
  '- [ ] 3. Later',
  '',
  waves('{ "waves": [ { "id": 0, "tasks": ["2", "1"] }, { "id": 1, "tasks": ["3"] } ] }'),
].join('\n');

test('the graph\'s listing order settles the carrier inside one wave', () => {
  const tree = createMemoryTree({ 'specs/demo/tasks.md': REORDERED });

  // 2 is the carrier: declaring it on the brief is the self edge, which only the graph's order finds.
  assert.deepEqual(
    triples(checkBlockedBy({ text: REORDERED, spec: 'specs/demo', tree, brief: briefOf('demo#2_') })),
    ['brief.md:7:TASK_BLOCKED_BY_SELF'],
  );

  // 1 is not the carrier, so its id is an ordinary resolved blocker and produces nothing.
  assert.deepEqual(
    checkBlockedBy({ text: REORDERED, spec: 'specs/demo', tree, brief: briefOf('demo#1_') }),
    [],
  );
});

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseTasks } from '../../src/markers.js';
import { parseGraph } from '../../src/checker/graph.js';
import { checkForward } from '../../src/checker/forward.js';
import { createMemoryTree } from '../../src/tree.js';

const REAL_TASKS = new URL('../../specs/speclevel-mvp/tasks.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-plan test skips with the missing path instead of failing the suite.
const LIVE_TASKS = (() => {
  try {
    return { text: readFileSync(REAL_TASKS, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/tasks.md' };
  }
})();

// One complete task block. The forward checker reads only the block's line,
// `Outputs:` and `Inputs:`; the rest keeps the fixture honest.
function block(number, outputs, inputs) {
  const list = (paths) => (paths.length === 0 ? 'none' : paths.map((path) => `\`${path}\``).join(', '));
  return [
    `- [ ] ${number}. Task ${number}`,
    `  - Files: \`src/task-${number}.js\``,
    `  - Outputs: ${list(outputs)}`,
    `  - Inputs: ${list(inputs)}`,
    '  - _Type: backend_',
    `  - _Requirements: ${number}.1_`,
    '  - _Tests: yes_',
  ].join('\n');
}

function doc(entries, graph) {
  const body = entries.map(([number, outputs, inputs]) => block(number, outputs, inputs)).join('\n\n');
  return [
    '# Plan',
    '',
    'Mode: stabilize',
    '',
    '## Tasks',
    '',
    body,
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    JSON.stringify(graph),
    '```',
    '',
  ].join('\n');
}

function only(findings) {
  assert.equal(findings.length, 1, `expected one finding, got ${JSON.stringify(findings)}`);
  return findings[0];
}

function lineOf(text, needle) {
  const at = text.indexOf(needle);
  assert.notEqual(at, -1, `fixture does not contain "${needle}"`);
  return text.slice(0, at).split('\n').length;
}

cases("an input another task outputs in a later wave is critical (+2)", {
  "an input another task outputs in a later wave is critical": () => {
  const text = doc(
    [
      [1, ['src/one.js'], ['src/out.js']],
      [2, ['src/out.js'], []],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );

  const finding = only(checkForward({ text }));
  assert.equal(finding.code, 'GRAPH_FORWARD_CONSUMPTION');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(text, '- [ ] 1.'));
  assert.match(finding.message, /task 2/);
  assert.match(finding.message, /wave 1/);
},
  "an input another task of the same wave outputs is critical without an after edge": () => {
  const text = doc(
    [
      [1, ['src/out.js'], []],
      [2, ['src/two.js'], ['src/out.js']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }] },
  );

  const finding = only(checkForward({ text }));
  assert.equal(finding.code, 'GRAPH_FORWARD_CONSUMPTION');
  assert.equal(finding.line, lineOf(text, '- [ ] 2.'));
},
  "the same wave is clean when the consumer is declared after the producer": () => {
  const text = doc(
    [
      [1, ['src/out.js'], []],
      [2, ['src/two.js'], ['src/out.js']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }], after: { 2: ['1'] } },
  );

  assert.deepEqual(checkForward({ text }), []);
  // The object form of the contract is equivalent to the text form.
  const tasks = parseTasks(text);
  const graph = parseGraph(text);
  assert.deepEqual(checkForward({ tasks, graph }), []);
},
});



cases("an input no task outputs is unowned and warned without a tree (+2)", {
  "an input no task outputs is unowned and warned without a tree": () => {
  const text = doc(
    [
      [1, ['src/out.js'], []],
      [2, ['src/two.js'], ['src/ghost.js']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }] },
  );

  const finding = only(checkForward({ text }));
  assert.equal(finding.code, 'GRAPH_UNOWNED_INPUT');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.line, lineOf(text, '- [ ] 2.'));
},
  "an input the tree provides is owned and clean": () => {
  const text = doc(
    [
      [1, ['src/out.js'], []],
      [2, ['src/two.js'], ['src/ghost.js']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }] },
  );

  const tree = createMemoryTree({ 'src/ghost.js': '' });
  assert.deepEqual(checkForward({ text, tree }), []);
},
  "a directory covers the paths beneath it in either direction": () => {
  const outputDirectory = doc(
    [
      [1, ['src/checker/'], []],
      [2, ['src/two.js'], ['src/checker/tasks.js']],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );
  assert.deepEqual(checkForward({ text: outputDirectory }), []);

  const inputDirectory = doc(
    [
      [1, ['lib/deep/file.js'], []],
      [2, ['src/two.js'], ['lib/']],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );
  assert.deepEqual(checkForward({ text: inputDirectory }), []);
},
});



cases("a path that exists at base is available from wave 0 (+4)", {
  "a path that exists at base is available from wave 0": () => {
  const text = doc(
    [
      [1, ['src/one.js'], ['src/item.ts']],
      [2, ['src/item.ts'], []],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );
  const tree = createMemoryTree({ 'src/item.ts': 'export const item = 1;\n' });
  assert.deepEqual(checkForward({ text, tree }), []);
},
  "a path absent from base still reports forward consumption": () => {
  const text = doc(
    [
      [1, ['src/one.js'], ['src/item.ts']],
      [2, ['src/item.ts'], []],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );
  const tree = createMemoryTree({ 'src/other.ts': '' });
  const finding = only(checkForward({ text, tree }));
  assert.equal(finding.code, 'GRAPH_FORWARD_CONSUMPTION');
},
  "the same wave is clean when the path exists at base": () => {
  const text = doc(
    [
      [1, ['src/item.ts'], []],
      [2, ['src/two.js'], ['src/item.ts']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }] },
  );
  const tree = createMemoryTree({ 'src/item.ts': '' });
  assert.deepEqual(checkForward({ text, tree }), []);

  const absent = only(checkForward({ text }));
  assert.equal(absent.code, 'GRAPH_FORWARD_CONSUMPTION');
},
  "a directory that exists at base covers the path beneath it": () => {
  const text = doc(
    [
      [1, ['src/one.js'], ['src/items/']],
      [2, ['src/items/new.ts'], []],
    ],
    { waves: [{ id: 0, tasks: ['1'] }, { id: 1, tasks: ['2'] }] },
  );
  const tree = createMemoryTree({ 'src/items/existing.ts': '' });
  assert.deepEqual(checkForward({ text, tree }), []);
},
});

test('a task consuming its own output is not a finding', () => {
  const text = doc([[1, ['src/self.js'], ['src/self.js']]], { waves: [{ id: 0, tasks: ['1'] }] });
  assert.deepEqual(checkForward({ text }), []);
});

// The two `after` edges `25 <- 24` and `35 <- 34` are what keep the plan
// self-consistent: without them task 25 consumes task 24's output in the same
// wave, and task 35 consumes task 34's, both without an ordering edge. The
// graph is not handed a tree here, so unowned inputs are expected and warned
// separately; this test only pins the absence of forward consumption.
test('the real specification has no forward consumption', { skip: LIVE_TASKS.missing || false }, () => {
  const text = LIVE_TASKS.text;
  const tasks = parseTasks(text);
  const graph = parseGraph(text);
  const codes = checkForward({ text, tasks, graph }).map(({ code }) => code);

  assert.ok(
    !codes.includes('GRAPH_FORWARD_CONSUMPTION'),
    `unexpected forward consumption: ${JSON.stringify(codes)}`,
  );
});

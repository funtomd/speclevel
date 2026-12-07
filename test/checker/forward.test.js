import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseTasks } from '../../src/markers.js';
import { parseGraph } from '../../src/checker/graph.js';
import { checkForward } from '../../src/checker/forward.js';
import { createMemoryTree } from '../../src/tree.js';

const REAL_TASKS = new URL('../../specs/speclevel-mvp/tasks.md', import.meta.url);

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

test('an input another task outputs in a later wave is critical', () => {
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
});

test('an input another task of the same wave outputs is critical without an after edge', () => {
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
});

test('the same wave is clean when the consumer is declared after the producer', () => {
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
});

test('an input no task outputs is unowned and warned without a tree', () => {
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
});

test('an input the tree provides is owned and clean', () => {
  const text = doc(
    [
      [1, ['src/out.js'], []],
      [2, ['src/two.js'], ['src/ghost.js']],
    ],
    { waves: [{ id: 0, tasks: ['1', '2'] }] },
  );

  const tree = createMemoryTree({ 'src/ghost.js': '' });
  assert.deepEqual(checkForward({ text, tree }), []);
});

test('a directory covers the paths beneath it in either direction', () => {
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
});

test('a task consuming its own output is not a finding', () => {
  const text = doc([[1, ['src/self.js'], ['src/self.js']]], { waves: [{ id: 0, tasks: ['1'] }] });
  assert.deepEqual(checkForward({ text }), []);
});

// The real specification contradicts its own Requirement 34.4 twice: task 25
// consumes an output of task 24 in the same wave with no `after` edge, and task
// 35 does the same to task 34. The commit body records both for the architect;
// adding `"25": ["24"]` and `"35": ["34"]` to the graph makes this expectation
// empty.
function treeForInputs(tasks) {
  const files = {};
  for (const number of tasks.order) {
    for (const input of tasks.items.get(number).inputs) {
      const path = input.replace(/\\/g, '/').replace(/\/+$/, '');
      if (path !== '') {
        files[path] = '';
      }
    }
  }
  return createMemoryTree(files);
}

test('the real specification trips on its two same-wave consumptions and nothing else', () => {
  const text = readFileSync(REAL_TASKS, 'utf8');
  const tasks = parseTasks(text);
  const graph = parseGraph(text);
  const findings = checkForward({ text, tasks, graph, tree: treeForInputs(tasks) });

  assert.deepEqual(
    findings.map(({ code, line }) => ({ code, line })),
    [
      { code: 'GRAPH_FORWARD_CONSUMPTION', line: lineOf(text, '- [ ] 25.') },
      { code: 'GRAPH_FORWARD_CONSUMPTION', line: lineOf(text, '- [ ] 35.') },
    ],
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseTasks } from '../../src/markers.js';
import { createMemoryTree } from '../../src/tree.js';
import { checkEvidence } from '../../src/checker/evidence.js';

const REAL_TASKS = new URL('../../specs/speclevel-mvp/tasks.md', import.meta.url);

// One complete task block; the checker reads the marker, the line, `Outputs:`
// and the manual flag, and the rest keeps the fixture honest.
function block(number, marker, options = {}) {
  const outputs = Array.isArray(options.outputs) ? options.outputs : [];
  const list = outputs.length === 0 ? 'none' : outputs.map((path) => `\`${path}\``).join(', ');
  const title = options.manual === true ? `[M] Task ${number}` : `Task ${number}`;
  return [
    `- [${marker}] ${number}. ${title}`,
    `  - Files: \`src/task-${number}.js\``,
    `  - Outputs: ${list}`,
    '  - Inputs: none',
    '  - _Type: backend_',
    `  - _Requirements: ${number}.1_`,
    '  - _Tests: yes_',
  ].join('\n');
}

function plan(...blocks) {
  return `${blocks.join('\n\n')}\n`;
}

function evidenceReader(records = {}) {
  return (number) => records[number] ?? null;
}

function treeOf(paths) {
  return createMemoryTree(Object.fromEntries(paths.map((path) => [path, true])));
}

function lineOf(text, needle) {
  const at = text.indexOf(needle);
  assert.notEqual(at, -1, `fixture does not contain "${needle}"`);
  return text.slice(0, at).split('\n').length;
}

function only(findings) {
  assert.equal(findings.length, 1, `expected one finding, got ${JSON.stringify(findings)}`);
  return findings[0];
}

test('a done task without a record is TASK_EVIDENCE_MISSING at its line, at warn', () => {
  const text = plan(block(3, 'x'), block(4, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    readEvidence: evidenceReader({ 4: { task: '4' } }),
    specDir: 'specs/demo',
  });

  const finding = only(findings);
  assert.equal(finding.code, 'TASK_EVIDENCE_MISSING');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.file, 'evidence/3.json');
  assert.equal(finding.line, lineOf(text, '- [x] 3.'));
  assert.match(finding.message, /specs\/demo\/evidence\/3\.json/);
});

test('an open or claimed task whose every output exists is TASK_ALREADY_IMPLEMENTED', () => {
  const text = plan(
    block(1, ' ', { outputs: ['src/a.js', 'src/b.js'] }),
    block(2, '~', { outputs: ['src/c.js'] }),
  );
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: treeOf(['src/a.js', 'src/b.js', 'src/c.js']),
  });

  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [
      ['TASK_ALREADY_IMPLEMENTED', 'tasks.md', lineOf(text, '- [ ] 1.'), 'warn'],
      ['TASK_ALREADY_IMPLEMENTED', 'tasks.md', lineOf(text, '- [~] 2.'), 'warn'],
    ],
  );
});

test('one output still missing leaves the open task alone', () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js', 'src/b.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/a.js']) });
  assert.deepEqual(findings, []);
});

test('Outputs: none never counts as already implemented', () => {
  const text = plan(block(1, ' ', { outputs: [] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/task-1.js']) });
  assert.deepEqual(findings, []);
});

test('a manual task is exempt from both codes', () => {
  const text = plan(
    block(1, 'x', { manual: true }),
    block(2, ' ', { manual: true, outputs: ['src/a.js'] }),
  );
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: treeOf(['src/a.js']),
    readEvidence: evidenceReader(),
  });
  assert.deepEqual(findings, []);
});

test('without a tree the drift finding cannot fire', () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), readEvidence: evidenceReader() });
  assert.deepEqual(findings, []);
});

test('without an evidence reader a done task is not reported', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf([]) });
  assert.deepEqual(findings, []);
});

test('findings are ordered by file, line and code, one per task per code', () => {
  const text = plan(
    block(9, 'x'),
    block(10, 'x'),
    block(11, ' ', { outputs: ['src/a.js', 'src/b.js'] }),
  );
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: treeOf(['src/a.js', 'src/b.js']),
    readEvidence: evidenceReader(),
  });

  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.line}:${finding.code}`),
    [
      `evidence/10.json:${lineOf(text, '- [x] 10.')}:TASK_EVIDENCE_MISSING`,
      `evidence/9.json:${lineOf(text, '- [x] 9.')}:TASK_EVIDENCE_MISSING`,
      `tasks.md:${lineOf(text, '- [ ] 11.')}:TASK_ALREADY_IMPLEMENTED`,
    ],
  );
});

test('the real plan reports open tasks whose outputs all exist', () => {
  const text = readFileSync(REAL_TASKS, 'utf8');
  const tasks = parseTasks(text);
  const outputs = [];
  for (const number of tasks.order) {
    outputs.push(...tasks.items.get(number).outputs);
  }

  const findings = checkEvidence({
    tasks,
    tree: treeOf(outputs),
    readEvidence: () => ({ task: '' }),
  });

  assert.ok(findings.length > 0, 'the plan has open work whose outputs already exist');
  assert.ok(findings.every((finding) => finding.code === 'TASK_ALREADY_IMPLEMENTED'));
  for (const finding of findings) {
    assert.ok(tasks.byLine.has(finding.line), `finding is not on a task line: ${finding.line}`);
  }
});

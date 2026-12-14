import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseTasks } from '../../src/markers.js';
import { createMemoryTree } from '../../src/tree.js';
import { checkEvidence } from '../../src/checker/evidence.js';
import { addSpecResult, createReport, sortReport } from '../../src/findings.js';
import { renderText } from '../../src/render/text.js';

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

// One complete task block; the checker reads the marker, the line, `Outputs:`,
// `Modifies:` and the manual flag, and the rest keeps the fixture honest.
function block(number, marker, options = {}) {
  const outputs = Array.isArray(options.outputs) ? options.outputs : [];
  const list = outputs.length === 0 ? 'none' : outputs.map((path) => `\`${path}\``).join(', ');
  const title = options.manual === true ? `[M] Task ${number}` : `Task ${number}`;
  const lines = [
    `- [${marker}] ${number}. ${title}`,
    `  - Files: \`src/task-${number}.js\``,
    `  - Outputs: ${list}`,
  ];
  if (Array.isArray(options.modifies)) {
    lines.push(`  - Modifies: ${options.modifies.map((path) => `\`${path}\``).join(', ')}`);
  }
  lines.push(
    '  - Inputs: none',
    '  - _Type: backend_',
    `  - _Requirements: ${number}.1_`,
    '  - _Tests: yes_',
  );
  return lines.join('\n');
}

function plan(...blocks) {
  return `${blocks.join('\n\n')}\n`;
}

function evidenceReader(records = {}) {
  return (number) => records[number] ?? null;
}

function treeOf(paths) {
  // Every path is a real file, never a directory marker: `exists` must prove a
  // file, since that is what the drift finding is about.
  return createMemoryTree(
    Object.fromEntries(paths.map((path) => [path, '// fixture: existence is all that matters\n'])),
  );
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

cases("a done task without a record is TASK_EVIDENCE_MISSING on its line, at warn (+2)", {
  "a done task without a record is TASK_EVIDENCE_MISSING on its line, at warn": () => {
  const text = plan(block(3, 'x'), block(4, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    readEvidence: evidenceReader({ 4: { task: '4' } }),
    specDir: 'specs/demo',
  });

  const finding = only(findings);
  assert.equal(finding.code, 'TASK_EVIDENCE_MISSING');
  assert.equal(finding.severity, 'warn');
  // The claim is the marker, so the finding is filed where the marker stands;
  // the absent record is named in the message, not used as the location.
  assert.equal(finding.file, 'tasks.md');
  assert.equal(finding.line, lineOf(text, '- [x] 3.'));
  assert.match(finding.message, /specs\/demo\/evidence\/3\.json/);
},
  "an open task whose every output exists is TASK_ALREADY_IMPLEMENTED; a claim is not open": () => {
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
    [['TASK_ALREADY_IMPLEMENTED', 'tasks.md', lineOf(text, '- [ ] 1.'), 'info']],
  );
},
  "one output still missing leaves the open task alone": () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js', 'src/b.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/a.js']) });
  assert.deepEqual(findings, []);
},
});



cases("Outputs: none never counts as already implemented (+2)", {
  "Outputs: none never counts as already implemented": () => {
  const text = plan(block(1, ' ', { outputs: [] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/task-1.js']) });
  assert.deepEqual(findings, []);
},
  "a manual task is exempt from both codes": () => {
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
},
  "without a tree the drift finding cannot fire": () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), readEvidence: evidenceReader() });
  assert.deepEqual(findings, []);
},
});



cases("without an evidence reader a done task is not reported (+2)", {
  "without an evidence reader a done task is not reported": () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf([]) });
  assert.deepEqual(findings, []);
},
  "findings come out in line order, one per task per code": () => {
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
      `tasks.md:${lineOf(text, '- [x] 9.')}:TASK_EVIDENCE_MISSING`,
      `tasks.md:${lineOf(text, '- [x] 10.')}:TASK_EVIDENCE_MISSING`,
      `tasks.md:${lineOf(text, '- [ ] 11.')}:TASK_ALREADY_IMPLEMENTED`,
    ],
  );
},
  "the renderer says TASK_ALREADY_IMPLEMENTED once for the tasks that trigger it": () => {
  const text = plan(
    block(1, ' ', { outputs: ['src/a.js'] }),
    block(2, ' ', { outputs: ['src/b.js'] }),
    block(3, ' ', { outputs: ['src/c.js'] }),
  );
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/a.js', 'src/b.js']) });

  assert.equal(findings.length, 2, 'the missing output keeps task 3 out');

  const report = createReport('0.0.0');
  addSpecResult(report, 'specs/x', findings, { tasks: 3 });
  sortReport(report);

  const printed = renderText(report)
    .split('\n')
    .filter((line) => line.includes('TASK_ALREADY_IMPLEMENTED'));
  assert.deepEqual(printed, [
    `tasks.md:${lineOf(text, '- [ ] 1.')} TASK_ALREADY_IMPLEMENTED 2 tasks declare outputs that already exist`,
  ]);
},
});


test('the real plan reports every open task whose outputs all exist, and nothing else', { skip: LIVE_TASKS.missing || false }, () => {
  const text = LIVE_TASKS.text;
  const tasks = parseTasks(text);
  const outputs = [];
  for (const number of tasks.order) {
    outputs.push(...tasks.items.get(number).outputs);
  }

  const tree = treeOf(outputs);
  const findings = checkEvidence({
    tasks,
    tree,
    readEvidence: () => ({ task: '' }),
  });

  assert.ok(findings.every((finding) => finding.code === 'TASK_ALREADY_IMPLEMENTED'));

  // The expectation is per open task, not a count: a plan with no open work, or
  // open work that writes nothing, drifts in no way, so the set may be empty.
  const expected = [];
  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task.marker !== ' ' || task.manual === true || task.outputs.length === 0) {
      continue;
    }
    if (task.outputs.every((output) => tree.exists(output))) {
      expected.push(task.line);
    }
  }

  assert.deepEqual(findings.map((finding) => finding.line), expected);
  for (const finding of findings) {
    assert.ok(tasks.byLine.has(finding.line), `finding is not on a task line: ${finding.line}`);
  }
});

// A contract symbol has a user only when a closed task's evidence files use it: the declaration in
// the contract itself proves nothing.
const SYMBOL_CONTRACT = [
  '# Contract: core',
  '',
  '## Interface',
  '',
  '```js',
  'export function count(state) {',
  '  return state.items.length;',
  '}',
  '```',
  '',
  '## Inputs',
  '',
  '| Input | Type | Meaning |',
  '| --- | --- | --- |',
  '| `state` | object | the state |',
  '',
  '## Outputs',
  '',
  'A number.',
  '',
  '## Errors',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_EMPTY` | empty |',
  '',
].join('\n');

function symbolTree(files) {
  return createMemoryTree(files);
}

test('a contract method no closed task file uses is CONTRACT_SYMBOL_UNUSED at warn', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'export function print(input) { return input; }\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [['CONTRACT_SYMBOL_UNUSED', 'contracts/core.md', 6, 'warn']],
  );
});

test('a contract method a closed task file uses produces no CONTRACT_SYMBOL_UNUSED', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'export function count(state) { return state.items.length; }\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(findings, []);
});

// The checker keeps one finding per task; only the text renderer collapses them. A task with an output
// that does not exist contributes nothing, so the count names the tasks it actually applies to.

// A task that changes an existing file says so on `Modifies:`. The file being there is then the
// starting state of the task, not proof that its work is already done.
cases("a task that declares it modifies its output is not TASK_ALREADY_IMPLEMENTED (+2)", {
  "a task that declares it modifies its output is not TASK_ALREADY_IMPLEMENTED": () => {
  const text = plan(
    block(1, ' ', { outputs: ['src/a.js', 'src/b.js'], modifies: ['src/a.js', 'src/b.js'] }),
    block(2, ' ', { outputs: ['src/c.js'], modifies: ['src/c.js'] }),
  );
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: treeOf(['src/a.js', 'src/b.js', 'src/c.js']),
  });
  assert.deepEqual(findings, []);
},
  "a Modifies: line naming something else keeps the finding on the outputs it creates": () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js'], modifies: ['src/elsewhere.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/a.js']) });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.line]),
    [['TASK_ALREADY_IMPLEMENTED', lineOf(text, '- [ ] 1.')]],
  );
},
  "one modified output still leaves an output that is missing alone": () => {
  const text = plan(block(1, ' ', { outputs: ['src/a.js', 'src/b.js'], modifies: ['src/a.js'] }));
  const findings = checkEvidence({ tasks: parseTasks(text), tree: treeOf(['src/a.js']) });
  assert.deepEqual(findings, []);
},
});

test('a contract symbol for a task that is not closed yet is not CONTRACT_SYMBOL_UNUSED', () => {
  const text = [
    '- [x] 1. Print the answer',
    '  - Files: `src/demo.js`',
    '  - Outputs: `src/demo.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: yes_',
    '',
    '- [ ] 2. Add the later symbol',
    '  - Files: `contracts/core.md`, `src/later.js`',
    '  - Outputs: `src/later.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    '  - _Requirements: 1.2_',
    '  - _Tests: yes_',
    '',
  ].join('\n');
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'export function print(input) { return input; }\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(findings, []);
});

test('a contract symbol called with call syntax in a closed task file produces no CONTRACT_SYMBOL_UNUSED', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'const total = count(state);\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(findings, []);
});

test('a contract symbol whose name is only mentioned, never called, is CONTRACT_SYMBOL_UNUSED', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'const ref = count;\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [['CONTRACT_SYMBOL_UNUSED', 'contracts/core.md', 6, 'warn']],
  );
});

test('a contract symbol called only as a property, obj.count(, is used', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'src/demo.js': 'obj.count(state);\n' }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/demo.js'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(findings, []);
});

test('a contract declaration line in the contract file does not count as a call', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({ 'contracts/core.md': SYMBOL_CONTRACT }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['contracts/core.md'] } }),
    contracts: [{ file: 'contracts/core.md', text: SYMBOL_CONTRACT }],
  });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [['CONTRACT_SYMBOL_UNUSED', 'contracts/core.md', 6, 'warn']],
  );
});

test('the same three-literal set in two source files is one DUPLICATE_LITERAL_SET warning', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({
      'src/a.js': "const PRIORITIES = ['high', 'medium', 'low'];\n",
      'src/b.js': "const PRIORITIES = ['low', 'high', 'medium'];\n",
    }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/a.js', 'src/b.js'] } }),
  });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [['DUPLICATE_LITERAL_SET', 'src/b.js', 1, 'warn']],
  );
});

test('a literal set repeated between a source file and a spec file produces nothing', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({
      'src/a.js': "const PRIORITIES = ['high', 'medium', 'low'];\n",
      'src/a.spec.js': "const PRIORITIES = ['high', 'medium', 'low'];\n",
    }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/a.js', 'src/a.spec.js'] } }),
  });
  assert.deepEqual(findings, []);
});

test('a two-literal set shared by two source files produces nothing', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({
      'src/a.js': "const PAIR = ['high', 'low'];\n",
      'src/b.js': "const PAIR = ['high', 'low'];\n",
    }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/a.js', 'src/b.js'] } }),
  });
  assert.deepEqual(findings, []);
});

test('the same error code in two source files is one DUPLICATE_ERROR_CODE warning', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({
      'src/a.js': "export const A = 'E_DUPLICATE';\n",
      'src/b.js': "export const B = 'E_DUPLICATE';\n",
    }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/a.js', 'src/b.js'] } }),
  });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [['DUPLICATE_ERROR_CODE', 'src/b.js', 1, 'warn']],
  );
});

test('an error code repeated between a source file and a spec file produces nothing', () => {
  const text = plan(block(1, 'x'));
  const findings = checkEvidence({
    tasks: parseTasks(text),
    tree: symbolTree({
      'src/a.js': "export const A = 'E_DUPLICATE';\n",
      'src/a.spec.js': "export const B = 'E_DUPLICATE';\n",
    }),
    readEvidence: evidenceReader({ 1: { task: '1', files: ['src/a.js', 'src/a.spec.js'] } }),
  });
  assert.deepEqual(findings, []);
});

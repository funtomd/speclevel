// The evidence mode: a specification declares in the frontmatter of its primary artifact whether a
// named test is a hard requirement (`required`) or may be written by a later task (`optional`). The
// guarantee both modes keep is that every criterion names a proof; what changes is the severity of a
// written test that is not there yet, and whether `_Tests:` and the `Testing`/`Seams` sections are
// required. An absent field reads as `optional`, exactly as a specification written before the mode
// existed must keep passing.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkArchitecture } from '../../src/checker/architecture.js';
import { checkBrief } from '../../src/checker/brief.js';
import { checkIntent } from '../../src/checker/intent.js';
import { checkTasks } from '../../src/checker/tasks.js';
import { checkTree } from '../../src/checker/index.js';
import { EVIDENCE_MODES, evidenceMode } from '../../src/frontmatter.js';
import { createMemoryTree } from '../../src/tree.js';
import { run } from '../../src/commands/check.js';

const INTENT = `---
status: grilled
updated: 2026-12-07
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing beyond it.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN it runs THEN it SHALL print the answer (check: test/demo.test.js > the answer).
`;

function withField(text, line) {
  const next = text.replace('status: grilled', `status: grilled\n${line}`);
  assert.notEqual(next, text, `the field "${line}" did not apply`);
  return next;
}

const MISSING_FILE = INTENT.replace('test/demo.test.js', 'test/missing.test.js');
const MISSING_FRAGMENT = INTENT.replace('> the answer', '> a test nobody wrote');
const NO_PROOF = INTENT.replace(/ \(check: [^)]*\)/, '');

const OBSERVABLE = INTENT.replace(
  '(check: test/demo.test.js > the answer)',
  '(observable: the answer is printed to the terminal)',
);

const TREE = createMemoryTree({
  'specs/demo/intent.md': INTENT,
  'test/demo.test.js': "test('the answer', () => {});\n",
});

const pairs = (findings, code) => findings
  .filter((finding) => finding.code === code)
  .map((finding) => [finding.code, finding.severity, finding.line]);

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `line "${needle}" is absent`);
  return index + 1;
}

// The architecture file with four sections: no `Testing` and no `Seams`. `Verification` is present,
// because a heavy architecture owes it in either evidence mode.
const ARCHITECTURE = `# Architecture: demo

## Components

One module.

## Data Model

No stored data.

## Error Model

One code.

## Verification

npm test proves the answer is printed before every merge.

## CLI Surface

One command.
`;

const TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer.
  - _Type: backend_
  - _Requirements: 1.1_
`;

const BRIEF = `---
kind: light
type: change
status: grilled
---

# Brief: one answer

State: open
Questions: none \u2014 the change is one line.

## Behaviour

One answer is printed.

## Acceptance

1. WHEN the command runs THE TOOL SHALL print the answer (observable: the answer line appears).

## Out of Scope

- Stored state.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

// One checker over one artifact, with the mode read from the primary artifact beside it.
function checkArtifact(files, artifact) {
  const { report } = checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree: createMemoryTree(files), artifact },
  });
  return report.checked[0].findings;
}

cases("the frontmatter reader defaults an absent mode to optional and reports an unknown value (+2)", {
  "the frontmatter reader defaults an absent mode to optional and reports an unknown value": () => {
  assert.deepEqual(EVIDENCE_MODES, ['required', 'optional']);
  assert.deepEqual(evidenceMode(INTENT), { mode: 'optional', value: null, line: null });
  assert.equal(evidenceMode(withField(INTENT, 'evidence: required')).mode, 'required');
  assert.deepEqual(evidenceMode(withField(INTENT, 'evidence: sometimes')), {
    mode: 'optional',
    value: 'sometimes',
    line: 3,
  });
},
  "optional: an observable is a proof and a criterion with no proof is still critical": () => {
  assert.deepEqual(checkIntent({ text: OBSERVABLE, evidence: 'optional' }), []);
  assert.deepEqual(pairs(checkIntent({ text: NO_PROOF, evidence: 'optional' }), 'INTENT_AC_UNTESTABLE'), [
    ['INTENT_AC_UNTESTABLE', 'critical', lineOf(NO_PROOF, '1. WHEN')],
  ]);

  // The empty observable is not a proof either.
  const empty = INTENT.replace('(check: test/demo.test.js > the answer)', '(observable: )');
  assert.deepEqual(pairs(checkIntent({ text: empty, evidence: 'optional' }), 'INTENT_AC_UNTESTABLE'), [
    ['INTENT_AC_UNTESTABLE', 'critical', lineOf(empty, '1. WHEN')],
  ]);
},
  "a check whose file or fragment is missing is critical in both optional and required modes": () => {
  for (const [text, code] of [
    [MISSING_FILE, 'INTENT_CHECK_FILE_MISSING'],
    [MISSING_FRAGMENT, 'INTENT_CHECK_TEST_MISSING'],
  ]) {
    for (const mode of ['optional', 'required']) {
      assert.deepEqual(pairs(checkIntent({ text, tree: TREE, evidence: mode }), code), [
        [code, 'critical', lineOf(text, '1. WHEN')],
      ], mode);
    }
  }
},
});



cases("optional: a task without _Tests: passes, required keeps TASK_NO_TESTS critical (+2)", {
  "optional: a task without _Tests: passes, required keeps TASK_NO_TESTS critical": () => {
  assert.deepEqual(pairs(checkTasks({ text: TASKS, requirementNumbers: ['1'], evidence: 'optional' }), 'TASK_NO_TESTS'), []);
  assert.deepEqual(pairs(checkTasks({ text: TASKS, requirementNumbers: ['1'], evidence: 'required' }), 'TASK_NO_TESTS'), [
    ['TASK_NO_TESTS', 'critical', 3],
  ]);
},
  "a _Tests: value outside yes, no and mvp is TASK_NO_TESTS in either mode; a placeholder is not": () => {
  const illegal = TASKS.replace('  - _Requirements: 1.1_', '  - _Requirements: 1.1_\n  - _Tests: maybe_');
  for (const evidence of ['optional', 'required']) {
    assert.deepEqual(
      pairs(checkTasks({ text: illegal, requirementNumbers: ['1'], evidence }), 'TASK_NO_TESTS'),
      [['TASK_NO_TESTS', 'critical', 3]],
      `evidence: ${evidence}`,
    );
  }

  const placeholder = TASKS.replace('  - _Requirements: 1.1_', '  - _Requirements: 1.1_\n  - _Tests: TBD_');
  for (const evidence of ['optional', 'required']) {
    assert.deepEqual(
      pairs(checkTasks({ text: placeholder, requirementNumbers: ['1'], evidence }), 'TASK_NO_TESTS'),
      [],
      `an unanswered slot is not an illegal value (evidence: ${evidence})`,
    );
  }
},
  "optional: a heavy architecture without Testing and Seams passes, required demands both": () => {
  const tree = createMemoryTree({});
  assert.deepEqual(
    checkArchitecture({ text: ARCHITECTURE, tree, dir: 'specs/x', declared: 'heavy', evidence: 'optional' }),
    [],
  );
  assert.deepEqual(
    checkArchitecture({ text: ARCHITECTURE, tree, dir: 'specs/x', declared: 'heavy', evidence: 'required' })
      .map((finding) => [finding.code, finding.message]),
    [
      ['ARCH_MISSING_SECTION', 'architecture.md has no "Testing" section'],
      ['ARCH_MISSING_SECTION', 'architecture.md has no "Seams" section'],
    ],
  );
},
});



cases("the light lane takes any proof too, and a brief item with none is critical (+2)", {
  "the light lane takes any proof too, and a brief item with none is critical": () => {
  assert.deepEqual(checkBrief({ text: BRIEF, file: 'brief.md' }), []);

  const noProof = BRIEF.replace('(observable: the answer line appears)', '');
  assert.deepEqual(
    checkBrief({ text: noProof, file: 'brief.md' })
      .filter((finding) => finding.code === 'BRIEF_AC_UNTESTABLE')
      .map((finding) => [finding.code, finding.severity]),
    [['BRIEF_AC_UNTESTABLE', 'critical']],
  );
},
  "the pipeline reads the mode from intent.md: a missing check proof is critical in either mode": () => {
  const absent = checkArtifact({
    'specs/demo/intent.md': MISSING_FILE,
    'test/demo.test.js': '',
  }, 'intent');
  assert.deepEqual(pairs(absent, 'INTENT_CHECK_FILE_MISSING'), [
    ['INTENT_CHECK_FILE_MISSING', 'critical', lineOf(MISSING_FILE, '1. WHEN')],
  ]);

  const requiredText = withField(MISSING_FILE, 'evidence: required');
  const required = checkArtifact({
    'specs/demo/intent.md': requiredText,
    'test/demo.test.js': '',
  }, 'intent');
  assert.deepEqual(
    pairs(required, 'INTENT_CHECK_FILE_MISSING'),
    [['INTENT_CHECK_FILE_MISSING', 'critical', lineOf(requiredText, '1. WHEN')]],
  );
},
  "the pipeline drives TASK_NO_TESTS and ARCH_MISSING_SECTION from the mode it reads": () => {
  const tasks = checkArtifact({
    'specs/demo/intent.md': INTENT,
    'specs/demo/tasks.md': TASKS,
  }, 'tasks');
  assert.equal(tasks.some((finding) => finding.code === 'TASK_NO_TESTS'), false, 'optional drops the test line');

  const requiredTasks = checkArtifact({
    'specs/demo/intent.md': withField(INTENT, 'evidence: required'),
    'specs/demo/tasks.md': TASKS,
  }, 'tasks');
  assert.ok(requiredTasks.some((finding) => finding.code === 'TASK_NO_TESTS'));

  const architecture = checkArtifact({
    'specs/demo/intent.md': withField(INTENT, 'kind: heavy'),
    'specs/demo/architecture.md': ARCHITECTURE,
  }, 'architecture');
  assert.equal(architecture.some((finding) => finding.code === 'ARCH_MISSING_SECTION'), false);

  const requiredArchitecture = checkArtifact({
    'specs/demo/intent.md': withField(withField(INTENT, 'kind: heavy'), 'evidence: required'),
    'specs/demo/architecture.md': ARCHITECTURE,
  }, 'architecture');
  assert.equal(
    requiredArchitecture.filter((finding) => finding.code === 'ARCH_MISSING_SECTION').length,
    2,
  );
},
});



cases("an unknown mode is a finding on the primary artifact, and the run falls back to optional (+1)", {
  "an unknown mode is a finding on the primary artifact, and the run falls back to optional": () => {
  const unknownText = withField(MISSING_FILE, 'evidence: sometimes');
  const heavy = checkArtifact({
    'specs/demo/intent.md': unknownText,
    'test/demo.test.js': '',
  }, 'intent');
  assert.deepEqual(
    heavy.filter((finding) => finding.code === 'SCHEMA_INVALID').map((finding) => [finding.file, finding.line]),
    [['intent.md', lineOf(unknownText, 'evidence: sometimes')]],
  );
  assert.deepEqual(pairs(heavy, 'INTENT_CHECK_FILE_MISSING'), [
    ['INTENT_CHECK_FILE_MISSING', 'critical', lineOf(unknownText, '1. WHEN')],
  ]);

  const light = checkArtifact({
    'specs/demo/brief.md': withField(BRIEF, 'evidence: maybe'),
  }, 'brief');
  assert.deepEqual(
    light.filter((finding) => finding.code === 'SCHEMA_INVALID').map((finding) => finding.file),
    ['brief.md'],
    'the light lane reads brief.md as its primary artifact',
  );
},
  "--strict fails on an ordinary warning while the default mode passes it": async () => {
  const warningText = INTENT.replace('## Scope\n\nOne visible behaviour.\n\n', '');
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-evidence-'));
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), warningText);
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  writeFileSync(path.join(dir, 'test', 'demo.test.js'), "test('the answer', () => {});\n");

  const check = async (flags) => {
    const lines = [];
    const code = await run('check', ['specs/demo', '--only=intent', ...flags], {
      dir,
      json: true,
      out: (text) => lines.push(text),
    });
    const event = JSON.parse(lines[lines.length - 1]);
    return { code, report: event.report ?? event };
  };

  try {
    const relaxed = await check([]);
    assert.equal(relaxed.code, 0);
    assert.equal(relaxed.report.summary.critical, 0);
    assert.deepEqual(
      relaxed.report.checked[0].findings.map((finding) => [finding.code, finding.severity]),
      [['INTENT_NO_SCOPE', 'warn']],
    );

    const strict = await check(['--strict']);
    assert.equal(strict.code, 1, '--strict turns the warning into a failure');
    assert.deepEqual(strict.report.summary, relaxed.report.summary, 'the report keeps each level');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

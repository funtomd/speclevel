import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { checkStructure, parseStructureTable } from '../../src/checker/structure.js';

const SPEC_DIR = new URL('../../specs/speclevel-mvp/', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so a test driven by its frozen structure table skips with the missing path instead of failing.
const STRUCTURE_LIVE = (() => {
  try {
    const text = readFileSync(new URL('contracts/spec-format.md', SPEC_DIR), 'utf8');
    return { text, table: parseStructureTable(text), missing: null };
  } catch {
    return {
      text: null,
      table: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/spec-format.md',
    };
  }
})();

const STRUCTURE_TEXT = STRUCTURE_LIVE.text;
const STRUCTURE = STRUCTURE_LIVE.table;

// A tasks.md with one complete task and the graph block. The task header is
// line 3; the graph object is line 14.
const CLEAN_TASKS = [
  '## Tasks',
  '',
  '- [ ] 1. Do the thing',
  '  - Files: `src/a.js`',
  '  - Outputs: `src/a.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{ "waves": [ { "id": 0, "tasks": ["1"] } ] }',
  '```',
  '',
].join('\n');

// A contract with the four sections and one error row on line 21.
const CLEAN_CONTRACT = [
  '# Contract: demo',
  '',
  '## Interface',
  '',
  '`demo` reads a file.',
  '',
  '## Inputs',
  '',
  '| Input | Type |',
  '| --- | --- |',
  '| `path` | string |',
  '',
  '## Outputs',
  '',
  'A string.',
  '',
  '## Errors',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_DEMO` | the file is missing |',
].join('\n');

// One requirement whose single criterion carries no `(check: ...)`.
const INTENT_WITHOUT_CHECK = [
  '---',
  'status: grilled',
  'updated: 2026-12-01',
  'revision: 1',
  '---',
  '',
  '### Requirement 1: Something observable',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN x THEN y.',
].join('\n');

const CLEAN = [
  { file: 'tasks.md', text: CLEAN_TASKS },
  { file: 'contracts/demo.md', text: CLEAN_CONTRACT },
];

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

function pairs(findings) {
  return findings.map((finding) => [finding.code, finding.file, finding.line]);
}

test('parseStructureTable reads one row per artifact kind from the frozen table', { skip: STRUCTURE_LIVE.missing || false }, () => {
  assert.deepEqual(STRUCTURE.errors, []);
  assert.equal(STRUCTURE.kinds.length, 12);
  assert.deepEqual(STRUCTURE.kinds[0], {
    artifact: 'intent.md',
    block: 'frontmatter',
    required: ['`status`', '`updated`', '`revision`'],
    idForm: '',
  });
  assert.deepEqual(STRUCTURE.kinds.find((row) => row.block === 'task'), {
    artifact: 'tasks.md',
    block: 'task',
    required: [
      'marker',
      'number',
      'title',
      '`Files:`',
      '`Outputs:`',
      '`Inputs:`',
      '`_Type:`',
      '`_Requirements:`',
      '`_Tests:`',
    ],
    idForm: 'task:<n>',
  });
  assert.equal(STRUCTURE.kinds.find((row) => row.block === 'graph').idForm, 'graph');
  assert.equal(STRUCTURE.kinds.find((row) => row.block === 'interface').artifact, 'contracts/*.md');
});

test('parseStructureTable reports a missing heading and a missing table', () => {
  const absent = parseStructureTable('# Nothing here\n\ntext\n');
  assert.deepEqual(absent.kinds, []);
  assert.equal(absent.errors.length, 1);
  assert.match(absent.errors[0], /heading/);

  const noTable = parseStructureTable('### Block structure per artifact\n\nNo table.\n');
  assert.deepEqual(noTable.kinds, []);
  assert.equal(noTable.errors.length, 1);
  assert.match(noTable.errors[0], /table/);
});

test('a clean task, graph and contract produce no finding', { skip: STRUCTURE_LIVE.missing || false }, () => {
  assert.deepEqual(checkStructure({ files: CLEAN, structure: STRUCTURE }), []);
});

test('checkStructure accepts the raw table text as well as the parsed table', { skip: STRUCTURE_LIVE.missing || false }, () => {
  assert.deepEqual(checkStructure({ files: CLEAN, structure: STRUCTURE_TEXT }), []);
  assert.deepEqual(
    checkStructure({ files: CLEAN, structure: STRUCTURE_TEXT }),
    checkStructure({ files: CLEAN, structure: STRUCTURE }),
  );
});

test('a task missing _Tests is one BLOCK_MALFORMED at the task line carrying task:1', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const tasks = replaced(CLEAN_TASKS, '  - _Tests: yes_\n', '');
  const findings = checkStructure({ files: [{ file: 'tasks.md', text: tasks }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'tasks.md', 3]]);
  assert.match(findings[0].message, /task:1/);
  assert.match(findings[0].message, /tests/);
  assert.equal(findings[0].severity, 'critical');
});

test('an error row with an empty Condition is BLOCK_MALFORMED carrying error:E_DEMO', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const contract = replaced(CLEAN_CONTRACT, '| `E_DEMO` | the file is missing |', '| `E_DEMO` |  |');
  const findings = checkStructure({ files: [{ file: 'contracts/demo.md', text: contract }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'contracts/demo.md', 21]]);
  assert.match(findings[0].message, /error:E_DEMO/);
  assert.match(findings[0].message, /condition/);
});

test('a contract without the Errors section is BLOCK_MALFORMED carrying interface', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const contract = replaced(CLEAN_CONTRACT, '## Errors', '## Notes');
  const findings = checkStructure({ files: [{ file: 'contracts/demo.md', text: contract }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'contracts/demo.md', 1]]);
  assert.match(findings[0].message, /^interface lacks/);
  assert.match(findings[0].message, /errors/);
});

test('an artifact kind with no row is STRUCTURE_UNDECLARED at line null', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const findings = checkStructure({ files: [{ file: 'plan.md', text: '# Plan\n' }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['STRUCTURE_UNDECLARED', 'plan.md', null]]);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /plan\.md/);
});

test('a block carrying an element its row does not allow is BLOCK_MALFORMED', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const tasks = replaced(
    CLEAN_TASKS,
    '  - _Tests: yes_\n',
    '  - _Tests: yes_\n  - Evidence: src/a.js:1\n',
  );
  const findings = checkStructure({ files: [{ file: 'tasks.md', text: tasks }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'tasks.md', 3]]);
  assert.match(findings[0].message, /task:1/);
  assert.match(findings[0].message, /evidence/);
});

test('a deviation entry is checked against its own field list', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const deviations = [
    '## D1 \u2014 2026-12-07',
    '',
    '- task: 12',
    '- status: accepted',
    '- evidence: `src/a.js:1` \u2014 the field is absent',
    '- change: read the field defensively',
    '- why: the contract allows an absent field',
  ].join('\n');

  assert.deepEqual(checkStructure({ files: [{ file: 'deviations.md', text: deviations }], structure: STRUCTURE }), []);

  const withFiles = replaced(deviations, '- task: 12', '- task: 12\n- Files: `src/a.js`');
  const findings = checkStructure({ files: [{ file: 'deviations.md', text: withFiles }], structure: STRUCTURE });
  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'deviations.md', 1]]);
  assert.match(findings[0].message, /deviation:1/);
  assert.match(findings[0].message, /files/);
});

test('a requirement without a (check: ...) is BLOCK_MALFORMED carrying requirement:1', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const findings = checkStructure({
    files: [{ file: 'intent.md', text: INTENT_WITHOUT_CHECK }],
    structure: STRUCTURE,
  });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'intent.md', 7]]);
  assert.match(findings[0].message, /requirement:1/);
  assert.match(findings[0].message, /check/);
});

test('a round without a verdict line is BLOCK_MALFORMED carrying review:1', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const review = ['## Round 1 \u2014 2026-12-01 \u2014 agent', '', 'Nothing to report.', ''].join('\n');
  const findings = checkStructure({ files: [{ file: 'review.md', text: review }], structure: STRUCTURE });

  assert.deepEqual(pairs(findings), [['BLOCK_MALFORMED', 'review.md', 1]]);
  assert.match(findings[0].message, /review:1/);
  assert.match(findings[0].message, /verdict-line/);
});

test('findings are sorted by file, then line with null first, then code', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const findings = checkStructure({
    files: [
      { file: 'tasks.md', text: replaced(CLEAN_TASKS, '  - _Tests: yes_\n', '') },
      { file: 'plan.md', text: '# Plan\n' },
      { file: 'contracts/demo.md', text: replaced(CLEAN_CONTRACT, '| `E_DEMO` | the file is missing |', '| `E_DEMO` |  |') },
    ],
    structure: STRUCTURE,
  });

  assert.deepEqual(pairs(findings), [
    ['BLOCK_MALFORMED', 'contracts/demo.md', 21],
    ['STRUCTURE_UNDECLARED', 'plan.md', null],
    ['BLOCK_MALFORMED', 'tasks.md', 3],
  ]);
});

test('both codes take their severity from the catalogue', () => {
  assert.equal(severityOf('STRUCTURE_UNDECLARED'), 'critical');
  assert.equal(severityOf('BLOCK_MALFORMED'), 'critical');
});

test('the frozen specification is structurally clean under its own table', { skip: STRUCTURE_LIVE.missing || false }, () => {
  const flat = ['intent.md', 'architecture.md', 'tasks.md', 'grill.md', 'review.md'];
  const contracts = readdirSync(new URL('contracts/', SPEC_DIR))
    .sort()
    .map((name) => `contracts/${name}`);
  const files = [...flat, ...contracts].map((file) => ({
    file,
    text: readFileSync(new URL(file, SPEC_DIR), 'utf8'),
  }));

  assert.ok(files.length >= 10, 'the fixture is the specification this task implements');
  assert.equal(STRUCTURE.kinds.length, 12);
  assert.deepEqual(checkStructure({ files, structure: STRUCTURE }), []);
});

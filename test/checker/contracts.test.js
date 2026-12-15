import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import {
  REQUIRED_SECTIONS,
  parseSections,
  parseErrorRows,
  parseInterfaceSymbols,
  checkContracts,
} from '../../src/checker/contracts.js';

// `## Errors` is line 13 of every built contract and its first body line is
// line 15, so the i-th block line lands on line 15 + i.
function contract(...errorsBlock) {
  return [
    '## Interface', '', 'One function.', '',
    '## Inputs', '', 'The file.', '',
    '## Outputs', '', 'Findings.', '',
    '## Errors', '',
    ...errorsBlock,
  ].join('\n');
}

function file(file, text) {
  return { file, text };
}

const CLEAN = contract(
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_ONE` | The file is missing |',
);
const CLEAN_PIPE = contract(
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_ONE` | A value with \\| a pipe |',
  '| `E_TWO` | `a|b` |',
);
const NO_ERROR_TABLE = contract('No table here.');
const BAD_TABLE = contract(
  '| Id | Condition |',
  '| --- | --- |',
  '| 1 | Something happened |',
);
const NO_CONDITION = contract(
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_ONE` |  |',
  '| `E_TWO` | A real condition |',
);
const HEADER_NO_CONDITION = contract(
  '| Code | Exit |',
  '| --- | --- |',
  '| `E_ONE` | 2 |',
);
const MULTI_TABLE = contract(
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_A` | First |',
  '',
  '### second',
  '',
  '| Condition | Code |',
  '| --- | --- |',
  '| Second | `E_B` |',
);
const NOTES_AFTER_ERRORS = contract(
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_A` | Fine |',
  '',
  '## Notes',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_B` |  |',
);
const SEPARATOR_ONLY = contract('| --- | --- |', '| --- | --- |');
const INTERFACE_ONLY = ['## Interface', '', 'One.'].join('\n');
const MISSING_ERRORS = [
  '## Interface', '', 'One.',
  '', '## Inputs', '', 'In.',
  '', '## Outputs', '', 'Out.',
].join('\n');

function outline(findings) {
  return findings.map((finding) => [finding.file, finding.code, finding.line]);
}

cases("REQUIRED_SECTIONS is the fixed four-section list (+2)", {
  "REQUIRED_SECTIONS is the fixed four-section list": () => {
  assert.deepEqual(REQUIRED_SECTIONS, ['Interface', 'Inputs', 'Outputs', 'Errors']);
  assert.equal(Object.isFrozen(REQUIRED_SECTIONS), true);
},
  "parseSections returns title, heading line and body per level-two heading": () => {
  const sections = parseSections(CLEAN);

  assert.deepEqual(
    sections.map((section) => [section.title, section.line]),
    [['Interface', 1], ['Inputs', 5], ['Outputs', 9], ['Errors', 13]],
  );
  assert.equal(sections[3].body, '\n| Code | Condition |\n| --- | --- |\n| `E_ONE` | The file is missing |');
},
  "parseErrorRows reads rows with code, condition, line and header line": () => {
  assert.deepEqual(parseErrorRows(CLEAN), [
    { code: '`E_ONE`', condition: 'The file is missing', line: 17, tableHeaderLine: 15 },
  ]);
  assert.deepEqual(parseErrorRows(INTERFACE_ONLY), [], 'no Errors section means no rows');
},
});



cases("parseErrorRows reads several tables, and ## Notes ends the Errors section (+2)", {
  "parseErrorRows reads several tables, and ## Notes ends the Errors section": () => {
  assert.deepEqual(parseErrorRows(MULTI_TABLE), [
    { code: '`E_A`', condition: 'First', line: 17, tableHeaderLine: 15 },
    { code: '`E_B`', condition: 'Second', line: 23, tableHeaderLine: 21 },
  ]);
  assert.deepEqual(
    parseErrorRows(NOTES_AFTER_ERRORS).map((row) => row.line),
    [17],
    'the table under ## Notes is not part of ## Errors',
  );
},
  "parseErrorRows nulls both cells when a header lacks Code or Condition": () => {
  assert.deepEqual(parseErrorRows(HEADER_NO_CONDITION), [
    { code: null, condition: null, line: 17, tableHeaderLine: 15 },
  ]);
},
  "parseErrorRows keeps an escaped pipe and inline code inside a condition": () => {
  assert.deepEqual(
    parseErrorRows(CLEAN_PIPE).map((row) => row.condition),
    ['A value with | a pipe', '`a|b`'],
  );
},
});



// [name, files, expected outline] — one row per behaviour.
const CASES = [
  ['an empty file list is not a finding', [], []],
  [
    'a missing Errors section is CONTRACT_MISSING_SECTION, not NO_ERROR_TABLE',
    [file('contracts/a.md', MISSING_ERRORS)],
    [['contracts/a.md', 'CONTRACT_MISSING_SECTION', null]],
  ],
  [
    'every absent section is reported once',
    [file('contracts/a.md', INTERFACE_ONLY)],
    [
      ['contracts/a.md', 'CONTRACT_MISSING_SECTION', null],
      ['contracts/a.md', 'CONTRACT_MISSING_SECTION', null],
      ['contracts/a.md', 'CONTRACT_MISSING_SECTION', null],
    ],
  ],
  [
    'an Errors section without a table row is CONTRACT_NO_ERROR_TABLE',
    [file('contracts/a.md', NO_ERROR_TABLE)],
    [['contracts/a.md', 'CONTRACT_NO_ERROR_TABLE', null]],
  ],
  [
    'a separator-only table holds no data row',
    [file('contracts/a.md', SEPARATOR_ONLY)],
    [['contracts/a.md', 'CONTRACT_NO_ERROR_TABLE', null]],
  ],
  [
    'a header without Code is CONTRACT_BAD_TABLE at the header line',
    [file('contracts/a.md', BAD_TABLE)],
    [['contracts/a.md', 'CONTRACT_BAD_TABLE', 15]],
  ],
  [
    'a header without Condition is CONTRACT_BAD_TABLE and every row has no condition',
    [file('contracts/a.md', HEADER_NO_CONDITION)],
    [
      ['contracts/a.md', 'CONTRACT_BAD_TABLE', 15],
      ['contracts/a.md', 'CONTRACT_ERROR_NO_CONDITION', 17],
    ],
  ],
  [
    'an empty Condition cell is CONTRACT_ERROR_NO_CONDITION at the row line',
    [file('contracts/a.md', NO_CONDITION)],
    [['contracts/a.md', 'CONTRACT_ERROR_NO_CONDITION', 17]],
  ],
  [
    'findings are ordered by file, then line (null first), then code',
    [file('contracts/z.md', INTERFACE_ONLY), file('contracts/a.md', NO_CONDITION)],
    [
      ['contracts/a.md', 'CONTRACT_ERROR_NO_CONDITION', 17],
      ['contracts/z.md', 'CONTRACT_MISSING_SECTION', null],
      ['contracts/z.md', 'CONTRACT_MISSING_SECTION', null],
      ['contracts/z.md', 'CONTRACT_MISSING_SECTION', null],
    ],
  ],
  [
    'a clean pair of contracts produces nothing',
    [file('contracts/a.md', CLEAN), file('contracts/b.md', CLEAN_PIPE)],
    [],
  ],
];

for (const [name, files, expected] of CASES) {
  test(name, () => {
    const findings = checkContracts({ files });
    assert.deepEqual(outline(findings), expected);
    for (const finding of findings) {
      assert.equal(finding.severity, severityOf(finding.code), 'severity comes from the catalogue');
    }
  });
}

test('a single none row under Errors passes while an empty condition still fires', () => {
  const noneRow = contract(
    '| Code | Condition | Exit |',
    '| --- | --- | --- |',
    '| none | no error condition; always succeeds | 0 |',
  );
  assert.deepEqual(checkContracts({ files: [file('contracts/a.md', noneRow)] }), []);

  const noneEmpty = contract(
    '| Code | Condition |',
    '| --- | --- |',
    '| none |  |',
  );
  assert.deepEqual(outline(checkContracts({ files: [file('contracts/a.md', noneEmpty)] })), [
    ['contracts/a.md', 'CONTRACT_ERROR_NO_CONDITION', 17],
  ]);
});

test('parseInterfaceSymbols reads a markdown table first column beside a fence', () => {
  const text = [
    '## Interface',
    '',
    '| Symbol | Meaning |',
    '| --- | --- |',
    '| `count(state)` | Count the tasks |',
    '| print(input): string | Print the answer |',
    '',
    '```js',
    'export function save(state) {',
    '  return state;',
    '}',
    '```',
  ].join('\n');
  assert.deepEqual(parseInterfaceSymbols(text), [
    { name: 'count', line: 5 },
    { name: 'print', line: 6 },
    { name: 'save', line: 9 },
  ]);
});

test('parseInterfaceSymbols skips grammar-shape table rows with angle-bracket placeholders', () => {
  const text = [
    '## Interface',
    '',
    '| shape | meaning |',
    '| --- | --- |',
    '| `cmd: <command>` | a non-empty command |',
    '| `grill: Q<n>` | a question |',
    '| `save(state)` | a real declaration |',
  ].join('\n');
  assert.deepEqual(parseInterfaceSymbols(text), [{ name: 'save', line: 7 }]);
});

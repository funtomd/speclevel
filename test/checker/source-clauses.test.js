import test from 'node:test';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkIntent } from '../../src/checker/intent.js';

const GRILL = [
  '# Grill: demo',
  '',
  '### Q1. Which view does the user choose?',
  '',
  '**Answer.** The active view.',
  '**Change.** Requirement 1 names the chosen view.',
  '',
].join('\n');

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture line "${needle}" is absent`);
  return index + 1;
}

function intent({ source, clauses = null, outOfScope = null, criteria } = {}) {
  const lines = [
    '---',
    'status: grilled',
    'updated: 2026-12-07',
    'revision: 1',
    ...(source === undefined ? [] : [`source: ${source}`]),
    '---',
    '',
    '# Intent: demo',
    '',
  ];
  if (clauses !== null) {
    lines.push('## Source Clauses', '', '| clause | answer |', '| --- | --- |', ...clauses, '');
  }
  lines.push('## Scope', '', 'The tool prints the answer.', '');
  if (outOfScope !== null) {
    lines.push('## Out of Scope', '', ...outOfScope, '');
  }
  lines.push(
    '## Non-Goals',
    '',
    'Nothing beyond that answer.',
    '',
    '### Requirement 1: Print the answer',
    '',
    '#### Acceptance Criteria',
    '',
    ...(criteria ?? ['1. WHEN the tool runs THEN THE TOOL SHALL print the answer (check: cmd: npm test).']),
  );
  return lines.join('\n');
}

function sourceFindings(text, grill = GRILL) {
  return checkIntent({ text, grill }).filter((finding) => finding.code === 'SOURCE_CLAUSE_UNCOVERED');
}

test('a covered source-clauses matrix answers a criterion, an out-of-scope quote and a grill question', () => {
  const text = intent({
    source: 'The tool prints the answer. The user chooses a view. Export stays out of this change.',
    clauses: [
      '| The tool prints the answer | 1.1 |',
      '| The user chooses a view | grill: Q1 |',
      '| Export stays out of this change | out of scope: "Export" |',
    ],
    outOfScope: ['- Export stays out of this change.'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('a non-empty source with no source-clauses table warns on the source line with the sentence count', () => {
  const text = intent({ source: 'The tool prints the answer. The user chooses a view.' });
  const findings = sourceFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(severityOf('SOURCE_CLAUSE_UNCOVERED'), 'warn');
  assert.equal(findings[0].line, lineOf(text, 'source:'));
  assert.equal(findings[0].message, 'the source has 2 sentence(s) and no source-clauses table');
});

test('a clause that is not a verbatim substring of source warns on the row line', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| The tool prints the answer | 1.1 |', '| the tool writes the answer | 1.1 |'],
  });
  const findings = sourceFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, '| the tool writes the answer | 1.1 |'));
  assert.match(findings[0].message, /not a verbatim substring of source/);
});

test('a clause copied with the source trailing period matches', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| The tool prints the answer. | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('a lowercase clause against a capitalised sentence matches', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| the tool prints the answer | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('double spaces and dash variants match under normalisation', () => {
  const text = intent({
    source: 'The tool \u2014 prints the answer.',
    clauses: ['| The  tool   -   prints the answer. | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('a quote-wrapped clause matches', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| "The tool prints the answer" | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('a sentence no row answers warns on the source line with its exact text', () => {
  const long = 'The tool prints a very long answer that passes sixty characters when counted altogether.';
  const text = intent({
    source: `The tool prints the answer. ${long}`,
    clauses: ['| The tool prints the answer | 1.1 |'],
  });
  const findings = sourceFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, 'source:'));
  assert.equal(
    findings[0].message,
    `source sentence "${long.replace(/\.$/, '')}" is not answered by any criterion, out-of-scope entry or grill question`,
  );
});

test('an answer naming a missing criterion or grill question warns on the row line', () => {
  const criterion = intent({
    source: 'The tool prints the answer.',
    clauses: [
      '| The tool prints the answer | 9.9 |',
      '| prints the answer | 1.1 |',
    ],
  });
  const criterionFindings = sourceFindings(criterion);
  assert.equal(criterionFindings.length, 1);
  assert.equal(criterionFindings[0].line, lineOf(criterion, '| The tool prints the answer | 9.9 |'));
  assert.match(criterionFindings[0].message, /criterion 9\.9, which does not exist/);

  const grill = intent({
    source: 'The user chooses a view.',
    clauses: [
      '| The user chooses a view | grill: Q7 |',
      '| The user chooses a view | 1.1 |',
    ],
  });
  const grillFindings = sourceFindings(grill);
  assert.equal(grillFindings.length, 1);
  assert.equal(grillFindings[0].line, lineOf(grill, '| The user chooses a view | grill: Q7 |'));
  assert.match(grillFindings[0].message, /grill question Q7, which does not exist/);
});

test('an out-of-scope answer must quote the clause and appear in the Out of Scope section', () => {
  const missingSection = intent({
    source: 'Export stays out of this change.',
    clauses: ['| Export stays out of this change | out of scope: "Export" |'],
  });
  assert.match(
    sourceFindings(missingSection).map((finding) => finding.message).join('\n'),
    /missing from the Out of Scope section/,
  );

  const outsideClause = intent({
    source: 'Export stays out of this change.',
    clauses: ['| Export stays out of this change | out of scope: "import" |'],
    outOfScope: ['- import'],
  });
  assert.match(
    sourceFindings(outsideClause).map((finding) => finding.message).join('\n'),
    /not a substring of the row's clause/,
  );
});

test('an answer in none of the three forms is a warning on the row line', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: [
      '| The tool prints the answer | later |',
      '| prints the answer | 1.1 |',
    ],
  });
  const findings = sourceFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, '| The tool prints the answer | later |'));
  assert.match(findings[0].message, /neither a criterion reference, an out-of-scope quote nor a grill question/);
});

test('source-clauses cells strip backticks and trim whitespace', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| ` The tool prints the answer ` | `1.1` |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('escaped pipes inside backticks match a source carrying a backticked value range', () => {
  const source = 'Add a priority to every task: `low | normal | high`, default `normal`.';
  const escaped = intent({
    source,
    clauses: ['| `low \\| normal \\| high` | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(escaped), []);

  const raw = intent({
    source,
    clauses: ['| `low | normal | high` | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(raw), []);
});

test('escaped pipes in a source-clauses row match a source carrying pipes', () => {
  const text = intent({
    source: 'The level is low | normal | high. The row spans low | normal | high across levels.',
    clauses: [
      '| The level is low \\| normal \\| high | 1.1 |',
      '| low \\| normal \\| high across levels | 1.1 |',
    ],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('the full priority sentence and its row resolve with escaped and raw pipes', () => {
  const source = 'Add a priority to every task: `low | normal | high`, default `normal`.';
  const criteria = [
    '1. WHEN a task is created THEN THE TOOL SHALL default its priority to normal (check: cmd: npm test).',
    '2. WHEN a task is created THEN THE TOOL SHALL accept low, normal and high (check: cmd: npm test).',
  ];
  const rows = [
    '| Add a priority to every task: `low \\| normal \\| high`, default `normal`. | 1.1, 1.2 |',
    '| Add a priority to every task: `low | normal | high`, default `normal`. | 1.1, 1.2 |',
  ];
  for (const row of rows) {
    const text = intent({ source, clauses: [row], criteria });
    assert.deepEqual(sourceFindings(text), [], row);
  }
});

test('a quote-wrapped clause matches with punctuation inside the quotes', () => {
  const text = intent({
    source: 'The tool prints the answer.',
    clauses: ['| "The tool prints the answer." | 1.1 |'],
  });
  assert.deepEqual(sourceFindings(text), []);
});

test('an absent or empty source reports nothing at all', () => {
  assert.deepEqual(sourceFindings(intent({})), []);
  assert.deepEqual(sourceFindings(intent({ source: '   ' })), []);
});

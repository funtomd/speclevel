import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { PLACEHOLDER_MARKERS as INTENT_MARKERS } from '../../src/checker/intent.js';
import {
  PLACEHOLDER_MARKERS,
  QUESTION_HEADING,
  checkGrill,
  parseQuestions,
} from '../../src/checker/grill.js';

const CLEAN = `# Grill: demo

Each question was asked before the specification was written.

### Q1. How is the tool split?

**Answer.** Into a checker and a report, so each can be judged on its own.

**Change.** The report became a first-class object.

### Q2. Where do contracts live?

**Answer.** In \`contracts/\`, one file per domain.

**Change.** The architecture references every contract file.

### Q3. How is the grilling recorded?

**Answer.** As a numbered block with one answer and one change.

**Change.** The check validates the file itself.

### Q4. What is independent validation?

**Answer.** A check that reads the artefact and decides without the author.

**Change.** The gate is a command, not a discussion.

### Q5. Who is the product for?

**Answer.** An agent and the reviewer who must trust its output.

**Change.** The report is machine-readable.
`;

const REAL_GRILL = new URL('../../specs/speclevel-mvp/grill.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-grill test skips with the missing path instead of failing the suite.
const LIVE_GRILL = (() => {
  try {
    return { text: readFileSync(REAL_GRILL, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/grill.md' };
  }
})();

const pairs = (findings) => findings.map((finding) => [finding.code, finding.line]);

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

function questionsText(count) {
  const lines = ['# Grill: demo'];
  for (let id = 1; id <= count; id += 1) {
    lines.push(`### Q${id}. Question ${id}?`);
    lines.push(`**Answer.** Answer ${id}.`);
    lines.push(`**Change.** Change ${id} moved.`);
  }
  return `${lines.join('\n')}\n`;
}

test('a clean grill.md with five questions produces no finding', () => {
  assert.deepEqual(checkGrill({ text: CLEAN }), []);
});

test('GRILL_MISSING: absent or empty text, at no line', () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(pairs(checkGrill({ text })), [['GRILL_MISSING', null]]);
  }
});

test('GRILL_TOO_FEW: two answered questions and nothing else', () => {
  assert.deepEqual(pairs(checkGrill({ text: questionsText(2) })), [['GRILL_TOO_FEW', null]]);
});

test('GRILL_UNANSWERED: a placeholder marker or an empty answer', () => {
  const placeholder = replaced(
    CLEAN,
    '**Answer.** As a numbered block with one answer and one change.',
    '**Answer.** TBD',
  );
  assert.deepEqual(pairs(checkGrill({ text: placeholder })), [['GRILL_UNANSWERED', 17]]);

  const empty = replaced(
    CLEAN,
    '**Answer.** As a numbered block with one answer and one change.',
    '**Answer.**',
  );
  assert.deepEqual(pairs(checkGrill({ text: empty })), [['GRILL_UNANSWERED', 17]]);
});

test('GRILL_NO_CHANGE: an empty Change paragraph or none at all', () => {
  const empty = replaced(CLEAN, '**Change.** The check validates the file itself.', '**Change.**');
  assert.deepEqual(pairs(checkGrill({ text: empty })), [['GRILL_NO_CHANGE', 17]]);

  const absent = replaced(CLEAN, '**Change.** The check validates the file itself.\n', '');
  assert.deepEqual(pairs(checkGrill({ text: absent })), [['GRILL_NO_CHANGE', 17]]);
});

test('a heading without the "Q<n>." shape is not a question', () => {
  const text = [
    '### Q1. First?',
    '**Answer.** One.',
    '**Change.** One moved.',
    '### Q2 No period here',
    '**Answer.** Two.',
    '### Q3.',
    '**Answer.** Three.',
    '### Q4. Last?',
    '**Answer.** Four.',
    '**Change.** Four moved.',
    '',
  ].join('\n');
  assert.deepEqual(
    parseQuestions(text).map((question) => question.id),
    ['1', '4'],
  );
  assert.equal(QUESTION_HEADING.test('### Q2. Any text'), true);
  assert.equal(QUESTION_HEADING.test('### Q2 No period'), false);
});

test('parseQuestions reads ids, 1-based lines, heading text and the two paragraphs', () => {
  const [first] = parseQuestions(CLEAN);
  assert.deepEqual(first, {
    id: '1',
    line: 5,
    text: 'How is the tool split?',
    answer: 'Into a checker and a report, so each can be judged on its own.',
    change: 'The report became a first-class object.',
    answered: true,
    hasChange: true,
  });
});

test('findings come sorted by file, then line (null first), then code', () => {
  const text = [
    '# Grill: demo',
    '### Q1. First?',
    '**Answer.** One.',
    '**Change.** One moved.',
    '### Q2. Second?',
    '**Answer.** Two.',
    '**Change.** Two moved.',
    '### Q3. Third?',
    '**Answer.** TBD',
    '**Change.**',
    '',
  ].join('\n');
  assert.deepEqual(pairs(checkGrill({ text, file: 'specs/x/grill.md' })), [
    ['GRILL_TOO_FEW', null],
    ['GRILL_NO_CHANGE', 8],
    ['GRILL_UNANSWERED', 8],
  ]);
});

test('the placeholder list is the intent checker list, not a copy', () => {
  assert.equal(PLACEHOLDER_MARKERS, INTENT_MARKERS);
  assert.deepEqual([...PLACEHOLDER_MARKERS], ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???']);
});

test('severity comes from the catalogue and the file argument is reported', () => {
  const [missing] = checkGrill({ text: '', file: 'specs/x/grill.md' });
  assert.equal(missing.file, 'specs/x/grill.md');
  assert.equal(missing.severity, severityOf('GRILL_MISSING'));
  assert.equal(severityOf('GRILL_MISSING'), 'critical');
  assert.equal(severityOf('GRILL_TOO_FEW'), 'critical');
  assert.equal(severityOf('GRILL_UNANSWERED'), 'critical');
  assert.equal(severityOf('GRILL_NO_CHANGE'), 'warn');
});

test('the real grill.md of this specification produces no finding', { skip: LIVE_GRILL.missing || false }, () => {
  const text = LIVE_GRILL.text;
  assert.ok(text.length > 1000, 'the fixture is the specification this task implements');
  assert.deepEqual(checkGrill({ text, file: 'specs/speclevel-mvp/grill.md' }), []);
});

import test from 'node:test';
import { cases } from '../../test-support/table.js';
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

**Change.** Requirement 1 made the report a first-class object.

### Q2. Where do contracts live?

**Answer.** In \`contracts/\`, one file per domain.

**Change.** The architecture references every contract file \`contracts/core.md\`.

### Q3. How is the grilling recorded?

**Answer.** As a numbered block with one answer and one change.

**Change.** The check validates the file itself at criterion 3.1.

### Q4. What is independent validation?

**Answer.** A check that reads the artefact and decides without the author.

**Change.** The gate is a command, not a discussion (Requirement 4).

### Q5. Who is the product for?

**Answer.** An agent and the reviewer who must trust its output.

**Change.** The report is machine-readable per \`contracts/cli.md\`.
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
    lines.push(`**Change.** Requirement ${id} moved.`);
  }
  return `${lines.join('\n')}\n`;
}

cases("a clean grill.md with five questions produces no finding (+2)", {
  "a clean grill.md with five questions produces no finding": () => {
  assert.deepEqual(checkGrill({ text: CLEAN }), []);
},
  "GRILL_MISSING: absent or empty text, at no line": () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(pairs(checkGrill({ text })), [['GRILL_MISSING', null]]);
  }
},
  "GRILL_TOO_FEW: two answered questions and nothing else": () => {
  assert.deepEqual(pairs(checkGrill({ text: questionsText(2) })), [['GRILL_TOO_FEW', null]]);
},
});



cases("GRILL_UNANSWERED: a placeholder marker or an empty answer (+2)", {
  "GRILL_UNANSWERED: a placeholder marker or an empty answer": () => {
  const placeholder = replaced(
    CLEAN,
    '**Answer.** As a numbered block with one answer and one change.',
    '**Answer.** TBD',
  );
  assert.deepEqual(
    pairs(checkGrill({ text: placeholder })),
    [['CLARIFY_OPEN', 17], ['GRILL_UNANSWERED', 17]],
  );

  const empty = replaced(
    CLEAN,
    '**Answer.** As a numbered block with one answer and one change.',
    '**Answer.**',
  );
  assert.deepEqual(pairs(checkGrill({ text: empty })), [['CLARIFY_OPEN', 17], ['GRILL_UNANSWERED', 17]]);
},
  "GRILL_NO_CHANGE: an empty Change paragraph or none at all": () => {
  const empty = replaced(CLEAN, '**Change.** The check validates the file itself at criterion 3.1.', '**Change.**');
  assert.deepEqual(pairs(checkGrill({ text: empty })), [['GRILL_NO_CHANGE', 17]]);

  const absent = replaced(CLEAN, '**Change.** The check validates the file itself at criterion 3.1.\n', '');
  assert.deepEqual(pairs(checkGrill({ text: absent })), [['GRILL_NO_CHANGE', 17]]);
},
  "GRILL_ANSWER_IS_RECOMMENDATION: an answer that repeats the recommendation, once": () => {
  const findings = checkGrill({ text: REPEATED_RECOMMENDATION });
  assert.deepEqual(pairs(findings), [['GRILL_ANSWER_IS_RECOMMENDATION', 2]]);
  assert.equal(severityOf('GRILL_ANSWER_IS_RECOMMENDATION'), 'warn');
},
});


// The real case: a grill whose recommendation listed the three empty-state sentences, and whose
// answer recorded that list as if the owner had said it. The property the request fixed - a message
// naming the filter - became three literals no test could hold.
const REPEATED_RECOMMENDATION = [
  '# Grill: demo',
  '### Q1. What does the empty state say?',
  '**Recommended.** No tasks yet. No active filter. No archived tasks.',
  '**Answer.** No tasks yet. No active filter. No archived tasks.',
  '**Change.** The acceptance criteria (Requirement 1.1) froze the three sentences.',
  '### Q2. What is printed?',
  '**Recommended.** The command prints the answer it computed, because that is its only output.',
  '**Answer.** The answer line.',
  '**Change.** The command prints one line (Requirement 2.1).',
  '### Q3. Where does the contract live?',
  '**Recommended.** Beside the artifact that names it, under the contracts directory.',
  '**Answer.** Under the contracts directory.',
  '**Change.** The architecture names the path in `contracts/cli.md`.',
  '',
].join('\n');


cases("an answer is judged by its words, not by its punctuation, and a prefix repeats (+2)", {
  "an answer is judged by its words, not by its punctuation, and a prefix repeats": () => {
  const shouted = REPEATED_RECOMMENDATION.replace(
    '**Answer.** No tasks yet. No active filter. No archived tasks.',
    '**Answer.** no tasks yet, no active filter, no archived tasks!',
  );
  assert.deepEqual(pairs(checkGrill({ text: shouted })), [['GRILL_ANSWER_IS_RECOMMENDATION', 2]]);

  // An answer that is the recommendation's opening words, differently punctuated, is the same
  // decision as the whole of it: the owner accepted the proposal.
  const opening = REPEATED_RECOMMENDATION.replace(
    '**Answer.** Under the contracts directory.',
    '**Answer.** Beside the artifact that names it',
  );
  assert.deepEqual(
    pairs(checkGrill({ text: opening })),
    [['GRILL_ANSWER_IS_RECOMMENDATION', 2], ['GRILL_ANSWER_IS_RECOMMENDATION', 10]],
  );
},
  "a paraphrased or differently worded answer produces nothing, however short": () => {
  const clean = grillOf([
    { recommended: 'No tasks yet, and no filter is active.', answer: 'The empty state names whichever filter is active.' },
    { recommended: 'The answer line, because the command prints nothing else.', answer: 'One line.' },
    { recommended: 'Under the contracts directory, beside the artifact that names it.', answer: 'The contracts directory.' },
  ]);
  assert.deepEqual(checkGrill({ text: clean }), []);
},
  "a question with no recommendation is unaffected, and an unanswered one is not judged": () => {
  assert.deepEqual(checkGrill({ text: CLEAN }), []);
  const unanswered = grillOf([
    { recommended: 'No tasks yet.', answer: 'No tasks yet, and the filter is named.' },
    { recommended: 'The answer line.', answer: 'TBD' },
    { answer: 'A question the round asked with no proposal.' },
    { recommended: 'Under the contracts directory.', answer: 'Under contracts, one file per domain.' },
  ]);
  assert.deepEqual(pairs(checkGrill({ text: unanswered })), [['CLARIFY_OPEN', 6], ['GRILL_UNANSWERED', 6]]);
},
});

// A grill of the blocks a case names, each written the way the round writes one, so a case states
// only the paragraphs it is about. A block without `recommended` is a question asked with none.
function grillOf(blocks) {
  const lines = ['# Grill: demo'];
  for (const [index, block] of blocks.entries()) {
    lines.push(`### Q${index + 1}. Question ${index + 1}?`);
    if (block.recommended !== undefined) {
      lines.push(`**Recommended.** ${block.recommended}`);
    }
    lines.push(`**Answer.** ${block.answer}`);
    lines.push(`**Change.** Requirement ${index + 1} moved.`);
  }
  return `${lines.join('\n')}\n`;
}



cases("a heading without the \"Q<n>.\" shape is not a question (+2)", {
  "a heading without the \"Q<n>.\" shape is not a question": () => {
  const text = [
    '### Q1. First?',
    '**Answer.** One.',
    '**Change.** Requirement 1 moved.',
    '### Q2 No period here',
    '**Answer.** Two.',
    '### Q3.',
    '**Answer.** Three.',
    '### Q4. Last?',
    '**Answer.** Four.',
    '**Change.** Requirement 4 moved.',
    '',
  ].join('\n');
  assert.deepEqual(
    parseQuestions(text).map((question) => question.id),
    ['1', '4'],
  );
  assert.equal(QUESTION_HEADING.test('### Q2. Any text'), true);
  assert.equal(QUESTION_HEADING.test('### Q2 No period'), false);
},
  "parseQuestions reads ids, 1-based lines, heading text and the two paragraphs": () => {
  const [first] = parseQuestions(CLEAN);
  assert.deepEqual(first, {
    id: '1',
    line: 5,
    text: 'How is the tool split?',
    answer: 'Into a checker and a report, so each can be judged on its own.',
    answerRecommended: false,
    recommended: '',
    change: 'Requirement 1 made the report a first-class object.',
    answered: true,
    hasChange: true,
  });
},
  "a Change paragraph naming no requirement, criterion or contract is GRILL_CHANGE_UNLINKED at warn": () => {
  const text = replaced(
    CLEAN,
    '**Change.** The gate is a command, not a discussion (Requirement 4).',
    '**Change.** The gate is a command, not a discussion.',
  );
  assert.deepEqual(pairs(checkGrill({ text })), [['GRILL_CHANGE_UNLINKED', 23]]);
  assert.equal(severityOf('GRILL_CHANGE_UNLINKED'), 'warn');
},
  "findings come sorted by file, then line (null first), then code": () => {
  const text = [
    '# Grill: demo',
    '### Q1. First?',
    '**Answer.** One.',
    '**Change.** Requirement 1 moved.',
    '### Q2. Second?',
    '**Answer.** Two.',
    '**Change.** Requirement 2 moved.',
    '### Q3. Third?',
    '**Answer.** TBD',
    '**Change.**',
    '',
  ].join('\n');
  assert.deepEqual(pairs(checkGrill({ text, file: 'specs/x/grill.md' })), [
    ['GRILL_TOO_FEW', null],
    ['CLARIFY_OPEN', 8],
    ['GRILL_NO_CHANGE', 8],
    ['GRILL_UNANSWERED', 8],
  ]);
},
});



cases("the placeholder list is the intent checker list, not a copy (+1)", {
  "the placeholder list is the intent checker list, not a copy": () => {
  assert.equal(PLACEHOLDER_MARKERS, INTENT_MARKERS);
  assert.deepEqual([...PLACEHOLDER_MARKERS], ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???']);
},
  "severity comes from the catalogue and the file argument is reported": () => {
  const [missing] = checkGrill({ text: '', file: 'specs/x/grill.md' });
  assert.equal(missing.file, 'specs/x/grill.md');
  assert.equal(missing.severity, severityOf('GRILL_MISSING'));
  assert.equal(severityOf('GRILL_MISSING'), 'critical');
  assert.equal(severityOf('GRILL_TOO_FEW'), 'critical');
  assert.equal(severityOf('GRILL_UNANSWERED'), 'critical');
  assert.equal(severityOf('GRILL_NO_CHANGE'), 'warn');
},
});


test('the real grill.md of this specification produces no other finding', { skip: LIVE_GRILL.missing || false }, () => {
  const text = LIVE_GRILL.text;
  assert.ok(text.length > 1000, 'the fixture is the specification this task implements');
  assert.deepEqual(
    checkGrill({ text, file: 'specs/speclevel-mvp/grill.md' })
      .filter((finding) => finding.code !== 'GRILL_CHANGE_UNLINKED'),
    [],
  );
});

// The clarify loop: an unanswered question or a placeholder marker in a specification artifact is a
// critical CLARIFY_OPEN finding, and the shipped grill template closes once its three answers are
// filled the normal way.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { severityOf } from '../src/findings.js';
import { checkGrill } from '../src/checker/grill.js';
import { checkTree } from '../src/checker/index.js';
import { createMemoryTree } from '../src/tree.js';

const TEMPLATE = fileURLToPath(new URL('../assets/templates/grill.md', import.meta.url));

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function openQuestions(findings) {
  return findings.filter((finding) => finding.code === 'CLARIFY_OPEN');
}

function oneQuestion(answer) {
  return [
    '# Grill: demo',
    '',
    '### Q1. What is printed?',
    '',
    '**Recommended.** The answer line.',
    `**Answer.** ${answer}`,
    '**Change.** The command prints one line.',
    '',
  ].join('\n');
}

cases("an unanswered question is CLARIFY_OPEN: empty answer, template placeholder, or a real answer passes (+2)", {
  "an empty answer, a placeholder and a clarification marker are CLARIFY_OPEN": () => {
    for (const answer of ['', 'TBD', 'NEEDS CLARIFICATION']) {
      const findings = openQuestions(checkGrill({ text: oneQuestion(answer) }));
      assert.equal(findings.length, 1, JSON.stringify(findings));
      assert.equal(findings[0].line, 3, `answer ${JSON.stringify(answer)} is reported on the question line`);
      assert.equal(findings[0].severity, 'critical');
      assert.match(findings[0].message, /Q1/);
    }
    assert.equal(severityOf('CLARIFY_OPEN'), 'critical');
    assert.deepEqual(openQuestions(checkGrill({ text: oneQuestion('The answer line.') })), []);
  },
  "an answer marked as the recommendation is accepted and is not GRILL_ANSWER_IS_RECOMMENDATION": () => {
    const lines = ['# Grill: demo', ''];
    for (let id = 1; id <= 3; id += 1) {
      lines.push(
        `### Q${id}. Question ${id}?`,
        '',
        `**Recommended.** The answer line ${id}.`,
        `**Answer (recommended).** The answer line ${id}.`,
        `**Change.** Requirement ${id} names it.`,
        '',
      );
    }
    const findings = checkGrill({ text: lines.join('\n') });
    assert.deepEqual(findings, [], JSON.stringify(findings));
    assert.match(lines.join('\n'), /\*\*Answer \(recommended\)\.\*\*/);
  },
});

test('NEEDS CLARIFICATION in each of the four artifacts is reported once with its line', () => {
  const tree = createMemoryTree({
    'specs/demo/intent.md': '# Intent: demo\n\nNEEDS CLARIFICATION at line 3.\n',
    'specs/demo/architecture.md':
      '# Architecture: demo\n\nLine two.\n\nNEEDS CLARIFICATION and NEEDS CLARIFICATION on line five.\n',
    'specs/demo/tasks.md':
      '# Tasks: demo\n\n- [ ] 1. Build it\n  - NEEDS CLARIFICATION: what one worker finishes.\n',
    'specs/demo/contracts/core.md': '# Contract: core\n\nNEEDS CLARIFICATION\n',
    'specs/demo/grill.md': '# Grill: demo\n',
  });
  const { report } = checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree, all: true, artifact: 'grill' },
  });
  const findings = openQuestions(report.checked[0].findings);
  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.line}`),
    ['architecture.md:5', 'contracts/core.md:3', 'intent.md:3', 'tasks.md:4'],
  );
  assert.ok(findings.every((finding) => finding.severity === 'critical'));
  assert.ok(findings.every((finding) => finding.message.includes('NEEDS CLARIFICATION')));
});

test('the shipped grill template produces no CLARIFY_OPEN once its three questions are answered', () => {
  const template = read(TEMPLATE);
  assert.equal(openQuestions(checkGrill({ text: template })).length, 3, 'an unanswered template is open');

  const answers = [
    'It writes into an existing project and reports each file it leaves unchanged.',
    'It keeps what it wrote and rebuilds only what is missing.',
    'It refuses a second specification in the same directory.',
  ];
  let index = 0;
  const answered = template.replace(/^\*\*Answer\.\*\* .*$/gm, () => {
    const answer = answers[index];
    index += 1;
    return `**Answer.** ${answer}`;
  });
  assert.equal(index, 3, 'the template carries exactly three answers');
  assert.deepEqual(openQuestions(checkGrill({ text: answered })), []);
});

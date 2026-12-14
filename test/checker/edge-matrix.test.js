import test from 'node:test';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkIntent } from '../../src/checker/intent.js';
import { MUTATING_VERBS, checkEdgeMatrix } from '../../src/checker/edge-matrix.js';

const HEADER = '| operation | empty | exhausted | position | repeat | interleave | failure |';
const SEPARATOR = '| --- | --- | --- | --- | --- | --- | --- |';

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture line "${needle}" is absent`);
  return index + 1;
}

function intentWith(criteria, tableLines = []) {
  return [
    '---',
    'status: grilled',
    'updated: 2026-12-07',
    'revision: 1',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'The tool acts on a row.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that action.',
    '',
    '### Requirement 1: Act on a row',
    '',
    '#### Acceptance Criteria',
    '',
    ...criteria,
    '',
    ...tableLines,
  ].join('\n');
}

function edgeFindings(text) {
  return checkIntent({ text }).filter((finding) => finding.code === 'EDGE_MATRIX_UNSTATED');
}

const MUTATING = ['1. WHEN the user removes a row THEN THE TOOL SHALL print the rest (check: cmd: npm test).'];
const NON_MUTATING = ['1. WHEN the tool runs THEN THE TOOL SHALL print the answer (check: cmd: npm test).'];

test('the closed mutating verb list is exported and frozen', () => {
  assert.ok(Object.isFrozen(MUTATING_VERBS));
  for (const verb of ['adds', 'remove', 'toggles', 'undoes', 'chooses', 'written']) {
    assert.ok(MUTATING_VERBS.includes(verb), `the list carries ${verb}`);
  }
});

test('a mutating requirement with no edge matrix warns on its requirement line', () => {
  const text = intentWith(MUTATING);
  const findings = edgeFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(severityOf('EDGE_MATRIX_UNSTATED'), 'warn');
  assert.equal(findings[0].line, lineOf(text, '### Requirement 1'));
  assert.equal(findings[0].message, 'requirement 1 mutates state and carries no edge matrix');
});

test('a complete matrix with named proofs and n/a cells produces no finding', () => {
  const text = intentWith(MUTATING, [
    '#### Edge Matrix',
    '',
    HEADER,
    SEPARATOR,
    '| remove(id) | - | n/a | removes the middle row (check: test/remove.test.js > removes the middle row) | n/a | n/a | a refused id leaves the row (observable: the row is unchanged) |',
  ]);
  assert.deepEqual(edgeFindings(text), []);
  const withCommand = intentWith(MUTATING, [
    HEADER,
    SEPARATOR,
    '| remove(id) | \u2014 | n/a | n/a | n/a | n/a | n/a |',
    '| undo() | n/a | n/a | n/a | n/a | n/a | prints unchanged after a refusal (check: cmd: npm test) |',
  ]);
  assert.deepEqual(edgeFindings(withCommand), []);
});

test('an edge matrix with a missing column warns on its header line naming the missing ones', () => {
  const text = intentWith(MUTATING, [
    '#### Edge Matrix',
    '',
    '| operation | empty | exhausted |',
    '| --- | --- | --- |',
    '| remove(id) | n/a | n/a |',
  ]);
  const findings = edgeFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, '| operation | empty | exhausted |'));
  assert.match(findings[0].message, /lacks the "position", "repeat", "interleave", "failure" column\(s\)/);
});

test('an edge cell without a proof warns on the row line, and an empty operation cell warns too', () => {
  const noProof = intentWith(MUTATING, [
    HEADER,
    SEPARATOR,
    '| remove(id) | shows a message | n/a | n/a | n/a | n/a | n/a |',
  ]);
  const findings = edgeFindings(noProof);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(noProof, '| remove(id) | shows a message'));
  assert.match(findings[0].message, /edge "empty" cell "shows a message"/);

  const noOperation = intentWith(MUTATING, [
    HEADER,
    SEPARATOR,
    '|  | n/a | n/a | n/a | n/a | n/a | n/a |',
  ]);
  const empty = edgeFindings(noOperation);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].line, lineOf(noOperation, '|  | n/a'));
  assert.match(empty[0].message, /leaves the operation empty/);
});

test('an edge matrix with no row warns once at its header line', () => {
  const text = intentWith(MUTATING, [HEADER, SEPARATOR]);
  const findings = edgeFindings(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, HEADER));
  assert.match(findings[0].message, /edge matrix has no row/);
});

test('a non-mutating requirement reports no false matrix', () => {
  assert.deepEqual(edgeFindings(intentWith(NON_MUTATING)), []);
});

test('boundary tables and other tables are ignored by the edge check', () => {
  const boundaryOnly = intentWith(MUTATING, [
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    '| id | none | E_MISSING | unchanged |',
  ]);
  assert.deepEqual(
    edgeFindings(boundaryOnly).map((finding) => finding.message),
    ['requirement 1 mutates state and carries no edge matrix'],
  );

  const otherTable = intentWith(NON_MUTATING, [
    '#### Data',
    '',
    '| Input | Meaning |',
    '| --- | --- |',
    '| id | the row to print |',
  ]);
  assert.deepEqual(edgeFindings(otherTable), []);
});

test('a commented-out edge matrix is masked and does not satisfy the rule', () => {
  const text = intentWith(MUTATING, [
    '<!--',
    HEADER,
    SEPARATOR,
    '| remove(id) | n/a | n/a | n/a | n/a | n/a | n/a |',
    '-->',
  ]);
  assert.deepEqual(
    edgeFindings(text).map((finding) => finding.message),
    ['requirement 1 mutates state and carries no edge matrix'],
  );
});

test('checkEdgeMatrix reports a light brief block without an id as a plain requirement', () => {
  const findings = checkEdgeMatrix({
    blocks: [{
      id: null,
      line: 4,
      lines: [],
      criteria: [{ line: 5, text: 'WHEN the user add a row THEN print it.' }],
    }],
    file: 'brief.md',
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, 'brief.md');
  assert.equal(findings[0].line, 4);
  assert.equal(findings[0].message, 'requirement mutates state and carries no edge matrix');
});

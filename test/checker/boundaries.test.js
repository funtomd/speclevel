import test from 'node:test';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkIntent } from '../../src/checker/intent.js';
import {
  checkBoundaries,
  checkContractErrorCodes,
  checkCriterionCodes,
  contractInfo,
} from '../../src/checker/boundaries.js';

const CONTRACT = [
  '# Contract: core',
  '',
  '## Interface',
  '',
  'One command.',
  '',
  '## Inputs',
  '',
  '| Input | Type | Meaning |',
  '| --- | --- | --- |',
  '| `priority` | string | the priority to validate |',
  '',
  '## Outputs',
  '',
  'Nothing.',
  '',
  '## Errors',
  '',
  '| Code | Condition | Order | Exit |',
  '| --- | --- | --- | --- |',
  '| `E_INVALID_PRIORITY` | not low, normal or high | 1 | 2 |',
  '| `E_EMPTY` | empty | 2 | 2 |',
  '',
].join('\n');

const CONTRACTS = [{ file: 'contracts/core.md', text: CONTRACT }];

function intentWith(tableLines) {
  return [
    '---',
    'status: grilled',
    'updated: 2026-12-07',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One value is validated.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: Validate the priority',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the priority is invalid THEN THE TOOL SHALL print E_INVALID_PRIORITY (check: cmd: npm test).',
    '',
    ...tableLines,
  ].join('\n');
}

const VALID_TABLE = [
  '#### Boundaries',
  '',
  '| input | normalize | refusals (in order) | after |',
  '| --- | --- | --- | --- |',
  '| priority | exact: low / normal / high | E_INVALID_PRIORITY | resets to normal |',
];

function boundaryFindings(text) {
  return checkIntent({ text, contracts: CONTRACTS }).filter((finding) => finding.code === 'BOUNDARY_UNSTATED');
}

test('a requirement that refuses a value with no boundaries table is BOUNDARY_UNSTATED at warn', () => {
  const findings = boundaryFindings(intentWith([]));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(severityOf('BOUNDARY_UNSTATED'), 'warn');
  assert.equal(findings[0].line, 16);
  assert.match(findings[0].message, /carries no boundaries table/);
});

test('a valid boundaries table produces no finding', () => {
  assert.deepEqual(boundaryFindings(intentWith(VALID_TABLE)), []);
});

test('prose keywords alone never trigger BOUNDARY_UNSTATED', () => {
  const text = [
    '## Scope',
    '',
    'The input is normalized and after that it is unchanged.',
    '',
    '## Non-Goals',
    '',
    'None.',
    '',
    '### Requirement 1: Report the answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THEN THE TOOL SHALL print the answer (check: cmd: npm test).',
  ].join('\n');
  assert.deepEqual(boundaryFindings(text), []);
});

test('normalize takes only the closed vocabulary, and any other text is a finding', () => {
  const bad = VALID_TABLE.map((line) => line.replace('exact: low / normal / high', 'lowercase'));
  const findings = boundaryFindings(intentWith(bad));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /normalize "lowercase" is not/);
  assert.equal(findings[0].severity, 'warn');
});

test('after takes only the closed vocabulary, optionally with its target', () => {
  const bad = VALID_TABLE.map((line) => line.replace('resets to normal', 'deletes the row'));
  const findings = boundaryFindings(intentWith(bad));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /after "deletes the row" is not/);
});

test('after accepts defaults to <value> and defaults <value> beside the four words', () => {
  for (const after of ['defaults to normal', 'defaults normal']) {
    const table = VALID_TABLE.map((line) => line.replace('resets to normal', after));
    assert.deepEqual(boundaryFindings(intentWith(table)), []);
  }
  const bare = VALID_TABLE.map((line) => line.replace('resets to normal', 'defaults to'));
  const findings = boundaryFindings(intentWith(bare));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /after "defaults to" is not/);
});

test('every refusal must exist in the owning contract Errors table', () => {
  const bad = VALID_TABLE.map((line) => line.replace('E_INVALID_PRIORITY', 'E_GHOST'));
  const findings = boundaryFindings(intentWith(bad));
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /refusal E_GHOST is not in any contract's Errors table/);
});

test('a refusal order that disagrees with the contract Order column is a finding', () => {
  const line = '| priority | trim | E_EMPTY, E_INVALID_PRIORITY | unchanged |';
  const text = intentWith([
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    line,
  ]);
  const findings = boundaryFindings(text);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /does not match the contract's Order/);
});

test('CRITERION_CODE_UNKNOWN is critical and known contract codes pass', () => {
  const known = intentWith(VALID_TABLE);
  const oneCode = [{
    file: 'contracts/core.md',
    text: CONTRACT.replace('| `E_EMPTY` | empty | 2 | 2 |\n', ''),
  }];
  assert.deepEqual(checkIntent({ text: known, contracts: oneCode }), []);

  const unknown = known.replace('E_INVALID_PRIORITY (check', 'E_GHOST (check');
  const findings = checkIntent({ text: unknown, contracts: CONTRACTS }).filter((f) => f.code === 'CRITERION_CODE_UNKNOWN');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].line, 20);
});

test('contractInfo reads codes and explicit order, falling back to row order', () => {
  const info = contractInfo(CONTRACTS);
  assert.deepEqual([...info.codes].sort(), ['E_EMPTY', 'E_INVALID_PRIORITY']);
  assert.equal(info.order.get('E_INVALID_PRIORITY').value, 1);
  assert.equal(info.order.get('E_EMPTY').value, 2);
});

test('checkBoundaries and checkCriterionCodes skip contract checks with no contracts', () => {
  const criteria = [{ line: 1, text: 'WHEN bad THEN print E_X (check: cmd: npm test).' }];
  assert.deepEqual(checkCriterionCodes({ criteria, file: 'intent.md', contracts: [] }), []);
  assert.deepEqual(checkBoundaries({
    blocks: [{ id: '1', line: 1, lines: [], criteria }],
    file: 'intent.md',
    contracts: [],
  }).map((f) => f.code), ['BOUNDARY_UNSTATED']);
});

test('a contract error code named by no acceptance criterion is CONTRACT_ERROR_NO_CRITERION at warn', () => {
  const text = intentWith(VALID_TABLE);
  const findings = checkIntent({ text, contracts: CONTRACTS })
    .filter((finding) => finding.code === 'CONTRACT_ERROR_NO_CRITERION');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(severityOf('CONTRACT_ERROR_NO_CRITERION'), 'warn');
  assert.equal(findings[0].line, 16);
  assert.equal(findings[0].message, 'contract code E_EMPTY is named by no acceptance criterion');

  const named = text.replace('print E_INVALID_PRIORITY', 'print E_EMPTY');
  assert.deepEqual(
    checkIntent({ text: named, contracts: CONTRACTS })
      .filter((finding) => finding.code === 'CONTRACT_ERROR_NO_CRITERION' && finding.message.includes('E_EMPTY')),
    [],
  );
});

test('CONTRACT_ERROR_NO_CRITERION reports nothing without contracts and starts at the requirement line', () => {
  const criteria = [{ line: 1, text: 'WHEN bad THEN print E_X (check: cmd: npm test).' }];
  assert.deepEqual(checkContractErrorCodes({ criteria, file: 'intent.md', contracts: [] }), []);
  assert.deepEqual(checkContractErrorCodes({ criteria, file: 'intent.md', contracts: null }), []);

  const text = intentWith(VALID_TABLE);
  const none = checkIntent({ text }).filter((finding) => finding.code === 'CONTRACT_ERROR_NO_CRITERION');
  assert.deepEqual(none, []);

  const noRequirement = '## Scope\n\nx\n\n## Non-Goals\n\ny\n';
  const lone = checkIntent({ text: noRequirement, contracts: CONTRACTS })
    .filter((finding) => finding.code === 'CONTRACT_ERROR_NO_CRITERION');
  assert.equal(lone.length, 2);
  assert.ok(lone.every((finding) => finding.line === null));
});

test('an E_ code only inside a proof token does not require a boundaries table', () => {
  const text = [
    '## Scope',
    '',
    'Tasks are parsed.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: Parse tasks',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN an item is invalid THEN THE TOOL SHALL reject it (check: test/tasks.test.js > parseTasks rejects invalid items with E_IO_ITEM).',
    '2. WHEN the result is shown THEN THE TOOL SHALL render it (observable: dialog shows E_IO_ITEM).',
  ].join('\n');
  assert.deepEqual(boundaryFindings(text), []);
});

test('an E_ code in the criterion body still requires a boundaries table', () => {
  const text = [
    '## Scope',
    '',
    'One value is validated.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: Validate the priority',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the priority is invalid THEN THE TOOL SHALL print E_INVALID_PRIORITY (check: cmd: npm test).',
  ].join('\n');
  const findings = boundaryFindings(text);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /carries no boundaries table/);
});

test('a table without all four boundary columns is not a boundaries table', () => {
  const own = [
    '## Scope',
    '',
    'One value is shown.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: Show the priority',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the priority is low THEN THE TOOL SHALL print it (check: cmd: npm test).',
    '',
    '#### Data',
    '',
    '| Input | Meaning |',
    '| --- | --- |',
    '| priority | the priority to show |',
  ].join('\n');
  assert.deepEqual(boundaryFindings(own), []);

  const three = intentWith([
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) |',
    '| --- | --- | --- |',
    '| priority | trim | E_INVALID_PRIORITY |',
  ]);
  const findings = boundaryFindings(three);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /carries no boundaries table/);
});

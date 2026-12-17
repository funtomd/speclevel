import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkIntent } from '../../src/checker/intent.js';
import { parseCheckTarget } from '../../src/checker/proofs.js';
import { checkGate } from '../../src/checker/gate.js';
import { createMemoryTree } from '../../src/tree.js';
import { run as closeRun } from '../../src/commands/close.js';
import { CliError } from '../../src/exit.js';

const PROOF_CODE = 'PROOF_REF_UNRESOLVED';

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture line "${needle}" is absent`);
  return index + 1;
}

function proofs(findings) {
  return findings
    .filter((finding) => finding.code === PROOF_CODE)
    .map((finding) => ({ severity: finding.severity, line: finding.line, message: finding.message }));
}

const THIRD = `
### Requirement 3: Show the row

#### Acceptance Criteria

1. WHEN the row exists THEN THE TOOL SHALL show it (observable: the row appears).
`;

function edgeIntent(cell, suffix = '') {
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
    'The tool toggles a row.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that.',
    '',
    '### Requirement 1: Toggle a row',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the user toggles a row THEN THE TOOL SHALL print the row (check: cmd: npm test).',
    '',
    '#### Edge Matrix',
    '',
    '| operation | empty | exhausted | position | repeat | interleave | failure |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    `| toggle(id) | n/a | n/a | ${cell} | n/a | n/a | n/a |`,
    suffix,
  ].join('\n');
}

function boundaryIntent(proofCell, suffix = '') {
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
    'One value is validated.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: Validate the row',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the row is invalid THEN THE TOOL SHALL print E_EMPTY (check: cmd: npm test).',
    '',
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) | after | proof |',
    '| --- | --- | --- | --- | --- |',
    `| id | none | E_EMPTY | unchanged | ${proofCell} |`,
    suffix,
  ].join('\n');
}

function criteriaIntent(first, targetOne, targetTwo) {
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
    'The tool prints rows.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that.',
    '',
    '### Requirement 1: First row',
    '',
    '#### Acceptance Criteria',
    '',
    `1. WHEN the first row exists THEN THE TOOL SHALL print it ${first}.`,
    '',
    '### Requirement 3: Third row',
    '',
    '#### Acceptance Criteria',
    '',
    `1. WHEN the third row exists THEN THE TOOL SHALL print one ${targetOne}.`,
    `2. WHEN the fourth row exists THEN THE TOOL SHALL print two ${targetTwo}.`,
  ].join('\n');
}

const TEST_TREE = createMemoryTree({
  'specs/demo/intent.md': '',
  'test/toggle.test.js': "test('toggles the middle row', () => {});\ntest('toggles twice', () => {});\n",
  'test/a.test.js': "test('proves one', () => {});\n",
});

test('a concrete cell check resolves against the named test file and fragment', () => {
  const valid = edgeIntent('toggles the middle row (check: test/toggle.test.js > toggles the middle row)');
  assert.deepEqual(proofs(checkIntent({ text: valid, tree: TEST_TREE })), []);

  const missingFile = edgeIntent('toggles the middle row (check: test/missing.test.js > toggles the middle row)');
  const noFile = proofs(checkIntent({ text: missingFile, tree: TEST_TREE }));
  assert.equal(noFile.length, 1);
  assert.equal(noFile[0].severity, 'critical');
  assert.equal(noFile[0].line, lineOf(missingFile, '| toggle(id)'));
  assert.match(noFile[0].message, /does not exist/);

  const missingFragment = edgeIntent('toggles the middle row (check: test/toggle.test.js > a fragment nobody wrote)');
  const noFragment = proofs(checkIntent({ text: missingFragment, tree: TEST_TREE }));
  assert.equal(noFragment.length, 1);
  assert.equal(noFragment[0].severity, 'critical');
  assert.match(noFragment[0].message, /does not contain/);
});

const THIRD_CHAIN = `
### Requirement 3: Show the row

#### Acceptance Criteria

1. WHEN the row exists THEN THE TOOL SHALL show it (check: 3.2).
2. WHEN the row is listed THEN THE TOOL SHALL show one (check: test/a.test.js > proves one).
`;

const THIRD_MISSING = `
### Requirement 3: Show the row

#### Acceptance Criteria

1. WHEN the row exists THEN THE TOOL SHALL show it (check: test/missing.test.js > the row appears).
`;

const THIRD_CYCLE = `
### Requirement 3: Show the row

#### Acceptance Criteria

1. WHEN the row exists THEN THE TOOL SHALL show it (check: 3.2).
2. WHEN the row is listed THEN THE TOOL SHALL show one (check: 3.1).
`;

test('a criterion id in an edge or boundary cell resolves recursively through its criterion', () => {
  const edgeResolved = edgeIntent('(check: 3.1)', THIRD);
  assert.deepEqual(proofs(checkIntent({ text: edgeResolved, tree: TEST_TREE })), []);

  const edgeChain = edgeIntent('(check: 3.1)', THIRD_CHAIN);
  assert.deepEqual(proofs(checkIntent({ text: edgeChain, tree: TEST_TREE })), []);

  const edgeObservable = edgeIntent('(observable: the row stays unchanged)', THIRD);
  assert.deepEqual(proofs(checkIntent({ text: edgeObservable, tree: TEST_TREE })), []);

  const boundaryResolved = boundaryIntent('(check: 3.1)', THIRD);
  assert.deepEqual(proofs(checkIntent({ text: boundaryResolved, tree: TEST_TREE })), []);

  const boundaryObservable = boundaryIntent('(observable: the row stays unchanged)', THIRD);
  assert.deepEqual(proofs(checkIntent({ text: boundaryObservable, tree: TEST_TREE })), []);
});

test('a cell criterion id that is unknown, cyclic or unresolved fails with PROOF_REF_UNRESOLVED', () => {
  const edgeUnknown = edgeIntent('(check: 9.9)', THIRD);
  const unknownFindings = proofs(checkIntent({ text: edgeUnknown, tree: TEST_TREE }));
  assert.equal(unknownFindings.length, 1);
  assert.equal(unknownFindings[0].severity, 'critical');
  assert.equal(unknownFindings[0].line, lineOf(edgeUnknown, '| toggle(id)'));
  assert.match(unknownFindings[0].message, /criterion 9\.9 .*does not exist/);

  const edgeCycle = edgeIntent('(check: 3.1)', THIRD_CYCLE);
  const edgeCycleRow = proofs(checkIntent({ text: edgeCycle, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(edgeCycle, '| toggle(id)'));
  assert.equal(edgeCycleRow.length, 1);
  assert.match(edgeCycleRow[0].message, /cycle/);

  const edgeMissing = edgeIntent('(check: 3.1)', THIRD_MISSING);
  const edgeMissingRow = proofs(checkIntent({ text: edgeMissing, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(edgeMissing, '| toggle(id)'));
  assert.equal(edgeMissingRow.length, 1);
  assert.match(edgeMissingRow[0].message, /does not exist/);

  const boundaryUnknown = boundaryIntent('(check: 9.9)', THIRD);
  const boundaryFindings = proofs(checkIntent({ text: boundaryUnknown, tree: TEST_TREE }));
  assert.equal(boundaryFindings.length, 1);
  assert.equal(boundaryFindings[0].severity, 'critical');
  assert.match(boundaryFindings[0].message, /criterion 9\.9 .*does not exist/);

  const boundaryCycle = boundaryIntent('(check: 3.1)', THIRD_CYCLE);
  const boundaryCycleRow = proofs(checkIntent({ text: boundaryCycle, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(boundaryCycle, '| id | none'));
  assert.equal(boundaryCycleRow.length, 1);
  assert.match(boundaryCycleRow[0].message, /cycle/);

  const edgeGate = edgeIntent('(check: 9.9)', THIRD);
  assert.deepEqual(
    proofs(checkIntent({ text: edgeGate, tree: TEST_TREE, phase: 'close' })).map((f) => f.severity),
    ['critical'],
  );
  assert.deepEqual(
    proofs(checkIntent({ text: edgeGate, tree: TEST_TREE, phase: 'gate' })).map((f) => f.severity),
    ['critical'],
  );
});

function intentDocument(body) {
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
    'The tool prints rows.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that.',
    '',
    body,
  ].join('\n');
}

const LIST_PROOFS = `
### Requirement 2: Source proofs

#### Acceptance Criteria

1. WHEN the tool runs THEN THE TOOL SHALL print one (check: test/a.test.js > proves one).
2. WHEN the tool runs twice THEN THE TOOL SHALL print two (check: test/toggle.test.js > toggles twice).
3. WHEN the tool runs thrice THEN THE TOOL SHALL print three (check: test/toggle.test.js > toggles the middle row).
4. WHEN the tool runs four times THEN THE TOOL SHALL show it (observable: the row appears).
5. WHEN the tool runs five times THEN THE TOOL SHALL print five (check: test/missing.test.js > the row appears).

### Requirement 5: Listed proofs

#### Acceptance Criteria

1. WHEN the list resolves THEN THE TOOL SHALL pass (check: 2.2, 2.4).
`;

const LIST_CYCLE = `
### Requirement 2: Cycle through a list

#### Acceptance Criteria

1. WHEN the list runs THEN THE TOOL SHALL loop (check: 2.2, 2.3).
2. WHEN the loop runs THEN THE TOOL SHALL recurse (check: 2.1).
3. WHEN the row exists THEN THE TOOL SHALL show it (observable: the row appears).

### Requirement 5: Direct through a list

#### Acceptance Criteria

1. WHEN the list is followed THEN THE TOOL SHALL pass (check: 2.1).
`;

test('a comma-separated criterion list resolves every id in cells and direct criteria', () => {
  const edge = edgeIntent('(check: 2.2, 2.4)', LIST_PROOFS);
  assert.deepEqual(proofs(checkIntent({ text: edge, tree: TEST_TREE })), []);

  const boundary = boundaryIntent('(check: 2.2,2.4)', LIST_PROOFS);
  assert.deepEqual(proofs(checkIntent({ text: boundary, tree: TEST_TREE })), []);

  const direct = intentDocument(LIST_PROOFS);
  assert.deepEqual(proofs(checkIntent({ text: direct, tree: TEST_TREE })), []);

  assert.deepEqual(parseCheckTarget('2.2, 2.4'), { criteria: ['2.2', '2.4'], file: null, test: null });
});

test('a comma-separated criterion list fails when any id is unknown or unresolved', () => {
  const edgeUnknown = edgeIntent('(check: 2.2, 9.9)', LIST_PROOFS);
  const unknownFindings = proofs(checkIntent({ text: edgeUnknown, tree: TEST_TREE }));
  assert.equal(unknownFindings.length, 1);
  assert.equal(unknownFindings[0].line, lineOf(edgeUnknown, '| toggle(id)'));
  assert.match(unknownFindings[0].message, /criterion 9\.9 .*does not exist/);

  const edgeUnresolved = edgeIntent('(check: 2.2, 2.5)', LIST_PROOFS);
  const unresolvedFindings = proofs(checkIntent({ text: edgeUnresolved, tree: TEST_TREE }));
  assert.equal(unresolvedFindings.length, 1);
  assert.match(unresolvedFindings[0].message, /does not exist/);

  const directUnknown = intentDocument(LIST_PROOFS.replace('(check: 2.2, 2.4)', '(check: 2.2, 9.9)'));
  const directFindings = proofs(checkIntent({ text: directUnknown, tree: TEST_TREE }));
  assert.equal(directFindings.length, 1);
  assert.match(directFindings[0].message, /does not exist/);
});

test('a comma-separated criterion list fails on a cycle reached through the list', () => {
  const edgeCycle = edgeIntent('(check: 2.1)', LIST_CYCLE);
  const edgeFindings = proofs(checkIntent({ text: edgeCycle, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(edgeCycle, '| toggle(id)'));
  assert.equal(edgeFindings.length, 1);
  assert.match(edgeFindings[0].message, /cycle/);

  const edgeListCycle = edgeIntent('(check: 2.2, 2.1)', LIST_CYCLE);
  const edgeListFindings = proofs(checkIntent({ text: edgeListCycle, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(edgeListCycle, '| toggle(id)'));
  assert.equal(edgeListFindings.length, 1);
  assert.match(edgeListFindings[0].message, /cycle/);

  const directCycle = intentDocument(LIST_CYCLE);
  const directFindings = proofs(checkIntent({ text: directCycle, tree: TEST_TREE }))
    .filter((finding) => finding.line === lineOf(directCycle, 'WHEN the list is followed'));
  assert.equal(directFindings.length, 1);
  assert.match(directFindings[0].message, /cycle/);
});

test('a criterion reference resolves recursively, with unknown ids and cycles rejected', () => {
  const chain = criteriaIntent(
    '(check: 3.1)',
    '(check: 3.2)',
    '(check: test/a.test.js > proves one)',
  );
  assert.deepEqual(proofs(checkIntent({ text: chain, tree: TEST_TREE })), []);

  const toObservable = criteriaIntent('(check: 3.1)', '(check: 3.2)', '(observable: the row appears)');
  assert.deepEqual(proofs(checkIntent({ text: toObservable, tree: TEST_TREE })), []);

  const unknown = criteriaIntent('(check: 9.9)', '(observable: x)', '(observable: y)');
  const unknownFindings = proofs(checkIntent({ text: unknown, tree: TEST_TREE }));
  assert.equal(unknownFindings.length, 1);
  assert.equal(unknownFindings[0].line, lineOf(unknown, 'WHEN the first row'));
  assert.match(unknownFindings[0].message, /does not exist/);

  const cycle = criteriaIntent('(check: 3.1)', '(check: 3.2)', '(check: 3.1)');
  const cycleFindings = proofs(checkIntent({ text: cycle, tree: TEST_TREE }));
  assert.equal(cycleFindings.length, 3);
  assert.ok(cycleFindings.every((finding) => /cycle/.test(finding.message)));
});

test('proof severity is critical in ordinary check, close and gate', () => {
  const text = criteriaIntent('(check: 9.9)', '(observable: x)', '(observable: y)');
  assert.deepEqual(proofs(checkIntent({ text, tree: TEST_TREE })).map((f) => f.severity), ['critical']);
  assert.deepEqual(
    proofs(checkIntent({ text, tree: TEST_TREE, phase: 'close' })).map((f) => f.severity),
    ['critical'],
  );
  assert.deepEqual(
    proofs(checkIntent({ text, tree: TEST_TREE, phase: 'gate' })).map((f) => f.severity),
    ['critical'],
  );
});

test('an open task deferring the proof path is silent until the task is done', () => {
  const text = edgeIntent('toggles the middle row (check: test/future.test.js > will exist)');
  assert.deepEqual(
    proofs(checkIntent({
      text,
      tree: TEST_TREE,
      tasks: [{ outputs: ['test/future.test.js'], done: false }],
    })),
    [],
  );
  const judged = proofs(checkIntent({
    text,
    tree: TEST_TREE,
    tasks: [{ outputs: ['test/future.test.js'], done: true }],
  }));
  assert.equal(judged.length, 1);
  assert.match(judged[0].message, /does not exist/);
});

test('a direct criterion check is critical while authoring for file/fragment and warns for unnamed, and critical in close and gate', () => {
  const directIntent = (check) => [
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
    'One visible behaviour.',
    '',
    '## Non-Goals',
    '',
    'Nothing.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    `1. WHEN the command runs THE TOOL SHALL print the answer ${check}.`,
  ].join('\n');
  const tree = createMemoryTree({
    'test/demo.test.js': "test('the answer', () => {});\n",
  });
  const cases = [
    ['(check: test/missing.test.js > the answer)', 'INTENT_CHECK_FILE_MISSING', 'critical'],
    ['(check: test/demo.test.js > a missing title)', 'INTENT_CHECK_TEST_MISSING', 'critical'],
    ['(check: test/demo.test.js)', 'INTENT_CHECK_UNNAMED', 'warn'],
  ];
  for (const [check, code, authoringSeverity] of cases) {
    const text = directIntent(check);
    const ordinary = checkIntent({ text, tree, evidence: 'optional' })
      .filter((finding) => finding.code === code);
    assert.equal(ordinary.length, 1, `${code}: authoring finding`);
    assert.equal(ordinary[0].severity, authoringSeverity, `${code}: authoring severity`);

    for (const phase of ['close', 'gate']) {
      const gated = checkIntent({ text, tree, evidence: 'optional', phase })
        .filter((finding) => finding.code === code);
      assert.equal(gated.length, 1, `${code}: ${phase} finding`);
      assert.equal(gated[0].severity, 'critical', `${code}: ${phase} is critical under optional`);
    }
  }
});

test('a fragment with an apostrophe matches an escaped quote in the test file', () => {
  const tree = createMemoryTree({
    'test/priority.test.js': "it('setPriority changes a known item\\'s priority', () => {});\n",
  });
  const directText = (fragment) => [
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
    'One visible behaviour.',
    '',
    '## Non-Goals',
    '',
    'Nothing.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    `1. WHEN the command runs THE TOOL SHALL print the answer (check: test/priority.test.js > ${fragment}).`,
  ].join('\n');

  const matched = checkIntent({
    text: directText("setPriority changes a known item's priority"),
    tree,
    evidence: 'optional',
  }).filter((finding) => finding.code === 'INTENT_CHECK_TEST_MISSING');
  assert.deepEqual(matched, []);

  const missing = checkIntent({
    text: directText('setPriority clears the priority'),
    tree,
    evidence: 'optional',
  }).filter((finding) => finding.code === 'INTENT_CHECK_TEST_MISSING');
  assert.equal(missing.length, 1);
  assert.match(missing[0].message, /does not contain/);

  const cell = edgeIntent("(check: test/priority.test.js > setPriority changes a known item's priority)");
  assert.deepEqual(proofs(checkIntent({ text: cell, tree })), []);

  const cellMissing = edgeIntent('(check: test/priority.test.js > setPriority clears the priority)');
  const cellFindings = proofs(checkIntent({ text: cellMissing, tree }));
  assert.equal(cellFindings.length, 1);
  assert.match(cellFindings[0].message, /does not contain/);
});

test('checkGate reports unresolved direct criterion checks as critical', () => {
  const intent = (check) => [
    '---',
    'status: approved',
    'updated: 2026-12-07',
    'revision: 1',
    'blockers: 0',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One visible behaviour.',
    '',
    '## Non-Goals',
    '',
    'Nothing.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    `1. WHEN the command runs THE TOOL SHALL print the answer ${check}.`,
  ].join('\n');
  const cases = [
    ['(check: test/missing.test.js > the answer)', 'INTENT_CHECK_FILE_MISSING', {}],
    [
      '(check: test/demo.test.js > a missing title)',
      'INTENT_CHECK_TEST_MISSING',
      { 'test/demo.test.js': "test('the answer', () => {});\n" },
    ],
    [
      '(check: test/demo.test.js)',
      'INTENT_CHECK_UNNAMED',
      { 'test/demo.test.js': "test('the answer', () => {});\n" },
    ],
  ];
  for (const [check, code, extra] of cases) {
    const tree = createMemoryTree({
      'specs/demo/intent.md': intent(check),
      ...extra,
    });
    const { findings } = checkGate({ tree, changed: ['specs/demo/intent.md'], specsDir: 'specs' });
    const found = findings.filter((finding) => finding.code === code);
    assert.equal(found.length, 1, `${code}: gate finding`);
    assert.equal(found[0].severity, 'critical', `${code}: gate severity`);
  }
});

test('checkGate reports an unresolvable proof reference as critical', () => {
  const intent = [
    '---',
    'status: approved',
    'updated: 2026-12-07',
    'revision: 1',
    'blockers: 0',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One visible behaviour.',
    '',
    '## Non-Goals',
    '',
    'Nothing.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THE TOOL SHALL print the answer (check: 9.9).',
  ].join('\n');
  const tree = createMemoryTree({ 'specs/demo/intent.md': intent });
  const { findings } = checkGate({ tree, changed: ['specs/demo/intent.md'], specsDir: 'specs' });
  const proofFindings = findings.filter((finding) => finding.code === PROOF_CODE);
  assert.equal(proofFindings.length, 1);
  assert.equal(proofFindings[0].severity, 'critical');
});

const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** - a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** - every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** - a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const CLOSE_INTENT = `---
kind: heavy
status: in-progress
agreed_by: alex
agreed_at: 2026-12-08
branch: feature/demo
started: 2026-12-08
shipped:
archived:
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: 9.9).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js > E_EMPTY).
`;

const CLOSE_ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

const CLOSE_CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

One line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

const CLOSE_GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.

**Change.** The command prints one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.

**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.

**Change.** The architecture names the path.
`;

const CLOSE_TASKS = `# Tasks: demo

- [x] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":["1"]}]}
\`\`\`
`;

const CLOSE_EVIDENCE = `${JSON.stringify({
  task: '1',
  owner: 'alex',
  claimedAt: '2026-12-08T10:00:00.000Z',
  claimCommit: 'abcdef1',
  doneAt: '2026-12-08T11:00:00.000Z',
  files: ['src/demo.js', 'specs/demo/tasks.md'],
}, null, 2)}\n`;

const CLOSE_REVIEW = `# Review: demo

## Round 2 — 2026-12-09 — spec-review

- agent: spec-review
- model: test
- date: 2026-12-09
- kind: close
- reviewer: spec-review

- verdict: APPROVED

**Verdict: APPROVED** · 0 blockers
`;

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function closeProject(intentText, { withDemoTest = true } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-proof-close-'));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', intentText);
  write(dir, 'specs/demo/architecture.md', CLOSE_ARCHITECTURE);
  write(dir, 'specs/demo/grill.md', CLOSE_GRILL);
  write(dir, 'specs/demo/contracts/core.md', CLOSE_CONTRACT);
  write(dir, 'specs/demo/tasks.md', CLOSE_TASKS);
  write(dir, 'specs/demo/evidence/1.json', CLOSE_EVIDENCE);
  write(dir, 'specs/demo/review.md', CLOSE_REVIEW);
  if (withDemoTest) {
    write(dir, 'test/demo.test.js', "test('the answer', () => {});\ntest('E_EMPTY', () => {});\n");
  }
  return dir;
}

async function assertCloseRefuses(intentText, expectedCode, options) {
  const dir = closeProject(intentText, options);
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    await assert.rejects(
      closeRun('close', ['demo'], { dir, out: () => {} }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_CLOSE_CHECK');
        assert.match(error.message, new RegExp(expectedCode));
        return true;
      },
    );
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('close refuses an unresolvable proof reference and unresolved direct criterion checks', async () => {
  await assertCloseRefuses(CLOSE_INTENT, 'PROOF_REF_UNRESOLVED');

  await assertCloseRefuses(
    CLOSE_INTENT.replace('(check: 9.9)', '(check: test/missing.test.js > the answer)'),
    'INTENT_CHECK_FILE_MISSING',
  );
  await assertCloseRefuses(
    CLOSE_INTENT.replace('(check: 9.9)', '(check: test/demo.test.js > a missing title)'),
    'INTENT_CHECK_TEST_MISSING',
  );
  await assertCloseRefuses(
    CLOSE_INTENT.replace('(check: 9.9)', '(check: test/demo.test.js)'),
    'INTENT_CHECK_UNNAMED',
  );
});

test('parseCheckTarget trims and strips wrappers around the whole value and the file token', () => {
  assert.deepEqual(parseCheckTarget('test/a.test.js > a finding'), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('`test/a.test.js` > a finding'), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('`test/a.test.js > a finding`'), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('  `test/a.test.js > a finding`  '), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget("'test/a.test.js' > 'a finding'"), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('"test/a.test.js > a finding"'), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('  `test/a.test.js`   >   a finding  '), { file: 'test/a.test.js', test: 'a finding' });
});

test('a criterion check wrapped in backticks around the whole value resolves against the tree', () => {
  const whole = edgeIntent('toggles the middle row (check: `test/toggle.test.js > toggles the middle row`)');
  assert.deepEqual(proofs(checkIntent({ text: whole, tree: TEST_TREE })), []);
  const fileToken = edgeIntent('toggles the middle row (check: `test/toggle.test.js` > toggles the middle row)');
  assert.deepEqual(proofs(checkIntent({ text: fileToken, tree: TEST_TREE })), []);
  const direct = intentDocument([
    '### Requirement 2: Wrapped proof',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the tool runs THEN THE TOOL SHALL print one (check: `test/a.test.js > proves one`).',
  ].join('\n'));
  assert.deepEqual(proofs(checkIntent({ text: direct, tree: TEST_TREE })), []);
});

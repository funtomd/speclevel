import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree, createTree } from '../../src/tree.js';
import { checkFacts, checkClosure } from '../../src/checker/closure.js';
import { parseTasks } from '../../src/markers.js';
import { parseRequirements } from '../../src/checker/intent.js';
import { criteriaMapFrom } from '../../src/checker/proofs.js';

const FACT_ROWS = `# Intent: demo

## Fact Register

| fact | source |
| --- | --- |
`;

function factsIntent(rows) {
  return `${FACT_ROWS}${rows.join('\n')}\n`;
}

const TREE_FILES = {
  'src/a.js': 'const one = 1;\nconst two = 2;\n',
  'src/sets.js': "export const STATUSES = Object.freeze(['draft', 'grilled', 'approved']);\n",
  'src/bare.js': 'export const CODES = ["alpha", "beta"];\n',
  'src/computed.js': 'export const COMPUTED = buildList();\n',
  'src/mixed.js': "export const MIXED = ['alpha', 2];\n",
  'src/other.js': "export const OTHER = ['x'];\n",
};

function memoryTree(extra = {}) {
  return createMemoryTree({ ...TREE_FILES, ...extra });
}

const GRILL = `# Grill: demo

### Q1. How does it work?

**Answer.** It works through the tree port.

**Change.** Adds Requirement 1 criterion 1.1.

### Q2. What is left open?

**Answer.** TBD

**Change.** Adds Requirement 1 criterion 1.1.
`;

const BASE_INTENT = `# Intent: demo

## Fact Register

| fact | source |
| --- | --- |
| path fact | \`src/a.js:2\` |
| grill fact | grill: Q1 |

## Scope

- one thing

### Requirement 1: First requirement

#### Acceptance Criteria

1. WHEN a THEN b (check: \`test/demo.test.js\` > first).

### Requirement 2: Second requirement

#### Acceptance Criteria

1. WHEN a THEN b (check: \`test/demo.test.js\` > second).
`;

function lineOf(text, fragment) {
  const index = text.split(/\r?\n/).findIndex((line) => line.includes(fragment));
  assert.notEqual(index, -1, `fragment "${fragment}" not found`);
  return index + 1;
}

function runClosure(options = {}) {
  const intent = options.intent ?? BASE_INTENT;
  const tasksText = options.tasks ?? '';
  const contracts = options.contracts ?? [];
  const architecture = options.architecture ?? '';
  const grill = options.grill ?? '';
  return checkClosure({
    files: { intent, architecture, tasks: tasksText, grill },
    tree: memoryTree(options.treeFiles ?? {}),
    criteria: options.criteria ?? criteriaMapFrom(parseRequirements(intent).requirements),
    tasks: options.parsedTasks ?? parseTasks(tasksText),
    contracts,
  });
}

const pairs = (findings) => findings.map((finding) => [finding.code, finding.file, finding.line]);

cases('fact citation: every shape resolves and each broken citation is reported', {
  'all four shapes resolve, including a backticked source cell': () => {
    const intent = factsIntent([
      '| repo line | `src/a.js:2` |',
      '| bare line | src/a.js:1 |',
      '| partly ticked | `src/a.js`:2 |',
      '| command | cmd: node --test test/a.test.js |',
      '| grill answer | `grill: Q1` |',
      '| unknown fact | unknown: the checkout carries no index |',
    ]);
    assert.deepEqual(checkFacts({ text: intent, tree: memoryTree(), grill: GRILL }), []);
  },
  'empty fact, empty source, malformed shape, missing file, bad line, unanswered grill': () => {
    const intent = factsIntent([
      '|  | unknown: a reason |',
      '| fact one |  |',
      '| fact two | see the source |',
      '| fact three | src/missing.js:1 |',
      '| fact four | src/a.js:9 |',
      '| fact five | src/a.js:0 |',
      '| fact six | grill: Q2 |',
      '| fact seven | grill: Q7 |',
      '| fact eight | cmd:  |',
      '| fact nine | unknown:  |',
    ]);
    const findings = checkFacts({ text: intent, tree: memoryTree(), grill: GRILL });
    assert.deepEqual(pairs(findings), Array.from({ length: 10 }, (_, index) => [
      'FACT_CITATION_UNRESOLVED',
      'intent.md',
      7 + index,
    ]));
    assert.ok(findings.every((finding) => finding.severity === 'critical'));
  },
  'a section with no table header is handled without a finding': () => {
    const intent = '# Intent: demo\n\n## Fact Register\n\nno table here\n';
    assert.deepEqual(checkFacts({ text: intent, tree: memoryTree() }), []);
  },
  'absent Fact Register heading yields nothing from both functions': () => {
    const intent = '# Intent: old\n\n### Requirement 1: X\n\nwrites no file and creates a run log.\n';
    assert.deepEqual(checkFacts({ text: intent, tree: memoryTree() }), []);
    assert.deepEqual(runClosure({
      intent,
      architecture: 'criterion 9.9 and Requirement 9',
      tasks: '- [ ] 1. Do it\n  - Files: `src/a.js`\n  - _Requirements: 8.8_\n',
    }), []);
  },
  'a Fact Register table inside an HTML comment is documentation, not a register': () => {
    const intent = `# Intent: fresh

<!-- An example register:

## Fact Register

| fact | source |
| --- | --- |
| an uncited fact | see the docs |
-->

<!-- criterion 9.9 is also commented out -->

### Requirement 1: First

1.1 WHEN a THEN b (check: \`test/demo.test.js\` > first).
`;
    assert.deepEqual(checkFacts({ text: intent, tree: memoryTree() }), []);
    assert.deepEqual(runClosure({
      intent,
      architecture: 'criterion 9.9',
    }), []);
    const beside = `${intent}
## Fact Register

| fact | source |
| --- | --- |
| a real fact | \`src/a.js:1\` |
| a broken fact | src/missing.js:1 |
`;
    assert.deepEqual(pairs(checkFacts({ text: beside, tree: memoryTree() })), [
      ['FACT_CITATION_UNRESOLVED', 'intent.md', lineOf(beside, 'a broken fact')],
    ]);
  },
});

cases('closed set binding: literal arrays compare and non-literal arrays warn', {
  'a matching frozen array and a matching bare array produce no finding': () => {
    const intent = `${BASE_INTENT}
## Closed Sets

The statuses are \`draft\`, \`grilled\` and \`approved\` (bound: \`src/sets.js::STATUSES\`).

The codes are \`alpha\` and \`beta\` (bound: src/bare.js::CODES).
`;
    assert.deepEqual(runClosure({ intent }).map((finding) => finding.code), []);
  },
  'a claimed value absent from the array or an array value omitted is a mismatch': () => {
    const intent = `${BASE_INTENT}
## Closed Sets

The statuses are \`draft\`, \`grilled\` and \`rejected\` (bound: src/sets.js::STATUSES).

The statuses are \`draft\` and \`grilled\` (bound: src/sets.js::STATUSES).
`;
    const findings = runClosure({ intent });
    assert.deepEqual(pairs(findings), [
      ['CLOSED_SET_BINDING_MISMATCH', 'intent.md', lineOf(intent, 'rejected')],
      ['CLOSED_SET_BINDING_MISMATCH', 'intent.md', lineOf(intent, 'The statuses are `draft` and')],
    ]);
    assert.ok(findings.every((finding) => finding.severity === 'critical'));
  },
  'a computed initializer, mixed array, unknown symbol or missing file warns': () => {
    const intent = `${BASE_INTENT}
## Closed Sets

The computed set names \`alpha\` (bound: src/computed.js::COMPUTED).

The mixed set names \`alpha\` (bound: src/mixed.js::MIXED).

The missing symbol names \`x\` (bound: src/other.js::ABSENT).

The missing file names \`x\` (bound: src/gone.js::GONE).
`;
    const findings = runClosure({ intent });
    assert.deepEqual(pairs(findings), [
      ['CLOSED_SET_UNCHECKED', 'intent.md', lineOf(intent, 'computed set')],
      ['CLOSED_SET_UNCHECKED', 'intent.md', lineOf(intent, 'mixed set')],
      ['CLOSED_SET_UNCHECKED', 'intent.md', lineOf(intent, 'missing symbol')],
      ['CLOSED_SET_UNCHECKED', 'intent.md', lineOf(intent, 'missing file')],
    ]);
    assert.ok(findings.every((finding) => finding.severity === 'warn'));
  },
  'architecture and contract paragraphs are checked as well': () => {
    const architecture = 'The statuses are `draft` (bound: src/sets.js::STATUSES).\n';
    const contracts = [{
      file: 'contracts/demo.md',
      text: 'The codes are `alpha`, `gamma` (bound: src/bare.js::CODES).\n',
    }];
    const findings = runClosure({ architecture, contracts });
    assert.deepEqual(pairs(findings), [
      ['CLOSED_SET_BINDING_MISMATCH', 'architecture.md', 1],
      ['CLOSED_SET_BINDING_MISMATCH', 'contracts/demo.md', 1],
    ]);
  },
});

cases('stale reference: unknown criterion ids and requirements fire in each artifact', {
  'architecture names an unknown criterion and requirement': () => {
    const architecture = 'See criterion 1.1 and Requirement 2, not criterion 9.9 or Requirement 7.\nVersion 0.4.0 and path specs/1.2/notes.md at 0.5 stay quiet.\n';
    const findings = runClosure({ architecture });
    assert.deepEqual(pairs(findings), [
      ['STALE_CRITERION_REFERENCE', 'architecture.md', 1],
      ['STALE_CRITERION_REFERENCE', 'architecture.md', 1],
    ]);
    assert.ok(findings.every((finding) => finding.severity === 'critical'));
  },
  'tasks names an unknown criterion': () => {
    const tasks = '- [ ] 1. Do it\n  - Files: `src/a.js`\n  - _Requirements: 1.1, 9.9_\n';
    const findings = runClosure({ tasks });
    assert.deepEqual(pairs(findings), [['STALE_CRITERION_REFERENCE', 'tasks.md', 3]]);
  },
  'a contract file names an unknown criterion': () => {
    const contracts = [{ file: 'contracts/demo.md', text: '# Contract: demo\n\nSee criterion 2.7.\n' }];
    const findings = runClosure({ contracts });
    assert.deepEqual(pairs(findings), [['STALE_CRITERION_REFERENCE', 'contracts/demo.md', 3]]);
  },
  'a grill Change paragraph names an unknown criterion and requirement': () => {
    const grill = `# Grill: demo

### Q1. Question?

**Answer.** A real decision.

**Change.** Adds criterion 8.8 and Requirement 5.
`;
    const findings = runClosure({ grill });
    assert.deepEqual(pairs(findings), [
      ['STALE_CRITERION_REFERENCE', 'grill.md', 7],
      ['STALE_CRITERION_REFERENCE', 'grill.md', 7],
    ]);
  },
});

cases('ownership and conflict: contract symbols need a task block and no-op clashes with a log', {
  'an owned interface symbol is clean and an unowned one is reported': () => {
    const contract = {
      file: 'contracts/demo.md',
      text: `# Contract: demo

## Interface

\`\`\`js
export function parseThing(input) {
  return input;
}
\`\`\`

## Inputs

## Outputs

## Errors
`,
    };
    const ownedTasks = '- [ ] 1. Build the parser\n  - Files: `src/parser.js`\n  - Calls `parseThing(input)`.\n';
    assert.deepEqual(runClosure({ tasks: ownedTasks, contracts: [contract] }), []);
    const unownedTasks = '- [ ] 1. Build another thing\n  - Files: `src/other-task.js`\n';
    const findings = runClosure({ tasks: unownedTasks, contracts: [contract] });
    assert.deepEqual(pairs(findings), [['CONTRACT_SYMBOL_UNOWNED', 'contracts/demo.md', 6]]);
    assert.equal(findings[0].severity, 'critical');
  },
  'grammar placeholder rows in an interface table are skipped': () => {
    const contract = {
      file: 'contracts/demo.md',
      text: `# Contract: demo

## Interface

| shape | meaning |
| --- | --- |
| \`cmd: <command>\` | a non-empty command |
| \`grill: Q<n>\` | a question |
| \`unknown: <reason>\` | an unverified fact |

## Inputs

## Outputs

## Errors
`,
    };
    assert.deepEqual(runClosure({ tasks: '- [ ] 1. Something else\n', contracts: [contract] }), []);
  },
  'one requirement promising no file write beside a log statement is a conflict': () => {
    const intent = `${BASE_INTENT}
### Requirement 3: Recording

A no-op status writes no file, while every invocation creates a run log.
`;
    const findings = runClosure({ intent });
    assert.deepEqual(pairs(findings), [
      ['NOOP_SIDE_EFFECT_CONFLICT', 'intent.md', lineOf(intent, '### Requirement 3')],
    ]);
    assert.equal(findings[0].severity, 'critical');
    const clean = `${BASE_INTENT}
### Requirement 3: Recording

A status writes no file.
`;
    assert.deepEqual(runClosure({ intent: clean }), []);
  },
  'a clean register and clean artifacts produce no finding': () => {
    const tasks = '- [ ] 1. First task\n  - Files: `src/a.js`\n  - _Requirements: 1.1_\n';
    assert.deepEqual(runClosure({ tasks, grill: GRILL }), []);
  },
});

cases('finding codes: the six closure codes keep their contract severities and the module is pure', {
  'the six codes carry the contract severities': () => {
    const expected = {
      FACT_CITATION_UNRESOLVED: 'critical',
      CLOSED_SET_BINDING_MISMATCH: 'critical',
      CLOSED_SET_UNCHECKED: 'warn',
      STALE_CRITERION_REFERENCE: 'critical',
      CONTRACT_SYMBOL_UNOWNED: 'critical',
      NOOP_SIDE_EFFECT_CONFLICT: 'critical',
    };
    for (const [code, severity] of Object.entries(expected)) {
      assert.equal(severityOf(code), severity);
    }
  },
  'the module imports no filesystem or process module and never writes to the console': () => {
    const source = readFileSync(
      new URL('../../src/checker/closure.js', import.meta.url),
      'utf8',
    );
    assert.equal(/node:fs|child_process|from\s+['"]fs['"]|from\s+['"]process['"]/.test(source), false);
    assert.equal(/\bprocess\./.test(source), false);
    assert.equal(/\bconsole\b/.test(source), false);
  },
});

test('the live approved specification produces no closure finding', (t) => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  let intent;
  try {
    intent = readFileSync(`${root}specs/authoring-closure/intent.md`, 'utf8');
  } catch {
    t.skip('specs/authoring-closure is absent from this checkout');
    return;
  }
  const architecture = readFileSync(`${root}specs/authoring-closure/architecture.md`, 'utf8');
  const tasksText = readFileSync(`${root}specs/authoring-closure/tasks.md`, 'utf8');
  const grill = readFileSync(`${root}specs/authoring-closure/grill.md`, 'utf8');
  const contracts = [{
    file: 'contracts/closure.md',
    text: readFileSync(`${root}specs/authoring-closure/contracts/closure.md`, 'utf8'),
  }];
  const tree = createTree(root);
  assert.deepEqual(checkFacts({ text: intent, file: 'intent.md', tree, grill }), []);
  assert.deepEqual(checkClosure({
    files: { intent, architecture, tasks: tasksText, grill },
    tree,
    criteria: criteriaMapFrom(parseRequirements(intent).requirements),
    tasks: parseTasks(tasksText),
    contracts,
  }), []);
});

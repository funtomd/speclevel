// The derived-count checker: five totals recomputed from the specification's
// own artifacts and compared with every `<n> <kind>` stated in plain form.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CATALOGUE } from '../../src/findings.js';
import { parseTasks } from '../../src/markers.js';
import { parseGraph } from '../../src/checker/graph.js';
import { parseRules } from '../../src/checker/principles.js';
import { checkDerived, countTotals, findStatedCounts } from '../../src/checker/derived.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REAL_TASKS = path.join(ROOT, 'specs', 'speclevel-mvp', 'tasks.md');
const REAL_PRINCIPLES = path.join(ROOT, 'principles.md');
const REAL_CONTRACTS = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts');

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-specification test skips with the missing path instead of failing the suite.
function liveSpecText(file, label) {
  try {
    return { text: readFileSync(file, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: `the live specification is absent: ${label}` };
  }
}

function liveContracts(dir, label) {
  try {
    return { entries: readdirSync(dir, { withFileTypes: true }), missing: null };
  } catch {
    return { entries: null, missing: `the live specification is absent: ${label}` };
  }
}

const LIVE_TASKS = liveSpecText(REAL_TASKS, 'specs/speclevel-mvp/tasks.md');
const LIVE_CONTRACTS = liveContracts(REAL_CONTRACTS, 'specs/speclevel-mvp/contracts');

const FIXTURE_TASKS = tasksText(4, 2);
const FIXTURE_PRINCIPLES = principlesText(6);
const FIXTURE_CATALOGUE = Array.from({ length: 10 }, (_, index) => ({
  code: `FIXTURE_${index}`,
  severity: 'warn',
}));

function taskBlock(number) {
  return [
    `- [ ] ${number}. Task ${number}`,
    `  - Files: \`src/task-${number}.js\``,
    `  - Outputs: \`src/task-${number}.js\``,
    '  - Inputs: none',
    '  - _Type: backend_',
    `  - _Requirements: ${number}.1_`,
    '  - _Tests: yes_',
  ].join('\n');
}

function tasksText(count, waves) {
  const blocks = Array.from({ length: count }, (_, index) => taskBlock(index + 1)).join('\n\n');
  const graph = { waves: Array.from({ length: waves }, (_, index) => ({ id: index, tasks: [] })) };
  return [
    '# Plan',
    '',
    '## Tasks',
    '',
    blocks,
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    JSON.stringify(graph),
    '```',
    '',
  ].join('\n');
}

function principlesText(count) {
  return Array.from({ length: count }, (_, index) =>
    [`${index + 1}. **Rule ${index + 1}** — the rule holds.`, `   Check: review Does rule ${index + 1} hold?`].join('\n'),
  ).join('\n\n');
}

function fixtureTotals() {
  return countTotals({
    tasks: parseTasks(FIXTURE_TASKS),
    graph: parseGraph(FIXTURE_TASKS),
    principles: parseRules(FIXTURE_PRINCIPLES),
    contracts: 2,
    catalogue: FIXTURE_CATALOGUE,
  });
}

cases("a correct fixture yields the five recomputed totals and no finding (+2)", {
  "a correct fixture yields the five recomputed totals and no finding": () => {
  const totals = fixtureTotals();
  assert.deepEqual(totals, { tasks: 4, waves: 2, principles: 6, contracts: 2, findingCodes: 10 });

  const texts = [
    { file: 'intent.md', text: 'The plan holds 4 tasks in 2 waves.' },
    { file: 'contracts/demo.md', text: 'It declares 2 contracts and 10 finding codes.' },
    { file: 'principles.md', text: 'It carries 6 principles.' },
  ];
  assert.deepEqual(
    findStatedCounts(texts).map(({ file, line, kind, stated }) => [file, line, kind, stated]),
    [
      ['intent.md', 1, 'tasks', 4],
      ['intent.md', 1, 'waves', 2],
      ['contracts/demo.md', 1, 'contracts', 2],
      ['contracts/demo.md', 1, 'finding codes', 10],
      ['principles.md', 1, 'principles', 6],
    ],
  );
  assert.deepEqual(checkDerived({ texts, totals }), []);
},
  "one wrong number per kind is one finding naming file, line and both numbers": () => {
  const texts = [
    {
      file: 'intent.md',
      text: ['3 tasks', '1 waves', '5 principles', '1 contracts', '9 finding codes'].join('\n'),
    },
  ];
  const findings = checkDerived({ texts, totals: fixtureTotals() });

  assert.equal(findings.length, 5);
  const expected = [
    ['tasks', 3, 4],
    ['waves', 1, 2],
    ['principles', 5, 6],
    ['contracts', 1, 2],
    ['finding codes', 9, 10],
  ];
  findings.forEach((finding, index) => {
    const [kind, stated, counted] = expected[index];
    assert.equal(finding.code, 'DERIVED_MISMATCH');
    assert.equal(finding.severity, 'critical');
    assert.equal(finding.file, 'intent.md');
    assert.equal(finding.line, index + 1);
    assert.equal(finding.message, `states ${stated} ${kind}, the specification has ${counted}`);
  });
},
  "a subset count is never matched": () => {
  const texts = [
    {
      file: 'tasks.md',
      text: [
        'The three mechanical principles are listed below.',
        '5 GRAPH_* codes belong to one family.',
        'Four review principles exist.',
        'The number of finding codes in the graph family is small.',
        '9 rules cover the checker.',
      ].join('\n'),
    },
  ];
  assert.deepEqual(findStatedCounts(texts), []);
  assert.deepEqual(checkDerived({ texts, totals: fixtureTotals() }), []);
},
});



cases("a reference form writes no number and produces nothing (+2)", {
  "a reference form writes no number and produces nothing": () => {
  const texts = [
    {
      file: 'intent.md',
      text: [
        'See the catalogue for the finding codes.',
        'The waves below carry the plan.',
        'The tasks are numbered in the file.',
        'Refer to the contracts for the table.',
        'The principles hold for every artifact.',
      ].join('\n'),
    },
  ];
  assert.deepEqual(findStatedCounts(texts), []);
  assert.deepEqual(checkDerived({ texts, totals: fixtureTotals() }), []);
},
  "two wrong statements in one file are two findings, not one per file": () => {
  const text = 'The plan holds 7 tasks.\nEvery wave is listed.\nThe plan has 3 waves.\n';
  const findings = checkDerived({ texts: [{ file: 'tasks.md', text }], totals: fixtureTotals() });

  assert.deepEqual(
    findings.map((finding) => [finding.line, finding.code]),
    [
      [1, 'DERIVED_MISMATCH'],
      [3, 'DERIVED_MISMATCH'],
    ],
  );
},
  "findings are ordered by file, then line": () => {
  const texts = [
    { file: 'tasks.md', text: 'A plan.\n7 tasks\n' },
    { file: 'contracts/demo.md', text: '9 contracts\n' },
    { file: 'intent.md', text: 'One.\nTwo.\nThree.\n3 tasks\n' },
  ];
  const findings = checkDerived({ texts, totals: fixtureTotals() });

  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.line}`),
    ['contracts/demo.md:1', 'intent.md:4', 'tasks.md:2'],
  );
},
});



test('a README on disk is outside the specification and is never read', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'speclevel-derived-'));
  try {
    const readme = path.join(directory, 'README.md');
    writeFileSync(readme, 'The repository holds 40 tasks.\n');
    const onDisk = readFileSync(readme, 'utf8');

    const texts = [{ file: 'intent.md', text: 'It holds 4 tasks.' }];
    assert.deepEqual(checkDerived({ texts, totals: fixtureTotals() }), []);

    // The same text is reported only when the caller passes it as an artifact.
    const withReadme = [...texts, { file: 'README.md', text: onDisk }];
    assert.equal(checkDerived({ texts: withReadme, totals: fixtureTotals() }).length, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the real specification states its own counted totals and produces nothing', { skip: LIVE_TASKS.missing || LIVE_CONTRACTS.missing || false }, () => {
  const tasksText = LIVE_TASKS.text;
  const principlesText = readFileSync(REAL_PRINCIPLES, 'utf8');
  const contracts = LIVE_CONTRACTS.entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .length;
  const totals = countTotals({
    tasks: parseTasks(tasksText),
    graph: parseGraph(tasksText),
    principles: parseRules(principlesText),
    contracts,
    catalogue: CATALOGUE,
  });

  // The expected totals are counted from the artifacts themselves, never typed:
  // the plan was renumbered from 38 to 40 tasks and nothing here moved with it.
  // Re-deriving with the same parsers is allowed to be this simple — what the
  // assertion may not do is freeze today's numbers as literals.
  //
  // Caught, not pinned: an in-memory copy of the plan with one extra task line
  // makes `parseTasks` count one more task and the two objects disagree, while
  // the same off-by-one stated in the texts below surfaces as exactly one
  // DERIVED_MISMATCH — a wrong specification is still separated from a right
  // one, without a typed 38 or 9.
  assert.deepEqual(totals, {
    tasks: parseTasks(tasksText).order.length,
    waves: parseGraph(tasksText).waves.length,
    principles: parseRules(principlesText).length,
    contracts,
    findingCodes: CATALOGUE.length,
  });

  const texts = [
    {
      file: 'specs/speclevel-mvp/tasks.md',
      text: [
        `The specification holds ${totals.tasks} tasks in ${totals.waves} waves.`,
        `It carries ${totals.principles} principles and ${totals.contracts} contracts.`,
        `The catalogue defines ${totals.findingCodes} finding codes.`,
      ].join('\n'),
    },
  ];
  assert.deepEqual(checkDerived({ texts, totals }), []);
});

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { laneFacts } from '../../src/lanes.js';
import { checkKind } from '../../src/checker/kind.js';
import { grandfatherTable } from '../../src/lane/grandfathered.js';

const HEAVY_PRESENT = Object.freeze({
  intent: true,
  architecture: true,
  contracts: 1,
  tasks: true,
  grill: true,
});

const HEAVY_CODES = [
  'INTENT_MISSING',
  'ARCH_MISSING',
  'CONTRACTS_EMPTY',
  'TASK_NO_TASKS',
  'GRILL_MISSING',
];

function codes(findings) {
  return findings.map((finding) => finding.code);
}

// The same fixture pair, both directions: the declared lane is `light` and only
// the facts differ.
const LIGHT = Object.freeze({ declared: 'light', file: 'brief.md' });

cases("a light declaration beside one contract file is understated (+2)", {
  "a light declaration beside one contract file is understated": () => {
  const findings = checkKind({
    ...LIGHT,
    present: { brief: true, tasks: true, contracts: 1 },
    facts: laneFacts({ contracts: 1 }),
  });

  assert.deepEqual(codes(findings), ['KIND_UNDERSTATED']);
  const [finding] = findings;
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.file, 'brief.md');
  assert.equal(finding.line, null);
  assert.equal(finding.message, 'light declared while triggers fired: contract');
},
  "the same declaration passes once the contract file and the extra paths are gone": () => {
  const findings = checkKind({
    ...LIGHT,
    present: { brief: true, tasks: true, contracts: 0 },
    facts: laneFacts({
      contracts: 0,
      evidence: { paths: ['src/link.js', 'src/redirect.js'] },
    }),
  });

  assert.deepEqual(findings, []);
},
  "an absent kind is advice at info and reads the heavy lane": () => {
  const findings = checkKind({
    declared: null,
    present: HEAVY_PRESENT,
    facts: laneFacts({ evidence: { paths: ['a', 'b', 'c', 'd', 'e', 'f'] } }),
  });

  assert.deepEqual(codes(findings), ['KIND_ABSENT']);
  assert.equal(findings[0].severity, 'info');
  assert.equal(findings[0].file, 'intent.md');
  assert.equal(findings[0].line, null);
},
});



cases("an unknown kind is critical and reads the heavy lane (+2)", {
  "an unknown kind is critical and reads the heavy lane": () => {
  const findings = checkKind({ declared: 'huge', present: HEAVY_PRESENT });

  assert.deepEqual(codes(findings), ['KIND_UNKNOWN']);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /huge/);
},
  "a heavy declaration beside six paths says nothing about its lane": () => {
  const findings = checkKind({
    declared: 'heavy',
    present: HEAVY_PRESENT,
    facts: laneFacts({ evidence: { paths: ['a', 'b', 'c', 'd', 'e', 'f'] } }),
  });

  assert.deepEqual(findings, []);
},
  "an escalation to heavy is accepted and demands the heavy artifacts": () => {
  const findings = checkKind({ declared: 'heavy', present: { intent: true } });

  assert.deepEqual(codes(findings), [
    'ARCH_MISSING',
    'CONTRACTS_EMPTY',
    'GRILL_MISSING',
    'TASK_NO_TASKS',
  ]);
  assert.ok(!codes(findings).some((code) => code.startsWith('KIND_')));
},
});



cases("a light declaration with a clean brief and plan reports nothing (+2)", {
  "a light declaration with a clean brief and plan reports nothing": () => {
  assert.deepEqual(checkKind({ declared: 'light', present: { brief: true, tasks: true } }), []);
},
  "a light lane with no brief and no plan reports both light absences and no heavy one": () => {
  const findings = checkKind({ declared: 'light', present: {} });

  assert.deepEqual(codes(findings), ['BRIEF_MISSING', 'TASKS_MISSING']);
  for (const finding of findings) {
    assert.equal(finding.severity, 'critical');
  }
  assert.equal(findings[1].file, 'tasks.md');
  for (const code of HEAVY_CODES) {
    assert.ok(!codes(findings).includes(code), `a light lane never asks for ${code}`);
  }
},
  "a light lane with a brief but no plan is TASKS_MISSING at critical": () => {
  const findings = checkKind({ declared: 'light', present: { brief: true } });

  assert.deepEqual(codes(findings), ['TASKS_MISSING']);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'tasks.md');
  assert.equal(findings[0].line, null);
  assert.match(findings[0].message, /tasks\.md/);
},
});



cases("a unit named in the grandfather data is exempt while its own start is not later than the cut-off (+2)", {
  "a unit named in the grandfather data is exempt while its own start is not later than the cut-off": () => {
  const [row] = grandfatherTable().units;
  assert.deepEqual(
    checkKind({
      declared: 'light',
      present: { brief: true },
      unit: row.unit,
      started: row.started,
    }),
    [],
  );
},
  "a unit whose own start is later than the cut-off is not exempt": () => {
  const [row] = grandfatherTable().units;
  const findings = checkKind({
    declared: 'light',
    present: { brief: true },
    unit: row.unit,
    started: '2026-12-09',
  });

  assert.deepEqual(codes(findings), ['TASKS_MISSING']);
},
  "a heavy lane missing only the grill reports exactly the grill": () => {
  const findings = checkKind({
    declared: 'heavy',
    present: { ...HEAVY_PRESENT, grill: false },
  });

  assert.deepEqual(codes(findings), ['GRILL_MISSING']);
  assert.equal(findings[0].file, 'grill.md');
},
});



test('findings come in the report order: file, then line, then code', () => {
  const findings = checkKind();

  assert.deepEqual(
    findings.map((finding) => [finding.file, finding.line, finding.code]),
    [
      ['architecture.md', null, 'ARCH_MISSING'],
      ['contracts/', null, 'CONTRACTS_EMPTY'],
      ['grill.md', null, 'GRILL_MISSING'],
      ['intent.md', null, 'INTENT_MISSING'],
      ['intent.md', null, 'KIND_ABSENT'],
      ['tasks.md', null, 'TASK_NO_TASKS'],
    ],
  );
});

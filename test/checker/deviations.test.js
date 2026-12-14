import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { checkDeviations } from '../../src/checker/deviations.js';

// The five field lines of the contract's deviation grammar.
const CLEAN_FIELDS = [
  '- task: 12',
  '- status: open',
  '- evidence: `src/checker/tasks.js:41` \u2014 the upstream field is absent',
  '- change: read the field defensively',
  '- why: the contract already allows an absent field',
];

// `# Deviations` on line 1, a blank line, then the entries. An entry with a
// heading at line 3 puts its five field lines at 5..9.
function doc(...entries) {
  return ['# Deviations', '', ...entries].join('\n');
}

function entry(number, fields = CLEAN_FIELDS) {
  return [`## D${number} \u2014 2026-12-07`, '', ...fields].join('\n');
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function lines(findings) {
  return findings.map((finding) => finding.line);
}

cases("a clean deviation yields nothing (+2)", {
  "a clean deviation yields nothing": () => {
  assert.deepEqual(checkDeviations({ text: doc(entry('1')) }), []);
},
  "a deviation that records a choice and a reason alone is clean": () => {
  const fields = [
    '- task: 7',
    '- status: accepted',
    '- evidence: `src/amend.js:41`',
    '- change: split the helper in two',
    '- why: the second half is reused by the command',
  ];
  assert.deepEqual(checkDeviations({ text: doc(entry('1', fields)) }), []);
},
  "a deviation naming a contract path is DEVIATION_OUT_OF_LANE at warn": () => {
  const fields = [
    ...CLEAN_FIELDS.slice(0, 4),
    '- why: contracts/cli.md needs a new error row',
  ];
  const findings = checkDeviations({ text: doc(entry('1', fields)) });
  assert.deepEqual(codes(findings), ['DEVIATION_OUT_OF_LANE']);
  assert.deepEqual(lines(findings), [9]);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].file, 'deviations.md');
},
});



cases("a mention is reported at the line it sits on, whichever field carries it (+2)", {
  "a mention is reported at the line it sits on, whichever field carries it": () => {
  const fields = [
    '- task: 12',
    '- status: open',
    '- evidence: `src/x.js:1`',
    '- change: widen the exit table of contracts/cli.md',
    '- why: the caller needs the extra code',
  ];
  const findings = checkDeviations({ text: doc(entry('1', fields)) });
  assert.deepEqual(codes(findings), ['DEVIATION_OUT_OF_LANE']);
  assert.deepEqual(lines(findings), [8]);
},
  "a requirement identifier is DEVIATION_OUT_OF_LANE as well": () => {
  for (const mention of ['Requirement 38', '38.4']) {
    const fields = [...CLEAN_FIELDS.slice(0, 4), `- why: ${mention} now reads differently`];
    const findings = checkDeviations({ text: doc(entry('1', fields)) });
    assert.deepEqual(codes(findings), ['DEVIATION_OUT_OF_LANE'], mention);
    assert.deepEqual(lines(findings), [9], mention);
  }
},
  "one entry with two out-of-lane mentions yields one finding": () => {
  const fields = [
    ...CLEAN_FIELDS.slice(0, 4),
    '- why: contracts/cli.md and Requirement 38 both change',
  ];
  const findings = checkDeviations({ text: doc(entry('1', fields)) });
  assert.deepEqual(codes(findings), ['DEVIATION_OUT_OF_LANE']);
  assert.deepEqual(lines(findings), [9]);
},
});



cases("a clean entry beside an out-of-lane one yields only the second finding (+2)", {
  "a clean entry beside an out-of-lane one yields only the second finding": () => {
  const second = [
    ...CLEAN_FIELDS.slice(0, 4),
    '- why: contracts/check.md needs a new row',
  ];
  const findings = checkDeviations({ text: doc(entry('1'), entry('2', second)) });
  assert.deepEqual(codes(findings), ['DEVIATION_OUT_OF_LANE']);
  assert.deepEqual(lines(findings), [16]);
},
  "the caller file name is carried on every finding": () => {
  const fields = [...CLEAN_FIELDS.slice(0, 4), '- why: Requirement 1 changes'];
  const findings = checkDeviations({
    text: doc(entry('1', fields)),
    file: 'specs/x/deviations.md',
  });
  assert.equal(findings[0].file, 'specs/x/deviations.md');
},
  "an empty or malformed input yields nothing instead of throwing": () => {
  assert.deepEqual(checkDeviations(), []);
  assert.deepEqual(checkDeviations({ text: '' }), []);
  assert.deepEqual(checkDeviations({ text: 42 }), []);
  assert.deepEqual(checkDeviations({ text: '# Deviations\n\nNo entry yet.\n' }), []);
},
});



cases("every finding takes its severity from the catalogue (+1)", {
  "every finding takes its severity from the catalogue": () => {
  const first = [...CLEAN_FIELDS.slice(0, 4), '- why: contracts/a.md changes'];
  const second = [...CLEAN_FIELDS.slice(0, 4), '- why: Requirement 2 changes'];
  const findings = checkDeviations({ text: doc(entry('1', first), entry('2', second)) });
  assert.equal(findings.length, 2);
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
},
  "the checker imports no filesystem, child spawn or global object": () => {
  const source = readFileSync(new URL('../../src/checker/deviations.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
});

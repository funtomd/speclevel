// The register checker: one refusal per file, under the amendment family's
// rejected subdirectory. Three rows carry a finding; the request that a record
// was refused for is a hole the readers see and no code reports.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkRegister, parseRegister } from '../../src/checker/register.js';

const FILE = 'amendments/rejected/three-lanes.md';

const CLEAN = [
  '# Rejected: three-lanes',
  '',
  '- **Requested.** A third lane for defects, with its own gate and its own artifact.',
  '- **Refused.** 2026-12-07, by the owner.',
  '- **Reason.** A third lane needs a third rule for choosing it.',
  '- **Reopen when.** A defect class appears that no acceptance criterion can express.',
];

function check(text, file = FILE) {
  return checkRegister({ files: [{ file, text }] });
}

function record(fields) {
  return fields.join('\n');
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function lines(findings) {
  return findings.map((finding) => finding.line);
}

cases("a well-formed record yields nothing and its model carries the six fields (+2)", {
  "a well-formed record yields nothing and its model carries the six fields": () => {
  const parsed = parseRegister(record(CLEAN), FILE);

  assert.deepEqual(check(record(CLEAN)), []);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.file, FILE);
  assert.equal(parsed.slug, 'three-lanes');
  assert.match(parsed.requested, /A third lane for defects/);
  assert.equal(parsed.date, '2026-12-07');
  assert.equal(parsed.by, 'the owner');
  assert.match(parsed.reason, /needs a third rule/);
  assert.match(parsed.reopen, /A defect class appears/);
},
  "a record with no \"# Rejected:\" heading is critical": () => {
  const untitled = check(record(CLEAN.slice(2)));
  const wrong = check(record(['# Three lanes', ...CLEAN.slice(1)]));

  assert.deepEqual(codes(untitled), ['AMENDMENT_NO_TITLE']);
  assert.deepEqual(lines(untitled), [null], 'a record with no heading at all names no line');
  assert.equal(untitled[0].severity, severityOf('AMENDMENT_NO_TITLE'));
  assert.deepEqual(lines(wrong), [1], 'a heading that is not the one is reported at its own line');
},
  "a record stating no reason is critical at its reason line": () => {
  const fields = [...CLEAN];
  fields[4] = '- **Reason.**';
  const findings = check(record(fields));

  assert.deepEqual(codes(findings), ['AMENDMENT_NO_REASON']);
  assert.deepEqual(lines(findings), [5]);
  assert.equal(findings[0].severity, severityOf('AMENDMENT_NO_REASON'));
},
});



cases("a refusal with no date, and one naming no author, are the same critical at the refused line (+2)", {
  "a refusal with no date, and one naming no author, are the same critical at the refused line": () => {
  const undated = [...CLEAN];
  undated[3] = '- **Refused.** the owner.';
  const anonymous = [...CLEAN];
  anonymous[3] = '- **Refused.** 2026-12-07.';

  assert.deepEqual(codes(check(record(undated))), ['AMENDMENT_NO_REASON']);
  assert.deepEqual(lines(check(record(undated))), [4]);
  assert.deepEqual(codes(check(record(anonymous))), ['AMENDMENT_NO_REASON']);
  assert.deepEqual(lines(check(record(anonymous))), [4]);
},
  "a record naming no reopen condition is one warning at its heading": () => {
  const findings = check(record(CLEAN.slice(0, 5)));

  assert.deepEqual(codes(findings), ['AMENDMENT_NO_REOPEN']);
  assert.deepEqual(lines(findings), [1]);
  assert.equal(findings[0].severity, severityOf('AMENDMENT_NO_REOPEN'));
},
  "a missing request is a hole the register reports nothing for": () => {
  const fields = CLEAN.filter((line) => !line.startsWith('- **Requested.**'));

  assert.deepEqual(check(record(fields)), []);
},
});



cases("an absent register reports nothing (+1)", {
  "an absent register reports nothing": () => {
  assert.deepEqual(checkRegister({ files: [] }), []);
  assert.deepEqual(checkRegister(), []);
},
  "several records are sorted by file, then line": () => {
  const undated = [...CLEAN];
  undated[3] = '- **Refused.** the owner.';
  const findings = checkRegister({
    files: [
      { file: 'amendments/rejected/b.md', text: record(CLEAN.slice(0, 5)) },
      { file: 'amendments/rejected/a.md', text: record(undated) },
    ],
  });

  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.line}:${finding.code}`),
    [
      'amendments/rejected/a.md:4:AMENDMENT_NO_REASON',
      'amendments/rejected/b.md:1:AMENDMENT_NO_REOPEN',
    ],
  );
},
});

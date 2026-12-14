import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { checkAmendments } from '../../src/checker/amendment.js';

const REVISION = 2;
const TASKS = ['7', '12', '14'];
const FILE = 'amendments/001-exit-table.md';

const CLEAN = [
  'status: draft',
  'revision: 2',
  'affects: 12',
  'evidence: src/cli.js:88 \u2014 the table cannot express the refusal',
];

// `---` on line 1, one frontmatter field per line from line 2, the closing `---`
// after them, then the body every amendment carries.
function doc(...fields) {
  return [
    '---',
    ...fields,
    '---',
    '',
    '# Amendment 001: the exit table needs a refusal code',
    '',
    '## Fragments',
    '',
    '### `contracts/cli.md` \u2014 `speclevel check` errors',
    '',
  ].join('\n');
}

function check(fields = CLEAN, { file = FILE, ...options } = {}) {
  return checkAmendments({
    files: [{ file, text: doc(...fields) }],
    currentRevision: REVISION,
    taskNumbers: TASKS,
    ...options,
  });
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function lines(findings) {
  return findings.map((finding) => finding.line);
}

cases("a clean amendment yields nothing (+2)", {
  "a clean amendment yields nothing": () => {
  assert.deepEqual(check(), []);
},
  "a contract id in affects is accepted as written": () => {
  const fields = [
    'status: draft',
    'revision: 2',
    'affects: 12, contracts/cli.md#check-errors',
    'evidence: src/cli.js:88 \u2014 the table cannot express the refusal',
  ];
  assert.deepEqual(check(fields), []);
},
  "an absent or empty evidence is AMENDMENT_NO_EVIDENCE at its field line": () => {
  const absent = check(['status: draft', 'revision: 2', 'affects: 12']);
  assert.deepEqual(codes(absent), ['AMENDMENT_NO_EVIDENCE']);
  assert.deepEqual(lines(absent), [null]);
  assert.equal(absent[0].severity, 'critical');

  const empty = check(['status: draft', 'revision: 2', 'affects: 12', 'evidence:']);
  assert.deepEqual(codes(empty), ['AMENDMENT_NO_EVIDENCE']);
  assert.deepEqual(lines(empty), [5]);
},
});



cases("a status outside the four is AMENDMENT_BAD_STATUS at its line (+2)", {
  "a status outside the four is AMENDMENT_BAD_STATUS at its line": () => {
  const findings = check(['status: done', 'revision: 2', 'affects: 12', CLEAN[3]]);
  assert.deepEqual(codes(findings), ['AMENDMENT_BAD_STATUS']);
  assert.deepEqual(lines(findings), [2]);
  assert.equal(findings[0].severity, 'critical');

  for (const status of ['draft', 'approved', 'applied', 'rejected']) {
    assert.deepEqual(check([`status: ${status}`, 'revision: 2', 'affects: 12', CLEAN[3]]), [], status);
  }
},
  "an absent status is AMENDMENT_BAD_STATUS with no line": () => {
  const findings = check(['revision: 2', 'affects: 12', CLEAN[3]]);
  assert.deepEqual(codes(findings), ['AMENDMENT_BAD_STATUS']);
  assert.deepEqual(lines(findings), [null]);
},
  "a file name outside NNN-<slug> is AMENDMENT_BAD_ID at line 1": () => {
  for (const file of ['amendments/1-exit-table.md', 'amendments/001-Exit.md', 'amendments/001.md']) {
    const findings = check(CLEAN, { file });
    assert.deepEqual(codes(findings), ['AMENDMENT_BAD_ID'], file);
    assert.deepEqual(lines(findings), [1], file);
  }
  assert.deepEqual(check(CLEAN, { file: 'amendments/042-exit-table-2.md' }), []);
},
});



cases("a revision other than the current one is AMENDMENT_UNKNOWN_REVISION (+2)", {
  "a revision other than the current one is AMENDMENT_UNKNOWN_REVISION": () => {
  const stale = check(['status: draft', 'revision: 1', 'affects: 12', CLEAN[3]]);
  assert.deepEqual(codes(stale), ['AMENDMENT_UNKNOWN_REVISION']);
  assert.deepEqual(lines(stale), [3]);
  assert.equal(stale[0].severity, 'critical');

  const notAnInteger = check(['status: draft', 'revision: two', 'affects: 12', CLEAN[3]]);
  assert.deepEqual(codes(notAnInteger), ['AMENDMENT_UNKNOWN_REVISION']);
  assert.deepEqual(lines(notAnInteger), [3]);
},
  "an applied or rejected amendment is exempt from the revision equality": () => {
  for (const status of ['applied', 'rejected']) {
    assert.deepEqual(check([`status: ${status}`, 'revision: 1', 'affects: 12', CLEAN[3]]), [], status);

    const notAnInteger = check([`status: ${status}`, 'revision: next', 'affects: 12', CLEAN[3]]);
    assert.deepEqual(codes(notAnInteger), ['AMENDMENT_UNKNOWN_REVISION'], status);
    assert.deepEqual(lines(notAnInteger), [3], status);
    assert.equal(notAnInteger[0].severity, 'critical', status);
  }
},
  "without a current revision the comparison is skipped": () => {
  const fields = ['status: draft', 'revision: 9', 'affects: 12', CLEAN[3]];
  assert.deepEqual(check(fields, { currentRevision: null }), []);
},
});



cases("an affects with no task and no contract id is AMENDMENT_NO_AFFECTS (+2)", {
  "an affects with no task and no contract id is AMENDMENT_NO_AFFECTS": () => {
  const empty = check(['status: draft', 'revision: 2', 'affects:', CLEAN[3]]);
  assert.deepEqual(codes(empty), ['AMENDMENT_NO_AFFECTS']);
  assert.deepEqual(lines(empty), [4]);

  const absent = check(['status: draft', 'revision: 2', CLEAN[3]]);
  assert.deepEqual(codes(absent), ['AMENDMENT_NO_AFFECTS']);
  assert.deepEqual(lines(absent), [null]);

  const prose = check(['status: draft', 'revision: 2', 'affects: the exit table', CLEAN[3]]);
  assert.deepEqual(codes(prose), ['AMENDMENT_NO_AFFECTS']);
  assert.deepEqual(lines(prose), [4]);
  assert.equal(prose[0].severity, 'critical');
},
  "a task number tasks.md does not define is AMENDMENT_UNKNOWN_TASK": () => {
  const findings = check(['status: draft', 'revision: 2', 'affects: 99', CLEAN[3]]);
  assert.deepEqual(codes(findings), ['AMENDMENT_UNKNOWN_TASK']);
  assert.deepEqual(lines(findings), [4]);
  assert.equal(findings[0].severity, 'critical');
},
  "two unknown task numbers yield one finding each at the affects line": () => {
  const findings = check(['status: draft', 'revision: 2', 'affects: 98, 99', CLEAN[3]]);
  assert.deepEqual(codes(findings), ['AMENDMENT_UNKNOWN_TASK', 'AMENDMENT_UNKNOWN_TASK']);
  assert.deepEqual(lines(findings), [4, 4]);
},
});



cases("a known task beside a contract id passes and an unknown one still fails (+2)", {
  "a known task beside a contract id passes and an unknown one still fails": () => {
  const mixed = check([
    'status: draft',
    'revision: 2',
    'affects: 99, contracts/cli.md#check-errors',
    CLEAN[3],
  ]);
  assert.deepEqual(codes(mixed), ['AMENDMENT_UNKNOWN_TASK']);

  const known = check([
    'status: draft',
    'revision: 2',
    'affects: 7, 12, contracts/cli.md',
    CLEAN[3],
  ]);
  assert.deepEqual(known, []);
},
  "without a task list the unknown-task check is skipped": () => {
  const fields = ['status: draft', 'revision: 2', 'affects: 99', CLEAN[3]];
  assert.deepEqual(check(fields, { taskNumbers: null }), []);
},
  "findings sort by file, then line with the null line first, then code": () => {
  const findings = checkAmendments({
    files: [
      {
        file: 'amendments/002-later.md',
        text: doc('status: done', 'revision: 2', 'affects: 99', CLEAN[3]),
      },
      {
        file: 'amendments/001-earlier.md',
        text: doc('status: done', 'revision: two', 'affects: the exit table'),
      },
    ],
    currentRevision: REVISION,
    taskNumbers: TASKS,
  });
  assert.deepEqual(
    findings.map((finding) => [finding.file, finding.code, finding.line]),
    [
      ['amendments/001-earlier.md', 'AMENDMENT_NO_EVIDENCE', null],
      ['amendments/001-earlier.md', 'AMENDMENT_BAD_STATUS', 2],
      ['amendments/001-earlier.md', 'AMENDMENT_UNKNOWN_REVISION', 3],
      ['amendments/001-earlier.md', 'AMENDMENT_NO_AFFECTS', 4],
      ['amendments/002-later.md', 'AMENDMENT_BAD_STATUS', 2],
      ['amendments/002-later.md', 'AMENDMENT_UNKNOWN_TASK', 4],
    ],
  );
},
});



cases("every finding takes its severity from the catalogue (+2)", {
  "every finding takes its severity from the catalogue": () => {
  const findings = check(['status: done', 'revision: 1', 'affects: 99, nope', 'evidence:']);
  assert.equal(findings.length, 4);
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
},
  "an empty or malformed input yields nothing instead of throwing": () => {
  assert.deepEqual(checkAmendments(), []);
  assert.deepEqual(checkAmendments({ files: null }), []);
  assert.equal(checkAmendments({ files: [null, 42, { file: 'amendments/001-x.md' }] }).length, 4);
},
  "the checker imports no filesystem, child spawn or global object": () => {
  const source = readFileSync(new URL('../../src/checker/amendment.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
});

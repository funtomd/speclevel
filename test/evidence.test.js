import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { EVIDENCE_DIR, complete, evidencePath, isValid, open, read, release } from '../src/evidence.js';
import { CliError } from '../src/exit.js';

const CLAIMED_AT = '2026-12-07T09:15:00.000Z';
const DONE_AT = '2026-12-07T10:40:00.000Z';
const FIELDS = ['task', 'owner', 'claimedAt', 'claimCommit', 'doneAt', 'files', 'commitPaths', 'attempts'];

function withSpecDir(body) {
  const specDir = mkdtempSync(path.join(tmpdir(), 'speclevel-evidence-'));
  try {
    body(specDir);
  } finally {
    rmSync(specDir, { recursive: true, force: true });
  }
}

function writeRaw(specDir, task, content) {
  const filePath = evidencePath(specDir, task);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function isIoError(filePath) {
  return (error) => {
    assert.ok(error instanceof CliError, 'the fault is a CliError');
    assert.equal(error.code, 'E_IO');
    assert.equal(error.exit, 2);
    assert.ok(error.description.startsWith(`${filePath}: `), 'the message names the file');
    return true;
  };
}

cases("read returns null when no record exists and the path is evidence/<task>.json (+2)", {
  "read returns null when no record exists and the path is evidence/<task>.json": () => {
  withSpecDir((specDir) => {
    assert.equal(EVIDENCE_DIR, 'evidence');
    assert.equal(evidencePath(specDir, '14'), path.join(specDir, 'evidence', '14.json'));
    assert.equal(read(specDir, '14'), null);
  });
},
  "open then read round-trips every field and keeps the seven keys in order": () => {
  withSpecDir((specDir) => {
    const written = open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT });
    const expected = {
      task: '14',
      owner: 'agent-4',
      claimedAt: CLAIMED_AT,
      claimCommit: 'abc1234',
      doneAt: null,
      files: [],
      commitPaths: [],
      attempts: [{ owner: 'agent-4', at: CLAIMED_AT, outcome: 'claimed', reason: null }],
    };
    assert.deepEqual(written, expected);
    assert.deepEqual(read(specDir, '14'), expected);

    const stored = JSON.parse(readFileSync(evidencePath(specDir, '14'), 'utf8'));
    assert.deepEqual(Object.keys(stored), FIELDS);

    const text = JSON.stringify(written);
    assert.ok(!text.includes(specDir), 'the record carries no absolute path');
  });
},
  "open refuses to replace a malformed existing record": () => {
  withSpecDir((specDir) => {
    const filePath = writeRaw(specDir, '14', '{"task":"14",');
    const before = readFileSync(filePath);
    assert.throws(
      () => open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT }),
      isIoError(filePath),
    );
    assert.deepEqual(readFileSync(filePath), before, 'the malformed file is left untouched');
  });
},
});



cases("complete sets doneAt and the file list while preserving the claim (+2)", {
  "complete sets doneAt and the file list while preserving the claim": () => {
  withSpecDir((specDir) => {
    open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT });
    const record = complete(specDir, '14', { doneAt: DONE_AT, files: ['src/evidence.js', 'test/evidence.test.js'] });
    assert.deepEqual(record, {
      task: '14',
      owner: 'agent-4',
      claimedAt: CLAIMED_AT,
      claimCommit: 'abc1234',
      doneAt: DONE_AT,
      files: ['src/evidence.js', 'test/evidence.test.js'],
      commitPaths: ['src/evidence.js', 'test/evidence.test.js'],
      attempts: [
        { owner: 'agent-4', at: CLAIMED_AT, outcome: 'claimed', reason: null },
        { owner: 'agent-4', at: DONE_AT, outcome: 'done', reason: null },
      ],
    });
    assert.deepEqual(read(specDir, '14'), record);
  });
},
  "complete never invents a missing claim commit": () => {
  withSpecDir((specDir) => {
    writeRaw(specDir, '14', JSON.stringify({
      task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: '', doneAt: null, files: [],
    }));
    const record = complete(specDir, '14', { doneAt: DONE_AT, files: [] });
    assert.equal(record.claimCommit, '');
  });
},
  "complete refuses a missing record and a record without an owner, writing nothing": () => {
  withSpecDir((specDir) => {
    const absent = evidencePath(specDir, '14');
    assert.throws(() => complete(specDir, '14', { doneAt: DONE_AT, files: [] }), isIoError(absent));
    assert.equal(existsSync(absent), false, 'the refusal creates no file');

    const filePath = writeRaw(specDir, '15', JSON.stringify({
      task: '15', owner: '', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [],
    }));
    const before = readFileSync(filePath);
    assert.throws(() => complete(specDir, '15', { doneAt: DONE_AT, files: [] }), isIoError(filePath));
    assert.deepEqual(readFileSync(filePath), before, 'the refusal leaves the record byte-identical');
  });
},
});



cases("read reports a truncated, incomplete or wrongly typed record and leaves it byte-identical (+2)", {
  "read reports a truncated, incomplete or wrongly typed record and leaves it byte-identical": () => {
  withSpecDir((specDir) => {
    const malformed = [
      '{"task":"14","owner":"agent-4",',
      JSON.stringify({ task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null }),
      JSON.stringify({ task: '14', owner: 4, claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] }),
    ];
    malformed.forEach((content, index) => {
      const task = String(20 + index);
      const filePath = writeRaw(specDir, task, content);
      const before = readFileSync(filePath);
      assert.throws(() => read(specDir, task), isIoError(filePath));
      assert.deepEqual(readFileSync(filePath), before, 'a malformed record is never repaired');
    });
  });
},
  "isValid accepts the documented shape in both doneAt states": () => {
  const base = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
  assert.equal(isValid(base), true);
  assert.equal(isValid({ ...base, doneAt: DONE_AT, files: ['src/evidence.js'] }), true);
  assert.equal(isValid(null), false);
  assert.equal(isValid([]), false);
  assert.equal(isValid('record'), false);
  assert.equal(isValid({ ...base, extra: 1 }), false);
},
  "isValid rejects a wrong type in every field, one case per field": () => {
  const base = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
  const wrong = [
    { ...base, task: 14 },
    { ...base, owner: null },
    { ...base, claimedAt: 0 },
    { ...base, claimCommit: {} },
    { ...base, doneAt: false },
    { ...base, files: 'src/evidence.js' },
    { ...base, files: [1] },
    { ...base, commitPaths: 'src/evidence.js' },
    { ...base, commitPaths: [1] },
  ];
  for (const record of wrong) {
    assert.equal(isValid(record), false, JSON.stringify(record));
  }
  const { files, ...missing } = base;
  assert.equal(isValid(missing), false, 'a missing key is invalid');
  assert.equal(isValid({ ...missing, files }), true);
},
});



cases("release appends the attempt the run left and keeps the newest five (+2)", {
  "release appends the attempt the run left and keeps the newest five": () => {
  withSpecDir((specDir) => {
    open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT });
    for (let round = 0; round < 6; round += 1) {
      release(specDir, '14', { at: `2026-12-07T1${round}:00:00.000Z`, reason: `round ${round}` });
    }

    const record = read(specDir, '14');

    assert.equal(record.attempts.length, 5, 'the cap keeps five entries');
    assert.deepEqual(
      record.attempts.map((attempt) => attempt.reason),
      ['round 1', 'round 2', 'round 3', 'round 4', 'round 5'],
      'the oldest entry is the one dropped',
    );
    assert.equal(record.owner, 'agent-4', 'the claim is untouched');
  });
},
  "a record written before attempts existed still reads, and gains one on the next write": () => {
  withSpecDir((specDir) => {
    writeRaw(specDir, '14', JSON.stringify({
      task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [],
    }));

    const record = read(specDir, '14');
    assert.deepEqual(record.attempts, [], 'an absent history is an empty one, not a fault');

    const completed = complete(specDir, '14', { doneAt: DONE_AT, files: [] });
    assert.deepEqual(completed.attempts.map((attempt) => attempt.outcome), ['done']);
  });
},
  "release records nothing when there is no readable record to carry the attempt": () => {
  withSpecDir((specDir) => {
    assert.equal(release(specDir, '14', { at: CLAIMED_AT, reason: 'no record' }), null);
    assert.equal(existsSync(evidencePath(specDir, '14')), false, 'no record is created by a release');

    writeRaw(specDir, '15', '{"task":"15",');
    assert.equal(release(specDir, '15', { at: CLAIMED_AT, reason: 'malformed' }), null, 'a fault is not a refusal');
  });
},
});



test('complete stores the full changed-path list beside the declared files', () => {
  withSpecDir((specDir) => {
    open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT });
    const record = complete(specDir, '14', {
      doneAt: DONE_AT,
      files: ['src/a.js'],
      commitPaths: ['src/a.js', 'src/b.js'],
    });
    assert.deepEqual(record.files, ['src/a.js']);
    assert.deepEqual(record.commitPaths, ['src/a.js', 'src/b.js']);
    assert.deepEqual(read(specDir, '14').commitPaths, ['src/a.js', 'src/b.js']);
  });
});

test('isValid accepts a history of attempts and rejects one outside the shape', () => {
  const base = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
  const attempt = { owner: 'agent-4', at: CLAIMED_AT, outcome: 'claimed', reason: null };
  assert.equal(isValid({ ...base, attempts: [attempt] }), true);
  assert.equal(isValid({ ...base, attempts: [{ ...attempt, outcome: 'paused' }] }), false, 'an unknown outcome');
  assert.equal(isValid({ ...base, attempts: [{ ...attempt, at: 7 }] }), false, 'a wrong type');
  assert.equal(isValid({ ...base, attempts: 'claimed' }), false, 'not an array');
  assert.equal(isValid({ ...base, attempts: Array.from({ length: 6 }, () => attempt) }), false, 'over the cap');
});

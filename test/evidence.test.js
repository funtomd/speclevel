import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { EVIDENCE_DIR, complete, evidencePath, isValid, open, read } from '../src/evidence.js';
import { CliError } from '../src/exit.js';

const CLAIMED_AT = '2026-12-07T09:15:00.000Z';
const DONE_AT = '2026-12-07T10:40:00.000Z';
const FIELDS = ['task', 'owner', 'claimedAt', 'claimCommit', 'doneAt', 'files'];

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

test('read returns null when no record exists and the path is evidence/<task>.json', () => {
  withSpecDir((specDir) => {
    assert.equal(EVIDENCE_DIR, 'evidence');
    assert.equal(evidencePath(specDir, '14'), path.join(specDir, 'evidence', '14.json'));
    assert.equal(read(specDir, '14'), null);
  });
});

test('open then read round-trips every field and keeps the six keys in order', () => {
  withSpecDir((specDir) => {
    const written = open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT });
    const expected = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
    assert.deepEqual(written, expected);
    assert.deepEqual(read(specDir, '14'), expected);

    const stored = JSON.parse(readFileSync(evidencePath(specDir, '14'), 'utf8'));
    assert.deepEqual(Object.keys(stored), FIELDS);

    const text = JSON.stringify(written);
    assert.ok(!text.includes(specDir), 'the record carries no absolute path');
  });
});

test('open refuses to replace a malformed existing record', () => {
  withSpecDir((specDir) => {
    const filePath = writeRaw(specDir, '14', '{"task":"14",');
    const before = readFileSync(filePath);
    assert.throws(
      () => open(specDir, '14', { owner: 'agent-4', claimCommit: 'abc1234', claimedAt: CLAIMED_AT }),
      isIoError(filePath),
    );
    assert.deepEqual(readFileSync(filePath), before, 'the malformed file is left untouched');
  });
});

test('complete sets doneAt and the file list while preserving the claim', () => {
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
    });
    assert.deepEqual(read(specDir, '14'), record);
  });
});

test('complete never invents a missing claim commit', () => {
  withSpecDir((specDir) => {
    writeRaw(specDir, '14', JSON.stringify({
      task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: '', doneAt: null, files: [],
    }));
    const record = complete(specDir, '14', { doneAt: DONE_AT, files: [] });
    assert.equal(record.claimCommit, '');
  });
});

test('complete refuses a missing record and a record without an owner, writing nothing', () => {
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
});

test('read reports a truncated, incomplete or wrongly typed record and leaves it byte-identical', () => {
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
});

test('isValid accepts the documented shape in both doneAt states', () => {
  const base = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
  assert.equal(isValid(base), true);
  assert.equal(isValid({ ...base, doneAt: DONE_AT, files: ['src/evidence.js'] }), true);
  assert.equal(isValid(null), false);
  assert.equal(isValid([]), false);
  assert.equal(isValid('record'), false);
  assert.equal(isValid({ ...base, extra: 1 }), false);
});

test('isValid rejects a wrong type in every field, one case per field', () => {
  const base = { task: '14', owner: 'agent-4', claimedAt: CLAIMED_AT, claimCommit: 'abc1234', doneAt: null, files: [] };
  const wrong = [
    { ...base, task: 14 },
    { ...base, owner: null },
    { ...base, claimedAt: 0 },
    { ...base, claimCommit: {} },
    { ...base, doneAt: false },
    { ...base, files: 'src/evidence.js' },
    { ...base, files: [1] },
  ];
  for (const record of wrong) {
    assert.equal(isValid(record), false, JSON.stringify(record));
  }
  const { files, ...missing } = base;
  assert.equal(isValid(missing), false, 'a missing key is invalid');
  assert.equal(isValid({ ...missing, files }), true);
});

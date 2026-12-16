import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  compareTestIntegrity,
  countTestLines,
  isTestFile,
  readBaseline,
  scanTestFiles,
  writeBaseline,
} from '../../src/execution/test-integrity.js';

const TEST_A = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  '',
  "test('adds two numbers', () => {",
  '  assert.equal(1 + 1, 2);',
  '});',
  '',
  "test('subtracts', () => {",
  '  assert.equal(2 - 1, 1);',
  '});',
  '',
].join('\n');

const TEST_B = [
  "import test from 'node:test';",
  '',
  "test('skipped example', { skip: true }, () => {});",
  "it.skip('another skipped', () => {});",
  '',
].join('\n');

function withRepo(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-integrity-'));
  try {
    const write = (rel, text) => {
      const target = path.join(root, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, text, 'utf8');
    };
    write('test/a.test.js', TEST_A);
    write('test/b.test.js', TEST_B);
    write('src/x.js', 'export const x = 1;\n');
    write('node_modules/pkg/a.test.js', "test('ignored', () => {});\n");
    return fn({ root, write });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function checkById(comparison, id) {
  return comparison.checks.find((check) => check.id === id);
}

test('isTestFile matches the declared patterns', () => {
  for (const rel of ['test/a.js', 'tests/b.ts', 'src/__tests__/c.jsx', 'spec/d.spec.js', 'src/x.test.js', 'src/y.spec.tsx', 'pkg/foo_test.go', 'test_foo.py', 'dir/test_bar.py']) {
    assert.equal(isTestFile(rel), true, rel);
  }
  for (const rel of ['src/a.js', 'src/testimony.js', 'testing/a.md', 'src/atest.js']) {
    assert.equal(isTestFile(rel), false, rel);
  }
});

test('countTestLines counts tests and skips and ignores comments', () => {
  const counts = countTestLines([
    "test('one', () => {});",
    "it('two', () => {});",
    "test.skip('three', () => {});",
    "// test('commented', () => {});",
    " * it('block comment', () => {});",
    "describe('suite', () => {});",
    "it.each([1])('each', () => {});",
    "test('skipped inside', { skip: true }, () => {});",
    "xit('legacy skip', () => {});",
  ]);
  assert.equal(counts.testCount, 4);
  assert.equal(counts.skipCount, 3);
});

test('scanTestFiles returns sha, lines, counts and totals; ignores node_modules', () => {
  withRepo(({ root }) => {
    const scan = scanTestFiles({ projectRoot: root });
    assert.deepEqual(Object.keys(scan.files), ['test/a.test.js', 'test/b.test.js']);
    assert.equal(scan.files['test/a.test.js'].testCount, 2);
    assert.equal(scan.files['test/a.test.js'].skipCount, 0);
    assert.equal(scan.files['test/a.test.js'].lines.length, 10);
    assert.match(scan.files['test/a.test.js'].sha256, /^[0-9a-f]{64}$/);
    assert.equal(scan.files['test/b.test.js'].skipCount, 2);
    assert.equal(scan.totalTests, scan.files['test/a.test.js'].testCount + scan.files['test/b.test.js'].testCount);
    assert.equal(scan.totalSkips, 2);
  });
});

test('compare passes when appending lines and adding a new test file', () => {
  const baseline = {
    files: {
      'test/a.test.js': { lines: ['a', 'b', 'c'], testCount: 1, skipCount: 0 },
    },
    totalTests: 1,
    totalSkips: 0,
  };
  const current = {
    files: {
      'test/a.test.js': { lines: ['a', 'new', 'b', 'c', 'd'], testCount: 2, skipCount: 0 },
      'test/new.test.js': { lines: ['x', 'y'], testCount: 1, skipCount: 0 },
    },
    totalTests: 3,
    totalSkips: 0,
  };
  const comparison = compareTestIntegrity(baseline, current);
  assert.equal(comparison.ok, true, JSON.stringify(comparison.checks));
  assert.equal(comparison.checks.length, 4);
  assert.deepEqual(comparison.newFiles, ['test/new.test.js']);
  assert.deepEqual(comparison.changedFiles, ['test/a.test.js']);
  for (const check of comparison.checks) {
    assert.equal(check.ok, true, check.id);
  }
});

test('compare fails on a deleted test line', () => {
  const baseline = {
    files: { 'test/a.test.js': { lines: ['t1', 'line', 't2', 'line2'], testCount: 2, skipCount: 0 } },
    totalTests: 2,
    totalSkips: 0,
  };
  const current = {
    files: { 'test/a.test.js': { lines: ['t1', 'line', 'line2'], testCount: 1, skipCount: 0 } },
    totalTests: 1,
    totalSkips: 0,
  };
  const comparison = compareTestIntegrity(baseline, current);
  assert.equal(comparison.ok, false);
  assert.equal(checkById(comparison, 'baseline-test-lines-preserved').ok, false);
  assert.match(checkById(comparison, 'baseline-test-lines-preserved').detail, /test\/a\.test\.js/);
  assert.equal(checkById(comparison, 'test-count-not-lower').ok, false);
});

test('compare fails on a modified baseline line', () => {
  const baseline = {
    files: { 'test/a.test.js': { lines: ['assert.equal(1, 1);'], testCount: 1, skipCount: 0 } },
    totalTests: 1,
    totalSkips: 0,
  };
  const current = {
    files: { 'test/a.test.js': { lines: ['assert.equal(1, 2);'], testCount: 1, skipCount: 0 } },
    totalTests: 1,
    totalSkips: 0,
  };
  const comparison = compareTestIntegrity(baseline, current);
  assert.equal(comparison.ok, false);
  assert.equal(checkById(comparison, 'baseline-test-lines-preserved').ok, false);
  assert.deepEqual(comparison.changedFiles, ['test/a.test.js']);
});

test('compare fails on a new skipped test', () => {
  const baseline = {
    files: { 'test/a.test.js': { lines: ['t1', 't2'], testCount: 2, skipCount: 0 } },
    totalTests: 2,
    totalSkips: 0,
  };
  const current = {
    files: { 'test/a.test.js': { lines: ['t1', 't2', "it.skip('x', () => {});"], testCount: 3, skipCount: 1 } },
    totalTests: 3,
    totalSkips: 1,
  };
  const comparison = compareTestIntegrity(baseline, current);
  assert.equal(comparison.ok, false);
  assert.equal(checkById(comparison, 'no-new-skipped-tests').ok, false);
  assert.match(checkById(comparison, 'no-new-skipped-tests').detail, /baseline 0 current 1/);
  assert.equal(checkById(comparison, 'baseline-test-lines-preserved').ok, true);
});

test('compare fails on lower test count and on a deleted test file', () => {
  const baseline = {
    files: {
      'test/a.test.js': { lines: ['a'], testCount: 5, skipCount: 0 },
      'test/b.test.js': { lines: ['b'], testCount: 2, skipCount: 0 },
    },
    totalTests: 7,
    totalSkips: 0,
  };
  const current = {
    files: {
      'test/a.test.js': { lines: ['a'], testCount: 4, skipCount: 0 },
    },
    totalTests: 4,
    totalSkips: 0,
  };
  const comparison = compareTestIntegrity(baseline, current);
  assert.equal(comparison.ok, false);
  assert.equal(checkById(comparison, 'test-count-not-lower').ok, false);
  assert.match(checkById(comparison, 'test-count-not-lower').detail, /baseline 7 current 4/);
  assert.equal(checkById(comparison, 'test-files-preserved').ok, false);
  assert.match(checkById(comparison, 'test-files-preserved').detail, /test\/b\.test\.js/);
});

test('writeBaseline and readBaseline roundtrip atomically', () => {
  withRepo(({ root, write }) => {
    const stateFile = '.speclevel/exec/test-baseline.json';
    assert.equal(readBaseline({ projectRoot: root, stateFile }), null);

    const snapshot = writeBaseline({ projectRoot: root, stateFile });
    assert.equal(snapshot.version, 1);
    assert.equal(typeof snapshot.createdAt, 'string');
    assert.ok(snapshot.totalTests >= 3);

    const file = path.join(root, stateFile);
    const dirEntries = readdirSync(path.dirname(file));
    assert.deepEqual(dirEntries, ['test-baseline.json']);
    assert.equal(readFileSync(file, 'utf8').includes('.tmp'), false);

    const read = readBaseline({ projectRoot: root, stateFile });
    assert.deepEqual(read.files, snapshot.files);

    write(stateFile, '{ not json');
    assert.equal(readBaseline({ projectRoot: root, stateFile }), null);
  });
});

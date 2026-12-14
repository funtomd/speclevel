// Proofs for the project's append-only run history and the `RUN_OFF_LOOP` finding it feeds: `check`
// is the loop's verb, the loop runs it twice (after authoring, at close), and a third run is the run
// drifting off the loop. The history is also the one place a damaged record must be silent instead of
// fatal - it is a log, not an artifact - so a broken line and a verb the table does not carry are
// skipped, never a crash.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { HISTORY_DIR, HISTORY_FILE, historyPath, readHistory } from '../src/history.js';

const CLI = fileURLToPath(new URL('../bin/speclevel.js', import.meta.url));

const TASKS = ['# Tasks: demo', '', '- [ ] 1. First task', '', '- [ ] 2. Second task', ''].join('\n');

// A project with one specification: `check` finds it, and its findings are not the subject here.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-history-'));
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args, '--dir', dir], { cwd: dir, encoding: 'utf8' });
}

// The report of a `--json` run: the last non-empty line is the payload.
function reportOf(stdout) {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  const payload = JSON.parse(lines[lines.length - 1]);
  assert.equal(payload.event, 'report', 'the last JSON line must be the report');
  return payload.report;
}

function offLoopIn(report) {
  return report.checked
    .flatMap((entry) => entry.findings)
    .filter((finding) => finding.code === 'RUN_OFF_LOOP');
}

test('two check runs produce no RUN_OFF_LOOP, and the third warns with the count', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['check', 'demo']).status, 1, 'an unfinished specification fails on its own findings');
    const second = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(offLoopIn(reportOf(second.stdout)), [], 'two runs are the allowance');

    const third = cli(dir, ['check', 'demo', '--json']);
    const found = offLoopIn(reportOf(third.stdout));
    assert.equal(found.length, 1, 'the third run carries exactly one RUN_OFF_LOOP');
    assert.equal(found[0].severity, 'warn');
    assert.equal(found[0].file, `${HISTORY_DIR}/${HISTORY_FILE}`, 'the finding names the log it counted');
    assert.equal(
      found[0].message,
      'check ran 3 times on this specification; the loop runs it after authoring and again only after close',
    );

    const fourth = cli(dir, ['check', 'demo']);
    assert.match(
      fourth.stdout,
      /RUN_OFF_LOOP check ran 4 times on this specification; the loop runs it after authoring and again only after close/,
      'the text report carries the same sentence with the count it read',
    );

    // Every line is one run, in order, with the exit code the command answered and a timestamp.
    const lines = readHistory(dir);
    assert.deepEqual(lines.map((line) => [line.verb, line.spec]), [
      ['check', 'demo'], ['check', 'demo'], ['check', 'demo'], ['check', 'demo'],
    ]);
    for (const line of lines) {
      assert.equal(line.exit, 1, 'the recorded exit is the run\'s own');
      assert.match(String(line.at), /^\d{4}-\d{2}-\d{2}T/, 'the line carries an ISO timestamp');
    }
    assert.match(readFileSync(historyPath(dir), 'utf8'), /^\{"verb":"check","spec":"demo","at":/, 'one JSON object per line');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a broken line and a verb the table does not carry are skipped, and the runs that count are counted', () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, HISTORY_DIR), { recursive: true });
    writeFileSync(historyPath(dir), [
      '{"verb":"check","spec":"demo","at":"2026-12-01T00:00:00.000Z","exit":0}',
      'this is not json',
      '{"verb":"frobnicate","spec":"demo","at":"2026-12-01T00:00:01.000Z","exit":0}',
      '{"verb":"check","spec":7,"at":"2026-12-01T00:00:02.000Z","exit":0}',
      '{"verb":"check","spec":"demo","at":"2026-12-01T00:00:03.000Z","exit":0}',
      '',
      '{"verb":"check","spec":"demo","at":"2026-12-01T00:00:04.000Z"',
    ].join('\n'), 'utf8');

    // The two usable lines plus this run are the third: the damage neither crashes the run nor adds
    // a count of its own.
    const run = cli(dir, ['check', 'demo', '--json']);
    assert.equal(run.stderr, '');
    const found = offLoopIn(reportOf(run.stdout));
    assert.equal(found.length, 1);
    assert.match(found[0].message, /^check ran 3 times on this specification;/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a specification with no history produces nothing', () => {
  const dir = project();
  try {
    const run = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(offLoopIn(reportOf(run.stdout)), []);
    assert.equal(readHistory(dir).length, 1, 'only this run is on record');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a verb that writes nothing keeps its promise: no history line, no file', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['init', '--dry-run']).status, 0);
    assert.equal(existsSync(historyPath(dir)), false, 'a dry run writes nothing, the history included');
    assert.equal(cli(dir, ['list']).status, 0);
    assert.equal(existsSync(historyPath(dir)), false, 'a read-only verb writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('init adds the history file to the ignore block', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['init']).status, 0);
    const ignore = readFileSync(path.join(dir, '.gitignore'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(ignore.includes(`${HISTORY_DIR}/${HISTORY_FILE}`), 'init ignores the project log');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

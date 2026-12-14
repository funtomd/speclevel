// Proofs for the project's append-only run history and the `RUN_REDUNDANT_CHECK` finding it feeds:
// each line records a digest of the specification the run read, and two consecutive `check` runs of
// one specification carrying the same digest means the second pass had nothing new to find. The
// history is also the one place a damaged record must be silent instead of fatal - it is a log, not an
// artifact - so a broken line and a verb the table does not carry are skipped, never a crash.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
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
  return runCli([...args, '--dir', dir], { cwd: dir });
}

// The report of a `--json` run: the last non-empty line is the payload.
function reportOf(stdout) {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  const payload = JSON.parse(lines[lines.length - 1]);
  assert.equal(payload.event, 'report', 'the last JSON line must be the report');
  return payload.report;
}

function redundantIn(report) {
  return report.checked
    .flatMap((entry) => entry.findings)
    .filter((finding) => finding.code === 'RUN_REDUNDANT_CHECK');
}

cases("a second check with no edit in between warns once, and a check after an edit does not (+2)", {
  "a second check with no edit in between warns once, and a check after an edit does not": () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['check', 'demo']).status, 1, 'an unfinished specification fails on its own findings');
    const second = cli(dir, ['check', 'demo', '--json']);
    const found = redundantIn(reportOf(second.stdout));
    assert.equal(found.length, 1, 'the unchanged re-check carries exactly one RUN_REDUNDANT_CHECK');
    assert.equal(found[0].severity, 'warn');
    assert.equal(found[0].file, `${HISTORY_DIR}/${HISTORY_FILE}`, 'the finding names the log that holds the digests');
    assert.equal(
      found[0].message,
      'check ran again with no specification file changed since the previous run; that pass could not find anything new',
    );

    // The text report carries the same sentence.
    const third = cli(dir, ['check', 'demo']);
    assert.match(third.stdout, /RUN_REDUNDANT_CHECK check ran again with no specification file changed/);

    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${TASKS}- [ ] 3. Third task\n`);
    const edited = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(redundantIn(reportOf(edited.stdout)), [], 'a pass over an edited specification is not redundant');

    // Every line is one run, in order, with the exit code the command answered, a timestamp and the
    // digest of the files the run read.
    const lines = readHistory(dir);
    assert.deepEqual(lines.map((line) => [line.verb, line.spec]), [
      ['check', 'demo'], ['check', 'demo'], ['check', 'demo'], ['check', 'demo'],
    ]);
    assert.equal(lines[0].hash, lines[1].hash, 'the untouched tree answers the same digest twice');
    assert.equal(lines[2].hash, lines[1].hash, 'a run that changed nothing keeps the digest');
    assert.notEqual(lines[3].hash, lines[2].hash, 'the edit answers a different digest');
    for (const line of lines) {
      assert.equal(line.exit, 1, 'the recorded exit is the run\'s own');
      assert.match(String(line.at), /^\d{4}-\d{2}-\d{2}T/, 'the line carries an ISO timestamp');
      assert.equal(line.owner, null, 'a check acts as no owner');
    }
    assert.match(readFileSync(historyPath(dir), 'utf8'), /^\{"verb":"check","spec":"demo","at":/, 'one JSON object per line');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "three checks where only the middle one changed nothing warn once, on the middle one": () => {
  const dir = project();
  try {
    cli(dir, ['check', 'demo']);
    const middle = cli(dir, ['check', 'demo', '--json']);
    assert.equal(redundantIn(reportOf(middle.stdout)).length, 1, 'the second pass over the same tree is the redundant one');

    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${TASKS}- [ ] 3. Third task\n`);
    const last = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(redundantIn(reportOf(last.stdout)), [], 'a pass over an edited tree is work again');

    const hashes = readHistory(dir).map((line) => line.hash);
    assert.equal(hashes[0], hashes[1], 'the first two runs read the same tree');
    assert.notEqual(hashes[2], hashes[1], 'the edit answers a new digest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification with no history produces nothing": () => {
  const dir = project();
  try {
    const run = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(redundantIn(reportOf(run.stdout)), []);
    assert.equal(readHistory(dir).length, 1, 'only this run is on record');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a broken line and a verb the table does not carry are skipped, and a digestless line compares nothing (+2)", {
  "a broken line and a verb the table does not carry are skipped, and a digestless line compares nothing": () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, HISTORY_DIR), { recursive: true });
    // Read the digest the tree answers, so this case can plant an earlier run of the same tree.
    cli(dir, ['check', 'demo', '--json']);
    const [first] = readHistory(dir);
    assert.equal(typeof first.hash, 'string', 'the run recorded a digest');
    writeFileSync(historyPath(dir), [
      '{"verb":"check","spec":"demo","at":"2026-12-01T00:00:00.000Z","exit":0}',
      'this is not json',
      '{"verb":"frobnicate","spec":"demo","at":"2026-12-01T00:00:01.000Z","exit":0}',
      '{"verb":"check","spec":7,"at":"2026-12-01T00:00:02.000Z","exit":0}',
      JSON.stringify({ verb: 'check', spec: 'demo', at: '2026-12-01T00:00:03.000Z', exit: 0 }),
      '',
      '{"verb":"check","spec":"demo","at":"2026-12-01T00:00:04.000Z"',
      JSON.stringify({ verb: 'check', spec: 'demo', at: '2026-12-01T00:00:05.000Z', exit: 0, hash: first.hash }),
    ].join('\n'), 'utf8');

    // The damage neither crashes the run nor adds a comparison of its own: the last usable line is the
    // one with the digest, and it matches the tree, so this run is the redundant one.
    const run = cli(dir, ['check', 'demo', '--json']);
    assert.equal(run.stderr, '');
    const found = redundantIn(reportOf(run.stdout));
    assert.equal(found.length, 1);
    assert.match(found[0].message, /^check ran again with no specification file changed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a verb that writes nothing keeps its promise: no history line, no file": () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['init', '--dry-run']).status, 0);
    assert.equal(existsSync(historyPath(dir)), false, 'a dry run writes nothing, the history included');
    assert.equal(cli(dir, ['list']).status, 0);
    assert.equal(existsSync(historyPath(dir)), false, 'a read-only verb writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "init adds the history file to the ignore block": () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['init']).status, 0);
    const ignore = readFileSync(path.join(dir, '.gitignore'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(ignore.includes(`${HISTORY_DIR}/${HISTORY_FILE}`), 'init ignores the project log');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The digest covers what the pass had to read, not only the specification directory: the project's
// rule register sits at the root, outside `specs/`, and the configuration decides which files the run
// reads at all. An edit to either is work for the next pass.
const PRINCIPLES = [
  '# Principles',
  '',
  '1. **Visible behaviour** - a criterion states what a caller observes.',
  '   Check: review Does the criterion name an observable effect?',
  '',
].join('\n');

cases("an edit to principles.md between two checks is a new pass, and the repeat after it warns (+2)", {
  "an edit to principles.md between two checks is a new pass, and the repeat after it warns": () => {
  const dir = project();
  try {
    cli(dir, ['check', 'demo']);
    writeFileSync(path.join(dir, 'principles.md'), PRINCIPLES);
    const edited = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(redundantIn(reportOf(edited.stdout)), [], 'the register was new to the second pass');

    const repeat = cli(dir, ['check', 'demo', '--json']);
    assert.equal(redundantIn(reportOf(repeat.stdout)).length, 1, 'nothing changed between these two passes');

    const hashes = readHistory(dir).map((line) => line.hash);
    assert.notEqual(hashes[1], hashes[0], 'the edit to the register answers a different digest');
    assert.equal(hashes[2], hashes[1], 'the pass after it read the same tree');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an edit to the project configuration between two checks is a new pass": () => {
  const dir = project();
  try {
    cli(dir, ['check', 'demo']);
    writeFileSync(path.join(dir, '.speclevel', 'config.json'), '{"version":1,"specsDir":"specs"}\n');
    const edited = cli(dir, ['check', 'demo', '--json']);
    assert.deepEqual(redundantIn(reportOf(edited.stdout)), [], 'the configuration was new to the second pass');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a project carrying no principles.md and no configuration still records a digest": () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['check', 'demo']).status, 1);
    const [line] = readHistory(dir);
    assert.match(String(line.hash), /^[0-9a-f]{16}$/, 'the specification alone hashes');
    const again = cli(dir, ['check', 'demo', '--json']);
    assert.equal(redundantIn(reportOf(again.stdout)).length, 1, 'the absent project files do not stop the comparison');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

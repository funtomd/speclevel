// The shipped example is judged by the suite, not only by hand: an example that
// stops satisfying its own rule is how a red `check specs --dir examples/todo-cli`
// reached master four times in one day. One in-process call over the example as a
// project of its own closes that hole, and the light fix also spawns the CLI
// itself. The worked light specification is held to its own shape too, because
// it is the only sample of a brief, a plan and a closing round a reader has.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../src/checker/index.js';
import { parseBrief } from '../src/checker/brief.js';
import { parseRounds } from '../src/checker/review.js';
import { createTree } from '../src/tree.js';

const EXAMPLE = fileURLToPath(new URL('../examples/todo-cli', import.meta.url));
const FIX_ORDER = path.join(EXAMPLE, 'specs', 'fix-order');

function read(specDir, name) {
  return readFileSync(path.join(specDir, name), 'utf8');
}

// The same text with its runs of whitespace collapsed, so a wrapped reference
// compares equal to the command it names.
function flattened(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// Every finding the report carries, one line each, so a failure names the code
// and the place instead of a count.
function findingLines(report) {
  const findings = [...report.checked.flatMap((entry) => entry.findings), ...report.global];
  return findings
    .map((finding) => `${finding.file ?? '<project>'}:${finding.line ?? '-'} ${finding.code} ${finding.message}`)
    .join('\n');
}

cases("the todo-cli example reports no critical finding (+2)", {
  "the todo-cli example reports no critical finding": () => {
  const tree = createTree(EXAMPLE);
  const { report } = checkTree({
    rootDir: EXAMPLE,
    specsDir: 'specs',
    options: { tree, specPathOf: (dir) => path.resolve(EXAMPLE, dir) },
  });

  assert.equal(
    report.summary.critical,
    0,
    `the example reports critical findings:\n${findingLines(report)}`,
  );
},
  "the light brief diagnoses a real defect and its acceptance names that command": () => {
  const { model } = parseBrief(read(FIX_ORDER, 'brief.md'), { file: 'brief.md' });

  assert.equal(model.kind, 'light');
  assert.equal(model.type, 'bug');
  assert.equal(model.diagnosis.exit, 1, 'the diagnosis must record a failing exit code');
  assert.notEqual(flattened(model.diagnosis.command), '');
  assert.notEqual(flattened(model.diagnosis.observed), '');
  assert.match(model.lifecycle.shipped ?? '', /^[0-9a-f]{7,}$/, 'the shipped commit is not a hex id');

  const command = flattened(model.diagnosis.command);
  assert.ok(
    model.acceptance.some((item) => flattened(item.check) === command),
    `no acceptance item names the diagnosis command:\n${model.acceptance.map((item) => item.check).join('\n')}`,
  );
},
  "the light plan cites an acceptance unit of the brief, not a dotted requirement id": () => {
  const { model } = parseBrief(read(FIX_ORDER, 'brief.md'), { file: 'brief.md' });
  const ids = new Set(model.acceptance.map((item) => item.id));

  const plan = read(FIX_ORDER, 'tasks.md');
  const refs = [...plan.matchAll(/^\s*-\s*_Requirements:\s*(.*)$/gm)].flatMap((match) =>
    match[1]
      .replace(/_$/, '')
      .split(',')
      .map((ref) => ref.trim())
      .filter((ref) => ref !== ''),
  );

  assert.deepEqual(refs, ['1']);
  assert.ok(ids.has('1'), `the brief defines no acceptance unit 1: ${[...ids].join(', ')}`);
},
});



cases("the worked light specification closes with a closing round carrying mode light (+1)", {
  "the worked light specification closes with a closing round carrying mode light": () => {
  const rounds = parseRounds(read(FIX_ORDER, 'review.md'));

  assert.ok(rounds.length > 0, 'the review artifact carries no round');
  const closing = rounds[rounds.length - 1];
  assert.equal(closing.mode, 'light');
  assert.equal(closing.verdict, 'APPROVED');
},
  "the done task of the light plan carries an evidence record of the contracted shape": () => {
  const record = JSON.parse(read(FIX_ORDER, path.join('evidence', '1.json')));

  assert.equal(record.task, '1');
  assert.equal(typeof record.owner, 'string');
  assert.notEqual(record.owner, '');
  assert.ok(Number.isNaN(Date.parse(record.claimedAt)) === false);
  assert.ok(Number.isNaN(Date.parse(record.doneAt)) === false);
  assert.ok(Array.isArray(record.files) && record.files.length > 0);
  assert.ok(record.files.every((file) => typeof file === 'string' && file !== ''));
},
});


test('the light fix really reads a store saved with a byte-order mark', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-cli-example-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const task = { id: 1, text: 'first', done: false, created: '2026-12-11T00:00:00.000Z' };
  writeFileSync(path.join(directory, 'tasks.json'), `\uFEFF${JSON.stringify([task])}`);

  const result = spawnSync(process.execPath, [path.join(EXAMPLE, 'src', 'cli.js'), 'list'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 10000,
  });

  assert.equal(result.error, undefined, `the command failed to start: ${String(result.error)}`);
  assert.equal(result.status, 0, `list exited ${result.status}: ${result.stderr}`);
  assert.equal(result.stdout, '1. [ ] first\n');
});

// The benchmark protocol contract: docs/flow-bench.md pre-registers the thresholds, rows, mitigation
// rule and failure-injection checks, and the package manifest declares no dependencies at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function read(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

const doc = read('docs/flow-bench.md');
const flowDoc = read('docs/business/11-flow.md');
const resultsDoc = read('docs/flow-bench-results.md');

test('protocol pre-registers a 10 percent cost or time improvement and blind quality not lower', () => {
  assert.match(doc, /at least a 10 percent cost or time improvement/);
  assert.match(doc, /tests not lower/);
  assert.match(doc, /blind spec and code quality not lower/);
  assert.match(doc, /quality non-regression is a hard acceptance condition/);
  assert.match(doc, /v3r six-type task set/);
  assert.match(doc, /at least three tasks of different types/i);
  assert.match(doc, /execution-only/);
  assert.match(doc, /authoring-glue/);
  assert.match(doc, /rows? (?:are|is) recorded in two separate rows|measured separately/);
});

test('protocol states the prompt-context mitigation rule before blaming the script', () => {
  assert.match(doc, /cost wins while blind quality drops/);
  assert.match(doc, /fix the worker prompt context before blaming the script/);
});

test('each failure-injection fixture maps to its expected blocked check', () => {
  const rows = [
    ['verify-green-but-task-wrong', 'task-review', ['review-approved', 'review-result-match']],
    ['worker edits spec or outside write-set', 'spec-dir-untouched', ['write-set-subset', 'forbidden-path-clean']],
    ['missing or self-approved review', 'review-round-appended', ['reviewer-distinct']],
    ['base-red verify', 'base-verify', ['verify-base-green']],
  ];
  for (const [fixture, check, extras] of rows) {
    const line = doc.split('\n').find((entry) => entry.startsWith(`| ${fixture} |`));
    assert.ok(line !== undefined, `fixture "${fixture}" is missing from the table`);
    assert.ok(line.includes(check), `fixture "${fixture}" does not map to ${check}`);
    for (const extra of extras) {
      assert.ok(line.includes(extra), `fixture "${fixture}" does not name ${extra}`);
    }
  }
  assert.match(doc, /## Sources/);
});

test('preservation: package.json declares neither dependencies nor devDependencies', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal('dependencies' in manifest, false);
  assert.equal('devDependencies' in manifest, false);
});

test('preservation: documentation claims manual path, zero-dependency manifest and docs commands', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal('dependencies' in manifest, false);
  assert.equal('devDependencies' in manifest, false);
  assert.match(read('README.md'), /manual path[^.]*is unchanged/);
  assert.ok(read('docs/business/10-orchestration.md').includes('speclevel run'));
  assert.match(doc, /zero `dependencies` and zero `devDependencies`/);
  assert.match(doc, /test\/flow-e2e\.test\.js/);
  for (const command of ['speclevel flow <slug>', 'check --stage', 'review <slug>', 'claim', 'done', 'close']) {
    assert.ok(flowDoc.includes(command), `docs/business/11-flow.md omits the command ${command}`);
  }
});

test('remeasurement baseline: recorded baseline numbers, task texts, model, agent and thresholds are intact', () => {
  assert.match(doc, /all three flow cells blocked/i);
  assert.match(doc, /58 min 36 s/);
  assert.match(doc, /16 min 9 s/);
  assert.match(doc, /31, 18 and 17/);
  assert.match(doc, /15, 15 and 18/);
  assert.match(doc, /blind quality lower in two of three types/i);
  for (const task of [
    'flow-harness-bench/tasks/feature.txt',
    'flow-harness-bench/tasks/light.txt',
    'flow-harness-bench/tasks/bugfix.txt',
  ]) {
    assert.ok(doc.includes(task), `docs/flow-bench.md does not name ${task}`);
  }
  assert.ok(doc.includes('feature (priority)'));
  assert.ok(doc.includes('light (empty-state aria-live)'));
  assert.ok(doc.includes('bugfix (duplicate-text)'));
  assert.ok(doc.includes('opencode-go/deepseek-v4.1-flash'));
  assert.ok(doc.includes('agent `backend`'));
  assert.match(doc, /at least a 10 percent cost or time improvement/);
  assert.match(doc, /tests not lower/);
  assert.match(doc, /blind spec and code quality not lower/);
  assert.match(doc, /quality non-regression is a hard acceptance condition/);
  assert.match(doc, /## Re-measurement pre-registration/);
});

test('flow documentation: 11-flow.md documents every changed flow rule', () => {
  assert.match(flowDoc, /light lane/);
  assert.match(flowDoc, /`brief\.md` and `tasks\.md`/);
  assert.match(flowDoc, /same\s+`requirements` stag[^\n]*turn|`requirements` stage turn/);
  assert.match(flowDoc, /manual `new --kind light` skeleton is unchanged/);
  assert.match(flowDoc, /- Base: <claim-base-sha>/);
  assert.match(flowDoc, /claimPayload\.commit/);
  assert.match(flowDoc, /commit-advance check/);
  assert.match(flowDoc, /review-round-appended/);
  assert.match(flowDoc, /pre-claim `claimCommit`[^.]*not a review base/);
  assert.equal(flowDoc.includes('turn-exit'), true);
  assert.equal(flowDoc.includes('text-review:turn-exit'), true);
  assert.equal(flowDoc.includes('task-review:turn-exit'), true);
  assert.equal(flowDoc.includes('turn_result'), true);
  assert.match(flowDoc, /`guard` and a `turn_result` event/);
  assert.match(flowDoc, /do not consume a review round/);
  assert.match(flowDoc, /`CHANGES REQUESTED` round\s+is not a crash retry/);
  assert.equal(flowDoc.includes('check --all'), true);
  assert.match(flowDoc, /full round text/);
  assert.match(flowDoc, /blockers/);
  assert.match(flowDoc, /check-all findings|`check --all` findings/);
  assert.match(flowDoc, /specification artifact paths/);
  assert.match(flowDoc, /same\s+author session/);
  assert.match(flowDoc, /text-review:not-approved:blockers=<b>:check=<c>/);
  assert.equal(flowDoc.includes('`clean`'), true);
  assert.equal(flowDoc.includes('`critical=<n>`'), true);
  assert.equal(flowDoc.includes('`unknown`'), true);
  assert.equal(flowDoc.includes('`none`'), true);
  assert.match(flowDoc, /absolute paths/);
  assert.match(flowDoc, /repository-relative/);
  assert.ok(flowDoc.includes('npm --prefix app test -- --watch=false'));
  assert.equal(flowDoc.includes('windowsShim: true'), true);
  assert.equal(flowDoc.includes('cmd.exe /d /s /c'), true);
  assert.match(flowDoc, /NUL, CR or LF/);
  assert.equal(flowDoc.includes('spawnError'), true);
  assert.match(flowDoc, /default\s+`run` path/);
  assert.equal(flowDoc.includes('`.exe`'), true);
  assert.match(flowDoc, /non-Windows/);
});

test('flow documentation: results document schema lists pending cells and the exact header', () => {
  assert.equal(resultsDoc.includes('## re-measurement record'), true);
  assert.equal(
    resultsDoc.includes('| cell | outcome | wall_min | exec_min | glue_min | exec_tokens | glue_tokens | tests | blind | thresholds |'),
    true,
  );
  const header = resultsDoc.split('\n').find((line) => line.startsWith('| cell |'));
  const columns = header.split('|').slice(1, -1).map((cell) => cell.trim());
  const rows = resultsDoc
    .split('\n')
    .filter((line) => /^\| (flow-feature|flow-light|flow-bugfix|overall) \|/.test(line));
  assert.equal(rows.length, 4);
  for (const name of ['flow-feature', 'flow-light', 'flow-bugfix', 'overall']) {
    assert.ok(rows.some((line) => line.startsWith(`| ${name} |`)), `results row ${name} is missing`);
  }
  for (const row of rows) {
    const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
    assert.equal(cells.length, columns.length, `row ${row} does not match the header`);
    const outcome = cells[columns.indexOf('outcome')];
    const thresholds = cells[columns.indexOf('thresholds')];
    assert.ok(['met', 'not met', 'pending'].includes(outcome), `invalid outcome ${outcome}`);
    assert.ok(['met', 'not met', 'pending'].includes(thresholds), `invalid thresholds ${thresholds}`);
    assert.equal(outcome, 'pending');
    assert.equal(thresholds, 'pending');
  }
});

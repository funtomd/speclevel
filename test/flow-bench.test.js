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
    ['worker edits spec or outside write-set', 'spec-dir-untouched', ['write-set-bound', 'write-set-subset', 'forbidden-path-clean']],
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

test('package.json declares neither dependencies nor devDependencies', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal('dependencies' in manifest, false);
  assert.equal('devDependencies' in manifest, false);
});

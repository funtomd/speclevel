// V10 authoring quality rules as text and contract proof: the hybrid warning rule
// (ordinary warnings finalize with no rewrite; the three quality-critical warnings get exactly one
// targeted pass), the generalized behavior categories in the author/light skills and compact
// templates (no benchmark-specific names), the light DOM/placement/attribute contract and boundary
// distinctions, the bugfix repro/duplicate/rejected/repeated categories, and the scaffold hints
// (one Source Clauses row per sentence, contract Errors Criterion hint, edge-matrix proof cells).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { CATALOGUE } from '../src/findings.js';
import { closeCheckFindings } from '../src/checker/index.js';
import { QUALITY_WARNING_CODES } from '../src/orchestration/flow-authoring.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');

const flat = (text) => text.replace(/\s+/g, ' ');

function read(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

const BENCHMARK_NAMES = ['set' + 'Priority', 'tasks' + '.service', 'Task' + 'Service'];

const authorSkill = read('assets/skills/internal/speclevel-author/SKILL.md');
const lightSkill = read('assets/skills/internal/speclevel-light/SKILL.md');
const briefTemplate = read('assets/templates/brief.md');
const intentTemplate = read('assets/templates/intent.md');
const contractExample = read('assets/templates/contracts/example.md');
const authoringDoc = read('docs/business/03-authoring.md');

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

test('the three quality-critical warnings are catalogue warnings and never become closing blockers', () => {
  const severity = new Map(CATALOGUE.map((entry) => [entry.code, entry.severity]));
  for (const code of QUALITY_WARNING_CODES) {
    assert.equal(severity.get(code), 'warn', `${code} is a warning in the catalogue`);
  }
  const findings = QUALITY_WARNING_CODES.map((code) => ({
    code, severity: 'warn', file: 'intent.md', line: 1, message: 'fixture',
  }));
  const split = closeCheckFindings(findings);
  assert.deepEqual(split.blocking, [], 'no quality-critical warning blocks closing');
  assert.deepEqual(split.ignored, [], 'warnings are not criticals that need ignoring');
});

test('author and light skills carry the generalized behavior categories without benchmark names', () => {
  for (const [lane, skill] of [['heavy', authorSkill], ['light', lightSkill]]) {
    const text = flat(skill);
    for (const phrase of [
      'one item\'s mutation does not change siblings',
      'repeated toggles',
      'set-to-same-value no-op',
      'atomicity/state preservation on rejected or invalid input',
      'returned id/text preserved',
      'aria-live',
      'tests assert behavior not count',
      'baseline lines untouched',
      'real rejection',
      '(check: path/to/file.test.ts > test name)',
      'no backticks around the whole check value',
    ]) {
      assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), `${lane} skill states "${phrase}"`);
    }
    for (const forbidden of BENCHMARK_NAMES) {
      assert.equal(text.includes(forbidden), false, `${lane} skill carries no benchmark-specific name ${forbidden}`);
    }
  }
  const light = flat(lightSkill);
  for (const phrase of [
    'DOM/placement/attribute contract (element/class/text/order/aria-live per state)',
    'failed-operation/atomicity row only with a real rejection',
    'Whitespace rejection is a validation/blank-submit row, never filler',
    'no dubious rows',
    'all-done vs items.length',
    'last-item transition',
    'blank submit',
    'empty state',
    'duplicate/independent items',
    'rejected/blank input leaves state unchanged',
    'repeated toggles/counters',
    'avoid unrelated pre-existing-behavior assertions widening the diff',
  ]) {
    assert.ok(light.includes(phrase), `the light skill states "${phrase}"`);
  }
  for (const forbidden of BENCHMARK_NAMES) {
    assert.equal(lightSkill.includes(forbidden), false);
  }
});

test('templates and the authoring doc carry the compact behavior rules and hybrid warning rule', () => {
  const brief = flat(briefTemplate);
  for (const phrase of [
    'multi-step mutation ordering & independence',
    'one item\'s mutation does not change siblings, fields or order',
    'set-to-same-value no-op',
    'atomicity/state preservation on rejected or invalid input',
    'returned id/text preserved',
    'DOM contract: element/class/text/order/aria-live updates per state',
    'whitespace rejection is a validation or blank-submit row, never filler',
    'no dubious rows',
    'duplicate/independent items',
    'tests are modest additions',
    'assert behavior, not count',
    'baseline lines untouched',
  ]) {
    assert.ok(brief.includes(phrase), `the brief template states "${phrase}"`);
  }
  const intent = flat(intentTemplate);
  for (const phrase of [
    'one row per source sentence',
    '`Criterion` column names the covering criterion id',
    '`(observable: ...)` or `(check: ...)`',
    'ordering and independence',
    'set-to-same-value no-op',
    'returned id/text preserved',
    'aria-live',
  ]) {
    assert.ok(intent.includes(phrase), `the intent template states "${phrase}"`);
  }
  const contract = flat(contractExample);
  assert.ok(contract.includes('| ordering and independence |'), 'the contract example shows an ordering and independence row');
  assert.ok(contract.includes('| Criterion |'), 'the contract example keeps the Criterion column');
  const doc = flat(authoringDoc);
  for (const phrase of [
    'CONTRACT_ERROR_NO_CRITERION',
    'SOURCE_CLAUSE_UNCOVERED',
    'EDGE_MATRIX_UNSTATED',
    'Ordinary warnings and info never rewrite blocks',
    'quality-critical warnings',
    'ONE targeted fix pass',
    'never rewrite whole artifacts',
    'finalize even if warnings remain',
    'no second fix pass',
    'one row per source sentence',
    'multi-step mutation ordering & independence',
    'set-to-same-value no-op',
    'atomicity/state preservation on rejected or invalid input',
    'returned id/text preserved',
    'element/class/text/order/aria-live updates per state',
    'failed-operation/atomicity row appears only when',
    'whitespace rejection is a validation or blank-submit row',
    'no dubious rows',
    'items.length==0',
    'last-item transition',
    'blank submit',
    'duplicate/independent items',
    'rejected/blank input leaving state unchanged',
    'repeated toggles or counters',
    'assert behavior not count',
    'leave baseline lines untouched',
    '(check: path/to/file.test.ts > test name)',
    'never wrap the whole check value in backticks',
    'critical in every phase',
  ]) {
    assert.ok(doc.includes(phrase), `the authoring doc states "${phrase}"`);
  }
  for (const text of [briefTemplate, intentTemplate, contractExample, authoringDoc]) {
    for (const forbidden of BENCHMARK_NAMES) {
      assert.equal(text.includes(forbidden), false);
    }
  }
});

test('skills and docs carry the one-write/no-trim advisory word rule', () => {
  for (const [name, text] of [
    ['author skill', flat(authorSkill)],
    ['light skill', flat(lightSkill)],
    ['authoring doc', flat(authoringDoc)],
  ]) {
    assert.ok(
      text.includes('Fill blocks.txt ONCE') || text.includes('Fill `blocks.txt` ONCE'),
      `${name} states the one-write blocks.txt rule`,
    );
    for (const phrase of [
      'scaffold',
      'NEVER run word-count commands',
      'edit blocks just to trim length',
      'advisory',
      'does not enforce it',
      'terse',
      'first draft',
      'do not deliberate over wording',
      're-audit every rule',
      'author -> check -> finalize',
    ]) {
      assert.ok(text.includes(phrase), `${name} states "${phrase}"`);
    }
  }
});

test('the format skill carries the exact check syntax hint', () => {
  const format = flat(read('assets/skills/internal/speclevel-format/SKILL.md'));
  assert.ok(format.includes('(check: path/to/file.test.ts > test name)'));
  assert.ok(format.includes('never wrapping the whole check value in backticks'));
  assert.ok(format.includes('strips matching surrounding backticks or quotes around the whole value and around the file token'));
});

test('the heavy scaffold carries the Errors Criterion hint, one Source Clauses row per sentence and proof cells', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-v10-'));
  try {
    mkdirSync(path.join(dir, 'test'), { recursive: true });
    writeFileSync(path.join(dir, 'principles.md'), readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')));
    const created = cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect. Preserve the target host.']);
    assert.equal(created.status, 0, created.stderr);
    const blocks = readFileSync(path.join(dir, 'specs', 'demo', 'blocks.txt'), 'utf8');
    assert.ok(blocks.includes('| Code | Condition | Order | Exit | Criterion |'));
    assert.match(blocks, /<!-- Errors: every E_ error row names its covering criterion id in Criterion \(e\.g\. 1\.1\);/);
    assert.match(blocks, /\| Keep the query string across a redirect \| 1\.1 \|/);
    assert.match(blocks, /\| Preserve the target host \| 1\.1 \|/);
    assert.match(blocks, /\| TODO operation \| \(observable: TODO\) \| n\/a \| n\/a \| n\/a \| n\/a \| \(check: 1\.1\) \|/);
    assert.ok(Buffer.byteLength(blocks) <= 4096, `heavy blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

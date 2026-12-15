// Closure audit through the real `speclevel check` command: every mechanical blocker class from
// the flow-harness gate rounds is a fixture payload copied into a temporary specification root,
// the clean payload reports none of the six closure codes, a specification without a Fact
// Register reports none, and the existing verbs, review skill and manifest stay preserved.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHECK_ORDER, LANE_CHECKS, SUBSET_ARTIFACTS } from '../src/checker/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'closure');

const CLOSURE_CODES = [
  'FACT_CITATION_UNRESOLVED',
  'CLOSED_SET_BINDING_MISMATCH',
  'CLOSED_SET_UNCHECKED',
  'STALE_CRITERION_REFERENCE',
  'CONTRACT_SYMBOL_UNOWNED',
  'NOOP_SIDE_EFFECT_CONFLICT',
];

function loadPayload(name) {
  return JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8'));
}

// Copy one payload into a throwaway project directory, run `speclevel check` over it and return
// the findings the report carries. The temporary directory is removed before returning.
function checkPayload(name) {
  const payload = loadPayload(name);
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-closure-audit-'));
  try {
    for (const [file, text] of Object.entries(payload.files)) {
      const full = path.join(dir, ...file.split('/'));
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    const result = spawnSync(
      process.execPath,
      [BIN, 'check', `specs/${payload.slug}`, '--all', '--json'],
      { cwd: dir, encoding: 'utf8' },
    );
    assert.equal(result.error, undefined, `${name}: check spawned`);
    const events = String(result.stdout)
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      });
    const report = events.filter((event) => event !== null && event.event === 'report').pop();
    assert.ok(report !== undefined, `${name}: check emitted a report (stderr: ${result.stderr})`);
    return report.report.checked.flatMap((entry) => entry.findings);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('known blocker fixtures: each closure class is reported at its contract severity through check', () => {
  const expectations = [
    ['closed-set-mismatch', 'CLOSED_SET_BINDING_MISMATCH', 'critical'],
    ['contract-symbol-unowned', 'CONTRACT_SYMBOL_UNOWNED', 'critical'],
    ['noop-side-effect', 'NOOP_SIDE_EFFECT_CONFLICT', 'critical'],
    ['stale-criterion-reference', 'STALE_CRITERION_REFERENCE', 'critical'],
    ['fact-citation-unresolved', 'FACT_CITATION_UNRESOLVED', 'critical'],
    ['closed-set-unchecked', 'CLOSED_SET_UNCHECKED', 'warn'],
  ];
  for (const [payload, code, severity] of expectations) {
    const matching = checkPayload(payload).filter((finding) => finding.code === code);
    assert.ok(matching.length > 0, `${payload} reports ${code}`);
    assert.ok(
      matching.every((finding) => finding.severity === severity),
      `${payload} reports ${code} at ${severity}`,
    );
  }

  const clean = checkPayload('clean');
  const closureFindings = clean.filter((finding) => CLOSURE_CODES.includes(finding.code));
  assert.deepEqual(closureFindings, [], 'the clean payload reports no closure finding');
});

test('wiring and opt-in: the checkers sit after grill and a specification without a Fact Register reports none', () => {
  const order = [...CHECK_ORDER];
  assert.deepEqual(order.slice(order.indexOf('grill'), order.indexOf('grill') + 3), ['grill', 'facts', 'closure']);
  const heavy = [...LANE_CHECKS.heavy];
  assert.deepEqual(heavy.slice(heavy.indexOf('grill'), heavy.indexOf('grill') + 3), ['grill', 'facts', 'closure']);
  for (const name of ['facts', 'closure']) {
    assert.equal(LANE_CHECKS.light.includes(name), false, `the light lane omits ${name}`);
    assert.equal(SUBSET_ARTIFACTS.includes(name), false, `SUBSET_ARTIFACTS omits ${name}`);
  }

  const payload = loadPayload('no-register');
  assert.equal(/^##[ \t]+Fact Register/m.test(payload.files['specs/demo/intent.md']), false);
  const findings = checkPayload('no-register');
  const closureFindings = findings.filter((finding) => CLOSURE_CODES.includes(finding.code));
  assert.deepEqual(closureFindings, [], 'a specification without a Fact Register reports no closure finding');
});

test('preservation: existing verbs, review read-only clauses and zero-dependency manifest remain', () => {
  const help = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  const verbs = [
    'init', 'new', 'spec', 'task', 'fix', 'author', 'check', 'schema', 'list', 'show', 'review',
    'stage', 'record', 'plan', 'next', 'go', 'status', 'start', 'ship', 'close', 'archive',
    'baseline', 'lane', 'raise', 'add', 'amend', 'claim', 'done', 'release', 'context',
    'resolve', 'update', 'retro', 'run',
  ];
  for (const verb of verbs) {
    assert.match(help.stdout, new RegExp(`speclevel ${verb}\\b`), `--help still lists ${verb}`);
  }

  const review = readFileSync(
    path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-review', 'SKILL.md'),
    'utf8',
  ).replace(/\r\n/g, '\n');
  assert.ok(review.includes('## The four read-only clauses'), 'the review read-only clauses remain');
  assert.match(review, /may not edit any artifact/i, 'the review never edits an artifact');
  assert.match(review, /The skill edits no specification file; it may only append to `review\.md`/);
  assert.match(review, /The only write is one appended round/);
  assert.match(review, /read-only/);
  assert.match(review, /\| `APPROVED` \|/);
  assert.match(review, /\| `CHANGES REQUESTED` \|/);

  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.equal(manifest[field], undefined, `package.json declares no ${field}`);
  }
});

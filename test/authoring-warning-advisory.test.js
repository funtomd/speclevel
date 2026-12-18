// V10 hybrid warning contract: ordinary warnings/info stay advisory (exit 0 finalizes immediately,
// no rewrite or re-check), while the three quality-critical warnings (CONTRACT_ERROR_NO_CRITERION,
// SOURCE_CLAUSE_UNCOVERED, EDGE_MATRIX_UNSTATED - all ordinary warnings, never closing-critical)
// allow exactly ONE targeted fix pass, one more check, then finalize even if warnings remain and
// never a second quality fix pass. A critical still reopens one fix turn. The warning-only fixture
// also proves close-phase check does not promote the three warnings into closing criticals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { assertCheckIsGreen } from '../src/commands/check.js';
import { QUALITY_WARNING_CODES } from '../src/orchestration/flow-authoring.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');
const TICK = String.fromCharCode(96);
const AUTHOR_SKILL = 'assets/skills/internal/speclevel-author/SKILL.md';
const LIGHT_SKILL = 'assets/skills/internal/speclevel-light/SKILL.md';

function read(dir, relative) {
  return readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
}

function readSkill(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

function reportOf(result) {
  return JSON.parse(
    result.stdout.trim().split(/\r?\n/).filter((line) => line.startsWith('{')).pop(),
  ).report;
}

function lastPayload(result) {
  return JSON.parse(
    result.stdout.trim().split(/\r?\n/).filter((line) => line.startsWith('{')).pop(),
  );
}

function workedExample(relative) {
  const text = readSkill(relative);
  const fence = TICK.repeat(4);
  const start = text.indexOf(`${fence}text`);
  assert.notEqual(start, -1, `${relative} carries a text example fence`);
  const bodyStart = start + `${fence}text`.length;
  const end = text.indexOf(fence, bodyStart + fence.length);
  assert.notEqual(end, -1, `${relative} closes its example fence`);
  return `${text.slice(bodyStart, end).trim()}\n`;
}

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-warning-'));
  writeFileSync(
    path.join(dir, 'principles.md'),
    readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')),
  );
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  writeFileSync(path.join(dir, 'test', 'link.test.js'), "test('keeps query', () => {});\n");
  return dir;
}

// A valid heavy specification whose first check is warning-only: requirement 1 mutates state and
// carries no edge matrix (EDGE_MATRIX_UNSTATED), the source carries a second sentence no clause row
// answers (SOURCE_CLAUSE_UNCOVERED), and the contract declares E_EMPTY named by no criterion
// (CONTRACT_ERROR_NO_CRITERION). Zero critical findings.
function warningBlocks() {
  const example = workedExample(AUTHOR_SKILL);
  const mutated = example
    .replace(
      '1. WHEN query present THE REDIRECT SHALL keep query',
      '1. WHEN a request adds a query THE REDIRECT SHALL keep query',
    )
    .replace(
      '| none | ok | 0 | 0 | n/a |',
      '| none | ok | 0 | 0 | n/a |\n| `E_EMPTY` | empty query | 1 | 2 | n/a |',
    );
  assert.notEqual(mutated, example, 'the warning fixture mutates the example');
  return mutated;
}

test('quality-critical warnings are exactly the three advisory warnings and stay non-critical at close', () => {
  assert.deepEqual([...QUALITY_WARNING_CODES].sort(), [
    'CONTRACT_ERROR_NO_CRITERION',
    'EDGE_MATRIX_UNSTATED',
    'SOURCE_CLAUSE_UNCOVERED',
  ]);

  const dir = project();
  try {
    const created = cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect. Preserve host.']);
    assert.equal(created.status, 0, created.stderr);
    writeFileSync(path.join(dir, 'blocks.txt'), warningBlocks());
    const authored = cli(dir, ['author', 'demo', '--file', 'blocks.txt']);
    assert.equal(authored.status, 0, authored.stderr);

    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    const report = reportOf(checked);
    assert.equal(report.summary.critical, 0, 'the warning-only first check has 0 critical');
    assert.ok(report.summary.warn >= 3, `the first check records its warnings, got ${report.summary.warn}`);
    const findings = report.checked.flatMap((entry) => entry.findings);
    const codes = findings.map((finding) => finding.code);
    for (const code of QUALITY_WARNING_CODES) {
      assert.ok(codes.includes(code), `the warning-only fixture carries ${code}`);
      const finding = findings.find((entry) => entry.code === code);
      assert.equal(finding.severity, 'warn', `${code} is an ordinary warning`);
      assert.notEqual(finding.severity, 'critical', `${code} is never closing-critical`);
    }

    // No rewrite and no second author/check: finalize is the next call and records the warn count.
    const finalized = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review',
      '--notes', 'warning-only pass', '--json']);
    assert.equal(finalized.status, 0, finalized.stderr);
    const payload = lastPayload(finalized);
    assert.equal(payload.warnings, report.summary.warn);
    const review = read(dir, 'specs/demo/review.md');
    assert.match(
      review,
      new RegExp(`^- check: speclevel check specs/demo --all · 0 critical · ${report.summary.warn} warn$`, 'm'),
      'the round records the visible warn count',
    );

    // finalize sets the agent stage only; the human records requirements before the closing check.
    assert.equal(cli(dir, ['stage', 'demo', 'requirements', '--human', '--note', 'warning-only pass']).status, 0);

    // The close-phase predicate is the one close uses; the three authoring warnings stay warnings.
    const close = assertCheckIsGreen({
      rootDir: dir,
      specsDir: 'specs',
      spec: { relative: 'specs/demo' },
      slug: 'demo',
      command: 'close',
      code: 'E_CLOSE_CHECK',
      phase: 'close',
    });
    assert.equal(close.critical, 0, 'close-phase check reports no critical');
    assert.ok(close.warn >= 3, 'close-phase check still records the warnings');
    assert.equal(close.ignored.length, 0, 'the three warnings are not promoted to closing criticals');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('author and light skills plus the authoring doc state the hybrid warning rule and deletion wording', () => {
  for (const [lane, relative] of [['heavy', AUTHOR_SKILL], ['light', LIGHT_SKILL]]) {
    const text = readSkill(relative).replace(/\s+/g, ' ');
    assert.match(text, /Exit 0 with warnings/i, `${lane} skill states the exit-0 warning rule`);
    assert.match(text, /never rewrite blocks or re-run author\/check for warnings/, `${lane} skill forbids ordinary-warning rewrites`);
    assert.match(text, /quality-critical/i, `${lane} skill names the quality-critical warning class`);
    for (const code of QUALITY_WARNING_CODES) {
      assert.ok(text.includes(code), `${lane} skill names ${code}`);
    }
    assert.match(text, /ONE targeted fix pass/i, `${lane} skill allows one targeted fix pass`);
    assert.match(text, /no second fix pass/i, `${lane} skill forbids a second quality fix pass`);
    assert.match(text, /reopens ONE fix turn/, `${lane} skill limits a critical to ONE fix turn`);
    assert.match(text, /warn count/i, `${lane} skill records the warn count`);
    assert.match(text, /proof \(observable\/check\)/, `${lane} skill names the Proof/Observable column`);
    if (lane === 'heavy') {
      assert.match(text, /\(observable: \.\.\.\)` or `\(check: \.\.\.\)/, `${lane} skill states the cell proof rule`);
    }
  }
  const light = readSkill(LIGHT_SKILL).replace(/\s+/g, ' ');
  for (const phrase of [
    'delete/remove/purge/truncate/destroy/unlink/wipe + object',
    'KIND_UNDERSTATED',
    'even for UI transitions',
    'becomes empty / returns to zero / after the last item',
    'deleting persisted data needs heavy',
    'all-done vs items.length',
    'last-item transition',
    'blank submit',
    'empty state',
  ]) {
    assert.ok(light.includes(phrase), `the light skill states "${phrase}"`);
  }
  assert.equal(/ordering \([^)]*add, toggle, remove/.test(light), false, 'the light ordering hint drops the deletion trigger word');
  const doc = readFileSync(path.join(ROOT, 'docs', 'business', '03-authoring.md'), 'utf8').replace(/\s+/g, ' ');
  for (const phrase of [
    'check --all` that exits 0 with warnings or info',
    'call `finalize`',
    'never rewrite blocks or re-run author/check for warnings',
    'exactly one fix turn',
    'warn count',
    'proof (observable/check)',
    '`Criterion` column',
    'deletion trigger keywords',
    'becomes empty / returns to zero / after the last item',
    'at or below 2200 words',
    'quality-critical warnings',
    'ONE targeted fix pass',
    'finalize even if warnings remain',
    'no second fix pass',
  ]) {
    assert.ok(doc.includes(phrase), `the authoring doc states "${phrase}"`);
  }
});

// Approval digest, independent review, reopen and proof-at-approval rules.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { specDigest } from '../src/spec-digest.js';
import { createMemoryTree, createTree } from '../src/tree.js';
import { checkApprovalDigest } from '../src/checker/approval.js';
import { checkIntent } from '../src/checker/intent.js';
import { checkGate } from '../src/checker/gate.js';
import { checkTree } from '../src/checker/index.js';
import { run as recordRun } from '../src/commands/record.js';
import { run as reviewRun } from '../src/commands/review.js';
import { run as stageRun } from '../src/commands/stage.js';
import { run as transitionRun } from '../src/commands/transition.js';
import { run as checkRun } from '../src/commands/check.js';
import { run as finalizeRun } from '../src/commands/finalize.js';
import { runExecution } from '../src/execution/engine.js';
import { parseFrontmatter, setFields } from '../src/frontmatter.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLEAN = path.join(ROOT, 'test', 'fixtures', 'clean');

function write(dir, file, text) {
  const full = path.join(dir, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

function read(dir, file) {
  return readFileSync(path.join(dir, ...file.split('/')), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(run, name, dir, argv) {
  const sink = capture();
  const code = await run(name, argv, { dir, out: sink.out, json: false });
  return { code, stdout: sink.lines.join('') };
}

async function checkReport(dir, argv) {
  const sink = capture();
  const code = await checkRun('check', argv, { dir, out: sink.out, json: true });
  const payload = JSON.parse(sink.lines.join('').trim().split(/\r?\n/).filter((line) => line.startsWith('{')).pop());
  return { code, report: payload.report };
}

function memorySpec(files = {}) {
  const all = {
    'specs/demo/intent.md': [
      '---',
      'kind: heavy',
      'status: grilled',
      'updated: 2026-12-01',
      'revision: 1',
      '---',
      '',
      '# Intent: demo',
      '',
      '## Scope',
      '',
      'A visible answer.',
      '',
      '## Non-Goals',
      '',
      'Nothing else.',
      '',
      '### Requirement 1: A visible answer',
      '',
      '#### Acceptance Criteria',
      '',
      '1. WHEN the command runs THE TOOL SHALL print the answer (check: cmd: npm test).',
      '',
    ].join('\n'),
    'specs/demo/architecture.md': '# Architecture: demo\n',
    'specs/demo/tasks.md': '# Tasks: demo\n\n- [ ] 1. Print\n',
    'specs/demo/grill.md': '# Grill: demo\n',
    'specs/demo/contracts/core.md': '# Contract: core\n\nOne command.\n',
    'specs/demo/review.md': '# Review: demo\n',
    ...files,
  };
  return createMemoryTree(all);
}

function approvalOf(dir) {
  const intentPath = path.join(dir, 'specs/demo/intent.md');
  return { intentPath, text: readFileSync(intentPath, 'utf8') };
}

function ordinaryRound(number = 1, date = '2026-12-18', extra = '') {
  return `## Round ${number} \u2014 ${date} \u2014 speclevel-review\n\n- kind: text\n- reviewer: speclevel-review\n${extra}\n**Verdict: APPROVED** \u00b7 0 blockers\n`;
}

const STAGES = [
  'stage-intent: agent',
  'stage-requirements: human',
  'stage-clarify: agent',
  'stage-design: agent',
  'stage-contracts: agent',
  'stage-tasks: agent',
].join('\n');

function cleanProject({ ledger = 'ordinary', stages = true, patch = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-approval-'));
  cpSync(CLEAN, dir, { recursive: true });
  const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
  let intent = readFileSync(intentPath, 'utf8');
  if (stages) {
    intent = intent.replace(/^---\n([\s\S]*?)\n---/, (whole, body) => `---\n${body}\n${STAGES}\n---`);
  }
  if (patch !== null) {
    intent = patch(intent);
  }
  writeFileSync(intentPath, intent, 'utf8');
  if (ledger === 'ordinary') {
    write(dir, 'specs/demo/review.md', ordinaryRound(1));
  } else if (ledger === 'mechanical') {
    write(dir, 'specs/demo/review.md', ordinaryRound(1, '2026-12-18', '- mechanical: true\n'));
  } else if (ledger === 'none') {
    rmSync(path.join(dir, 'specs', 'demo', 'review.md'), { force: true });
  }
  return dir;
}

const SCOPE = ['--scope', 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md'];

function primaryFields(dir) {
  const { text } = approvalOf(dir);
  const parsed = parseFrontmatter(text);
  assert.equal(parsed.ok, true);
  return { text, fields: parsed.fields };
}

test('specDigest covers the normative files and ignores volatile bookkeeping', () => {
  const tree = memorySpec();
  const base = specDigest({ dir: 'specs/demo', tree });
  assert.match(base, /^[0-9a-f]{64}$/);

  const bookkeeping = memorySpec({
    'specs/demo/intent.md': treeText(memorySpec(), 'specs/demo/intent.md')
      .replace('status: grilled', 'status: approved\nverdict: APPROVED\nreviewed: 2026-12-18\nreviewer: r\nblockers: 0')
      .replace('revision: 1', 'revision: 1\nscope: intent.md\nagreed_by: a\nagreed_at: 2026-12-18\nupdated: 2026-12-18\nspec_digest: abc\nstage-requirements: human\nbranch: feature/x\nstarted: 2026-12-18\nshipped: abcdef1\narchived: 2026-12-18'),
    'specs/demo/review.md': '# Review changed\n\nNew round.\n',
    'specs/demo/tasks.md': '# Tasks: demo\r\n\r\n- [x] 1. Print <!-- owner: exec-1 -->\r\n',
  });
  assert.equal(
    specDigest({ dir: 'specs/demo', tree: bookkeeping }),
    base,
    'volatile fields, review.md, CRLF and task bookkeeping do not change the digest',
  );

  const briefOnly = (brief) => createMemoryTree({
    'specs/demo/brief.md': brief,
    'specs/demo/tasks.md': '# Tasks\n\n- [ ] 1. One\n',
  });
  assert.equal(
    specDigest({ dir: 'specs/demo', tree: briefOnly('---\nkind: light\nstatus: approved\n---\n\nState: open\n\nBody.\n') }),
    specDigest({ dir: 'specs/demo', tree: briefOnly('---\nkind: light\nstatus: in-progress\n---\n\nState: done <!-- owner: x -->\n\nBody.\n') }),
  );

  for (const [file, text] of [
    ['specs/demo/intent.md', treeText(memorySpec(), 'specs/demo/intent.md').replace('A visible answer.', 'A changed answer.')],
    ['specs/demo/architecture.md', '# Architecture: changed\n'],
    ['specs/demo/tasks.md', '# Tasks: demo\n\n- [ ] 1. Print\n\n- [ ] 2. More\n'],
    ['specs/demo/grill.md', '# Grill: demo\n\nQ1.\n'],
    ['specs/demo/contracts/core.md', '# Contract: core\n\nChanged contract.\n'],
  ]) {
    assert.notEqual(
      specDigest({ dir: 'specs/demo', tree: memorySpec({ [file]: text }) }),
      base,
      `changing ${file} changes the digest`,
    );
  }
});

// Read one file out of the in-memory tree as text.
function treeText(tree, file) {
  return tree.read(file);
}

test('checkApprovalDigest reports stale approvals at critical and unbound legacy approvals as warnings', () => {
  const tree = memorySpec();
  const checks = (status, digest) => {
    const files = tree;
    const primary = files.read('specs/demo/intent.md');
    const patched = setFields(
      primary.replace('status: grilled', `status: ${status}`),
      digest === undefined ? {} : { spec_digest: digest },
    );
    const actual = specDigest({ dir: 'specs/demo', tree });
    return checkApprovalDigest({
      dir: 'specs/demo',
      files: { ...readSpec(files, 'specs/demo'), intent: patched },
      tree,
      unit: 'demo',
    });
  };

  const stale = checks('approved', '0'.repeat(64));
  assert.equal(stale.length, 1);
  assert.equal(stale[0].code, 'APPROVAL_STALE');
  assert.equal(stale[0].severity, 'critical');
  assert.match(stale[0].message, /speclevel stage demo requirements --reopen --note/);

  assert.equal(checks('in-progress', '0'.repeat(64))[0].code, 'APPROVAL_STALE');
  const fresh = checks('in-progress', specDigest({ dir: 'specs/demo', tree }));
  assert.deepEqual(fresh, []);

  const legacy = checks('approved', undefined);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].code, 'APPROVAL_NOT_BOUND');
  assert.equal(legacy[0].severity, 'warn');

  const unboundGate = checkApprovalDigest({
    dir: 'specs/demo',
    files: { ...readSpec(tree, 'specs/demo') },
    tree,
    unit: 'demo',
    warnUnbound: false,
  });
  assert.deepEqual(unboundGate, []);
});

function readSpec(tree, dir) {
  return {
    intent: tree.exists(`${dir}/intent.md`) ? tree.read(`${dir}/intent.md`) : null,
    architecture: tree.exists(`${dir}/architecture.md`) ? tree.read(`${dir}/architecture.md`) : null,
    tasks: tree.exists(`${dir}/tasks.md`) ? tree.read(`${dir}/tasks.md`) : null,
    grill: tree.exists(`${dir}/grill.md`) ? tree.read(`${dir}/grill.md`) : null,
    review: tree.exists(`${dir}/review.md`) ? tree.read(`${dir}/review.md`) : null,
    brief: tree.exists(`${dir}/brief.md`) ? tree.read(`${dir}/brief.md`) : null,
    contracts: ['core.md'],
  };
}

test('the full check and the merge gate report APPROVAL_STALE at critical', () => {
  const tree = memorySpec();
  const primary = tree.read('specs/demo/intent.md')
    .replace('status: grilled', 'status: approved')
    + '';
  const withDigest = setFields(primary, { spec_digest: '0'.repeat(64), blockers: 0 });
  const files = {
    'specs/demo/intent.md': withDigest,
    'specs/demo/architecture.md': tree.read('specs/demo/architecture.md'),
    'specs/demo/tasks.md': tree.read('specs/demo/tasks.md'),
    'specs/demo/grill.md': tree.read('specs/demo/grill.md'),
    'specs/demo/contracts/core.md': tree.read('specs/demo/contracts/core.md'),
    'specs/demo/review.md': '# Review\n\n## Round 1 \u2014 2026-12-18 \u2014 speclevel-review\n\n- kind: text\n\n**Verdict: APPROVED** \u00b7 0 blockers\n',
  };
  const fullTree = createMemoryTree(files);
  const { report } = checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree: fullTree, all: true },
  });
  const fullFindings = report.checked.flatMap((entry) => entry.findings);
  const stale = fullFindings.find((finding) => finding.code === 'APPROVAL_STALE');
  assert.ok(stale, 'full check reports APPROVAL_STALE');
  assert.equal(stale.severity, 'critical');

  const gate = checkGate({
    tree: fullTree,
    changed: ['specs/demo/intent.md'],
    specsDir: 'specs',
  });
  const gateStale = gate.findings.find((finding) => finding.code === 'APPROVAL_STALE');
  assert.ok(gateStale, 'merge gate reports APPROVAL_STALE');
  assert.equal(gateStale.severity, 'critical');
});

test('record stamps spec_digest; editing after approval makes check stale and start refuses', async () => {
  const dir = cleanProject();
  try {
    const recorded = await command(recordRun, 'record', dir, [
      'demo', ...SCOPE, '--agreed-by', 'alex',
    ]);
    assert.equal(recorded.code, 0, recorded.stdout);
    const { text, fields } = primaryFields(dir);
    assert.equal(fields.status, 'approved');
    const digest = specDigest({ dir: 'specs/demo', tree: createTree(dir) });
    assert.equal(fields.spec_digest, digest);

    const checked = await checkReport(dir, ['specs/demo', '--all']);
    assert.equal(checked.code, 0, 'fresh approval check exits 0');

    writeFileSync(
      path.join(dir, 'specs', 'demo', 'intent.md'),
      text.replace('One visible behaviour behind one command.', 'One changed behaviour behind one command.'),
      'utf8',
    );
    const after = await checkReport(dir, ['specs/demo', '--all']);
    assert.equal(after.code, 1);
    const finding = after.report.checked[0].findings.find((entry) => entry.code === 'APPROVAL_STALE');
    assert.ok(finding, 'check reports APPROVAL_STALE after an edit');
    assert.equal(finding.severity, 'critical');

    await assert.rejects(
      () => transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_APPROVAL_STALE');
        assert.match(error.description, /--reopen/);
        return true;
      },
    );

    // Restoring the exact approved content makes the approval fresh again; start then succeeds on
    // the ordinary (non-mechanical) round and stays fresh while task markers move.
    writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), text, 'utf8');
    const started = await command(transitionRun, 'start', dir, ['demo', '--branch', 'feature/demo']);
    assert.equal(started.code, 0, started.stdout);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
    const tasksPath = path.join(dir, 'specs', 'demo', 'tasks.md');
    writeFileSync(tasksPath, read(dir, 'specs/demo/tasks.md').replace('- [ ] 1.', '- [x] 1.') + '', 'utf8');
    const ticked = await checkReport(dir, ['specs/demo', '--all']);
    assert.equal(ticked.code, 0, 'ticking a task does not invalidate the approval digest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('record and review --scope refuse to record a mechanical round', async () => {
  const dir = cleanProject({ ledger: 'mechanical' });
  try {
    const before = read(dir, 'specs/demo/intent.md');
    await assert.rejects(
      () => recordRun('record', ['demo', ...SCOPE, '--agreed-by', 'alex'], { dir, out: () => {} }),
      (error) => error.code === 'E_RECORD_MECHANICAL_ROUND' && error.exit === 2,
    );
    assert.equal(read(dir, 'specs/demo/intent.md'), before);

    await assert.rejects(
      () => reviewRun('review', [
        'demo', '--scope', 'intent.md', 'architecture.md', 'contracts/core.md', 'tasks.md', 'grill.md',
        '--agreed-by', 'alex',
      ], { dir, out: () => {} }),
      (error) => error.code === 'E_RECORD_MECHANICAL_ROUND',
    );
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('start requires an independent non-mechanical APPROVED round when the approval carries spec_digest', async () => {
  const dir = cleanProject();
  try {
    const recorded = await command(recordRun, 'record', dir, [
      'demo', ...SCOPE, '--agreed-by', 'alex',
    ]);
    assert.equal(recorded.code, 0, recorded.stdout);

    // Replace the ordinary round with a mechanical one: the digest still matches, but start refuses.
    write(dir, 'specs/demo/review.md', ordinaryRound(1, '2026-12-18', '- mechanical: true\n'));
    await assert.rejects(
      () => transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_INDEPENDENT_REVIEW');
        return true;
      },
    );

    // No ordinary APPROVED round at all also refuses once the digest is present.
    write(dir, 'specs/demo/review.md', '# Review: demo\n');
    await assert.rejects(
      () => transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_INDEPENDENT_REVIEW');
        return true;
      },
    );

    // A later non-mechanical APPROVED text round satisfies the rule.
    write(dir, 'specs/demo/review.md', [
      ordinaryRound(1, '2026-12-18', '- mechanical: true\n'),
      ordinaryRound(2, '2026-12-18'),
    ].join('\n'));
    const started = await command(transitionRun, 'start', dir, ['demo', '--branch', 'feature/demo']);
    assert.equal(started.code, 0, started.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the manual status approved path stamps spec_digest too', async () => {
  const dir = cleanProject({ patch: (text) => setFields(text, { verdict: 'APPROVED', blockers: 0 }) });
  try {
    const result = await command(transitionRun, 'status', dir, ['demo', 'approved', '--agreed-by', 'alex']);
    assert.equal(result.code, 0, result.stdout);
    const { fields } = primaryFields(dir);
    assert.equal(fields.status, 'approved');
    assert.equal(
      fields.spec_digest,
      specDigest({ dir: 'specs/demo', tree: createTree(dir) }),
    );
    assert.equal(fields.agreed_by, 'alex');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stage --reopen on an approved or in-progress specification returns it to grilled and clears approval fields', async () => {
  const dir = cleanProject();
  try {
    const recorded = await command(recordRun, 'record', dir, [
      'demo', ...SCOPE, '--agreed-by', 'alex',
    ]);
    assert.equal(recorded.code, 0, recorded.stdout);
    const reopened = await command(stageRun, 'stage', dir, [
      'demo', 'requirements', '--reopen', '--note', 'the criteria are wrong',
    ]);
    assert.equal(reopened.code, 0, reopened.stdout);
    const { fields } = primaryFields(dir);
    assert.equal(fields.status, 'grilled');
    for (const key of ['verdict', 'reviewed', 'reviewer', 'blockers', 'scope', 'agreed_by', 'agreed_at', 'spec_digest', 'stage-requirements', 'stage-tasks']) {
      assert.equal(Object.hasOwn(fields, key), false, `${key} is cleared on reopen`);
    }
    assert.match(read(dir, 'specs/demo/review.md'), /- kind: reopen:requirements/);

    // Re-approving after the edit is possible: the stages are re-recorded, the new round recorded.
    write(dir, 'specs/demo/review.md', `${read(dir, 'specs/demo/review.md')}\n${ordinaryRound(3, '2026-12-18')}`);
    const reRecorded = await command(recordRun, 'record', dir, ['demo', ...SCOPE, '--agreed-by', 'alex']);
    assert.equal(reRecorded.code, 0, reRecorded.stdout);
    assert.equal(primaryFields(dir).fields.status, 'approved');
    assert.ok(primaryFields(dir).fields.spec_digest);

    // The stage walk is re-recorded for the re-approved spec (stage fields are bookkeeping).
    const reText = approvalOf(dir).text;
    writeFileSync(
      path.join(dir, 'specs', 'demo', 'intent.md'),
      setFields(reText, {
        'stage-requirements': 'agent',
        'stage-clarify': 'agent',
        'stage-design': 'agent',
        'stage-contracts': 'agent',
        'stage-tasks': 'agent',
      }),
      'utf8',
    );
    const reHuman = await command(stageRun, 'stage', dir, ['demo', 'requirements', '--human', '--note', 'ok']);
    assert.equal(reHuman.code, 0, reHuman.stdout);
    // In-progress reopens the same way.
    const started = await command(transitionRun, 'start', dir, ['demo', '--branch', 'feature/demo']);
    assert.equal(started.code, 0, started.stdout);
    const reopenedAgain = await command(stageRun, 'stage', dir, [
      'demo', 'requirements', '--reopen', '--note', 'changed again',
    ]);
    assert.equal(reopenedAgain.code, 0, reopenedAgain.stdout);
    const after = primaryFields(dir).fields;
    assert.equal(after.status, 'grilled');
    assert.equal(Object.hasOwn(after, 'spec_digest'), false);
    assert.equal(Object.hasOwn(after, 'agreed_by'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('proof files and cmd: scripts are deferred by a plain check but must exist at approval', () => {
  const intent = [
    '---',
    'kind: heavy',
    'status: grilled',
    'updated: 2026-12-18',
    'revision: 1',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One behaviour.',
    '',
    '## Non-Goals',
    '',
    'Nothing else.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/out.test.js > prints the answer).',
    '2. WHEN it runs THE TOOL SHALL print the empty code (check: cmd: node scripts/missing.js).',
    '',
  ].join('\n');
  const tree = createMemoryTree({ 'specs/demo/intent.md': intent });
  const tasks = [{ outputs: ['test/out.test.js'], done: false }];

  const plain = checkIntent({ text: intent, file: 'intent.md', tree, tasks });
  assert.equal(plain.some((finding) => finding.code === 'INTENT_CHECK_FILE_MISSING'), false, 'plain check defers the open task output');
  assert.equal(plain.some((finding) => finding.code === 'INTENT_CHECK_CMD_FILE_MISSING'), false, 'plain check does not judge cmd scripts');

  const approval = checkIntent({ text: intent, file: 'intent.md', tree, tasks, requireProofs: true });
  const fileMissing = approval.find((finding) => finding.code === 'INTENT_CHECK_FILE_MISSING');
  assert.ok(fileMissing, 'approval-time check refuses a deferred proof file');
  assert.equal(fileMissing.severity, 'critical');
  const cmdMissing = approval.find((finding) => finding.code === 'INTENT_CHECK_CMD_FILE_MISSING');
  assert.ok(cmdMissing, 'approval-time check refuses a missing cmd script');
  assert.equal(cmdMissing.severity, 'critical');
  assert.match(cmdMissing.message, /scripts\/missing\.js/);

  const present = createMemoryTree({
    'specs/demo/intent.md': intent,
    'test/out.test.js': 'test("prints the answer", () => {});\n',
    'scripts/missing.js': '// exists\n',
  });
  const okTree = checkIntent({ text: intent, file: 'intent.md', tree: present, tasks, requireProofs: true });
  assert.equal(okTree.some((finding) => finding.code === 'INTENT_CHECK_FILE_MISSING'), false);
  assert.equal(okTree.some((finding) => finding.code === 'INTENT_CHECK_CMD_FILE_MISSING'), false);
  assert.equal(okTree.some((finding) => finding.code === 'INTENT_CHECK_TEST_MISSING'), false);

  const noFragment = createMemoryTree({
    'specs/demo/intent.md': intent,
    'test/out.test.js': 'test("something else", () => {});\n',
    'scripts/missing.js': '// exists\n',
  });
  const fragment = checkIntent({ text: intent, file: 'intent.md', tree: noFragment, tasks, requireProofs: true });
  assert.ok(fragment.some((finding) => finding.code === 'INTENT_CHECK_TEST_MISSING'), 'missing fragment is critical at approval');
});

test('commands without local file tokens pass and URLs or res:// are ignored', () => {
  const intent = [
    '---',
    'kind: heavy',
    'status: grilled',
    '---',
    '',
    '# Intent',
    '',
    '## Scope',
    '',
    'x',
    '',
    '## Non-Goals',
    '',
    'y',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN it runs THE TOOL SHALL pass (check: cmd: npm test).',
    '2. WHEN it runs THE TOOL SHALL fetch (check: cmd: curl https://example.com/api/v1/file.js).',
    '3. WHEN it runs THE TOOL SHALL load (check: cmd: node res://script.js).',
    '',
  ].join('\n');
  const tree = createMemoryTree({ 'specs/demo/intent.md': intent });
  const findings = checkIntent({ text: intent, file: 'intent.md', tree, requireProofs: true });
  assert.equal(findings.some((finding) => finding.code === 'INTENT_CHECK_CMD_FILE_MISSING'), false);
});

test('finalize, gate and record approval refuse deferred proof files and missing cmd scripts', async () => {
  const patchIntent = (text) => {
    let next = text.replace(
      '(check: `test/link.test.js > keeps query`)',
      '(check: `test/deferred.test.js > keeps query`)',
    );
    if (next === text) {
      // The clean fixture uses the plain form without a fragment; replace the first criterion proof.
      next = text.replace('(check: test/demo.test.js)', '(check: test/deferred.test.js > answer)');
    }
    return next;
  };

  // finalize refuses a proof file an open task says it will write.
  const missingFileDir = cleanProject({ stages: false });
  try {
    write(missingFileDir, 'specs/demo/intent.md', patchIntent(read(missingFileDir, 'specs/demo/intent.md')));
    write(
      missingFileDir,
      'specs/demo/tasks.md',
      `${read(missingFileDir, 'specs/demo/tasks.md').replace('Outputs: `src/demo.js`', 'Outputs: `src/demo.js`, `test/deferred.test.js`')}`,
    );
    const plain = await checkReport(missingFileDir, ['specs/demo', '--all']);
    assert.equal(plain.code, 0, 'ordinary check still defers the open task output');
    await assert.rejects(
      () => finalizeRun('finalize', [
        'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'clean',
      ], { dir: missingFileDir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_FINALIZE_CHECK');
        assert.match(error.description, /INTENT_CHECK_FILE_MISSING/);
        return true;
      },
    );
  } finally {
    rmSync(missingFileDir, { recursive: true, force: true });
  }

  // finalize and record refuse a cmd: proof whose script does not exist.
  const missingCmdDir = cleanProject({ stages: false });
  try {
    const intent = read(missingCmdDir, 'specs/demo/intent.md').replace(
      /\(check: [^)]+\)/,
      '(check: cmd: node scripts/missing.js)',
    );
    write(missingCmdDir, 'specs/demo/intent.md', intent);
    await assert.rejects(
      () => finalizeRun('finalize', [
        'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'clean',
      ], { dir: missingCmdDir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_FINALIZE_CHECK');
        assert.match(error.description, /INTENT_CHECK_CMD_FILE_MISSING/);
        return true;
      },
    );
    write(missingCmdDir, 'specs/demo/review.md', ordinaryRound(1));
    await assert.rejects(
      () => recordRun('record', ['demo', ...SCOPE, '--agreed-by', 'alex'], { dir: missingCmdDir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_RECORD_PROOFS');
        assert.match(error.description, /INTENT_CHECK_CMD_FILE_MISSING/);
        return true;
      },
    );
  } finally {
    rmSync(missingCmdDir, { recursive: true, force: true });
  }

  // The merge gate reports the same missing proofs at critical.
  const gateDir = cleanProject({ stages: false });
  try {
    const patched = patchIntent(read(gateDir, 'specs/demo/intent.md'))
      .replace('(check: test/demo.test.js)', '(check: cmd: node scripts/missing.js)');
    write(gateDir, 'specs/demo/intent.md', setFields(patched, { kind: 'heavy' }));
    write(
      gateDir,
      'specs/demo/tasks.md',
      `${read(gateDir, 'specs/demo/tasks.md').replace('Outputs: `src/demo.js`', 'Outputs: `src/demo.js`, `test/deferred.test.js`')}`,
    );
    const tree = createTree(gateDir);
    const intent = read(gateDir, 'specs/demo/intent.md');
    const valid = specDigest({ dir: 'specs/demo', tree });
    const approved = setFields(intent, { status: 'approved', blockers: 0, spec_digest: valid });
    write(gateDir, 'specs/demo/intent.md', approved);
    const gate = checkGate({ tree: createTree(gateDir), changed: ['specs/demo/intent.md'], specsDir: 'specs' });
    const codes = gate.findings.map((finding) => finding.code);
    assert.ok(codes.includes('INTENT_CHECK_FILE_MISSING'), `gate reports missing proof file: ${codes.join(', ')}`);
    assert.ok(codes.includes('INTENT_CHECK_CMD_FILE_MISSING'), `gate reports missing cmd script: ${codes.join(', ')}`);
    assert.equal(codes.includes('APPROVAL_STALE'), false, 'the approval digest matches the approved content');
  } finally {
    rmSync(gateDir, { recursive: true, force: true });
  }
});

test('exec preflight blocks a stale approval with approval-stale and a digest-bound approval without an independent round', async () => {
  const makeRoot = (intentText, reviewText) => {
    const root = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-approval-'));
    mkdirSync(path.join(root, 'specs', 'demo', 'contracts'), { recursive: true });
    write(root, 'specs/demo/intent.md', intentText);
    write(root, 'specs/demo/architecture.md', '# Architecture\n');
    write(root, 'specs/demo/contracts/cli.md', '# CLI contract\n');
    if (reviewText !== null) {
      write(root, 'specs/demo/review.md', reviewText);
    }
    return root;
  };
  const writeTasks = (root) => write(root, 'specs/demo/tasks.md', [
    '## Tasks',
    '',
    '- [ ] 1. Build first',
    '  - Files: `src/a.js`',
    '  - _Verify: `node --test test/a.test.js`',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{"waves":[{"id":1,"tasks":[1]}]}',
    '```',
    '',
  ].join('\n'));
  const run = async (root) => runExecution({
    root,
    slug: 'demo',
    specsDir: 'specs',
    specDir: path.join(root, 'specs', 'demo'),
    runId: 'exec-approval',
    mode: 'start',
    config: {},
    git: { status: async () => [], head: async () => null },
    cli: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
    runRole: async () => { throw new Error('no worker may start'); },
    runCommand: async () => { throw new Error('no command may run'); },
  });
  const readEvents = (root) => readFileSync(path.join(root, '.speclevel', 'runs', 'exec-approval.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));

  const intentText = (body, digest) => [
    '---',
    'kind: heavy',
    'status: in-progress',
    'branch: feature/demo',
    `spec_digest: ${digest}`,
    'updated: 2026-12-18',
    'revision: 1',
    '---',
    '',
    '# Intent: demo',
    '',
    body,
    '',
  ].join('\n');
  // Write the body with a placeholder digest, compute the digest over the same content (the field
  // is volatile), then stamp the real digest.
  const boundRoot = ({ body = 'Body.', review = ordinaryRound(1) } = {}) => {
    const root = makeRoot(intentText(body, '0'.repeat(64)), review);
    writeTasks(root);
    const digest = specDigest({ dir: 'specs/demo', tree: createTree(root) });
    write(root, 'specs/demo/intent.md', intentText(body, digest));
    return { root, digest };
  };

  // A spec_digest bound approval with an independent round passes the digest and review preflight.
  {
    const { root } = boundRoot();
    try {
      const result = await run(root).catch((error) => ({ outcome: 'threw', reason: String(error) }));
      const events = readEvents(root);
      const preflight = events.find((event) => event.event === 'guard' && event.step === 'preflight');
      assert.ok(preflight, 'preflight guard was recorded');
      assert.equal(preflight.checks.find((check) => check.id === 'approval-fresh').ok, true);
      assert.equal(preflight.checks.find((check) => check.id === 'independent-review').ok, true);
      assert.notEqual(result.reason, 'approval-stale');
      assert.notEqual(result.reason, 'independent-review-required');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  // Editing the specification after approval makes the digest stale.
  {
    const { root, digest } = boundRoot();
    try {
      write(root, 'specs/demo/intent.md', intentText('Body changed after approval.', digest));
      const result = await run(root);
      assert.equal(result.outcome, 'blocked');
      assert.equal(result.reason, 'approval-stale');
      const preflight = readEvents(root).find((event) => event.event === 'guard' && event.step === 'preflight');
      assert.equal(preflight.checks.find((check) => check.id === 'approval-fresh').ok, false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  // A digest-bound approval with no independent APPROVED round blocks on independent-review-required.
  {
    const { root } = boundRoot({
      review: ordinaryRound(1, '2026-12-18', '- mechanical: true\n'),
    });
    try {
      const result = await run(root);
      assert.equal(result.outcome, 'blocked');
      assert.equal(result.reason, 'independent-review-required');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

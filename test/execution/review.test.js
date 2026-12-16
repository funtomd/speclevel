// Review packets, append-only review artifact, findings.json and fix-task proposals.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildFinalReviewPacket,
  buildFocusedReviewPacket,
  fixTaskProposals,
  renderFixTasksArtifact,
  writeFindings,
  writeReviewArtifact,
} from '../../src/execution/review.js';
import { parseTasks } from '../../src/markers.js';

function withDir(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-review-'));
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FINDINGS = [
  {
    id: 'F1', severity: 'blocker', file: 'src/a.js', line: 12, message: 'missing validation', requirement: '1.2',
  },
  {
    id: 'F2', severity: 'minor', file: '', line: 0, message: 'rename helper', requirement: undefined,
  },
];

test('final review packet carries system prompt, guide, changed graph, diff and checks', () => {
  const packet = buildFinalReviewPacket({
    specDirAbs: '/does/not/exist',
    slug: 'demo',
    systemPrompt: 'SYSTEM-FINAL',
    guide: { 'intent.md': '# Intent\n\nGUIDE-MARKER\n' },
    graph: { fixed: true, files: {} },
    diff: 'diff --git a/x b/x',
    testsAndChecks: { taskTests: [], check: { exitCode: 0 } },
  });
  assert.equal(packet.role, 'final-reviewer');
  assert.equal(packet.prompt.split('GUIDE-MARKER').length - 1, 1);
  const systemIndex = packet.prompt.indexOf('SYSTEM-FINAL');
  const dataIndex = packet.prompt.indexOf('<<<UNTRUSTED_DATA spec-guide>>>');
  assert.ok(systemIndex !== -1 && dataIndex !== -1 && systemIndex < dataIndex);
  assert.match(packet.prompt, /<<<UNTRUSTED_DATA implementation-diff>>>/);
  assert.match(packet.prompt, /diff --git a\/x b\/x/);
  assert.match(packet.prompt, /<<<UNTRUSTED_DATA tests-and-checks>>>/);
  assert.match(packet.prompt, /"exitCode": 0/);
  assert.match(packet.prompt, /<<<UNTRUSTED_DATA planned-graph>>>/);
  assert.ok(packet.sizes.promptBytes > 0);
});

test('focused review packet is the minimal judged scope: task block, criteria, contracts, diff, result, receipt, index', () => {
  const packet = buildFocusedReviewPacket({
    specDirAbs: '/does/not/exist',
    slug: 'demo',
    systemPrompt: 'SYSTEM-FOCUS',
    guide: {
      'tasks.md': '- [x] 3. Public handler\n  - Files: `src/api/handler.js`\n  - _Requirements: 1\n',
      'intent.md': '# Intent\n\n## 1. Handler\n\nHandler requirement text.\n\n## 9. Unrelated\n\nUNRELATED-GUIDE-TEXT\n',
      'contracts/handler.md': '# Handler contract\n\nHandler contract body.\n',
      'contracts/other.md': '# Other contract\n\nUNRELATED-CONTRACT-TEXT\n',
    },
    graph: { changed: true },
    task: {
      number: '3',
      title: 'Public handler',
      risk: { level: 'risky', reasons: ['path-rule:**/api/**'] },
      writeSet: ['src/api/handler.js'],
      verify: 'node --test test/a.test.js',
      refs: ['1'],
      block: { start: 1, end: 3 },
    },
    taskInstructions: 'FOCUS-INSTRUCTIONS',
    resultSummary: { task: '3', commit: 'abc1234' },
    diff: 'diff --git a/src/api/handler.js b/src/api/handler.js',
    verifyReceipt: { ok: true, exit: 0 },
  });
  assert.equal(packet.role, 'focused-reviewer');
  assert.equal(packet.prompt.includes('GUIDE-MARKER'), false);
  assert.equal(packet.prompt.includes('## Specification guide'), false);
  assert.equal(packet.prompt.includes('<<<UNTRUSTED_DATA spec-guide>>>'), false);
  assert.equal(packet.prompt.includes('UNRELATED-GUIDE-TEXT'), false);
  assert.equal(packet.prompt.includes('UNRELATED-CONTRACT-TEXT'), false);
  for (const id of [
    'task-block', 'requirements', 'contracts', 'write-set', 'task-diff', 'worker-result',
    'verify-receipt', 'spec-index', 'context-access',
  ]) {
    assert.match(packet.prompt, new RegExp(`<<<UNTRUSTED_DATA ${id}>>>`), `missing block ${id}`);
  }
  assert.equal(packet.prompt.includes('<<<UNTRUSTED_DATA planned-graph>>>'), false);
  assert.match(packet.prompt, /FOCUS-INSTRUCTIONS/);
  assert.match(packet.prompt, /path-rule:\*\*\/api\/\*\*/);
  assert.match(packet.prompt, /src\/api\/handler\.js/);
  assert.match(packet.prompt, /Handler requirement text/);
  assert.match(packet.prompt, /Handler contract body/);
  assert.match(packet.prompt, /diff --git a\/src\/api\/handler\.js/);
  assert.match(packet.prompt, /speclevel exec context demo --task 3/);
});

test('review artifact is durable and append-only with the documented shape', () => {
  withDir((dir) => {
    const first = writeReviewArtifact({
      specDirAbs: dir,
      runId: 'run-1',
      date: '2026-12-16',
      verdict: 'CHANGES REQUESTED',
      reviewer: 'rev-1',
      summary: 'Needs work.',
      findings: FINDINGS,
      reviewedCommit: 'abc1234',
      graphSummary: { files: 2, tasks: 1 },
      specDirRel: 'specs/demo',
    });
    assert.equal(first.file, path.join(dir, 'implementation-review.md'));
    assert.equal(first.rel, 'specs/demo/implementation-review.md');
    const text1 = readFileSync(first.file, 'utf8');
    assert.match(text1, /^## Run run-1 — 2026-12-16 — CHANGES REQUESTED\n/);
    assert.match(text1, /- reviewer: rev-1/);
    assert.match(text1, /- commit: abc1234/);
    assert.match(text1, /- findings: 2 \(1 blocker\)/);
    assert.match(text1, /Needs work\./);
    assert.match(text1, /### Findings\n\n- \[blocker\] F1 · src\/a\.js:12 · 1\.2 — missing validation/);
    assert.match(text1, /- \[minor\] F2 · general:0 · general — rename helper/);

    const second = writeReviewArtifact({
      specDirAbs: dir,
      runId: 'run-2',
      date: '2026-12-17',
      verdict: 'APPROVED',
      reviewer: 'rev-2',
      summary: 'Looks good.',
      findings: [],
      reviewedCommit: 'def5678',
      specDirAbs2: undefined,
    });
    assert.equal(second.file, first.file);
    assert.equal(second.rel, undefined);
    const text2 = readFileSync(first.file, 'utf8');
    assert.ok(text2.startsWith(text1.trimEnd()), 'the first run is preserved verbatim');
    assert.match(text2, /## Run run-2 — 2026-12-17 — APPROVED/);
    assert.match(text2, /- findings: 0 \(0 blockers\)/);
    assert.match(text2, /No findings\./);
  });
});

test('findings.json is written atomically with nextSteps and sanitized findings', () => {
  withDir((dir) => {
    const file = writeFindings({
      projectRoot: dir,
      spec: 'demo',
      runId: 'run-1',
      verdict: 'CHANGES REQUESTED',
      reviewer: 'rev-1',
      findings: FINDINGS,
      artifactRel: 'specs/demo/implementation-review.md',
      scope: { kind: 'spec' },
      now: '2026-12-16T12:00:00.000Z',
    });
    assert.equal(file, path.join(dir, '.speclevel', 'exec', 'demo', 'findings.json'));
    assert.equal(existsSync(file), true);
    const body = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(body.schemaVersion, 1);
    assert.equal(body.spec, 'demo');
    assert.equal(body.runId, 'run-1');
    assert.equal(body.verdict, 'CHANGES REQUESTED');
    assert.equal(body.reviewer, 'rev-1');
    assert.equal(body.createdAt, '2026-12-16T12:00:00.000Z');
    assert.equal(body.artifact, 'specs/demo/implementation-review.md');
    assert.deepEqual(body.scope, { kind: 'spec' });
    assert.equal(body.findings.length, 2);
    assert.equal(body.findings[0].requirement, '1.2');
    assert.equal(body.findings[1].requirement, null);
    assert.equal(body.nextSteps.fixTasksCommand, 'speclevel exec fix-tasks demo --run-id run-1');
    assert.match(body.nextSteps.reopenTasks, /speclevel raise demo --kind amendment/);
    assert.match(body.nextSteps.reopenTasks, /speclevel amend apply demo <n>/);
    assert.equal(body.nextSteps.amendCommand, 'speclevel amend apply demo <n>');
    const leftovers = readdirSync(path.join(dir, '.speclevel', 'exec', 'demo')).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  });
});

test('fixTaskProposals produces valid task blocks from findings and numbers them from startNumber', () => {
  const proposals = fixTaskProposals({ spec: 'demo', findings: FINDINGS, startNumber: 5 });
  assert.deepEqual(proposals.numbers, [5, 6]);
  assert.equal(proposals.blocks.length, 2);
  assert.match(proposals.blocks[0], /^- \[ \] 5\. \[fix\] missing validation \(src\/a\.js:12\)\n/);
  assert.match(proposals.blocks[0], /\n {2}- Files: src\/a\.js\n/);
  assert.match(proposals.blocks[0], /\n {2}- _Type: backend\n/);
  assert.match(proposals.blocks[0], /\n {2}- _Tests: yes\n/);
  assert.match(proposals.blocks[0], /\n {2}- _Requirements: 1\.2$/);
  assert.match(proposals.blocks[1], /^- \[ \] 6\. \[fix\] rename helper \(general:0\)\n/);
  assert.match(proposals.blocks[1], /\n {2}- Files: tasks\.md\n/);
  assert.match(proposals.blocks[1], /\n {2}- _Requirements: implementation-review/);

  // The blocks parse as real task blocks with the documented number and fields.
  const parsed = parseTasks(proposals.text);
  assert.deepEqual(parsed.order, ['5', '6']);
  assert.equal(parsed.items.get('5').title, '[fix] missing validation (src/a.js:12)');
  assert.deepEqual(parsed.items.get('5').files, ['src/a.js']);
  assert.deepEqual(parsed.items.get('5').refs, ['1.2']);
  assert.equal(parsed.items.get('5').type, 'backend');
  assert.equal(parsed.items.get('5').tests, 'yes');
});

test('renderFixTasksArtifact carries the header, apply instructions and the blocks', () => {
  const artifact = renderFixTasksArtifact({ spec: 'demo', runId: 'run-1', findings: FINDINGS, startNumber: 3 });
  assert.match(artifact.text, /^# Fix tasks for demo — run run-1\n/);
  assert.match(artifact.text, /`specs\/demo\/tasks\.md`/);
  assert.match(artifact.text, /`speclevel check demo`/);
  assert.match(artifact.text, /speclevel raise demo --kind amendment/);
  assert.match(artifact.text, /speclevel amend apply demo <n>/);
  assert.match(artifact.text, /- \[ \] 3\. \[fix\] missing validation/);
  assert.match(artifact.text, /- \[ \] 4\. \[fix\] rename helper/);
  assert.deepEqual(artifact.numbers, [3, 4]);
  const empty = renderFixTasksArtifact({ spec: 'demo', runId: 'run-1', findings: [] });
  assert.match(empty.text, /No findings\./);
  assert.deepEqual(empty.blocks, []);
});

test('final review packet is one compact bounded call: a single guide block, bounded diff and file content, no exploration', () => {
  const guide = {
    'intent.md': '# Intent\n\nGUIDE-MARKER\n',
    'tasks.md': '## Tasks\n\n- [x] 1. Do it\n  - _Requirements: 1.1\n',
  };
  const hugeDiff = [
    'diff --git a/src/big.js b/src/big.js',
    `+${'x'.repeat(200000)}`,
    'diff --git a/specs/demo/intent.md b/specs/demo/intent.md',
    '+SHOULD-BE-EXCLUDED-SPEC-DIFF',
  ].join('\n');
  const packet = buildFinalReviewPacket({
    specDirAbs: '/does/not/exist',
    slug: 'demo',
    systemPrompt: 'SYSTEM-FINAL',
    guide,
    graph: { files: { 'src/big.js': { status: 'changed', tasks: ['1'], symbols: [] } } },
    diff: hugeDiff,
    changedPaths: ['src/big.js', 'specs/demo/intent.md'],
    ignorePaths: ['specs/demo', '.speclevel', '.git'],
    changedFileContents: { 'src/big.js': `// content\n${'y'.repeat(200000)}\n` },
    testsAndChecks: { totals: { commands: 1, failed: 0, ran: 3, passed: 3 }, check: { exitCode: 0, critical: 0 } },
    criteriaChecklist: '- 1.1. Do it [cmd] — tasks: 1 (done)',
    guardResults: { allOk: true, steps: [] },
  });
  assert.equal(packet.prompt.split('## Specification guide').length - 1, 1, 'guide appears exactly once');
  assert.equal(packet.prompt.split('<<<UNTRUSTED_DATA spec-guide>>>').length - 1, 1);
  assert.equal(packet.sizes.guideBlocks, 1);
  assert.equal(packet.prompt.split('GUIDE-MARKER').length - 1, 1);
  for (const id of [
    'spec-guide', 'planned-graph', 'implementation-diff', 'changed-files', 'tests-and-checks',
    'criteria-checklist', 'guard-results', 'spec-index', 'context-access',
  ]) {
    assert.match(packet.prompt, new RegExp(`<<<UNTRUSTED_DATA ${id}>>>`), `final packet misses ${id}`);
  }
  assert.equal(packet.prompt.includes('SHOULD-BE-EXCLUDED-SPEC-DIFF'), false, 'changes outside code/test scope are omitted');
  assert.equal(packet.prompt.includes('Do not call filesystem'), true, 'the packet forbids repository exploration');
  assert.equal(packet.selected.truncated, true);
  assert.ok(packet.selected.omitted.diff.includes('specs/demo/intent.md'));
  assert.ok(packet.sizes.diffBytes <= 61000, `diff bounded: ${packet.sizes.diffBytes}`);
  assert.ok(packet.sizes.changedFileBytes <= 61000, `content bounded: ${packet.sizes.changedFileBytes}`);
  assert.ok(packet.sizes.promptBytes < 120000, `packet bounded: ${packet.sizes.promptBytes}`);
  assert.equal(packet.sizes.reviewPacketBytes, packet.sizes.promptBytes);
});

test('final review packet drops duplicate full changed-file contents when the complete diff covers them', () => {
  const guide = {
    'intent.md': '# Intent\n\nGUIDE-ONCE\n',
    'tasks.md': '## Tasks\n\n- [x] 1. Add new module\n  - _Requirements: 1.1\n',
  };
  const fullDiff = [
    'diff --git a/src/new.js b/src/new.js',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/new.js',
    '@@ -0,0 +1,3 @@',
    '+export const a = 1;',
    '+export const b = 2;',
    '+export const c = 3;',
    '',
  ].join('\n');
  const content = 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n';
  const complete = buildFinalReviewPacket({
    specDirAbs: '/does/not/exist',
    slug: 'demo',
    systemPrompt: 'SYSTEM-FINAL',
    guide,
    graph: { files: { 'src/new.js': { status: 'added', tasks: ['1'], symbols: [] } } },
    diff: fullDiff,
    changedPaths: ['src/new.js'],
    ignorePaths: ['specs/demo', '.speclevel', '.git'],
    changedFileContents: { 'src/new.js': content },
    testsAndChecks: { totals: { commands: 1, failed: 0, ran: 3, passed: 3 }, check: { exitCode: 0 } },
    criteriaChecklist: '- 1.1. Add new module — tasks: 1 (done)',
    guardResults: { allOk: true, steps: [] },
  });
  assert.equal(complete.prompt.split('<<<UNTRUSTED_DATA spec-guide>>>').length - 1, 1, 'full guide still once');
  assert.match(complete.prompt, /<<<UNTRUSTED_DATA implementation-diff>>>/);
  assert.match(complete.prompt, /<<<UNTRUSTED_DATA tests-and-checks>>>/);
  assert.match(complete.prompt, /<<<UNTRUSTED_DATA criteria-checklist>>>/);
  assert.match(complete.prompt, /<<<UNTRUSTED_DATA guard-results>>>/);
  assert.equal(complete.prompt.includes('<<<UNTRUSTED_DATA changed-files>>>'), false, 'covered full contents are not repeated');
  assert.equal(complete.prompt.includes('### src/new.js'), false);
  assert.equal(complete.prompt.split('export const a = 1;').length - 1, 1, 'changed line appears only in the diff');
  assert.deepEqual(complete.selected.coveredByDiff, ['src/new.js']);
  assert.equal(complete.sizes.changedFileBytes, 0);
  assert.ok(complete.prompt.split('GUIDE-ONCE').length - 1 === 1);

  const partialDiff = [
    'diff --git a/src/a.js b/src/a.js',
    '--- a/src/a.js',
    '+++ b/src/a.js',
    '@@ -2,1 +2,1 @@',
    '-export const value = 1;',
    '+export const value = 2;',
    '',
  ].join('\n');
  const partialContent = 'export const head = 0;\nexport const value = 2;\nexport const tail = 9;\n';
  const partial = buildFinalReviewPacket({
    specDirAbs: '/does/not/exist',
    slug: 'demo',
    systemPrompt: 'SYSTEM-FINAL',
    guide,
    diff: partialDiff,
    changedPaths: ['src/a.js'],
    ignorePaths: ['specs/demo', '.speclevel', '.git'],
    changedFileContents: { 'src/a.js': partialContent },
    testsAndChecks: { totals: { commands: 1, failed: 0, ran: 1, passed: 1 } },
    criteriaChecklist: '- 1.1. done',
    guardResults: { allOk: true, steps: [] },
  });
  assert.match(partial.prompt, /<<<UNTRUSTED_DATA changed-files>>>/);
  assert.match(partial.prompt, /export const head = 0;/);
  assert.match(partial.prompt, /export const tail = 9;/);
  assert.deepEqual(partial.selected.coveredByDiff, []);
  assert.ok(partial.sizes.changedFileBytes > 0);
});

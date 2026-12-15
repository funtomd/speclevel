import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authorStagePrompt,
  textReviewPrompt,
  workerPrompt,
  taskReviewPrompt,
} from '../../src/orchestration/flow-prompts.js';

test('worker prompt carries bundle, grill decisions, last approved round, write set, verify command and base', () => {
  const prompt = workerPrompt({
    spec: 'flow-harness',
    task: 4,
    attempt: 2,
    base: 'abc1234',
    bundle: '## Requirements - specs/flow-harness/intent.md\n\nBUNDLE-BODY',
    grillText: 'Q1. Should the renderer be pure?\n\nYes, pure.',
    lastApprovedRound: '## Round 3 — 2026-12-15 — rev-a\n\n**Verdict: APPROVED** · 0 blockers · mode heavy',
    writeSet: ['src/orchestration/flow-prompts.js', 'test/orchestration/flow-prompts.test.js'],
    verify: 'node --test test/orchestration/flow-prompts.test.js',
    forbiddenPaths: ['specs/flow-harness/', '.git/'],
  });
  for (const needle of [
    'flow-harness', 'Task: 4', 'Attempt: 2', 'Claim base: abc1234',
    'BUNDLE-BODY', 'Should the renderer be pure?', '## Round 3', 'APPROVED',
    'src/orchestration/flow-prompts.js', 'node --test test/orchestration/flow-prompts.test.js',
    'specs/flow-harness/', '.git/', 'never call `done`', 'result JSON',
  ]) {
    assert.ok(prompt.includes(needle), `missing: ${needle}`);
  }
});

test('worker prompt still renders with no grill decisions and no approved round', () => {
  const prompt = workerPrompt({
    spec: 'flow-harness',
    task: 4,
    attempt: 1,
    base: 'abc1234',
    bundle: 'BUNDLE-BODY',
    writeSet: ['a.js'],
    verify: 'node --test test/a.test.js',
    forbiddenPaths: ['specs/'],
  });
  assert.ok(prompt.includes('BUNDLE-BODY'));
  assert.ok(!prompt.includes('## Grill decisions'));
  assert.ok(!prompt.includes('## Last approved round'));
});

test('author fix prompt appends prior findings', () => {
  const base = {
    slug: 'flow-harness',
    lane: 'heavy',
    stage: 'requirements',
    description: 'Write the requirements',
    artifactPath: 'specs/flow-harness/intent.md',
    source: 'Owner request text',
    existingFiles: ['specs/flow-harness/requirement.md'],
  };
  const first = authorStagePrompt(base);
  const fix = authorStagePrompt({ ...base, findings: 'FINDING-42: criterion 2.1 is untestable' });
  assert.ok(!first.includes('## Prior findings'));
  assert.ok(fix.indexOf('## Prior findings') > fix.indexOf('## Phase rules'));
  assert.ok(fix.includes('FINDING-42: criterion 2.1 is untestable'));
  assert.ok(fix.includes('specs/flow-harness/requirement.md'));
});

test('review prompt carries whole specification text and round grammar', () => {
  const prompt = textReviewPrompt({
    slug: 'flow-harness',
    roundCount: 2,
    specs: {
      'intent.md': 'INTENT-TEXT',
      'architecture.md': 'ARCHITECTURE-TEXT',
      'contracts/flow.md': 'CONTRACT-TEXT',
      'tasks.md': 'TASKS-TEXT',
      'grill.md': 'GRILL-TEXT',
    },
  });
  for (const needle of ['INTENT-TEXT', 'ARCHITECTURE-TEXT', 'CONTRACT-TEXT', 'TASKS-TEXT', 'GRILL-TEXT', 'Rounds so far in review.md: 2', '**Verdict:', 'kind: text', 'blockers', 'reviewer', 'session']) {
    assert.ok(prompt.includes(needle), `missing: ${needle}`);
  }
});

test('review prompt for a task carries the diff, task block, receipts and cited contracts', () => {
  const prompt = taskReviewPrompt({
    slug: 'flow-harness',
    task: 4,
    taskBlock: '- [ ] 4. Build the role prompt renderers',
    requirements: '### Requirement 2.3\n\nPrompt envelope.',
    contracts: [{ path: 'contracts/flow.md', text: 'CONTRACT-TEXT' }],
    diff: 'diff --git a/src/orchestration/flow-prompts.js b/src/orchestration/flow-prompts.js\n+DIFF-BODY',
    verifyReceipt: { ok: true, checks: [{ id: 'verify-exit', ok: true }] },
    checkReceipt: { ok: true, checks: [{ id: 'write-set-subset', ok: true }] },
    roundCount: 1,
  });
  for (const needle of ['DIFF-BODY', 'Build the role prompt renderers', 'Requirement 2.3', 'CONTRACT-TEXT', 'verify-exit', 'write-set-subset', 'kind: gate', 'task: <task-number>', 'base: <claim-base-sha>', '**Verdict:', 'blockers']) {
    assert.ok(prompt.includes(needle), `missing: ${needle}`);
  }
});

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

test('portable verify rule: author prompt forbids machine-dependent absolute paths and requires repository-relative verify commands', () => {
  const prompts = [authorStagePrompt({ slug: 'demo', lane: 'light', stage: 'requirements', description: 'Write the brief and tasks', artifactPaths: ['specs/demo/brief.md', 'specs/demo/tasks.md'] }), authorStagePrompt({ slug: 'demo', lane: 'heavy', stage: 'intent', description: 'Write the intent', artifactPath: 'specs/demo/intent.md' })];
  for (const prompt of prompts) for (const needle of ['## Portable verify rule', 'machine-dependent absolute paths', 'repository-relative', 'npm --prefix app test -- --watch=false', 'relative node script']) assert.ok(prompt.includes(needle), `missing: ${needle}`);
});

test('light artifactPaths: author prompt names both brief.md and tasks.md and phase rules allow both', () => {
  const prompt = authorStagePrompt({ slug: 'demo', lane: 'light', stage: 'requirements', description: 'Write the brief and tasks', artifactPaths: ['specs/demo/brief.md', 'specs/demo/tasks.md'] });
  const rules = prompt.slice(prompt.indexOf('## Phase rules'), prompt.indexOf('## Portable verify rule'));
  assert.ok(prompt.includes('- Artifacts: specs/demo/brief.md, specs/demo/tasks.md') && rules.includes('specs/demo/brief.md') && rules.includes('specs/demo/tasks.md'));
  assert.ok(authorStagePrompt({ slug: 'demo', lane: 'heavy', stage: 'intent', description: 'Write the intent', artifactPath: 'specs/demo/intent.md' }).includes('- Artifact: specs/demo/intent.md'));
});
test('task review base: task review prompt prints the resolved base and keeps the claim-base-sha grammar', () => {
  const full = taskReviewPrompt({ slug: 'demo', task: 2, base: 'deadbeef1234', taskBlock: '- [ ] 2. Build the prompt', diff: 'DIFF-BODY' });
  const empty = taskReviewPrompt({ slug: 'demo', task: 2, taskBlock: '- [ ] 2. Build the prompt' });
  assert.ok(full.includes('- Base: deadbeef1234') && full.includes('- base: <claim-base-sha>'));
  assert.ok(empty.includes('- Base: ') && !empty.includes('deadbeef1234') && empty.includes('- base: <claim-base-sha>'));
});

const FULL_GUIDE = {
  'intent.md': 'INTENT-GUIDE-TEXT',
  'architecture.md': 'ARCHITECTURE-GUIDE-TEXT',
  'contracts/flow.md': 'CONTRACT-GUIDE-TEXT',
  'tasks.md': 'TASKS-GUIDE-TEXT',
  'grill.md': 'GRILL-GUIDE-TEXT',
  'review.md': 'REVIEW-GUIDE-TEXT',
};

test('author stage prompt renders the complete current specification guide and keeps the phase restriction', () => {
  const prompt = authorStagePrompt({
    slug: 'flow-harness',
    lane: 'heavy',
    stage: 'design',
    description: 'Write the design',
    artifactPath: 'specs/flow-harness/architecture.md',
    source: 'Owner request text',
    existingFiles: ['specs/flow-harness/intent.md'],
    specGuide: FULL_GUIDE,
  });
  assert.ok(prompt.includes('## Specification guide'));
  for (const [name, text] of Object.entries(FULL_GUIDE)) {
    assert.ok(prompt.includes(`### ${name}`), `missing guide heading: ${name}`);
    assert.ok(prompt.includes(text), `missing guide text: ${name}`);
  }
  assert.ok(prompt.includes('Write only the named artifact(s) for this stage (specs/flow-harness/architecture.md)'));
});

test('worker prompt renders the complete current specification guide in addition to the task bundle', () => {
  const prompt = workerPrompt({
    spec: 'flow-harness',
    task: 4,
    attempt: 1,
    base: 'abc1234',
    bundle: 'BUNDLE-BODY',
    specGuide: FULL_GUIDE,
    writeSet: ['src/a.js'],
    verify: 'node --test test/a.test.js',
    forbiddenPaths: ['specs/flow-harness/'],
  });
  assert.ok(prompt.includes('## Specification guide'));
  assert.ok(prompt.includes('BUNDLE-BODY'));
  for (const [name, text] of Object.entries(FULL_GUIDE)) {
    assert.ok(prompt.includes(`### ${name}`), `missing guide heading: ${name}`);
    assert.ok(prompt.includes(text), `missing guide text: ${name}`);
  }
});

test('task review prompt renders the complete specification guide alongside cited contracts', () => {
  const prompt = taskReviewPrompt({
    slug: 'flow-harness',
    task: 4,
    base: 'deadbeef1234',
    taskBlock: '- [ ] 4. Build the prompt',
    requirements: 'CITED-REQUIREMENT-TEXT',
    contracts: [{ path: 'contracts/flow.md', text: 'CITED-CONTRACT-TEXT' }],
    specGuide: FULL_GUIDE,
    diff: 'DIFF-BODY',
  });
  assert.ok(prompt.includes('## Specification guide'));
  assert.ok(prompt.includes('CITED-REQUIREMENT-TEXT'));
  assert.ok(prompt.includes('CITED-CONTRACT-TEXT'));
  for (const [name, text] of Object.entries(FULL_GUIDE)) {
    assert.ok(prompt.includes(`### ${name}`), `missing guide heading: ${name}`);
    assert.ok(prompt.includes(text), `missing guide text: ${name}`);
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

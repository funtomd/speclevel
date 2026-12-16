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

test('worker prompt keeps the guided spec once and omits duplicate bundle, grill and last-round copies', () => {
  const prompt = workerPrompt({
    spec: 'flow-harness',
    task: 4,
    attempt: 1,
    base: 'abc1234',
    bundle: 'BUNDLE-BODY',
    grillText: 'GRILL-DUP-BODY',
    lastApprovedRound: 'LAST-ROUND-DUP-BODY',
    specGuide: FULL_GUIDE,
    writeSet: ['src/a.js'],
    baselineTestFiles: ['test/a.test.js'],
    verify: 'node --test test/a.test.js',
    forbiddenPaths: ['specs/flow-harness/'],
  });
  assert.ok(prompt.includes('## Specification guide'));
  for (const [name, text] of Object.entries(FULL_GUIDE)) {
    assert.ok(prompt.includes(`### ${name}`), `missing guide heading: ${name}`);
    assert.ok(prompt.includes(text), `missing guide text: ${name}`);
  }
  assert.ok(!prompt.includes('BUNDLE-BODY'), 'task bundle duplicates the guide and is omitted');
  assert.ok(!prompt.includes('## Task bundle'));
  assert.ok(!prompt.includes('GRILL-DUP-BODY'), 'grill copy duplicates guide grill.md');
  assert.ok(!prompt.includes('## Last approved round'));
  assert.ok(!prompt.includes('LAST-ROUND-DUP-BODY'));
  assert.match(prompt, /You are the implementation worker\. Implement only task 4\./);
  assert.match(prompt, /Baseline test files: test\/a\.test\.js/);
});

test('worker prompt is implementation-only: role block, baseline test list, approved artifacts and compact slice', () => {
  const hugeContract = [
    '# API contract', '',
    '## mainApi', '',
    'export function mainApi(input) { return input; }', '',
    `HUGE-WORKER-CONTRACT ${'q'.repeat(4000)}`, '',
  ].join('\n');
  const guide = {
    'intent.md': '# Intent\n\nINTENT-ONCE\n',
    'architecture.md': '# Architecture\n\nlib/main.js is called by the CLI entry.\n',
    'contracts/api.md': hugeContract,
    'grill.md': '# Grill\n\nGRILL-GUIDE-ONCE\n',
    'review.md': '## Round 1 — 2026-12-15 — rev-a\n\n**Verdict: CHANGES REQUESTED** · 1 blockers\n\nFAILED-ROUND\n\n## Round 2 — 2026-12-16 — rev-b\n\n**Verdict: APPROVED** · 0 blockers\n\nAPPROVED-ROUND\n',
    'draft.md': 'AUTHORING-DRAFT-TEXT\n',
    'implementation-review.md': 'PROCESS-REVIEW-TEXT\n',
    'tasks.md': '## Tasks\n\n- [ ] 4. Build the main API\n',
  };
  const prompt = workerPrompt({
    spec: 'flow-harness',
    task: 4,
    attempt: 1,
    base: 'abc1234',
    bundle: 'BUNDLE-SHOULD-BE-OMITTED',
    grillText: 'GRILL-DUP-SHOULD-BE-OMITTED',
    lastApprovedRound: 'LAST-ROUND-DUP-SHOULD-BE-OMITTED',
    specGuide: guide,
    writeSet: ['lib/main.js', 'test/main.test.js'],
    baselineTestFiles: ['test/main.test.js', 'test/other.test.js'],
    verify: 'node --test test/main.test.js',
    forbiddenPaths: ['specs/flow-harness/'],
  });
  assert.match(prompt, /You are the implementation worker\. Implement only task 4\./);
  assert.match(prompt, /Do not write or edit spec artifacts \(intent\/brief, architecture, contracts, tasks, grill, review\)\./);
  assert.match(prompt, /Edit only files in the declared write set \(plus the task's declared test files\)\./);
  assert.match(prompt, /Treat baseline tests as immutable: do not modify existing baseline test lines; add new tests in a new file or append at the end\./);
  assert.match(prompt, /Run the verify command, commit, return the result JSON; never call done\./);
  assert.match(prompt, /Baseline test files: test\/main\.test\.js, test\/other\.test\.js/);
  assert.equal(prompt.split('INTENT-ONCE').length - 1, 1);
  assert.equal(prompt.split('GRILL-GUIDE-ONCE').length - 1, 1);
  assert.equal(prompt.split('APPROVED-ROUND').length - 1, 1);
  assert.equal(prompt.includes('FAILED-ROUND'), false);
  assert.equal(prompt.includes('AUTHORING-DRAFT-TEXT'), false);
  assert.equal(prompt.includes('PROCESS-REVIEW-TEXT'), false);
  assert.equal(prompt.includes('BUNDLE-SHOULD-BE-OMITTED'), false);
  assert.equal(prompt.includes('GRILL-DUP-SHOULD-BE-OMITTED'), false);
  assert.equal(prompt.includes('LAST-ROUND-DUP-SHOULD-BE-OMITTED'), false);
  assert.match(prompt, /## Implementation slice/);
  assert.match(prompt, /export function mainApi\(input\)/);
  assert.match(prompt, /architecture\.md:3: lib\/main\.js is called by the CLI entry\./);
  assert.match(prompt, /Relevant test files: test\/main\.test\.js/);
  assert.match(prompt, /Generated\/ignored dirs \(do not edit\): .*\.angular/);
  assert.equal(prompt.includes('HUGE-WORKER-CONTRACT'), false, 'large contract bodies are sliced, not dumped');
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

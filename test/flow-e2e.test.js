// End-to-end flow tests: the real binary in temporary git repositories with fake role adapters.
// No test calls a real model or the network; every provider is a fixture script under
// test/fixtures/flow/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'flow');
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Flow E2E', GIT_AUTHOR_EMAIL: 'flow@example.invalid',
  GIT_COMMITTER_NAME: 'Flow E2E', GIT_COMMITTER_EMAIL: 'flow@example.invalid',
};

function git(cwd, args) {
  const result = spawnSync('git', args, {
    cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV }, windowsHide: true,
  });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir, relative, text) {
  const full = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

const read = (dir, relative) => readFileSync(path.join(dir, ...relative.split('/')), 'utf8');

function frontmatterValue(text, key) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (match === null) return null;
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon !== -1 && line.slice(0, colon).trim() === key) return line.slice(colon + 1).trim();
  }
  return null;
}

function fixture(name) {
  return path.join(FIXTURES, name);
}

function roleConfig(name, readOnly, env = {}) {
  const envObject = {};
  for (const [key, value] of Object.entries(env)) envObject[key] = String(value);
  return {
    runner: 'command',
    command: [process.execPath, fixture(`${name}.mjs`)],
    resumeCommand: [process.execPath, fixture(`${name}.mjs`), '{session}'],
    readOnly,
    env: envObject,
  };
}

function buildConfig({ env = {}, flow = { maxAttempts: 2, warnings: 'record' }, humanGate = { required: 'required' } } = {}) {
  return {
    version: 1,
    isolation: 'workspace',
    concurrency: 1,
    shared: { parallelWrite: false },
    verify: [process.execPath, '-e', 'process.exit(0)'],
    humanGate,
    flow,
    roles: {
      author: roleConfig('author', false, env.author),
      reviewer: roleConfig('reviewer', true, env.reviewer),
      worker: roleConfig('worker', false, env.worker),
    },
  };
}

const PRINCIPLES = [
  '# Principles', '',
  '1. **Visible behaviour** — a criterion states what a caller observes.',
  '   Check: review Does the criterion name an observable effect?', '',
  '2. **Announced steps** — a blocking step announces itself.',
  '   Check: review Does the step print its start?', '',
  '3. **Stated conditions** — every code names its condition.',
  '   Check: review Does the code carry a condition?', '',
  '4. **One root** — a specification lives in the specification root.',
  '   Check: review Does the artifact live outside the root?', '',
  '5. **One language** — the repository is written in English.',
  '   Check: review Is the artifact in English?', '',
].join('\n');

const PROOF_TEST = "test('the answer', () => {});\ntest('E_EMPTY', () => {});\n";

function commitAll(root, message) {
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', message, '--allow-empty']);
}

function makeRepo(t, config = buildConfig(), { init = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-e2e-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ['init', '-q']);
  git(root, ['config', 'user.name', 'Flow E2E']);
  git(root, ['config', 'user.email', 'flow@example.invalid']);
  git(root, ['config', 'core.autocrlf', 'false']);
  git(root, ['config', 'builtin.commit.gpgsign', 'false']);
  git(root, ['config', 'gc.auto', '0']);
  git(root, ['config', 'maintenance.auto', 'false']);
  if (init) {
    const initialised = runCli(root, ['init', '--agent', 'none']);
    assert.equal(initialised.status, 0, initialised.stderr);
  }
  write(root, 'principles.md', PRINCIPLES);
  write(root, 'test/demo.test.js', PROOF_TEST);
  write(root, '.speclevel/orchestration.json', `${JSON.stringify(config, null, 2)}\n`);
  return root;
}

function writeSpec(root, { slug = 'demo', marker = ' ', verify = 'node -e process.exit(0)', stageRequirements = 'human' } = {}) {
  write(root, `specs/${slug}/intent.md`, [
    '---',
    'kind: heavy',
    'status: in-progress',
    'branch: feature/demo',
    'started: 2026-12-16',
    'shipped:',
    'archived:',
    'verdict: APPROVED',
    'reviewed: 2026-12-16',
    'blockers: 0',
    'agreed_by: flow-reviewer',
    'agreed_at: 2026-12-16',
    'updated: 2026-12-16',
    'revision: 1',
    'stage-intent: agent',
    `stage-requirements: ${stageRequirements}`,
    'stage-clarify: agent',
    'stage-design: agent',
    'stage-contracts: agent',
    'stage-tasks: agent',
    '---', '',
    `# Intent: ${slug}`, '',
    '## Scope', '', 'One visible behaviour behind one command.', '',
    '## Non-Goals', '', 'Nothing beyond that behaviour.', '',
    '### Requirement 1: A visible answer', '',
    '#### Acceptance Criteria', '',
    '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js > the answer).',
    '2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js > E_EMPTY).',
    '', '#### Boundaries', '',
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    '| input | trim | E_EMPTY | unchanged |', '',
  ].join('\n'));
  write(root, `specs/${slug}/architecture.md`, [
    `# Architecture: ${slug}`, '',
    '## Components', '', 'One command module.', '',
    '## Data Model', '', 'No stored data.', '',
    '## Error Model', '', 'One error code.', '',
    '## CLI Surface', '', 'One command.', '',
    '## Verification', '', 'The task verify command proves the answer.', '',
    '## Testing', '', 'The demo test.', '',
    'The command is specified in `contracts/core.md`.', '',
  ].join('\n'));
  write(root, `specs/${slug}/grill.md`, [
    `# Grill: ${slug}`, '',
    '### Q1. What is printed?', '',
    '**Answer.** The answer line.',
    '**Change.** Requirement 1 names the one line.', '',
    '### Q2. What happens on empty input?', '',
    '**Answer.** The empty-input code is printed.',
    '**Change.** Requirement 1 gained the error code.', '',
    '### Q3. Where does the contract live?', '',
    '**Answer.** The contract lives under the contracts directory.',
    '**Change.** The architecture names `contracts/core.md`.', '',
  ].join('\n'));
  write(root, `specs/${slug}/contracts/core.md`, [
    '# Contract: core', '',
    '## Interface', '', 'One command that prints an answer.', '',
    '## Inputs', '',
    '| Input | Type | Meaning |',
    '| --- | --- | --- |',
    '| `input` | string | The text to answer |', '',
    '## Outputs', '', 'The answer as one line.', '',
    '## Errors', '',
    '| Code | Condition |',
    '| --- | --- |',
    '| `E_EMPTY` | The input is empty |', '',
  ].join('\n'));
  write(root, `specs/${slug}/review.md`, [
    `# Review: ${slug}`, '',
    '## Round 1 — 2026-12-16 — flow-reviewer', '',
    '- kind: text',
    '- reviewer: flow-reviewer', '',
    '**Verdict: APPROVED** · 0 blockers · mode heavy', '',
  ].join('\n'));
  write(root, `specs/${slug}/tasks.md`, [
    `# Tasks: ${slug}`, '',
    `- [${marker}] 1. Print the answer`,
    '  - Files: `src/demo.js`',
    '  - Outputs: `src/demo.js`',
    '  - Inputs: none',
    '  - The command prints the answer or the empty-input error.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1, 1.2_',
    '  - _Tests: yes_',
    `  - _Verify: \`${verify}\`_`,
    '',
    '## Task Dependency Graph', '',
    '```json',
    '{"waves":[{"id":0,"tasks":["1"]}]}',
    '```', '',
    '## Constitution Check', '',
    '- 1. pass', '- 2. pass', '- 3. pass', '- 4. pass', '- 5. pass', '',
  ].join('\n'));
}

function specRepo(t, options = {}, specOptions = {}) {
  const root = makeRepo(t, options.config ?? buildConfig(options), { init: options.init === true });
  writeSpec(root, specOptions);
  commitAll(root, 'initial specification');
  return root;
}

function runFlow(root, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [CLI, 'flow', ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 240000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '', ...extraEnv },
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function runCli(root, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '', ...extraEnv },
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function runFiles(root) {
  try {
    return readdirSync(path.join(root, '.speclevel', 'runs')).filter((name) => name.endsWith('.jsonl'));
  } catch {
    return [];
  }
}

function eventsOfFile(root, relative) {
  return readFileSync(path.join(root, ...relative.split('/')), 'utf8')
    .trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

function newestEvents(root) {
  const files = runFiles(root)
    .map((name) => ({ name, at: statSync(path.join(root, '.speclevel', 'runs', name)).mtimeMs }))
    .sort((left, right) => left.at - right.at);
  const absolute = path.join(root, '.speclevel', 'runs', files[files.length - 1].name);
  return readFileSync(absolute, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

function assertGuardsBeforeTransitions(events, requireAll = true) {
  const transitions = ['spec_created', 'stage_checked', 'gate_opened', 'human_gate',
    'approval_recorded', 'task_claimed', 'task_done', 'spec_closed'];
  const seen = new Set();
  for (let index = 0; index < events.length; index += 1) {
    const entry = events[index];
    if (!transitions.includes(entry.event)) continue;
    seen.add(entry.event);
    const previous = events[index - 1];
    assert.ok(previous !== undefined, `${entry.event} has no preceding event`);
    assert.equal(previous.event, 'guard', `${entry.event} must be preceded by a guard event`);
    assert.equal(previous.ok, true, `${entry.event} guard ok`);
    assert.equal(previous.step, entry.step, `${entry.event} guard step`);
    assert.ok(Array.isArray(previous.checks) && previous.checks.length > 0, `${entry.event} guard checks`);
    assert.ok(previous.checks.every((check) => check.ok === true), `${entry.event} guard checks all ok`);
  }
  if (requireAll) {
    assert.deepEqual([...seen].sort(), [...transitions].sort(), 'every transition event appears');
  }
}

test('complete heavy cycle from creation to close with auto gate reason', (t) => {
  const config = buildConfig({ humanGate: { required: 'auto', reason: 'automated e2e approval' } });
  const root = makeRepo(t, config);
  commitAll(root, 'initial scaffold');

  const first = runFlow(root, ['demo', '--source', 'build the demo widget']);
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  const lines = first.stdout.trimEnd().split(/\r?\n/);
  const outcomeLine = lines[lines.length - 1];
  const match = /^flow done · demo · tasks 1\/1 · events (\.speclevel\/runs\/[^/]+\.jsonl)$/.exec(outcomeLine);
  assert.ok(match !== null, `unexpected outcome line: ${outcomeLine}`);

  // Live step lines appear in text mode.
  assert.ok(lines.some((line) => /^flow author · role=author · durationMs=\d+ · guard=pass · session=ses_author$/.test(line)), first.stdout);
  assert.ok(lines.some((line) => /^flow stage-check · role=author · durationMs=\d+ · guard=pass · session=ses_author$/.test(line)), first.stdout);
  assert.ok(lines.some((line) => /^flow worker · role=worker · durationMs=\d+ · guard=pass · session=ses_worker$/.test(line)), first.stdout);
  assert.ok(lines.some((line) => /^flow task-review · role=reviewer · durationMs=\d+ · guard=pass · session=ses_reviewer$/.test(line)), first.stdout);
  assert.ok(lines.some((line) => /^flow close · role=- · durationMs=\d+ · guard=pass · session=-$/.test(line)), first.stdout);

  const events = eventsOfFile(root, match[1]);
  assertGuardsBeforeTransitions(events);
  const humanGate = events.find((entry) => entry.event === 'human_gate');
  assert.equal(humanGate.mode, 'auto');
  assert.equal(humanGate.reason, 'automated e2e approval');

  // Status ends done with no shipped write.
  const intent = read(root, 'specs/demo/intent.md');
  assert.equal(frontmatterValue(intent, 'status'), 'done');
  assert.equal(frontmatterValue(intent, 'shipped'), '');
  assert.equal(existsSync(path.join(root, 'specs', 'demo', 'evidence', '1.json')), true);

  // --json prints only the single final result object (including on a rich run).
  const jsonRun = runFlow(root, ['demo', '--json']);
  assert.equal(jsonRun.status, 0, jsonRun.stderr);
  const jsonLines = jsonRun.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(jsonLines.length, 1, 'json mode prints exactly one line');
  const payload = JSON.parse(jsonLines[0]);
  assert.equal(payload.event, 'result');
  assert.equal(payload.command, 'flow');
  assert.equal(payload.outcome, 'done');
  assert.equal(payload.spec, 'demo');
});

test('human pause then second invocation resumes with tracked specification and history file', (t) => {
  const root = makeRepo(t, buildConfig());
  commitAll(root, 'initial scaffold');

  const first = runFlow(root, ['demo', '--source', 'build the demo widget']);
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  const outcome = first.stdout.trimEnd().split(/\r?\n/).pop();
  assert.match(outcome, /^flow paused · demo · stage requirements · run: speclevel stage demo requirements --human --note "<why>" · events \.speclevel\/runs\/[^/]+\.jsonl$/);
  assert.equal(existsSync(path.join(root, '.speclevel', 'history.jsonl')), true, 'first invocation left a history file');

  // Commit the specification directory so it is tracked during the second invocation.
  git(root, ['add', 'specs/demo']);
  git(root, ['commit', '-q', '-m', 'track specification']);
  const human = runCli(root, ['stage', 'demo', 'requirements', '--human', '--note', 'owner approved']);
  assert.equal(human.status, 0, `${human.stdout}\n${human.stderr}`);
  assert.equal(frontmatterValue(read(root, 'specs/demo/intent.md'), 'stage-requirements'), 'human');

  const runsBefore = runFiles(root).length;
  const second = runFlow(root, ['demo']);
  assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
  assert.match(second.stdout.trimEnd().split(/\r?\n/).pop(), /^flow done · demo · tasks 1\/1 · events \.speclevel\/runs\/[^/]+\.jsonl$/);
  assert.equal(runFiles(root).length, runsBefore + 1, 'resume is a new invocation');
  assert.equal(frontmatterValue(read(root, 'specs/demo/intent.md'), 'status'), 'done');
  const events = newestEvents(root);
  assertGuardsBeforeTransitions(events, false);
  assert.ok(events.some((entry) => entry.event === 'spec_closed'));
});

test('failure injection 1: verify-green-but-task-wrong is blocked by task review', (t) => {
  const config = buildConfig({
    flow: { maxAttempts: 1, warnings: 'record' },
    env: { worker: { FLOW_WORKER_MODE: 'wrong' }, reviewer: { FLOW_REVIEW_VERDICT: 'CHANGES REQUESTED' } },
  });
  const root = specRepo(t, { config });

  const result = runFlow(root, ['demo', '--json']);
  assert.equal(result.status, 1, result.stderr);
  const lines = result.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, 'json mode prints only the result object');
  const payload = JSON.parse(lines[0]);
  assert.equal(payload.outcome, 'blocked');
  assert.equal(payload.reason, 'task-review:review-approved');

  const events = eventsOfFile(root, payload.events);
  const baseVerify = events.find((entry) => entry.event === 'guard' && entry.step === 'base-verify');
  const afterVerify = events.find((entry) => entry.event === 'guard' && entry.step === 'after-verify');
  const taskReview = events.find((entry) => entry.event === 'guard' && entry.step === 'task-review');
  assert.equal(baseVerify.ok, true, 'base verify is green');
  assert.equal(afterVerify.ok, true, 'after verify is green');
  assert.equal(taskReview.ok, false);
  assert.equal(taskReview.checks.find((check) => check.id === 'review-approved').ok, false);
  assert.equal(events.some((entry) => entry.event === 'task_done'), false, 'the task never advances');
  assert.match(read(root, 'specs/demo/tasks.md'), /^- \[~\] 1\. Print the answer/m);
});

test('failure injection 2: worker edits specification directory or outside write set blocks', async (t) => {
  await t.test('specification directory edit blocks with spec-dir-untouched', (t2) => {
    const config = buildConfig({
      flow: { maxAttempts: 1, warnings: 'record' },
      env: { worker: { FLOW_WORKER_MODE: 'edit-spec' } },
    });
    const root = specRepo(t2, { config });
    const result = runFlow(root, ['demo', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.outcome, 'blocked');
    assert.match(payload.reason, /^worker:/);
    assert.ok(payload.reason.includes('spec-dir-untouched'), payload.reason);
    assert.ok(payload.reason.includes('write-set-subset'), payload.reason);
    assert.ok(payload.reason.includes('forbidden-path-clean'), payload.reason);
    const events = eventsOfFile(root, payload.events);
    const workerGuard = events.find((entry) => entry.event === 'guard' && entry.step === 'worker');
    assert.equal(workerGuard.ok, false);
    assert.equal(events.some((entry) => entry.event === 'task_done'), false);
  });

  await t.test('path outside the write set blocks with write-set-subset', (t2) => {
    const config = buildConfig({
      flow: { maxAttempts: 1, warnings: 'record' },
      env: { worker: { FLOW_WORKER_MODE: 'outside-write-set' } },
    });
    const root = specRepo(t2, { config });
    const result = runFlow(root, ['demo', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.outcome, 'blocked');
    assert.equal(payload.reason, 'worker:write-set-subset');
    const events = eventsOfFile(root, payload.events);
    const workerGuard = events.find((entry) => entry.event === 'guard' && entry.step === 'worker');
    assert.equal(workerGuard.checks.find((check) => check.id === 'write-set-subset').ok, false);
    assert.equal(workerGuard.checks.find((check) => check.id === 'outputs-present').ok, true);
  });

  await t.test('worker residue blocks with residue-clean', (t2) => {
    const config = buildConfig({
      flow: { maxAttempts: 1, warnings: 'record' },
      env: { worker: { FLOW_WORKER_MODE: 'residue' } },
    });
    const root = specRepo(t2, { config });
    const result = runFlow(root, ['demo', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.outcome, 'blocked');
    assert.equal(payload.reason, 'worker:residue-clean');
  });
});

test('failure injection 3: missing and self-approved review blocks', async (t) => {
  await t.test('missing review round blocks with review-round-appended', (t2) => {
    const config = buildConfig({
      flow: { maxAttempts: 1, warnings: 'record' },
      env: { reviewer: { FLOW_REVIEW_OMIT_ROUND: '1' } },
    });
    const root = specRepo(t2, { config });
    const result = runFlow(root, ['demo', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.outcome, 'blocked');
    assert.ok(payload.reason.startsWith('task-review:'), payload.reason);
    assert.ok(payload.reason.includes('review-round-appended'), payload.reason);
    const events = eventsOfFile(root, payload.events);
    const reviewGuard = events.find((entry) => entry.event === 'guard' && entry.step === 'task-review');
    assert.equal(reviewGuard.checks.find((check) => check.id === 'review-round-appended').ok, false);
    assert.equal(events.some((entry) => entry.event === 'task_done'), false);
  });

  await t.test('self-approved review blocks with reviewer-distinct', (t2) => {
    const config = buildConfig({
      flow: { maxAttempts: 1, warnings: 'record' },
      env: { reviewer: { FLOW_REVIEW_REVIEWER: 'ses_worker' } },
    });
    const root = specRepo(t2, { config });
    const result = runFlow(root, ['demo', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.outcome, 'blocked');
    assert.equal(payload.reason, 'task-review:reviewer-distinct');
    const events = eventsOfFile(root, payload.events);
    const reviewGuard = events.find((entry) => entry.event === 'guard' && entry.step === 'task-review');
    assert.equal(reviewGuard.checks.find((check) => check.id === 'reviewer-distinct').ok, false);
    assert.equal(reviewGuard.checks.find((check) => check.id === 'review-approved').ok, true);
  });
});

test('failure injection 4: base-red verify blocks before any claim', (t) => {
  const config = buildConfig({ flow: { maxAttempts: 1, warnings: 'record' } });
  const root = specRepo(t, { config }, { verify: 'node -e process.exit(1)' });
  const result = runFlow(root, ['demo', '--json']);
  assert.equal(result.status, 1, result.stderr);
  const payload = JSON.parse(result.stdout.trim());
  assert.equal(payload.outcome, 'blocked');
  assert.equal(payload.reason, 'base-verify:verify-base-green');
  const events = eventsOfFile(root, payload.events);
  const baseGuard = events.find((entry) => entry.event === 'guard' && entry.step === 'base-verify');
  assert.equal(baseGuard.ok, false);
  assert.equal(events.some((entry) => entry.event === 'task_claimed'), false, 'no claim happened');
  assert.match(read(root, 'specs/demo/tasks.md'), /^- \[ \] 1\. Print the answer/m);
  assert.equal(existsSync(path.join(root, 'specs', 'demo', 'evidence', '1.json')), false);
});

test('attempt cap blocks after flow.maxAttempts failed attempts', (t) => {
  const config = buildConfig({
    flow: { maxAttempts: 2, warnings: 'record' },
    env: { reviewer: { FLOW_REVIEW_VERDICT: 'CHANGES REQUESTED' } },
  });
  const root = specRepo(t, { config });
  const result = runFlow(root, ['demo', '--json']);
  assert.equal(result.status, 1, result.stderr);
  const payload = JSON.parse(result.stdout.trim());
  assert.equal(payload.outcome, 'blocked');
  assert.equal(payload.reason, 'task-review:review-approved');
  const events = eventsOfFile(root, payload.events);
  const workerGuards = events.filter((entry) => entry.event === 'guard' && entry.step === 'worker');
  const reviewGuards = events.filter((entry) => entry.event === 'guard' && entry.step === 'task-review');
  assert.equal(workerGuards.length, 2, 'two worker attempts ran');
  assert.deepEqual(workerGuards.map((entry) => entry.attempt), [1, 2]);
  assert.equal(workerGuards[1].checks.find((check) => check.id === 'session-continuity').ok, true);
  assert.equal(reviewGuards.length, 2, 'the reviewer rejected both attempts');
  assert.ok(reviewGuards.every((entry) => entry.ok === false));
});

test('single task base: review round carries the claim commit, not the evidence pre-claim base', (t) => {
  const okRoot = specRepo(t, { config: buildConfig() });
  const ok = runFlow(okRoot, ['demo', '--json']);
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
  const payload = JSON.parse(ok.stdout.trim());
  const claimed = eventsOfFile(okRoot, payload.events).find((entry) => entry.event === 'task_claimed');
  const evidence = JSON.parse(read(okRoot, 'specs/demo/evidence/1.json'));
  assert.equal(payload.outcome, 'done');
  assert.notEqual(claimed.base, evidence.claimCommit);
  assert.equal(git(okRoot, ['rev-parse', `${claimed.base}^`]), evidence.claimCommit);
  assert.ok(read(okRoot, 'specs/demo/review.md').includes(`- base: ${claimed.base}`));
  const badRoot = specRepo(t, { config: buildConfig({ flow: { maxAttempts: 1, warnings: 'record' }, env: { reviewer: { FLOW_REVIEW_BASE_MODE: 'evidence' } } }) });
  const bad = runFlow(badRoot, ['demo', '--json']);
  assert.equal(bad.status, 1, bad.stderr);
  assert.equal(JSON.parse(bad.stdout.trim()).reason, 'task-review:review-round-appended');
});

test('reviewer crash retry: a crashed reviewer retries a fresh session then succeeds or blocks', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-review-counter-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const crashEnv = (count, name) => ({ reviewer: { FLOW_REVIEW_CRASH_COUNT: String(count), FLOW_REVIEW_COUNTER: path.join(dir, name) } });
  const okRoot = specRepo(t, { config: buildConfig({ flow: { maxAttempts: 2, warnings: 'record' }, env: crashEnv(1, 'ok') }) });
  const ok = runFlow(okRoot, ['demo', '--json']);
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
  const payload = JSON.parse(ok.stdout.trim());
  const events = eventsOfFile(okRoot, payload.events);
  assert.equal(payload.outcome, 'done');
  assert.equal(events.filter((entry) => entry.event === 'guard' && entry.step === 'task-review').length, 2);
  assert.deepEqual(events.filter((entry) => entry.event === 'turn_result' && entry.step === 'task-review').map((entry) => [entry.attempt, entry.round, entry.exit]), [[1, 2, 1], [2, 2, 0]]);
  assert.equal(read(okRoot, 'specs/demo/review.md').match(/^## Round 2\b/gm).length, 1);
  const badRoot = specRepo(t, { config: buildConfig({ flow: { maxAttempts: 2, warnings: 'record' }, env: crashEnv(5, 'bad') }) });
  const bad = runFlow(badRoot, ['demo', '--json']);
  assert.equal(bad.status, 1, bad.stderr);
  const badPayload = JSON.parse(bad.stdout.trim());
  const badEvents = eventsOfFile(badRoot, badPayload.events);
  assert.equal(badPayload.reason, 'task-review:turn-exit');
  assert.equal(badEvents.filter((entry) => entry.event === 'guard' && entry.step === 'task-review').length, 2);
  assert.equal(badEvents.filter((entry) => entry.event === 'turn_result' && entry.step === 'task-review').length, 2);
});

test('claimed task marker refuses with reason claimed-task in a repository initialised by init', (t) => {
  const root = specRepo(t, { config: buildConfig(), init: true }, { marker: '~' });
  assert.match(read(root, '.gitignore'), /# speclevel: start\n[\s\S]*\.speclevel\/runs\/[\s\S]*# speclevel: end/);
  const result = runFlow(root, ['demo', '--json']);
  assert.equal(result.status, 1, result.stderr);
  const lines = result.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1);
  const payload = JSON.parse(lines[0]);
  assert.equal(payload.outcome, 'blocked');
  assert.equal(payload.reason, 'claimed-task');
  assert.deepEqual(payload.tasks, { done: [], blocked: ['1'], total: 1 });
  const events = eventsOfFile(root, payload.events);
  assert.equal(events.some((entry) => entry.event === 'task_claimed'), false);
  assert.match(read(root, 'specs/demo/tasks.md'), /^- \[~\] 1\. Print the answer/m);
});

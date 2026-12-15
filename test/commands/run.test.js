// `run <spec>`: the configurable sequential orchestration around the deterministic core.
//
// Every case is a throwaway git repository copied from one committed light-lane template; the
// configured runner is a small node script that commits the task file and writes the result JSON.
// Nothing here runs a real test suite: the verify command is `node -e "process.exit(0)"`.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../../test-support/cli.js';

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};
const PASS = [process.execPath, '-e', 'process.exit(0)'];

// The managed ignore block before the orchestration patterns were added: a project that ran `init`
// earlier keeps these lines and has neither `.speclevel/runs/` nor the orchestration config ignored.
const OLD_IGNORE_BLOCK = [
  '# speclevel: start',
  'specs/*/.run.json',
  'specs/*/.run.jsonl',
  '.speclevel/history.jsonl',
  '# speclevel: end',
  '',
].join('\n');

function git(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
  });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function disableAutoMaintenance(dir) {
  git(dir, ['config', 'gc.auto', '0']);
  git(dir, ['config', 'gc.autoDetach', 'false']);
  git(dir, ['config', 'maintenance.auto', 'false']);
}

function write(dir, relative, text) {
  const full = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

const BRIEF = `---
kind: light
type: change
status: in-progress
branch: feature/demo
started: 2026-12-08
shipped:
updated: 2026-12-08
verdict: APPROVED
reviewed: 2026-12-08
blockers: 0
agreed_by: tester
agreed_at: 2026-12-08
stage-requirements: human
---

# Brief: keep the query string across a redirect

State: open
Questions: none \u2014 the change is two lines of a command.

## Behaviour

A request to a moved page keeps its query string, so a filtered list stays filtered after
the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the
   same query string (check: test/link.test.js).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
node -e "process.exit(0)"
\`\`\`
`;

const TASKS = `# Tasks: demo

- [ ] 1. Carry the query string through the redirect
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - The redirect keeps the request query string, once.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Second task
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: \`src/link.js\`
  - Does the second thing.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"],"dependsOn":[0]}]}
\`\`\`
`;

const SINGLE_TASK = `# Tasks: demo

- [ ] 1. Carry the query string through the redirect
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - The redirect keeps the request query string, once.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
`;

const REVIEW = `# Review: demo

## Round 1 \u2014 2026-12-08 \u2014 spec-review on test

- agent: spec-review
- model: test
- date: 2026-12-08
- kind: text
- verdict: APPROVED

**Verdict: APPROVED** \u00b7 mode light \u00b7 0 blockers
`;

const template = (() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-run-template-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  disableAutoMaintenance(dir);
  write(dir, '.gitignore', '.speclevel/\n');
  write(dir, 'specs/demo/brief.md', BRIEF);
  write(dir, 'specs/demo/tasks.md', TASKS);
  write(dir, 'specs/demo/review.md', REVIEW);
  write(dir, 'test/link.test.js', '// test\n');
  write(dir, 'src/link.js', '// link\n');
  write(dir, 'src/query.js', '// query\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'initial']);
  return dir;
})();
process.on('exit', () => rmSync(template, { recursive: true, force: true }));

function withRepo(body) {
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-run-'));
  const dir = path.join(parent, 'repo');
  cpSync(template, dir, { recursive: true });
  return (async () => {
    try {
      await body(dir);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  })();
}

function commitAll(dir, message = 'setup') {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

function writeConfig(dir, config, name = 'orchestration.json') {
  write(dir, `.speclevel/${name}`, JSON.stringify(config, null, 2));
}

function workerConfig(dir, command, extra = {}) {
  return {
    version: 1,
    verify: PASS,
    roles: {
      worker: {
        runner: 'command',
        command,
        timeoutSec: 20,
        attempts: 1,
        ...extra,
      },
    },
  };
}

function writeWorker(dir, source) {
  write(dir, '.speclevel/worker.js', source);
  return [process.execPath, path.join(dir, '.speclevel', 'worker.js')];
}

const DEFAULT_RESULT = "writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({ commit, tests: [{ command: 'node -e \"process.exit(0)\"', exit: 0 }], summary: 'task ' + task + ' done' }));";

function workerSource({
  map = { 1: ['src/link.js'], 2: ['src/query.js'] },
  before = '',
  after = '',
  resultTemplate = DEFAULT_RESULT,
} = {}) {
  return `
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const git = (...args) => execFileSync('git', args, { cwd: process.cwd(), encoding: 'utf8' }).trim();
${before}
const task = process.env.SPECLEVEL_TASK;
const files = ${JSON.stringify(map)}[task] ?? [];
for (const file of files) writeFileSync(file, '// task ' + task + '\\n');
for (const file of files) git('add', '--', file);
git('commit', '-q', '-m', 'task ' + task);
const commit = git('rev-parse', 'HEAD');
${after}
${resultTemplate}
`;
}

function runCliOn(dir, args = []) {
  return runCli(['--dir', dir, 'run', 'demo', ...args], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
  });
}

function lastJson(stdout) {
  const lines = stdout.trim().split(/\r?\n/).filter((line) => line.trim() !== '');
  return JSON.parse(lines[lines.length - 1]);
}

function eventsOf(dir, payload = null) {
  if (payload !== null) {
    return readFileSync(path.join(dir, ...payload.events.split('/')), 'utf8')
      .trim().split(/\r?\n/).map((line) => JSON.parse(line));
  }
  const runsDir = path.join(dir, '.speclevel', 'runs');
  const files = readdirSync(runsDir).filter((name) => name.endsWith('.jsonl')).sort();
  assert.ok(files.length > 0, 'a run event log exists');
  return readFileSync(path.join(runsDir, files[files.length - 1]), 'utf8')
    .trim().split(/\r?\n/).map((line) => JSON.parse(line));
}

function evidence(dir, task) {
  return JSON.parse(readFileSync(path.join(dir, 'specs', 'demo', 'evidence', `${task}.json`), 'utf8'));
}

function taskLine(dir, task) {
  return readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8')
    .split(/\r?\n/).find((line) => line.startsWith(`- [`) && line.includes(` ${task}. `));
}

test('the manual default prints the next claim/context lines, exits 0 and leaves the tree untouched', () => withRepo(async (dir) => {
  const head = git(dir, ['rev-parse', 'HEAD']);
  const tasks = readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8');

  const result = runCliOn(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /speclevel claim demo 1 --owner <id>/);
  assert.match(result.stdout, /speclevel context demo 1/);
  assert.match(result.stdout, /manual: next task demo#1/);
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head, 'no commit was made');
  assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8'), tasks);
  assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'evidence')), false, 'no evidence was written');
  assert.equal(git(dir, ['status', '--porcelain']), '', 'the tree is clean');

  const events = eventsOf(dir);
  assert.equal(events.some((event) => event.event === 'manual_next' && event.task === '1'), true);
  assert.equal(events[events.length - 1].event, 'run_finished');
  assert.equal(events[events.length - 1].outcome, 'manual');
}));

test('the manual runner with --json returns the summary and prints no instruction text', () => withRepo(async (dir) => {
  const result = runCliOn(dir, ['--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = lastJson(result.stdout);
  assert.equal(payload.command, 'run');
  assert.equal(payload.spec, 'demo');
  assert.equal(payload.outcome, 'manual');
  assert.equal(payload.next.task, '1');
  assert.equal(payload.next.commands.length, 2);
  assert.match(payload.runId, /^\d{8}T\d{6}Z-[a-z0-9]+$/);
  const events = eventsOf(dir, payload);
  assert.equal(events[0].event, 'run_started');
  assert.ok(events.some((event) => event.event === 'verify' && event.phase === 'base'));
  assert.equal(events[events.length - 1].outcome, 'manual');
}));

test('--orchestration overrides the default config path', () => withRepo(async (dir) => {
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } } }, 'orchestration.json');
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource({ map: { 1: ['src/link.js'] } }))), 'alt.json');
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK);
  commitAll(dir, 'single task');

  const result = runCliOn(dir, ['--orchestration', path.join(dir, '.speclevel', 'alt.json'), '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = lastJson(result.stdout);
  assert.equal(payload.outcome, 'success');
  assert.deepEqual(payload.tasks.done, ['1']);
}));

test('command runner completes a two-task plan sequentially with events and a json payload', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource())));

  const result = runCliOn(dir, ['--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const payload = lastJson(result.stdout);
  assert.equal(payload.event, 'result');
  assert.equal(payload.command, 'run');
  assert.equal(payload.spec, 'demo');
  assert.equal(payload.outcome, 'success');
  assert.deepEqual(payload.tasks.done, ['1', '2']);
  assert.deepEqual(payload.tasks.blocked, []);
  assert.equal(payload.tasks.total, 2);
  assert.match(payload.runId, /^\d{8}T\d{6}Z-[a-z0-9]+$/);
  assert.equal(existsSync(path.join(dir, ...payload.events.split('/'))), true);

  assert.match(taskLine(dir, '1'), /^- \[x\] 1\. /);
  assert.match(taskLine(dir, '2'), /^- \[x\] 2\. /);
  assert.notEqual(evidence(dir, '1').doneAt, null);
  assert.notEqual(evidence(dir, '2').doneAt, null);
  assert.ok(evidence(dir, '1').files.includes('src/link.js'), JSON.stringify(evidence(dir, '1').files));
  assert.ok(evidence(dir, '2').files.includes('src/query.js'), JSON.stringify(evidence(dir, '2').files));

  const events = eventsOf(dir, payload);
  for (const event of events) {
    assert.equal(typeof event.ts, 'string');
    assert.equal(event.runId, payload.runId);
    assert.equal(typeof event.event, 'string');
  }
  const names = events.map((event) => event.event);
  for (const name of ['run_started', 'verify', 'task_claimed', 'attempt_result', 'check', 'task_done', 'run_finished']) {
    assert.ok(names.includes(name), `events carry ${name}: ${names.join(',')}`);
  }
  const doneEvents = events.filter((event) => event.event === 'task_done');
  assert.deepEqual(doneEvents.map((event) => event.task), ['1', '2']);
  assert.match(doneEvents[0].commit, /^[0-9a-f]{40}$/);
  assert.match(doneEvents[0].doneCommit, /^[0-9a-f]{40}$/);
  const attempts = events.filter((event) => event.event === 'attempt_result');
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].exit, 0);
  assert.equal(attempts[0].validation.ok, true);
  assert.ok(events.some((event) => event.event === 'verify' && event.phase === 'base'));
  assert.ok(events.some((event) => event.event === 'verify' && event.phase === 'closing'));
  assert.equal(events[events.length - 1].event, 'run_finished');
  assert.equal(events[events.length - 1].outcome, 'success');
}));

test('command runner completes a single-task plan', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK);
  commitAll(dir, 'single task');
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource())));

  const result = runCliOn(dir, ['--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = lastJson(result.stdout);
  assert.equal(payload.outcome, 'success');
  assert.deepEqual(payload.tasks.done, ['1']);
  assert.match(taskLine(dir, '1'), /^- \[x\] 1\. /);
  assert.notEqual(evidence(dir, '1').doneAt, null);
}));

test('env variables, prompt file content and temp-file cleanup are exact', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK);
  commitAll(dir, 'single task');
  const command = writeWorker(dir, workerSource({
    before: `writeFileSync('.speclevel/record.json', JSON.stringify({
  spec: process.env.SPECLEVEL_SPEC,
  task: process.env.SPECLEVEL_TASK,
  role: process.env.SPECLEVEL_ROLE,
  attempt: process.env.SPECLEVEL_ATTEMPT,
  base: process.env.SPECLEVEL_BASE,
  result: process.env.SPECLEVEL_RESULT,
  promptFile: process.env.SPECLEVEL_PROMPT_FILE,
  extra: process.env.SPECLEVEL_EXTRA,
  promptExists: existsSync(process.env.SPECLEVEL_PROMPT_FILE),
  prompt: readFileSync(process.env.SPECLEVEL_PROMPT_FILE, 'utf8'),
}));`,
  }));
  writeConfig(dir, workerConfig(dir, command, { env: { SPECLEVEL_EXTRA: 'yes' } }));

  const result = runCliOn(dir);
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(readFileSync(path.join(dir, '.speclevel', 'record.json'), 'utf8'));
  assert.equal(record.spec, 'demo');
  assert.equal(record.task, '1');
  assert.equal(record.role, 'worker');
  assert.equal(record.attempt, '1');
  assert.equal(record.extra, 'yes');
  // Initial commit, claim commit, worker commit, done commit: the claim commit is HEAD~2.
  assert.equal(record.base, git(dir, ['rev-parse', 'HEAD~2']));
  assert.equal(record.promptExists, true);
  assert.match(record.prompt, /Spec: demo/);
  assert.match(record.prompt, /Task: 1/);
  assert.match(record.prompt, /Carry the query string through the redirect/);
  assert.equal(existsSync(record.promptFile), false, 'prompt temp file was cleaned up');
  assert.equal(existsSync(record.result), false, 'result temp file was cleaned up');
}));

test('missing result JSON is a failed attempt, blocked and never done', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource({ resultTemplate: '' }))));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /blocked/);
  assert.match(result.stdout, /result file was not written/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
  assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'evidence', '2.json')), false);
  const events = eventsOf(dir);
  const failed = events.find((event) => event.event === 'attempt_failed');
  assert.match(failed.reason, /result file was not written/);
  assert.equal(events[events.length - 1].outcome, 'blocked');
}));

test('invalid result JSON is a failed attempt', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource({
    resultTemplate: "writeFileSync(process.env.SPECLEVEL_RESULT, 'not json');",
  }))));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /result JSON is invalid/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
  assert.equal(eventsOf(dir).some((event) => event.event === 'task_done'), false);
}));

test('a non-zero exit code is a failed attempt', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, 'process.exit(2);\n')));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /command exited 2/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
  const failed = eventsOf(dir).find((event) => event.event === 'attempt_failed');
  assert.match(failed.reason, /command exited 2/);
}));

test('zero exit without a new commit fails validation', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, `
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({
  commit: process.env.SPECLEVEL_BASE,
  tests: [],
  summary: 'nothing changed',
}));
`)));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /does not advance/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
}));

test('a commit changing a path outside the task write set fails', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource({
    map: { 1: ['src/link.js', 'src/extra.js'] },
  }))));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /outside the task declared write set/);
  assert.match(result.stdout, /src\/extra\.js/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
}));

test('a failing tests[] entry fails the attempt', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(dir, writeWorker(dir, workerSource({
    resultTemplate: "writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({ commit, tests: [{ command: 'npm test', exit: 1 }], summary: 'x' }));",
  }))));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /failing command: npm test \(exit 1\)/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
}));

test('a failing post-verify keeps the task claimed and never calls done', () => withRepo(async (dir) => {
  write(dir, 'verify.js', "import { readFileSync } from 'node:fs';\nprocess.exit(readFileSync('src/link.js', 'utf8').includes('task') ? 1 : 0);\n");
  commitAll(dir, 'verify script');
  writeConfig(dir, {
    version: 1,
    verify: [process.execPath, path.join(dir, 'verify.js')],
    roles: { worker: { runner: 'command', command: writeWorker(dir, workerSource()), timeoutSec: 20 } },
  });

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /task verification exited 1/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
  assert.equal(evidence(dir, '1').doneAt, null);
  const events = eventsOf(dir);
  assert.ok(events.some((event) => event.event === 'verify' && event.phase === 'base' && event.exit === 0));
  assert.ok(events.some((event) => event.event === 'verify' && event.phase === 'task' && event.exit === 1));
  assert.equal(events.some((event) => event.event === 'task_done'), false);
}));

test('a missing review round refuses in preflight before any claim', () => withRepo(async (dir) => {
  rmSync(path.join(dir, 'specs', 'demo', 'review.md'));
  commitAll(dir, 'no review');
  const head = git(dir, ['rev-parse', 'HEAD']);

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_PREFLIGHT: .*review/m);
  assert.equal(result.stdout, '');
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head);
  assert.match(taskLine(dir, '1'), /^- \[ \] 1\. /);
  const events = eventsOf(dir);
  assert.equal(events.some((event) => event.event === 'preflight_failed'), true);
  assert.equal(events.some((event) => event.event === 'task_claimed'), false);
}));

test('the human gate refuses an unmet stage and records an auto gate reason', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/brief.md', BRIEF.replace('stage-requirements: human', 'stage-requirements: agent'));
  commitAll(dir, 'stage not human');

  const refused = runCliOn(dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /^E_PREFLIGHT: .*human gate.*requirements/m);
  assert.match(taskLine(dir, '1'), /^- \[ \] 1\. /);

  writeConfig(dir, {
    version: 1,
    verify: PASS,
    humanGate: { required: 'auto', reason: 'owner approved in writing' },
    roles: { worker: { runner: 'manual' } },
  });
  const accepted = runCliOn(dir, ['--json']);
  assert.equal(accepted.status, 0, accepted.stderr);
  const payload = lastJson(accepted.stdout);
  assert.equal(payload.outcome, 'manual');
  const events = eventsOf(dir, payload);
  const gate = events.find((event) => event.event === 'human_gate');
  assert.equal(gate.mode, 'auto');
  assert.equal(gate.reason, 'owner approved in writing');
}));

test('a critical check finding refuses in preflight', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/brief.md', BRIEF.replace('   same query string (check: test/link.test.js).', '   same query string.'));
  commitAll(dir, 'untestable acceptance');

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_PREFLIGHT: check reports \d+ critical finding\(s\): brief\.md:\d+/m);
  assert.match(taskLine(dir, '1'), /^- \[ \] 1\. /);
}));

test('an untracked orchestration config and run log do not cause E_DIRTY', () => withRepo(async (dir) => {
  write(dir, '.gitignore', OLD_IGNORE_BLOCK);
  commitAll(dir, 'old ignore block');
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } } });
  write(dir, '.speclevel/runs/20260101T000000Z-old.jsonl', '{"event":"run_started"}\n');

  const result = runCliOn(dir, ['--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(lastJson(result.stdout).outcome, 'manual');

  const second = runCliOn(dir, ['--json']);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(lastJson(second.stdout).outcome, 'manual', 'the log written by the first run is tolerated too');
}));

test('--orchestration path is tolerated when untracked', () => withRepo(async (dir) => {
  write(dir, '.gitignore', OLD_IGNORE_BLOCK);
  commitAll(dir, 'old ignore block');
  write(dir, 'custom/orchestration.json', JSON.stringify({ version: 1, roles: { worker: { runner: 'manual' } } }));

  const result = runCliOn(dir, ['--orchestration', path.join(dir, 'custom', 'orchestration.json'), '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(lastJson(result.stdout).outcome, 'manual');
}));

test('another untracked file still triggers E_DIRTY while tool files are tolerated', () => withRepo(async (dir) => {
  write(dir, '.gitignore', OLD_IGNORE_BLOCK);
  commitAll(dir, 'old ignore block');
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } } });
  write(dir, '.speclevel/runs/20260101T000000Z-old.jsonl', '{"event":"run_started"}\n');
  write(dir, 'notes.txt', 'left over\n');

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_DIRTY: working tree has uncommitted changes: notes\.txt/m);
  assert.doesNotMatch(result.stderr, /orchestration\.json|\.speclevel\/runs/);
}));

test('a tracked orchestration config change still triggers E_DIRTY', () => withRepo(async (dir) => {
  write(dir, '.gitignore', OLD_IGNORE_BLOCK);
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } } });
  commitAll(dir, 'track config');
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } }, humanGate: { required: 'auto', reason: 'edited' } });

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_DIRTY: working tree has uncommitted changes: \.speclevel\/orchestration\.json/m);
}));

test('the event log written by an E_DIRTY refusal does not cause the next E_DIRTY', () => withRepo(async (dir) => {
  write(dir, '.gitignore', OLD_IGNORE_BLOCK);
  commitAll(dir, 'old ignore block');
  writeConfig(dir, { version: 1, roles: { worker: { runner: 'manual' } } });
  write(dir, 'notes.txt', 'left over\n');

  const first = runCliOn(dir);
  assert.equal(first.status, 1);
  assert.match(first.stderr, /^E_DIRTY: .*notes\.txt/m);
  rmSync(path.join(dir, 'notes.txt'));

  const second = runCliOn(dir, ['--json']);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(lastJson(second.stdout).outcome, 'manual');
}));

test('a dirty working tree is refused with E_DIRTY and records the event', () => withRepo(async (dir) => {
  write(dir, 'untracked.txt', 'left over\n');
  const head = git(dir, ['rev-parse', 'HEAD']);

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_DIRTY: working tree has uncommitted changes: untracked\.txt/m);
  assert.equal(result.stdout, '');
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head);
  assert.equal(existsSync(path.join(dir, 'untracked.txt')), true);
  const events = eventsOf(dir);
  const failed = events.find((event) => event.event === 'preflight_failed');
  assert.equal(failed.code, 'E_DIRTY');
}));

test('a failing base verify refuses before any claim', () => withRepo(async (dir) => {
  writeConfig(dir, {
    version: 1,
    verify: [process.execPath, '-e', 'process.exit(1)'],
    roles: { worker: { runner: 'manual' } },
  });
  const head = git(dir, ['rev-parse', 'HEAD']);

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_PREFLIGHT: base verification exited 1/m);
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head);
  assert.match(taskLine(dir, '1'), /^- \[ \] 1\. /);
  const verify = eventsOf(dir).find((event) => event.event === 'verify' && event.phase === 'base');
  assert.equal(verify.exit, 1);
  assert.equal(typeof verify.durationMs, 'number');
}));

test('a timeout kills the attempt and blocks the task', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(
    dir,
    [process.execPath, '-e', 'setTimeout(() => {}, 10000)'],
    { timeoutSec: 0.4 },
  ));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /timed out after 0\.4s/);
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
  const failed = eventsOf(dir).find((event) => event.event === 'attempt_failed');
  assert.match(failed.reason, /timed out/);
}));

test('a failing preflight command refuses before the first dispatch', () => withRepo(async (dir) => {
  writeConfig(dir, workerConfig(
    dir,
    writeWorker(dir, workerSource()),
    { preflight: [process.execPath, '-e', 'process.exit(4)'] },
  ));
  const head = git(dir, ['rev-parse', 'HEAD']);

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_PREFLIGHT: preflight command exited 4/m);
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head);
  assert.match(taskLine(dir, '1'), /^- \[ \] 1\. /);
  const events = eventsOf(dir);
  assert.equal(events.some((event) => event.event === 'preflight_command' && event.exit === 4), true);
  assert.equal(events.some((event) => event.event === 'task_claimed'), false);
}));

test('attempts > 1 retries and then succeeds, recording both attempts', () => withRepo(async (dir) => {
  const command = writeWorker(dir, `
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
if (!existsSync('.speclevel/attempts.txt')) {
  writeFileSync('.speclevel/attempts.txt', '1');
  process.exit(1);
}
const git = (...args) => execFileSync('git', args, { cwd: process.cwd(), encoding: 'utf8' }).trim();
writeFileSync('src/link.js', '// second attempt\\n');
git('add', '--', 'src/link.js');
git('commit', '-q', '-m', 'task 1 on attempt 2');
const commit = git('rev-parse', 'HEAD');
writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({
  commit,
  tests: [{ command: 'node -e "process.exit(0)"', exit: 0 }],
  summary: 'second attempt',
}));
`);
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK);
  commitAll(dir, 'single task');
  writeConfig(dir, workerConfig(dir, command, { attempts: 2 }));

  const result = runCliOn(dir, ['--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = lastJson(result.stdout);
  assert.equal(payload.outcome, 'success');
  assert.deepEqual(payload.tasks.done, ['1']);
  const events = eventsOf(dir, payload);
  const attempts = events.filter((event) => event.event === 'attempt_result');
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].attempt, 1);
  assert.equal(attempts[0].validation.ok, false);
  assert.equal(attempts[1].attempt, 2);
  assert.equal(attempts[1].validation.ok, true);
  const done = events.find((event) => event.event === 'task_done');
  assert.equal(done.attempt, 2);
  assert.match(taskLine(dir, '1'), /^- \[x\] 1\. /);
}));

test('attempts > 1 exhausts attempts and blocks the task', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK);
  commitAll(dir, 'single task');
  writeConfig(dir, workerConfig(dir, writeWorker(dir, 'process.exit(1);\n'), { attempts: 3 }));

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /blocked/);
  const events = eventsOf(dir);
  assert.equal(events.filter((event) => event.event === 'attempt_failed').length, 3);
  assert.equal(events.filter((event) => event.event === 'attempt_result').length, 3);
  assert.equal(events.some((event) => event.event === 'task_done'), false);
  assert.equal(events[events.length - 1].outcome, 'blocked');
  assert.match(taskLine(dir, '1'), /^- \[~\] 1\. /);
}));

test('a task input missing at base refuses in preflight', () => withRepo(async (dir) => {
  write(dir, 'specs/demo/tasks.md', SINGLE_TASK.replace('- Inputs: none', '- Inputs: `src/missing.js`'));
  commitAll(dir, 'missing input');

  const result = runCliOn(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^E_PREFLIGHT: task 1 input 'src\/missing\.js' is missing at base/m);
}));

test('config validation faults exit 2 before any event log', () => withRepo(async (dir) => {
  const cases = [
    ['concurrency > 1', { version: 1, concurrency: 2, roles: { worker: { runner: 'manual' } } }, /external orchestrator/],
    ['embedded template var', { version: 1, roles: { worker: { runner: 'command', command: ['node', '--flag={model}'], model: 'm' } } }, /embeds template variable/],
    ['shell string command', { version: 1, roles: { worker: { runner: 'command', command: 'node w.js' } } }, /shell string is refused/],
    ['unknown runner', { version: 1, roles: { worker: { runner: 'magic', command: ['node'] } } }, /unknown runner/],
  ];
  for (const [label, config, pattern] of cases) {
    writeConfig(dir, config);
    const result = runCliOn(dir);
    assert.equal(result.status, 2, `${label}: ${result.stderr}`);
    assert.match(result.stderr, /^E_CONFIG: /, label);
    assert.match(result.stderr, pattern, label);
    assert.equal(existsSync(path.join(dir, '.speclevel', 'runs')), false, `${label}: no run started`);
  }
}));

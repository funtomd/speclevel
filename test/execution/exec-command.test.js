// `exec` command: dispatch, argument parsing, subcommand output shapes and exit codes.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { run as runExec } from '../../src/commands/exec.js';
import { createExecEventLog, newStatus, readStatus, writeStatus } from '../../src/execution/events.js';
import { findVerb, helpText, verbHelp, verbTable } from '../../src/verbs.js';

const SLUG = 'demo';

function write(root, relative, text) {
  const full = path.join(root, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

function baseConfig() {
  const zero = { runner: 'command', command: ['node', '-e', '0'] };
  return {
    version: 1,
    isolation: 'workspace',
    concurrency: 1,
    shared: { parallelWrite: false },
    roles: {
      author: { ...zero, readOnly: false },
      reviewer: { ...zero, readOnly: true },
      worker: { ...zero, readOnly: false },
    },
    humanGate: { required: 'required' },
    flow: { maxAttempts: 2, warnings: 'record' },
  };
}

function project(t, { tasks } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-cmd-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, '.speclevel/orchestration.json', `${JSON.stringify(baseConfig(), null, 2)}\n`);
  write(root, `specs/${SLUG}/intent.md`, '---\nstatus: in-progress\nkind: heavy\n---\n# Intent\n');
  write(root, `specs/${SLUG}/tasks.md`, tasks ?? [
    '## Tasks', '',
    '- [ ] 1. Build first', '  - Files: `src/a.js`', '  - _Verify: `node --test test/a.test.js`', '',
  ].join('\n'));
  return root;
}

async function exec(args, root, deps = {}) {
  const io = { out: '' };
  try {
    const code = await runExec('exec', args, {
      ...deps, dir: root, out: (text) => { io.out += text; },
    });
    return { code, io, error: null };
  } catch (error) {
    return { code: error?.exit ?? null, io, error };
  }
}

test('table row, profile and help expose the exec verb', () => {
  const row = findVerb('exec', verbTable());
  assert.ok(row, 'the table carries the exec row');
  assert.equal(row.verb, 'exec');
  assert.equal(row.command, 'exec');
  assert.equal(row.module, './commands/exec.js');
  assert.equal(row.skill, null);
  assert.deepEqual(row.exit, [0, 1, 2]);
  assert.deepEqual(row.flags, ['--scope', '--run-id', '--reopen', '--worker-session', '--task', '--stage', '--file', '--section', '--index', '--orchestration', '--specs-dir']);
  assert.match(row.usage, /^exec <start\|status\|resume\|cancel\|fix-tasks\|context> <spec>/);
  const expanded = JSON.parse(readFileSync(new URL('../../assets/profiles/expanded.json', import.meta.url), 'utf8'));
  assert.ok(expanded.verbs.includes('exec'));
  const defaultProfile = JSON.parse(readFileSync(new URL('../../assets/profiles/default.json', import.meta.url), 'utf8'));
  assert.equal(defaultProfile.verbs.includes('exec'), false);
  const help = verbHelp(row);
  assert.match(help, /speclevel exec <start\|status\|resume\|cancel\|fix-tasks\|context> <spec>/);
  for (const flag of row.flags) {
    assert.ok(help.includes(flag), `help omits ${flag}`);
  }
  assert.ok(helpText().includes('speclevel exec '));
});

test('status prints text or JSON and a missing run exits 0', async (t) => {
  const root = project(t);
  const missing = await exec(['status', SLUG], root);
  assert.equal(missing.code, 0);
  assert.equal(missing.io.out, `no exec run for ${SLUG}\n`);
  const missingJson = await exec(['status', SLUG], root, { json: true });
  assert.equal(missingJson.code, 0);
  const parsedMissing = JSON.parse(missingJson.io.out);
  assert.equal(parsedMissing.event, 'result');
  assert.equal(parsedMissing.command, 'exec');
  assert.equal(parsedMissing.subcommand, 'status');
  assert.equal(parsedMissing.spec, SLUG);
  assert.equal(parsedMissing.status, null);

  writeStatus({
    projectRoot: root,
    spec: SLUG,
    status: {
      ...newStatus({ spec: SLUG, runId: 'run-9', scope: { kind: 'spec' }, state: 'running', phase: 'task', now: '2026-12-16T10:00:00.000Z' }),
      wave: 1, task: '2', owner: 'exec-run-9', taskResults: [],
    },
  });
  const text = await exec(['status', SLUG], root);
  assert.equal(text.code, 0);
  assert.equal(text.io.out, `exec running · ${SLUG} · run run-9 · task 2 · phase task\n`);
  const asJson = await exec(['status', SLUG], root, { json: true });
  const parsed = JSON.parse(asJson.io.out);
  assert.equal(parsed.runId, 'run-9');
  assert.equal(parsed.state, 'running');
  assert.equal(parsed.status.task, '2');
});

test('start maps scope, reopen, run id and engine result to output and exit codes', async (t) => {
  const root = project(t);
  const calls = [];
  const fakeEngine = async (options) => {
    calls.push(options);
    return {
      outcome: 'done',
      state: 'done',
      status: { state: 'done' },
      events: `.speclevel/runs/${options.runId}.jsonl`,
      artifact: 'specs/demo/implementation-review.md',
    };
  };
  const done = await exec(['start', SLUG, '--run-id', 'run-7', '--scope', 'task:1,2', '--reopen', '3,4'], root, { runExecution: fakeEngine });
  assert.equal(done.code, 0);
  assert.equal(done.io.out, `exec done · ${SLUG} · tasks 0/1 · events .speclevel/runs/run-7.jsonl\n`);
  assert.equal(calls[0].mode, 'start');
  assert.equal(calls[0].runId, 'run-7');
  assert.deepEqual(calls[0].scope, { kind: 'tasks', tasks: ['1', '2'] });
  assert.deepEqual(calls[0].reopen, ['3', '4']);
  assert.equal(calls[0].specDir, path.join(root, 'specs', SLUG));

  const jsonDone = await exec(['start', SLUG, '--scope=wave:2'], root, { runExecution: fakeEngine, json: true });
  assert.equal(jsonDone.code, 0);
  const parsed = JSON.parse(jsonDone.io.out);
  assert.equal(parsed.event, 'result');
  assert.equal(parsed.command, 'exec');
  assert.equal(parsed.subcommand, 'start');
  assert.equal(parsed.spec, SLUG);
  assert.equal(parsed.outcome, 'done');
  assert.equal(parsed.state, 'done');
  assert.equal(parsed.artifact, 'specs/demo/implementation-review.md');
  assert.equal(parsed.tasks.total, 1);
  assert.equal(typeof parsed.runId, 'string');
  assert.ok(parsed.runId.length > 0);
  assert.deepEqual(calls[1].scope, { kind: 'wave', wave: 2 });
  assert.equal(typeof calls[1].runId, 'string');

  const blocked = await exec(['start', SLUG], root, {
    runExecution: async () => ({ outcome: 'blocked', state: 'blocked', reason: 'worker:write-set-subset', events: '.speclevel/runs/x.jsonl' }),
  });
  assert.equal(blocked.code, 1);
  assert.match(blocked.io.out, /^exec blocked · demo · tasks 0\/1 · events .* · reason worker:write-set-subset\n$/);

  const awaiting = await exec(['start', SLUG], root, {
    runExecution: async () => ({ outcome: 'awaiting-next-wave', state: 'awaiting-next-wave', events: '.speclevel/runs/x.jsonl' }),
  });
  assert.equal(awaiting.code, 0);

  const changes = await exec(['start', SLUG], root, {
    runExecution: async () => ({
      outcome: 'changes-requested',
      state: 'changes-requested',
      events: '.speclevel/runs/x.jsonl',
      artifact: 'specs/demo/implementation-review.md',
      findingsPath: path.join(root, '.speclevel', 'exec', SLUG, 'findings.json'),
    }),
  });
  assert.equal(changes.code, 0);
  assert.match(changes.io.out, /^exec changes-requested · demo /);

  const refused = await exec(['start', SLUG], root, {
    runExecution: async () => ({ outcome: 'refused', state: 'blocked', reason: 'run-active' }),
    json: true,
  });
  assert.equal(refused.code, 1);
  const refusedJson = JSON.parse(refused.io.out);
  assert.equal(refusedJson.outcome, 'refused');
  assert.equal(refusedJson.reason, 'run-active');
});

test('--worker-session and SPECLEVEL_EXEC_SESSION pass the handoff session and its source to the engine', async (t) => {
  const root = project(t);
  const calls = [];
  const fakeEngine = async (options) => {
    calls.push(options);
    return { outcome: 'done', state: 'done', events: `.speclevel/runs/${options.runId}.jsonl` };
  };
  const previous = process.env.SPECLEVEL_EXEC_SESSION;
  t.after(() => {
    if (previous === undefined) {
      delete process.env.SPECLEVEL_EXEC_SESSION;
    } else {
      process.env.SPECLEVEL_EXEC_SESSION = previous;
    }
  });

  const flagged = await exec(['start', SLUG, '--worker-session', 'ses_author'], root, { runExecution: fakeEngine });
  assert.equal(flagged.code, 0);
  assert.equal(calls[0].workerSession, 'ses_author');
  assert.equal(calls[0].workerSessionSource, 'cli');

  process.env.SPECLEVEL_EXEC_SESSION = 'ses_env';
  const fromEnv = await exec(['start', SLUG], root, { runExecution: fakeEngine });
  assert.equal(fromEnv.code, 0);
  assert.equal(calls[1].workerSession, 'ses_env');
  assert.equal(calls[1].workerSessionSource, 'env');

  const flagWins = await exec(['start', SLUG, '--worker-session=ses_flag'], root, { runExecution: fakeEngine });
  assert.equal(flagWins.code, 0);
  assert.equal(calls[2].workerSession, 'ses_flag');
  assert.equal(calls[2].workerSessionSource, 'cli');

  delete process.env.SPECLEVEL_EXEC_SESSION;
  const none = await exec(['start', SLUG], root, { runExecution: fakeEngine });
  assert.equal(none.code, 0);
  assert.equal('workerSession' in calls[3], false);
  assert.equal('workerSessionSource' in calls[3], false);
});

test('resume uses the previous run id unless given, and refuses when there is neither', async (t) => {
  const root = project(t);
  const none = await exec(['resume', SLUG], root);
  assert.equal(none.error?.code, 'E_NOT_FOUND');
  assert.equal(none.code, 2);

  writeStatus({
    projectRoot: root,
    spec: SLUG,
    status: {
      ...newStatus({ spec: SLUG, runId: 'run-5', scope: { kind: 'tasks', tasks: ['1'] }, state: 'blocked', phase: 'task', now: '2026-12-16T10:00:00.000Z' }),
      owner: 'exec-run-5', taskResults: [],
    },
  });
  const seen = [];
  const fakeEngine = async (options) => {
    seen.push(options);
    return { outcome: 'awaiting-next-wave', state: 'awaiting-next-wave', events: `.speclevel/runs/${options.runId}.jsonl` };
  };
  const resumed = await exec(['resume', SLUG], root, { runExecution: fakeEngine });
  assert.equal(resumed.code, 0);
  assert.equal(seen[0].mode, 'resume');
  assert.equal(seen[0].runId, 'run-5');
  assert.equal(seen[0].scope, null);

  const explicit = await exec(['resume', SLUG, '--run-id', 'run-5'], root, { runExecution: fakeEngine });
  assert.equal(explicit.code, 0);
  assert.equal(seen[1].runId, 'run-5');
});

test('cancel marks a running run cancelled, appends exec_finished and removes the matching lock; terminal is untouched', async (t) => {
  const root = project(t);
  writeStatus({
    projectRoot: root,
    spec: SLUG,
    status: {
      ...newStatus({ spec: SLUG, runId: 'run-3', scope: { kind: 'spec' }, state: 'running', phase: 'task', now: '2026-12-16T10:00:00.000Z' }),
      owner: 'exec-run-3', taskResults: [],
    },
  });
  const log = createExecEventLog({ projectRoot: root, runId: 'run-3' });
  log.append({ event: 'exec_started', spec: SLUG, scope: { kind: 'spec' }, mode: 'start', owner: 'exec-run-3', startCommit: 'a'.repeat(40) });
  const lockFile = path.join(root, '.speclevel', 'exec', `${SLUG}.lock`);
  write(root, `.speclevel/exec/${SLUG}.lock`, JSON.stringify({ runId: 'run-3', pid: 1, startedAt: '2026-12-16T10:00:00.000Z' }));

  const cancelled = await exec(['cancel', SLUG], root, { json: true });
  assert.equal(cancelled.code, 0);
  const payload = JSON.parse(cancelled.io.out);
  assert.equal(payload.event, 'result');
  assert.equal(payload.subcommand, 'cancel');
  assert.equal(payload.state, 'cancelled');
  assert.equal(existsSync(lockFile), false, 'the matching lock is removed');
  const status = readStatus({ projectRoot: root, spec: SLUG });
  assert.equal(status.state, 'cancelled');
  assert.equal(status.phase, 'cancelled');
  assert.ok(typeof status.finishedAt === 'string' && status.finishedAt !== '');
  const lines = readFileSync(path.join(root, '.speclevel', 'runs', 'run-3.jsonl'), 'utf8')
    .trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(lines.filter((line) => line.event === 'exec_finished').length, 1);
  assert.equal(lines[lines.length - 1].outcome, 'cancelled');

  // A terminal status is returned unchanged.
  const again = await exec(['cancel', SLUG], root, { json: true });
  assert.equal(again.code, 0);
  const payloadAgain = JSON.parse(again.io.out);
  assert.equal(payloadAgain.state, 'cancelled');

  const noRun = await exec(['cancel', SLUG], project(t));
  assert.equal(noRun.error?.code, 'E_NOT_FOUND');
  assert.equal(noRun.code, 2);
});

test('fix-tasks writes the proposed task artifact from findings.json', async (t) => {
  const root = project(t, {
    tasks: [
      '## Tasks', '',
      '- [x] 1. First', '  - Files: `src/a.js`', '',
      '- [x] 3. Third', '  - Files: `src/b.js`', '',
    ].join('\n'),
  });
  const missing = await exec(['fix-tasks', SLUG], root);
  assert.equal(missing.error?.code, 'E_NOT_FOUND');
  assert.equal(missing.code, 2);

  write(root, `.speclevel/exec/${SLUG}/findings.json`, JSON.stringify({
    schemaVersion: 1,
    spec: SLUG,
    runId: 'run-11',
    verdict: 'CHANGES REQUESTED',
    reviewer: 'rev-1',
    createdAt: '2026-12-16T12:00:00.000Z',
    findings: [
      { id: 'F1', severity: 'blocker', file: 'src/a.js', line: 4, message: 'missing check', requirement: 'R1' },
    ],
    artifact: `specs/${SLUG}/implementation-review.md`,
    nextSteps: { fixTasksCommand: `speclevel exec fix-tasks ${SLUG} --run-id run-11` },
    scope: { kind: 'spec' },
  }));

  const result = await exec(['fix-tasks', SLUG], root, { json: true });
  assert.equal(result.code, 0, result.error?.message);
  const payload = JSON.parse(result.io.out);
  assert.equal(payload.event, 'result');
  assert.equal(payload.command, 'exec');
  assert.equal(payload.subcommand, 'fix-tasks');
  assert.equal(payload.spec, SLUG);
  assert.equal(payload.runId, 'run-11');
  assert.equal(payload.artifact, `.speclevel/exec/${SLUG}/fix-tasks-run-11.md`);
  assert.equal(payload.blocks.length, 1);
  assert.match(payload.blocks[0], /^- \[ \] 4\. \[fix\] missing check \(src\/a\.js:4\)/);
  const artifactFile = path.join(root, '.speclevel', 'exec', SLUG, 'fix-tasks-run-11.md');
  assert.equal(existsSync(artifactFile), true);
  assert.match(readFileSync(artifactFile, 'utf8'), /^# Fix tasks for demo — run run-11/);

  const text = await exec(['fix-tasks', SLUG], root);
  assert.equal(text.code, 0);
  assert.match(text.io.out, /\.speclevel\/exec\/demo\/fix-tasks-run-11\.md/);
  assert.match(text.io.out, /- \[ \] 4\. \[fix\] missing check/);
});

test('context subcommand: index, file, section, task and stage read-only queries', async (t) => {
  const root = project(t);
  write(root, `specs/${SLUG}/architecture.md`, '# Architecture\n\n## Build first\n\nsrc/a.js builds.\n');
  write(root, `specs/${SLUG}/notes.txt`, 'not markdown\n');
  write(root, `specs/${SLUG}/.env`, 'SECRET=1\n');

  const indexJson = await exec(['context', SLUG, '--index'], root, { json: true });
  assert.equal(indexJson.code, 0, indexJson.error?.message);
  const parsedIndex = JSON.parse(indexJson.io.out);
  assert.equal(parsedIndex.event, 'result');
  assert.equal(parsedIndex.command, 'exec');
  assert.equal(parsedIndex.subcommand, 'context');
  assert.equal(parsedIndex.spec, SLUG);
  assert.deepEqual(parsedIndex.files.map((entry) => entry.path), ['architecture.md', 'intent.md', 'tasks.md']);

  const indexText = await exec(['context', SLUG, '--index'], root);
  assert.equal(indexText.code, 0);
  assert.match(indexText.io.out, /tasks\.md — headings: Tasks/);

  const fileText = await exec(['context', SLUG, '--file', 'intent.md'], root);
  assert.equal(fileText.code, 0);
  assert.match(fileText.io.out, /^---\nstatus: in-progress/);

  const fileJson = await exec(['context', SLUG, '--file', 'intent.md'], root, { json: true });
  const parsedFile = JSON.parse(fileJson.io.out);
  assert.equal(parsedFile.file, 'intent.md');
  assert.match(parsedFile.text, /# Intent/);

  const sectionWithFile = await exec(['context', SLUG, '--file', 'architecture.md', '--section', 'Build first'], root, { json: true });
  assert.equal(sectionWithFile.code, 0, sectionWithFile.error?.message);
  const parsedSection = JSON.parse(sectionWithFile.io.out);
  assert.equal(parsedSection.file, 'architecture.md');
  assert.equal(parsedSection.heading, 'Build first');
  assert.match(parsedSection.text, /src\/a\.js builds/);

  const sectionAll = await exec(['context', SLUG, '--section', 'Build first'], root, { json: true });
  assert.equal(sectionAll.code, 0);
  const parsedAll = JSON.parse(sectionAll.io.out);
  assert.equal(parsedAll.matches.length, 1);
  assert.equal(parsedAll.matches[0].file, 'architecture.md');

  const taskText = await exec(['context', SLUG, '--task', '1'], root);
  assert.equal(taskText.code, 0);
  assert.match(taskText.io.out, /## Task block \(verbatim from tasks\.md\)/);
  assert.match(taskText.io.out, /- \[ \] 1\. Build first/);
  assert.match(taskText.io.out, /speclevel exec context demo --task 1/);

  const taskJson = await exec(['context', SLUG, '--task', '1'], root, { json: true });
  assert.equal(taskJson.code, 0);
  const parsedTask = JSON.parse(taskJson.io.out);
  assert.equal(parsedTask.task.number, '1');
  assert.ok(Array.isArray(parsedTask.blocks) && parsedTask.blocks.length > 0);
  assert.ok(parsedTask.sizes.briefBytes > 0);
  assert.ok(parsedTask.estimatedTokens > 0);
  assert.ok(Array.isArray(parsedTask.index.files));

  const stageJson = await exec(['context', SLUG, '--stage', 'authoring'], root, { json: true });
  assert.equal(stageJson.code, 0);
  const parsedStage = JSON.parse(stageJson.io.out);
  assert.equal(parsedStage.stage, 'authoring');
  assert.equal(parsedStage.blocks.some((block) => block.id === 'stage-scope'), true);

  // Read-only: no run lock, no status file, no event log was written.
  assert.equal(existsSync(path.join(root, '.speclevel', 'exec')), false);
  assert.equal(existsSync(path.join(root, '.speclevel', 'runs')), false);

  // Works without an orchestration configuration and without a run.
  const bare = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-ctx-bare-'));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  write(bare, `specs/${SLUG}/intent.md`, '# Intent\n\nPlain.\n');
  write(bare, `specs/${SLUG}/tasks.md`, '## Tasks\n\n- [ ] 1. Build first\n');
  const bareContext = await exec(['context', SLUG, '--task', '1'], bare, { json: true });
  assert.equal(bareContext.code, 0, bareContext.error?.message);
  assert.equal(JSON.parse(bareContext.io.out).subcommand, 'context');
});

test('context subcommand errors exit 2 with stable codes', async (t) => {
  const root = project(t);
  write(root, `specs/${SLUG}/notes.txt`, 'not markdown\n');
  write(root, `specs/${SLUG}/.env`, 'SECRET=1\n');

  const cases = [
    [['context', SLUG, '--file', '../secret.md'], 'E_CONTEXT_PATH_NOT_ALLOWED'],
    [['context', SLUG, '--file', 'notes.txt'], 'E_CONTEXT_PATH_NOT_ALLOWED'],
    [['context', SLUG, '--file', '.env'], 'E_CONTEXT_PATH_NOT_ALLOWED'],
    [['context', SLUG, '--file', '/etc/passwd'], 'E_CONTEXT_PATH_NOT_ALLOWED'],
    [['context', SLUG, '--file', 'intent.md', '--section', 'missing'], 'E_CONTEXT_SECTION_NOT_FOUND'],
    [['context', SLUG, '--section', 'missing'], 'E_CONTEXT_SECTION_NOT_FOUND'],
    [['context', SLUG, '--task', '9'], 'E_CONTEXT_TASK'],
  ];
  for (const [args, code] of cases) {
    const result = await exec(args, root);
    assert.equal(result.code, 2, `${args.join(' ')}: ${result.error?.message}`);
    assert.equal(result.error?.code, code, args.join(' '));
  }
  const missingSpec = await exec(['context', 'ghost', '--index'], root);
  assert.equal(missingSpec.code, 2);
  assert.equal(missingSpec.error?.code, 'E_SPEC_NOT_FOUND');
  const usageCase = await exec(['context', SLUG, '--task'], root);
  assert.equal(usageCase.code, 2);
  assert.equal(usageCase.error?.code, 'E_USAGE');
});

test('usage, missing spec and configuration errors exit 2', async (t) => {
  const root = project(t);
  const cases = [
    [[], /missing <subcommand>/],
    [['bogus', SLUG], /unknown exec subcommand/],
    [['start'], /missing <spec>/],
    [['start', SLUG, '--bogus'], /unknown flag '--bogus'/],
    [['start', SLUG, '--scope', 'massive'], /invalid --scope/],
    [['start', SLUG, '--scope', 'wave:0'], /invalid --scope/],
    [['start', SLUG, '--reopen', 'a,b'], /invalid --reopen/],
    [['start', SLUG, '--scope'], /missing value for '--scope'/],
    [['start', SLUG, '--worker-session'], /missing value for '--worker-session'/],
    [['start', SLUG, 'extra'], /unexpected argument/],
  ];
  for (const [args, pattern] of cases) {
    const result = await exec(args, root);
    assert.equal(result.code, 2, `${args.join(' ')}: ${result.error?.message}`);
    assert.equal(result.error?.code, 'E_USAGE', args.join(' '));
    assert.match(result.error.message, pattern);
  }
  const missingSpec = await exec(['status', 'ghost'], root);
  assert.equal(missingSpec.error?.code, 'E_SPEC_NOT_FOUND');
  assert.equal(missingSpec.code, 2);

  const badConfigRoot = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-cmd-bad-'));
  t.after(() => rmSync(badConfigRoot, { recursive: true, force: true }));
  write(badConfigRoot, '.speclevel/orchestration.json', JSON.stringify({ version: 1, roles: { worker: { runner: 'manual' } } }));
  write(badConfigRoot, `specs/${SLUG}/intent.md`, '---\nstatus: in-progress\nkind: heavy\n---\n');
  const badConfig = await exec(['status', SLUG], badConfigRoot);
  assert.equal(badConfig.code, 2);
  assert.equal(badConfig.error?.code, 'E_CONFIG');
});

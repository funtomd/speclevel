// `flow <spec>`: entry checks, creation, phase selection, the run log, output templates and exits.
// Every case runs in a throwaway git repository; role turns and the CLI port are injected, so no
// real model or subprocess is spawned.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as runFlow } from '../../src/commands/flow.js';
import { parseFrontmatter, setFields } from '../../src/frontmatter.js';
import { findVerb } from '../../src/verbs.js';
import { runCli } from '../../test-support/cli.js';

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

function git(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
    windowsHide: true,
  });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir, relative, text) {
  const full = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, relative) {
  return readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
}

function baseConfig(overrides = {}) {
  return {
    version: 1,
    isolation: 'workspace',
    concurrency: 1,
    shared: { parallelWrite: false },
    roles: {
      author: { runner: 'command', command: ['node', '-e', '0'], readOnly: false },
      reviewer: { runner: 'command', command: ['node', '-e', '0'], readOnly: true },
      worker: { runner: 'command', command: ['node', '-e', '0'], readOnly: false },
    },
    humanGate: { required: 'required' },
    flow: { maxAttempts: 2, warnings: 'record' },
    ...overrides,
  };
}

function project(t, { config = baseConfig(), commit = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ['init', '-q']);
  git(root, ['config', 'gc.auto', '0']);
  git(root, ['config', 'maintenance.auto', 'false']);
  write(root, '.speclevel/orchestration.json', `${JSON.stringify(config, null, 2)}\n`);
  if (commit) {
    git(root, ['add', '-A']);
    git(root, ['commit', '-q', '-m', 'init', '--allow-empty']);
  }
  return root;
}

function addSpec(root, slug, {
  status = 'draft', kind = 'heavy', primary, tasks, source, commit = true,
} = {}) {
  const file = primary ?? (kind === 'light' ? 'brief.md' : 'intent.md');
  const fields = { kind, status, updated: '2026-12-16' };
  if (source !== undefined) {
    fields.source = source;
  }
  let text = setFields(`# Spec: ${slug}\n`, fields);
  if (tasks !== undefined) {
    write(root, `specs/${slug}/tasks.md`, tasks);
  }
  write(root, `specs/${slug}/${file}`, text);
  if (commit) {
    git(root, ['add', '-A']);
    git(root, ['commit', '-q', '-m', `spec ${slug}`, '--allow-empty']);
  }
  return { file, primaryPath: path.join(root, 'specs', slug, file) };
}

async function flow(args, root, deps = {}) {
  const io = { out: '', err: '' };
  const env = { ...deps, dir: root, out: (text) => { io.out += text; } };
  try {
    const code = await runFlow('flow', args, env);
    return { code, io, error: null };
  } catch (error) {
    return { code: error?.exit ?? null, io, error };
  }
}

function runFiles(root) {
  try {
    return readdirSync(path.join(root, '.speclevel', 'runs')).filter((name) => name.endsWith('.jsonl'));
  } catch {
    return [];
  }
}

function eventsOf(root, name) {
  const file = path.join(root, '.speclevel', 'runs', name);
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function eventsOfNewest(root) {
  const files = runFiles(root).map((name) => ({
    name,
    at: statSync(path.join(root, '.speclevel', 'runs', name)).mtimeMs,
  })).sort((left, right) => left.at - right.at);
  return eventsOf(root, files[files.length - 1].name);
}

function fakeNewCli(root, calls) {
  return async (args) => {
    calls.push([...args]);
    if (args[0] !== 'new') {
      return { exitCode: 1, stdout: '', stderr: `unhandled ${args.join(' ')}` };
    }
    const slug = args[1];
    const kind = args[args.indexOf('--kind') + 1];
    const source = args[args.indexOf('--source') + 1];
    const file = kind === 'light' ? 'brief.md' : 'intent.md';
    write(root, `specs/${slug}/${file}`, setFields('# Spec\n', { kind, status: 'draft', source }));
    return { exitCode: 0, stdout: '', stderr: '' };
  };
}

const PAUSED = Object.freeze({
  outcome: 'paused',
  next: { stage: 'requirements', command: 'speclevel stage demo requirements --human --note "<why>"' },
});

test('flow exit codes: 0 for done and paused, 1 for blocked, 2 for usage, config and source', async (t) => {
  const plain = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-plain-'));
  t.after(() => rmSync(plain, { recursive: true, force: true }));
  const missing = runCli(['flow', '--dir', plain], { cwd: plain });
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stderr, /^E_USAGE: missing <spec>$/m);
  const unknown = runCli(['flow', 'demo', '--bogus', '--dir', plain], { cwd: plain });
  assert.equal(unknown.status, 2, unknown.stderr);
  assert.match(unknown.stderr, /^E_USAGE: unknown flag '--bogus'$/m);
  const badKind = runCli(['flow', 'demo', '--kind', 'huge', '--dir', plain], { cwd: plain });
  assert.equal(badKind.status, 2, badKind.stderr);
  assert.match(badKind.stderr, /^E_USAGE: /);

  const badConfig = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-badconfig-'));
  t.after(() => rmSync(badConfig, { recursive: true, force: true }));
  write(badConfig, '.speclevel/orchestration.json', JSON.stringify({
    version: 1,
    roles: { worker: { runner: 'manual' } },
  }));
  const configRefusal = runCli(['flow', 'demo', '--dir', badConfig], { cwd: badConfig });
  assert.equal(configRefusal.status, 2, configRefusal.stderr);
  assert.match(configRefusal.stderr, /^E_CONFIG: /);

  const noSource = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-nosource-'));
  t.after(() => rmSync(noSource, { recursive: true, force: true }));
  write(noSource, '.speclevel/orchestration.json', JSON.stringify(baseConfig()));
  const sourceRefusal = runCli(['flow', 'demo', '--dir', noSource], { cwd: noSource });
  assert.equal(sourceRefusal.status, 2, sourceRefusal.stderr);
  assert.match(sourceRefusal.stderr, /^E_FLOW_NO_SOURCE: /);
  assert.equal(existsSync(path.join(noSource, 'specs')), false, 'a refusal wrote no specification');

  const doneRoot = project(t);
  addSpec(doneRoot, 'demo', { status: 'done' });
  const done = runCli(['flow', 'demo', '--dir', doneRoot], { cwd: doneRoot });
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /^flow done · demo · tasks 0\/0 · events /m);

  const blockedRoot = project(t);
  addSpec(blockedRoot, 'demo', { status: 'superseded' });
  const blocked = runCli(['flow', 'demo', '--dir', blockedRoot], { cwd: blockedRoot });
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.match(blocked.stdout, /^flow blocked · demo · reason superseded · tasks 0\/0 · events /m);

  const pausedRoot = project(t);
  addSpec(pausedRoot, 'demo', { status: 'draft' });
  const paused = await flow(['demo'], pausedRoot, {
    runAuthoringEngine: async () => PAUSED,
  });
  assert.equal(paused.code, 0);
  assert.equal(paused.error, null);
});

test('flow creation runs new after the create guard and refuses an absent spec without source', async (t) => {
  const root = project(t);
  const calls = [];
  const created = await flow(['demo', '--source', 'add a widget', '--kind', 'light'], root, {
    cli: fakeNewCli(root, calls),
    runAuthoringEngine: async () => PAUSED,
  });
  assert.equal(created.code, 0, created.error?.message);
  assert.deepEqual(calls[0], ['new', 'demo', '--kind', 'light', '--source', 'add a widget']);
  assert.equal(parseFrontmatter(read(root, 'specs/demo/brief.md')).fields.status, 'draft');
  const events = eventsOfNewest(root);
  assert.deepEqual(
    events.map((entry) => entry.event),
    ['flow_started', 'guard', 'guard', 'spec_created', 'flow_finished'],
  );
  const createGuard = events[2];
  assert.equal(createGuard.step, 'create');
  assert.equal(createGuard.ok, true);
  assert.deepEqual(
    createGuard.checks.map((entry) => [entry.id, entry.ok]),
    [['config-valid', true], ['source-present', true], ['spec-created', true]],
  );
  assert.equal(events[4].outcome, 'paused');

  const fileRoot = project(t);
  write(fileRoot, 'request.txt', '{"items": ["a"], "note": "say (hi)"}\n');
  git(fileRoot, ['add', 'request.txt']);
  git(fileRoot, ['commit', '-q', '-m', 'request']);
  const fileCalls = [];
  const fromFile = await flow(['demo', '--source-file', 'request.txt'], fileRoot, {
    cli: fakeNewCli(fileRoot, fileCalls),
    runAuthoringEngine: async () => PAUSED,
  });
  assert.equal(fromFile.code, 0, fromFile.error?.message);
  assert.deepEqual(fileCalls[0], [
    'new', 'demo', '--kind', 'heavy', '--source', '{"items": ["a"], "note": "say (hi)"}',
  ]);
  assert.ok(read(fileRoot, 'specs/demo/intent.md').includes('source: {"items": ["a"], "note": "say (hi)"}'));

  const absent = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-absent-'));
  t.after(() => rmSync(absent, { recursive: true, force: true }));
  write(absent, '.speclevel/orchestration.json', JSON.stringify(baseConfig()));
  const refused = runCli(['flow', 'demo', '--dir', absent], { cwd: absent });
  assert.equal(refused.status, 2, refused.stderr);
  assert.match(refused.stderr, /^E_FLOW_NO_SOURCE: /);
  assert.equal(existsSync(path.join(absent, '.speclevel', 'runs')), false);
});

test('flow dirty tree outside ignored paths is E_DIRTY while ignored paths are tolerated', (t) => {
  const root = project(t);
  addSpec(root, 'demo', { status: 'done' });
  write(root, 'src/junk.js', 'export const junk = 1;\n');
  const dirty = runCli(['flow', 'demo', '--dir', root], { cwd: root });
  assert.equal(dirty.status, 1, dirty.stderr);
  assert.equal(dirty.stdout, '');
  assert.match(dirty.stderr, /^E_DIRTY: /);
  assert.deepEqual(runFiles(root), [], 'a dirty refusal creates no run log');

  rmSync(path.join(root, 'src'), { recursive: true, force: true });
  const specPath = path.join(root, 'specs', 'demo', 'intent.md');
  writeFileSync(specPath, `${readFileSync(specPath, 'utf8')}\ntracked edit\n`);
  write(root, 'specs/demo/review.md', '# Review\n');
  write(root, '.speclevel/runs/old.jsonl', '{"event":"flow_started"}\n');
  write(root, '.speclevel/history.jsonl', '{"verb":"status"}\n');
  const configPath = path.join(root, '.speclevel', 'orchestration.json');
  writeFileSync(configPath, JSON.stringify(baseConfig({ flow: { maxAttempts: 4, warnings: 'record' } })));

  const tolerated = runCli(['flow', 'demo', '--dir', root], { cwd: root });
  assert.equal(tolerated.status, 0, tolerated.stderr);
  assert.match(tolerated.stdout, /^flow done · demo · tasks 0\/0 · events /m);
  assert.equal(runFiles(root).length, 2, 'the invocation created its own log beside the old one');
});

test('flow status entry selects authoring, execution, continue in one invocation or the no-op outcomes', async (t) => {
  for (const status of ['draft', 'grilled']) {
    const root = project(t);
    addSpec(root, 'demo', { status });
    let seen = null;
    const result = await flow(['demo'], root, {
      runAuthoringEngine: async (options) => {
        seen = options;
        return PAUSED;
      },
      runExecutionEngine: async () => ({ outcome: 'done' }),
    });
    assert.equal(result.code, 0, result.error?.message);
    assert.ok(seen, `${status}: authoring engine was called`);
    assert.equal(seen.slug, 'demo');
    assert.equal(seen.root, root);
    assert.equal(seen.lane, 'heavy');
    assert.equal(seen.runId, runFiles(root)[0].replace(/\.jsonl$/, ''));
    assert.equal(typeof seen.cli, 'function');
    assert.equal(result.io.out.trimEnd().split('\n').pop(),
      `flow paused · demo · stage requirements · run: ${PAUSED.next.command} · events ${seen.events.events}`);
  }

  for (const status of ['approved', 'in-progress']) {
    const root = project(t);
    addSpec(root, 'demo', { status });
    let seen = null;
    const result = await flow(['demo'], root, {
      runAuthoringEngine: async () => { throw new Error('authoring must not run'); },
      runExecutionEngine: async (options) => {
        seen = options;
        return { outcome: 'done' };
      },
    });
    assert.equal(result.code, 0, result.error?.message);
    assert.ok(seen, `${status}: execution engine was called`);
    assert.equal(seen.branch, 'feature/demo');
    assert.match(result.io.out, /^flow done · demo · tasks 0\/0 · events /m);
  }

  const continueRoot = project(t);
  const { primaryPath } = addSpec(continueRoot, 'demo', { status: 'grilled' });
  let authoringCalls = 0;
  let executionCalls = 0;
  const continued = await flow(['demo'], continueRoot, {
    runAuthoringEngine: async () => {
      authoringCalls += 1;
      writeFileSync(primaryPath, setFields(readFileSync(primaryPath, 'utf8'), { status: 'approved' }));
      return { outcome: 'continue', reviewer: 'rev-1' };
    },
    runExecutionEngine: async () => {
      executionCalls += 1;
      return { outcome: 'done' };
    },
  });
  assert.equal(continued.code, 0, continued.error?.message);
  assert.equal(authoringCalls, 1);
  assert.equal(executionCalls, 1, 'continue runs execution in the same invocation');
  assert.match(continued.io.out, /^flow done · demo · tasks 0\/0 · events /m);

  const TASKS = [
    '# Tasks: demo',
    '',
    '- [x] 1. First',
    '  - Files: `src/a.js`',
    '  - Outputs: `src/a.js`',
    '  - Inputs: none',
    '  - Done.',
    '',
    '- [ ] 2. Second',
    '  - Files: `src/b.js`',
    '  - Outputs: `src/b.js`',
    '  - Inputs: none',
    '  - Open.',
    '',
  ].join('\n');
  for (const status of ['done', 'shipped', 'archived']) {
    const root = project(t);
    const { primaryPath: primary } = addSpec(root, 'demo', { status, tasks: TASKS });
    const before = readFileSync(primary, 'utf8');
    const result = await flow(['demo'], root, {
      runAuthoringEngine: async () => { throw new Error('authoring must not run'); },
      runExecutionEngine: async () => { throw new Error('execution must not run'); },
    });
    assert.equal(result.code, 0, result.error?.message);
    assert.equal(readFileSync(primary, 'utf8'), before, `${status}: no specification file was written`);
    const events = eventsOfNewest(root);
    assert.deepEqual(events.map((entry) => entry.event), ['flow_started', 'flow_finished']);
    assert.equal(events[1].outcome, 'done');
    assert.match(result.io.out, /^flow done · demo · tasks 1\/2 · events /m);
  }

  const jsonRoot = project(t);
  addSpec(jsonRoot, 'demo', { status: 'done', tasks: TASKS });
  const jsonResult = await flow(['demo'], jsonRoot, { json: true });
  assert.equal(jsonResult.code, 0, jsonResult.error?.message);
  const lines = jsonResult.io.out.trimEnd().split('\n');
  assert.equal(lines.length, 1, 'json mode prints exactly one line');
  const payload = JSON.parse(lines[0]);
  assert.equal(payload.event, 'result');
  assert.equal(payload.command, 'flow');
  assert.equal(payload.spec, 'demo');
  assert.equal(payload.outcome, 'done');
  assert.deepEqual(payload.tasks, { done: ['1'], blocked: [], total: 2 });
  assert.match(payload.events, /^\.speclevel\/runs\/[^/]+\.jsonl$/);

  const supersededRoot = project(t);
  const { primaryPath: supersededPrimary } = addSpec(supersededRoot, 'demo', { status: 'superseded' });
  const supersededBefore = readFileSync(supersededPrimary, 'utf8');
  const superseded = await flow(['demo'], supersededRoot, {
    runAuthoringEngine: async () => { throw new Error('authoring must not run'); },
    runExecutionEngine: async () => { throw new Error('execution must not run'); },
  });
  assert.equal(superseded.code, 1);
  assert.equal(readFileSync(supersededPrimary, 'utf8'), supersededBefore);
  assert.match(superseded.io.out,
    /^flow blocked · demo · reason superseded · tasks 0\/0 · events \.speclevel\/runs\/[^/]+\.jsonl$/m);
  const supersededEvents = eventsOfNewest(supersededRoot);
  assert.deepEqual(supersededEvents.map((entry) => entry.event), ['flow_started', 'flow_finished']);
  assert.equal(supersededEvents[1].outcome, 'blocked');
  assert.equal(supersededEvents[1].reason, 'superseded');
});

function authorResult() {
  return {
    ok: true,
    checks: [{ id: 'turn-exit', ok: true }],
    exit: 0,
    timedOut: false,
    durationMs: 5,
    session: 'ses_author',
    result: { session: 'ses_author', summary: 'wrote' },
    stdout: '',
    stderr: '',
  };
}

function fakeFlowCli(specDirAbs, primaryFile) {
  const primary = path.join(specDirAbs, primaryFile);
  return async (args) => {
    const update = (patch) => writeFileSync(primary, setFields(readFileSync(primary, 'utf8'), patch));
    if (args[0] === 'check' && args.includes('--stage')) {
      const stage = args[args.indexOf('--stage') + 1];
      if (parseFrontmatter(readFileSync(primary, 'utf8')).fields[`stage-${stage}`] !== 'human') {
        update({ [`stage-${stage}`]: 'agent' });
      }
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        json: { report: { summary: { critical: 0, warn: 0, info: 0 }, checked: [], global: [] } },
      };
    }
    if (args[0] === 'check') {
      return { exitCode: 0, stdout: '1 specs, 0 critical, 0 warn, 0 info\n', stderr: '' };
    }
    if (args[0] === 'review' && args.includes('--scope')) {
      const reviewer = args[args.indexOf('--agreed-by') + 1];
      update({ status: 'approved', verdict: 'APPROVED', blockers: '0', reviewer, agreed_by: reviewer });
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'review') {
      update({ status: 'grilled' });
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    return { exitCode: 1, stdout: '', stderr: `unhandled ${args.join(' ')}` };
  };
}

function fakeRole(specDirAbs) {
  const reviewFile = path.join(specDirAbs, 'review.md');
  return async (args) => {
    if (args.roleName !== 'reviewer') {
      return authorResult();
    }
    const previous = existsSync(reviewFile) ? readFileSync(reviewFile, 'utf8') : '';
    const numbers = [...previous.matchAll(/^##\s+Round\s+(\d+)/gm)].map((match) => Number(match[1]));
    const number = (numbers.length > 0 ? Math.max(...numbers) : 0) + 1;
    const block = `## Round ${number} — 2026-12-16 — rev-1\n\n- kind: text\n- reviewer: rev-1\n\n**Verdict: APPROVED** · 0 blockers · mode heavy\n`;
    writeFileSync(reviewFile, previous === '' ? block : `${previous.replace(/\n*$/, '\n\n')}${block}`);
    return {
      ok: true,
      checks: [{ id: 'turn-exit', ok: true }],
      exit: 0,
      timedOut: false,
      durationMs: 5,
      session: 'ses_rev',
      result: { verdict: 'APPROVED', blockers: 0, reviewer: 'rev-1', session: 'ses_rev', summary: 'ok' },
      stdout: '',
      stderr: '',
    };
  };
}

test('flow paused human gate prints the exact command and a second invocation resumes into execution', async (t) => {
  const root = project(t);
  const specDirAbs = path.join(root, 'specs', 'demo');
  const { primaryPath } = addSpec(root, 'demo', { status: 'draft', kind: 'light' });
  const cli = fakeFlowCli(specDirAbs, 'brief.md');
  const runRole = fakeRole(specDirAbs);

  const first = await flow(['demo'], root, { cli, runRole });
  assert.equal(first.code, 0, first.error?.message);
  const lines = first.io.out.trimEnd().split('\n');
  assert.ok(lines.some((line) => /^flow author · role=author · durationMs=\d+ · guard=pass · session=ses_author$/.test(line)),
    first.io.out);
  const outcome = lines[lines.length - 1];
  assert.match(outcome, /^flow paused · demo · stage requirements · run: speclevel stage demo requirements --human --note "<why>" · events \.speclevel\/runs\/[^/]+\.jsonl$/);
  assert.equal(outcome.includes('tasks'), false, 'the paused line carries no tasks part');
  assert.equal(parseFrontmatter(readFileSync(primaryPath, 'utf8')).fields.status, 'draft');
  assert.equal(parseFrontmatter(readFileSync(primaryPath, 'utf8')).fields['stage-requirements'], 'agent');
  const firstEvents = eventsOfNewest(root);
  assert.ok(firstEvents.some((entry) => entry.event === 'human_gate'));
  assert.ok(firstEvents.some((entry) => entry.event === 'flow_paused'));
  assert.equal(firstEvents[firstEvents.length - 1].event, 'flow_finished');
  assert.equal(firstEvents[firstEvents.length - 1].outcome, 'paused');

  writeFileSync(primaryPath, setFields(readFileSync(primaryPath, 'utf8'), { 'stage-requirements': 'human' }));
  let executionSeen = null;
  const second = await flow(['demo'], root, {
    cli,
    runRole,
    runExecutionEngine: async (options) => {
      executionSeen = options;
      return { outcome: 'done' };
    },
  });
  assert.equal(second.code, 0, second.error?.message);
  assert.ok(executionSeen, 'resumption continued into execution');
  assert.equal(executionSeen.slug, 'demo');
  assert.equal(executionSeen.branch, 'feature/demo');
  assert.match(second.io.out, /^flow done · demo · tasks 0\/0 · events \.speclevel\/runs\/[^/]+\.jsonl$/m);
  assert.equal(runFiles(root).length, 2, 'resumption is a new invocation with a new log');
  const secondEvents = eventsOfNewest(root);
  assert.ok(secondEvents.some((entry) => entry.event === 'approval_recorded'));
  assert.equal(secondEvents[secondEvents.length - 1].outcome, 'done');
});

test('flow row carries the flow contract interface and the expanded profile lists it', () => {
  const row = findVerb('flow');
  assert.ok(row, 'the table carries the flow row');
  assert.equal(row.module, './commands/flow.js');
  assert.equal(row.skill, null);
  assert.deepEqual(row.exit, [0, 1, 2]);
  assert.deepEqual(row.flags, ['--source', '--source-file', '--kind', '--branch', '--orchestration', '--specs-dir']);
  assert.equal(row.summary, 'Run or resume the scripted specification cycle');
  assert.match(row.usage, /^flow <spec> \[--source <text>\|--source-file <path>\|--source -\]/);

  let contract = null;
  try {
    contract = readFileSync(new URL('../../specs/flow-harness/contracts/flow.md', import.meta.url), 'utf8');
  } catch {
    contract = null;
  }
  if (contract !== null) {
    contract = contract.replace(/<slug>/g, '<spec>');
    assert.ok(contract.includes(`speclevel ${row.usage}`));
    assert.ok(contract.includes(row.summary));
  }
  const expanded = JSON.parse(readFileSync(new URL('../../assets/profiles/expanded.json', import.meta.url), 'utf8'));
  const profile = JSON.parse(readFileSync(new URL('../../assets/profiles/default.json', import.meta.url), 'utf8'));
  assert.ok(expanded.verbs.includes('flow'));
  assert.equal(profile.verbs.includes('flow'), false);

  const help = runCli(['flow', '--help']);
  assert.equal(help.status, 0, help.stderr);
  for (const flag of row.flags) {
    assert.ok(help.stdout.includes(flag), `flow --help omits ${flag}`);
  }
});

test('flow prints each guard line as it is written, forwards project stages and keeps JSON silent', async (t) => {
  const root = project(t);
  addSpec(root, 'demo', { status: 'draft' });
  write(root, '.speclevel/config.json', `${JSON.stringify({ version: 1, stages: 'walk' })}\n`);
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'project config', '--allow-empty']);

  const io = { out: '' };
  let seenStages;
  let outDuring = '';
  const code = await runFlow('flow', ['demo'], {
    dir: root,
    out: (text) => { io.out += text; },
    runAuthoringEngine: async (options) => {
      seenStages = options.config?.stages;
      options.events.transition({
        step: 'author',
        guard: { ok: true, checks: [{ id: 'turn-exit', ok: true }] },
        event: 'turn_result',
        durationMs: 7,
        session: 'ses_live',
      });
      outDuring = io.out;
      return { outcome: 'paused', next: { stage: 'requirements', command: 'speclevel stage demo requirements --human' } };
    },
  });
  assert.equal(code, 0);
  assert.equal(seenStages, 'walk', 'project stages config reaches the engine');
  const liveLine = 'flow author · role=- · durationMs=7 · guard=pass · session=ses_live';
  assert.ok(outDuring.includes(liveLine), 'the live line is printed when the step completes, not at the end');
  assert.equal(io.out.split(liveLine).length - 1, 1, 'the guard line is printed exactly once');

  const jsonIo = { out: '' };
  const jsonCode = await runFlow('flow', ['demo'], {
    dir: root,
    json: true,
    out: (text) => { jsonIo.out += text; },
    runAuthoringEngine: async (options) => {
      options.events.append({ event: 'guard', step: 'author', ok: true, checks: [{ id: 'turn-exit', ok: true }], durationMs: 3, session: 'ses_live' });
      return { outcome: 'paused', next: { stage: 'requirements', command: 'speclevel stage demo requirements --human' } };
    },
  });
  assert.equal(jsonCode, 0);
  assert.equal(jsonIo.out.trim().split('\n').length, 1, 'JSON mode prints only the final result line');
  assert.equal(JSON.parse(jsonIo.out).outcome, 'paused');
});

test('manual path unchanged: existing verbs, default profile and installed assets stay in place', () => {
  const profile = JSON.parse(readFileSync(new URL('../../assets/profiles/default.json', import.meta.url), 'utf8'));
  assert.deepEqual(profile.verbs, [
    'init', 'new', 'check', 'record', 'status', 'start', 'ship', 'plan', 'context', 'claim', 'done', 'release',
  ]);
  for (const verb of ['init', 'new', 'check', 'stage', 'review', 'record', 'start', 'claim', 'done', 'release', 'close', 'ship', 'run']) {
    const row = findVerb(verb);
    assert.ok(row, `the table still carries ${verb}`);
    const modulePath = fileURLToPath(new URL(`../../src${row.module.slice(1)}`, import.meta.url));
    assert.ok(existsSync(modulePath), `${verb}: ${row.module} exists`);
  }
  for (const asset of [
    'assets/agents/review.md',
    'assets/commands/claude/speclevel-review.md',
    'assets/commands/opencode/speclevel.md',
    'assets/skills/entry/SKILL.md',
    'assets/skills/internal/speclevel-author/SKILL.md',
  ]) {
    assert.ok(existsSync(fileURLToPath(new URL(`../../${asset}`, import.meta.url))), `${asset} exists`);
  }
});

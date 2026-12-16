// Execution engine tests: fake ports and a real temporary specification directory.
// Every branch of the task loop and the closing is driven through the public entry point.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runExecutionEngine } from '../../src/orchestration/flow-execution.js';
import { outputHash } from '../../src/orchestration/guards.js';

const CLAIM = 'a'.repeat(40);
const COMMIT = 'b'.repeat(40);
const COMMIT2 = 'c'.repeat(40);
const OTHER_HEAD = 'd'.repeat(40);
const DONE_COMMIT = 'e'.repeat(40);
const SLUG = 'demo';
const RUN_ID = 'run-1';
const OWNER = `flow-${RUN_ID}`;
const VERIFY_ARGV = ['node', '--test', 'test/a.test.js'];
const CLOSING_ARGV = ['node', 'verify-all.js'];

const DEFAULT_TASKS = [
  '## Tasks',
  '',
  '- [ ] 1. Build feature',
  '  - Files: `src/a.js`, `test/a.test.js`',
  '  - Outputs: `src/a.js`',
  '  - _Verify: `node --test test/a.test.js`',
  '',
].join('\n');

const DONE_TASK = [
  '- [x] 1. Already done',
  '  - Files: `src/a.js`',
  '  - _Verify: `node --test test/a.test.js`',
  '',
].join('\n');

function makeSpec(overrides = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-exec-'));
  const specDir = path.join(root, 'specs', SLUG);
  mkdirSync(path.join(specDir, 'evidence'), { recursive: true });
  const branch = overrides.branch ? `branch: ${overrides.branch}\n` : '';
  const intent = `---\nstatus: ${overrides.status ?? 'in-progress'}\nkind: heavy\n${branch}---\n# Intent\n\nRequirement 1.\n`;
  writeFileSync(path.join(specDir, 'intent.md'), intent, 'utf8');
  writeFileSync(path.join(specDir, 'tasks.md'), overrides.tasks ?? DEFAULT_TASKS, 'utf8');
  writeFileSync(path.join(specDir, 'architecture.md'), overrides.architecture ?? '# Architecture\n', 'utf8');
  writeFileSync(path.join(specDir, 'review.md'), overrides.review ?? '', 'utf8');
  if (overrides.grill !== undefined) {
    writeFileSync(path.join(specDir, 'grill.md'), overrides.grill, 'utf8');
  }
  return { root, specDir };
}

function makeConfig(overrides = {}) {
  return {
    version: 1,
    isolation: 'workspace',
    concurrency: 1,
    shared: { parallelWrite: false },
    humanGate: { required: 'required' },
    roles: {
      worker: { runner: 'command', command: ['worker'], resumeCommand: ['worker', '{session}'], timeoutSec: 5, env: {} },
      reviewer: { runner: 'command', command: ['reviewer'], timeoutSec: 5, readOnly: true, env: {} },
      author: { runner: 'command', command: ['author'], timeoutSec: 5, readOnly: false, env: {} },
    },
    flow: { maxAttempts: 1, warnings: 'record' },
    verify: CLOSING_ARGV.slice(),
    ...overrides,
  };
}

function makeCli(specDir, options = {}) {
  const calls = [];
  const opts = {
    start: { exitCode: 0, status: 'in-progress' },
    claim: { exitCode: 0, evidence: true },
    done: { exitCode: 0, evidence: true },
    check: { exitCode: 0, critical: 0, warn: 0 },
    close: { exitCode: 0, status: 'done' },
    ...options,
  };
  const cli = async (args) => {
    calls.push(args.slice());
    const verb = args[0];
    if (verb === 'start') {
      const branch = args[3];
      writeFileSync(
        path.join(specDir, 'intent.md'),
        `---\nstatus: ${opts.start.status}\nkind: heavy\nbranch: ${branch}\n---\n# Intent\n\nRequirement 1.\n`,
        'utf8',
      );
      return {
        exitCode: opts.start.exitCode,
        stdout: '',
        stderr: opts.start.exitCode === 0 ? '' : 'start failed',
        json: { event: 'result', command: 'start', status: opts.start.status, branch },
      };
    }
    if (verb === 'claim') {
      if (opts.claim.exitCode !== 0) {
        return { exitCode: opts.claim.exitCode, stdout: '', stderr: 'claim failed' };
      }
      const task = args[2];
      const owner = args[4];
      const tasksFile = path.join(specDir, 'tasks.md');
      writeFileSync(
        tasksFile,
        readFileSync(tasksFile, 'utf8').replace(`- [ ] ${task}.`, `- [~] ${task}.`),
        'utf8',
      );
      if (opts.claim.evidence !== false) {
        writeFileSync(
          path.join(specDir, 'evidence', `${task}.json`),
          JSON.stringify({
            task,
            owner: opts.claim.evidenceOwner ?? owner,
            claimedAt: '2026-12-15T10:00:00.000Z',
            claimCommit: opts.claim.evidenceCommit ?? opts.claim.commit ?? CLAIM,
            doneAt: null,
            files: [],
            commitPaths: [],
          }),
          'utf8',
        );
      }
      const payloadCommit = opts.claim.payloadCommit !== undefined
        ? opts.claim.payloadCommit
        : (opts.claim.commit ?? CLAIM);
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        json: { event: 'result', command: 'claim', task, to: '~', owner, commit: payloadCommit },
      };
    }
    if (verb === 'done') {
      if (opts.done.exitCode !== 0) {
        return { exitCode: opts.done.exitCode, stdout: '', stderr: 'done failed' };
      }
      const task = args[2];
      const tasksFile = path.join(specDir, 'tasks.md');
      writeFileSync(
        tasksFile,
        readFileSync(tasksFile, 'utf8').replace(`- [~] ${task}.`, `- [x] ${task}.`),
        'utf8',
      );
      if (opts.done.evidence !== false) {
        const evFile = path.join(specDir, 'evidence', `${task}.json`);
        const record = JSON.parse(readFileSync(evFile, 'utf8'));
        record.doneAt = '2026-12-15T10:05:00.000Z';
        record.files = ['src/a.js'];
        record.commitPaths = ['src/a.js'];
        writeFileSync(evFile, JSON.stringify(record), 'utf8');
      }
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        json: { event: 'result', command: 'done', task, to: 'x', commit: DONE_COMMIT },
      };
    }
    if (verb === 'check') {
      return {
        exitCode: opts.check.exitCode,
        stdout: '',
        stderr: '',
        json: {
          event: 'report',
          report: { summary: { specs: 1, critical: opts.check.critical, warn: opts.check.warn, info: 0 } },
        },
      };
    }
    if (verb === 'close') {
      if (opts.close.exitCode === 0) {
        const file = path.join(specDir, 'intent.md');
        const text = readFileSync(file, 'utf8').replace(/^status:.*$/m, `status: ${opts.close.status}`);
        writeFileSync(file, text, 'utf8');
      }
      return { exitCode: opts.close.exitCode, stdout: '', stderr: opts.close.exitCode === 0 ? '' : 'close failed' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  cli.calls = calls;
  return cli;
}

function makeGit(overrides = {}) {
  const state = {
    head: COMMIT,
    refs: new Map([[CLAIM, CLAIM], [COMMIT, COMMIT], [COMMIT2, COMMIT2]]),
    changed: ['src/a.js'],
    status: [],
    count: 1,
    ancestor: true,
    diff: 'diff --git a/src/a.js b/src/a.js\n+DIFF-BODY',
    present: new Set(['src/a.js']),
    ...overrides,
  };
  const calls = { count: [], diff: [], changed: [], isAncestor: [] };
  return {
    state,
    calls,
    async head() { return state.head; },
    async resolveRef(ref) {
      return state.refs instanceof Map ? (state.refs.get(ref) ?? null) : (state.refs[ref] ?? null);
    },
    async changedPaths(...args) {
      calls.changed.push(args);
      return Array.isArray(state.changed) ? state.changed.slice() : state.changed();
    },
    async status() {
      return typeof state.status === 'function' ? state.status() : state.status.slice();
    },
    async count(...args) { calls.count.push(args); return state.count; },
    async isAncestor(...args) { calls.isAncestor.push(args); return state.ancestor; },
    async existsAt(commit, file) {
      return state.present instanceof Set ? state.present.has(file) : state.present(file);
    },
    async diff(...args) { calls.diff.push(args); return state.diff; },
  };
}

function makeRunRole(turns) {
  const calls = [];
  const fn = async (options) => {
    calls.push(options);
    const next = turns.shift();
    if (next === undefined) {
      throw new Error(`unexpected role turn: ${options.roleName}`);
    }
    return typeof next === 'function' ? next(options) : next;
  };
  fn.calls = calls;
  return fn;
}

function makeRunCommand(responses = []) {
  const calls = [];
  const fn = async (options) => {
    calls.push(options);
    const next = responses.shift();
    const value = typeof next === 'function' ? next(options) : next;
    return { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 5, ...(value ?? {}) };
  };
  fn.calls = calls;
  return fn;
}

function workerOk(git, overrides = {}) {
  return () => {
    const commit = overrides.commit ?? COMMIT;
    const session = overrides.session === undefined ? 'ses_worker' : overrides.session;
    git.state.head = overrides.head ?? commit;
    if (overrides.changed !== undefined) git.state.changed = overrides.changed;
    if (overrides.status !== undefined) git.state.status = overrides.status;
    if (overrides.onTurn !== undefined) overrides.onTurn();
    const result = {
      commit,
      tests: overrides.tests ?? [{ command: 'node --test test/a.test.js', exit: 0 }],
      summary: 'worker finished',
      ...(overrides.result ?? {}),
    };
    if (session !== null && session !== undefined) result.session = session;
    return {
      ok: true,
      checks: [
        { id: 'session-continuity', ok: true, reason: null },
        { id: 'turn-exit', ok: true, reason: null },
      ],
      exit: 0,
      timedOut: false,
      durationMs: 11,
      session: session ?? null,
      result,
      stdout: '',
      stderr: '',
    };
  };
}

function reviewerTurn(specDir, overrides = {}) {
  return () => {
    const reviewer = overrides.reviewer ?? 'rev-1';
    const headingAgent = overrides.headingAgent ?? reviewer;
    const fieldReviewer = overrides.fieldReviewer ?? reviewer;
    const task = overrides.task ?? '1';
    const base = overrides.base ?? CLAIM;
    const verdict = overrides.verdict ?? 'APPROVED';
    const blockers = overrides.blockers ?? 0;
    if (overrides.write !== false) {
      const file = path.join(specDir, 'review.md');
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
      const numbers = [...before.matchAll(/^##\s+Round\s+(\d+)\b/gm)].map((match) => Number(match[1]));
      const next = (numbers.length === 0 ? 0 : Math.max(...numbers)) + 1;
      const round = [
        `## Round ${next} — 2026-12-15 — ${headingAgent}`,
        '',
        '- kind: gate',
        `- reviewer: ${fieldReviewer}`,
        `- task: ${task}`,
        `- base: ${base}`,
        '',
        `**Verdict: ${verdict}** · ${blockers} blocker${blockers === 1 ? '' : 's'} · mode heavy`,
        '',
      ].join('\n');
      const separator = before === '' || before.endsWith('\n') ? '' : '\n';
      writeFileSync(file, `${before}${separator}${round}`, 'utf8');
    }
    if (overrides.onTurn !== undefined) overrides.onTurn();
    return {
      ok: true,
      checks: [
        { id: 'session-continuity', ok: true, reason: null },
        { id: 'turn-exit', ok: true, reason: null },
      ],
      exit: 0,
      timedOut: false,
      durationMs: 9,
      session: 'ses_reviewer',
      result: {
        verdict: overrides.resultVerdict ?? verdict,
        blockers: overrides.resultBlockers ?? blockers,
        reviewer: overrides.resultReviewer ?? reviewer,
        session: 'ses_reviewer',
        summary: 'reviewed',
      },
      stdout: '',
      stderr: '',
    };
  };
}

function readEvents(root, runId = RUN_ID) {
  const file = path.join(root, '.speclevel', 'runs', `${runId}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

function guardEvents(events, step) {
  return events.filter((event) => event.event === 'guard' && event.step === step);
}

function checkOf(event, id) {
  return (event?.checks ?? []).find((entry) => entry.id === id);
}

async function withSpec(overrides, body) {
  const spec = makeSpec(overrides);
  try {
    return await body(spec);
  } finally {
    rmSync(spec.root, { recursive: true, force: true });
  }
}

async function runEngine(spec, parts = {}) {
  const config = parts.config ?? makeConfig();
  const cli = parts.cli ?? makeCli(spec.specDir);
  const git = parts.git ?? makeGit();
  const runRole = parts.runRole ?? makeRunRole([]);
  const runCommand = parts.runCommand ?? makeRunCommand([]);
  const result = await runExecutionEngine({
    root: spec.root,
    slug: SLUG,
    specsDir: 'specs',
    specDir: spec.specDir,
    lane: 'heavy',
    config,
    runId: RUN_ID,
    cli,
    runRole,
    runCommand,
    git,
    ...(parts.options ?? {}),
  });
  return { result, cli, git, runRole, runCommand, config };
}

test('start recorded: approved status runs start with the default branch and logs the start guard', async () => {
  await withSpec({ status: 'approved', tasks: '' }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]) });
    assert.deepEqual(result, { outcome: 'done' });
    const startCall = cli.calls.find((args) => args[0] === 'start');
    assert.deepEqual(startCall, ['start', SLUG, '--branch', `feature/${SLUG}`]);
    const startGuard = guardEvents(readEvents(spec.root), 'start');
    assert.equal(startGuard.length, 1);
    assert.equal(startGuard[0].ok, true);
    assert.equal(startGuard[0].status, 'in-progress');
    assert.equal(startGuard[0].branch, `feature/${SLUG}`);
  });
});

test('start reused: in-progress skips start and uses the recorded branch', async () => {
  await withSpec({ status: 'in-progress', branch: `feature/${SLUG}`, tasks: '' }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]) });
    assert.deepEqual(result, { outcome: 'done' });
    assert.equal(cli.calls.some((args) => args[0] === 'start'), false);
    assert.equal(guardEvents(readEvents(spec.root), 'start').length, 0);
  });
});

test('task preflight: a declared path under the specification directory blocks before claim', async () => {
  const tasks = ['- [ ] 1. Bad write set', '  - Files: `specs/demo/notes.md`', '  - _Verify: `node --test test/a.test.js`', ''].join('\n');
  await withSpec({ tasks }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const runRole = makeRunRole([]);
    const { result } = await runEngine(spec, { cli, runCommand, runRole });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-preflight:task-write-set-valid');
    assert.equal(cli.calls.length, 0);
    assert.equal(runCommand.calls.length, 0);
    assert.equal(runRole.calls.length, 0);
    const preflight = guardEvents(readEvents(spec.root), 'task-preflight');
    assert.equal(preflight.length, 1);
    assert.equal(preflight[0].ok, false);
    assert.equal(checkOf(preflight[0], 'task-write-set-valid').ok, false);
  });
});

test('task preflight: a task without _Verify blocks with verify-declared', async () => {
  const tasks = ['- [ ] 1. No verify', '  - Files: `src/a.js`', ''].join('\n');
  await withSpec({ tasks }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const { result } = await runEngine(spec, { cli, runCommand });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-preflight:verify-declared');
    assert.equal(cli.calls.length, 0);
    assert.equal(runCommand.calls.length, 0);
    const preflight = guardEvents(readEvents(spec.root), 'task-preflight')[0];
    assert.equal(checkOf(preflight, 'verify-declared').ok, false);
    assert.equal(checkOf(preflight, 'task-write-set-valid').ok, true);
  });
});

test('base verify red blocks before claim', async () => {
  await withSpec({}, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([]);
    const runCommand = makeRunCommand([{ exitCode: 1, stdout: 'fail', stderr: 'red', durationMs: 7 }]);
    const { result } = await runEngine(spec, { cli, runCommand, runRole });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'base-verify:verify-base-green');
    assert.equal(cli.calls.some((args) => args[0] === 'claim'), false);
    assert.equal(runRole.calls.length, 0);
    const guard = guardEvents(readEvents(spec.root), 'base-verify')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'verify-declared').ok, true);
    assert.equal(checkOf(guard, 'verify-base-green').ok, false);
    assert.equal(checkOf(guard, 'output-hash').ok, true);
  });
});

test('base verify receipt carries argv array, exit, duration and hash', async () => {
  await withSpec({}, async (spec) => {
    const cli = makeCli(spec.specDir, { claim: { exitCode: 1, evidence: false } });
    const runRole = makeRunRole([]);
    const runCommand = makeRunCommand([{ exitCode: 0, stdout: 'base-out', stderr: 'base-err', durationMs: 13 }]);
    const { result } = await runEngine(spec, { cli, runCommand, runRole });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'claim:claim-recorded');
    const guard = guardEvents(readEvents(spec.root), 'base-verify')[0];
    assert.equal(guard.ok, true);
    assert.deepEqual(guard.argv, VERIFY_ARGV);
    assert.equal(guard.exit, 0);
    assert.equal(guard.durationMs, 13);
    assert.equal(guard.outputHash, outputHash('base-out', 'base-err'));
    assert.equal(guard.outputHash.length, 64);
  });
});

test('claim receipt failure blocks when the evidence record is missing', async () => {
  await withSpec({}, async (spec) => {
    const cli = makeCli(spec.specDir, { claim: { exitCode: 0, evidence: false } });
    const runRole = makeRunRole([]);
    const { result } = await runEngine(spec, { cli, runRole, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'claim:claim-recorded');
    const guard = guardEvents(readEvents(spec.root), 'claim')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'claim-recorded').ok, false);
    assert.equal(runRole.calls.length, 0);
    assert.equal(readEvents(spec.root).some((event) => event.event === 'task_claimed'), false);
  });
});

test('single task base: task review base uses the claim commit and rejects the evidence pre-claim base', async () => {
  const claim = { exitCode: 0, evidence: true, commit: COMMIT2, evidenceCommit: OTHER_HEAD };
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir, { base: OTHER_HEAD })]);
    const { result } = await runEngine(spec, { cli: makeCli(spec.specDir, { claim }), runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.reason, 'task-review:review-round-appended');
  });
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const runCommand = makeRunCommand([]);
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir, { base: COMMIT2 })]);
    const { result } = await runEngine(spec, { cli: makeCli(spec.specDir, { claim }), runRole, git, runCommand });
    const claimed = readEvents(spec.root).find((event) => event.event === 'task_claimed');
    assert.deepEqual(result, { outcome: 'done' });
    assert.deepEqual([runRole.calls[0].base, runRole.calls[1].base, claimed.base, claimed.claimCommit], [COMMIT2, COMMIT2, COMMIT2, COMMIT2]);
    assert.equal(runRole.calls[0].promptText.includes(`- Claim base: ${COMMIT2}`), true);
    assert.equal(runRole.calls[1].promptText.includes(`- Base: ${COMMIT2}`), true);
    assert.deepEqual(git.calls.count[0], [COMMIT2, COMMIT]);
    assert.deepEqual(git.calls.diff[0], [COMMIT2, COMMIT]);
    assert.equal(runCommand.calls.every((call) => call.windowsShim === true), true);
  });
});

test('single task base: missing or invalid claim commit and missing or foreign evidence block before any worker turn', async () => {
  const cases = [
    ['missing commit', { exitCode: 0, evidence: true, payloadCommit: null }],
    ['invalid commit', { exitCode: 0, evidence: true, payloadCommit: 'not-a-sha' }],
    ['unresolvable commit', { exitCode: 0, evidence: true, payloadCommit: OTHER_HEAD }],
    ['missing evidence', { exitCode: 0, evidence: false }],
    ['foreign evidence', { exitCode: 0, evidence: true, evidenceOwner: 'flow-foreign' }],
  ];
  for (const [name, claim] of cases) {
    await withSpec({}, async (spec) => {
      const git = makeGit();
      const runRole = makeRunRole([]);
      const { result } = await runEngine(spec, { cli: makeCli(spec.specDir, { claim }), runRole, git, runCommand: makeRunCommand([]) });
      const claimed = readEvents(spec.root).some((event) => event.event === 'task_claimed');
      assert.deepEqual([result.reason, runRole.calls.length, claimed], ['claim:claim-recorded', 0, false], name);
    });
  }
});

test('worker receipt: a commit outside the declared write set fails write-set-subset', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { changed: ['src/a.js', 'src/outside.js'] })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:write-set-subset');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'write-set-subset').ok, false);
  });
});

test('worker receipt: an uncommitted write into the specification directory fails spec-dir-untouched', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([
      workerOk(git, { onTurn: () => writeFileSync(path.join(spec.specDir, 'notes.md'), 'tampered\n', 'utf8') }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:spec-dir-untouched');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'spec-dir-untouched').ok, false);
  });
});

test('worker receipt: a commit touching the specification directory fails forbidden-path-clean', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { changed: ['src/a.js', 'specs/demo/intent.md'] })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.ok(result.reason.startsWith('worker:'));
    assert.ok(result.reason.includes('forbidden-path-clean'));
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'forbidden-path-clean').ok, false);
    assert.equal(checkOf(guard, 'write-set-subset').ok, false);
  });
});

test('worker receipt: residue outside ignored paths fails residue-clean', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { status: ['src/stray.js'] })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:residue-clean');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'residue-clean').ok, false);
  });
});

test('worker receipt: residue inside ignored paths (spec dir, history file) is tolerated', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const runRole = makeRunRole([
      workerOk(git, { status: ['specs/demo/review.md', '.speclevel/history.jsonl'] }),
      reviewerTurn(spec.specDir),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand });
    assert.deepEqual(result, { outcome: 'done' });
    const workerGuard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(workerGuard, 'residue-clean').ok, true);
  });
});

test('worker receipt: a missing declared output fails outputs-present', async () => {
  const tasks = [
    '- [ ] 1. Build feature',
    '  - Files: `src/a.js`',
    '  - Outputs: `src/a.js`, `src/out.js`',
    '  - _Verify: `node --test test/a.test.js`',
    '',
  ].join('\n');
  await withSpec({ tasks }, async (spec) => {
    const git = makeGit({ present: new Set(['src/a.js']) });
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { changed: ['src/a.js'] })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:outputs-present');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'outputs-present').ok, false);
  });
});

test('worker receipt: a commit that does not advance the claim base fails commit-advanced', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit({ count: 0 });
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git)]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:commit-advanced');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'commit-advanced').ok, false);
  });
});

test('worker receipt: HEAD differing from the result commit fails commit-advanced', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { head: OTHER_HEAD })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:commit-advanced');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'commit-advanced').ok, false);
  });
});

test('worker receipt: a failing tests exit fails turn-exit', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git, { tests: [{ command: 'node --test', exit: 1 }] })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:turn-exit');
    const guard = guardEvents(readEvents(spec.root), 'worker')[0];
    assert.equal(checkOf(guard, 'turn-exit').ok, false);
  });
});

test('worker receipt: cap reached blocks the task after flow.maxAttempts attempts', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const config = makeConfig({ flow: { maxAttempts: 2, warnings: 'record' } });
    const runRole = makeRunRole([
      workerOk(git, { changed: ['src/outside.js'] }),
      workerOk(git, { changed: ['src/outside.js'] }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]), config });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'worker:write-set-subset');
    assert.equal(runRole.calls.length, 2);
    assert.equal(runRole.calls[0].resume, false);
    assert.equal(runRole.calls[1].resume, true);
    assert.equal(runRole.calls[1].session, 'ses_worker');
    const guards = guardEvents(readEvents(spec.root), 'worker');
    assert.equal(guards.length, 2);
    assert.equal(guards.every((guard) => guard.ok === false), true);
    assert.equal(readEvents(spec.root).some((event) => event.event === 'task_done'), false);
  });
});

test('after-verify red keeps both argv arrays, exits, durations and hashes in the receipt', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([
      { exitCode: 0, stdout: 'base-out', stderr: 'base-err', durationMs: 4 },
      { exitCode: 1, stdout: 'after-out', stderr: 'after-err', durationMs: 8 },
    ]);
    const runRole = makeRunRole([workerOk(git)]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'after-verify:verify-after-green');
    assert.equal(runRole.calls.length, 1);
    const guard = guardEvents(readEvents(spec.root), 'after-verify')[0];
    assert.equal(guard.ok, false);
    assert.deepEqual(guard.baseArgv, VERIFY_ARGV);
    assert.deepEqual(guard.afterArgv, VERIFY_ARGV);
    assert.equal(guard.baseExit, 0);
    assert.equal(guard.afterExit, 1);
    assert.equal(guard.baseDurationMs, 4);
    assert.equal(guard.afterDurationMs, 8);
    assert.equal(guard.baseHash, outputHash('base-out', 'base-err'));
    assert.equal(guard.afterHash, outputHash('after-out', 'after-err'));
    assert.equal(guard.baseHash.length, 64);
    assert.equal(guard.afterHash.length, 64);
    assert.equal(checkOf(guard, 'verify-same-command').ok, true);
    assert.equal(checkOf(guard, 'verify-after-green').ok, false);
    assert.equal(checkOf(guard, 'output-hash').ok, true);
  });
});

test('task-check critical blocks before task review', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir, { check: { exitCode: 1, critical: 2, warn: 0 } });
    const runRole = makeRunRole([workerOk(git)]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-check:check-exit-zero,critical-zero');
    assert.equal(runRole.calls.length, 1);
    const guard = guardEvents(readEvents(spec.root), 'task-check')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'check-exit-zero').ok, false);
    assert.equal(checkOf(guard, 'critical-zero').ok, false);
    assert.equal(checkOf(guard, 'warnings-policy').ok, true);
  });
});

test('task review approved then done by script completes the task and closes the spec', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir)]);
    const { result, config } = await runEngine(spec, { cli, runRole, git, runCommand });
    assert.deepEqual(result, { outcome: 'done' });
    const events = readEvents(spec.root);
    for (const step of [
      'task-preflight', 'base-verify', 'claim', 'worker', 'after-verify', 'task-check',
      'task-review', 'task-done', 'closing-verify', 'close',
    ]) {
      const guards = guardEvents(events, step);
      assert.ok(guards.length >= 1, `no guard for ${step}`);
      const last = guards.at(-1);
      assert.equal(last.ok, true, `guard ${step} not ok`);
      assert.ok(last.checks.length > 0);
      assert.ok(last.checks.every((entry) => entry.ok === true), `checks ${step}`);
    }
    const claimed = events.find((event) => event.event === 'task_claimed');
    assert.equal(claimed.task, '1');
    assert.equal(claimed.owner, OWNER);
    assert.equal(claimed.base, CLAIM);
    assert.equal(claimed.claimCommit, CLAIM);
    const done = events.find((event) => event.event === 'task_done');
    assert.equal(done.task, '1');
    assert.equal(done.commit, COMMIT);
    assert.equal(done.doneCommit, DONE_COMMIT);
    assert.ok(events.some((event) => event.event === 'spec_closed'));
    for (const [index, event] of events.entries()) {
      if (['task_claimed', 'task_done', 'spec_closed'].includes(event.event)) {
        const previous = events[index - 1];
        assert.equal(previous.event, 'guard');
        assert.equal(previous.ok, true);
        assert.equal(previous.step, event.step);
      }
    }
    const workerCall = runRole.calls[0];
    assert.equal(workerCall.roleName, 'worker');
    assert.equal(workerCall.resume, false);
    assert.equal(workerCall.base, CLAIM);
    assert.equal(workerCall.role, config.roles.worker);
    for (const needle of [
      'Build feature', 'src/a.js', 'node --test test/a.test.js', 'specs/demo/',
      'write the result JSON', 'never call `done`', 'Commit your changes on the claim base',
    ]) {
      assert.ok(workerCall.promptText.includes(needle), `worker prompt missing: ${needle}`);
    }
    const reviewCall = runRole.calls[1];
    assert.equal(reviewCall.roleName, 'reviewer');
    assert.equal(reviewCall.resume, false);
    assert.equal(reviewCall.role, config.roles.reviewer);
    for (const needle of ['DIFF-BODY', 'Build feature', 'baseHash', 'afterHash', 'kind: gate']) {
      assert.ok(reviewCall.promptText.includes(needle), `review prompt missing: ${needle}`);
    }
    assert.deepEqual(cli.calls.map((args) => args[0]), ['claim', 'check', 'done', 'check', 'close']);
    assert.equal(cli.calls.some((args) => args[0] === 'ship'), false);
  });
});

test('worker and task review prompts carry the complete specification guide', async () => {
  await withSpec({
    architecture: '# Architecture\n\nARCHITECTURE-GUIDE-TEXT\n',
    grill: 'GRILL-GUIDE-TEXT',
    review: 'REVIEW-LEDGER-GUIDE-TEXT',
  }, async (spec) => {
    mkdirSync(path.join(spec.specDir, 'contracts'), { recursive: true });
    writeFileSync(path.join(spec.specDir, 'contracts', 'flow.md'), 'CONTRACT-GUIDE-TEXT', 'utf8');
    const git = makeGit();
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir)]);
    const { result } = await runEngine(spec, { cli: makeCli(spec.specDir), runRole, git, runCommand: makeRunCommand([]) });
    assert.deepEqual(result, { outcome: 'done' });
    for (const call of [runRole.calls[0], runRole.calls[1]]) {
      assert.ok(call.promptText.includes('## Specification guide'), `${call.roleName}: no specification guide`);
      for (const needle of [
        'Requirement 1.', 'ARCHITECTURE-GUIDE-TEXT', 'CONTRACT-GUIDE-TEXT',
        'GRILL-GUIDE-TEXT', 'REVIEW-LEDGER-GUIDE-TEXT',
      ]) {
        assert.ok(call.promptText.includes(needle), `${call.roleName} prompt missing: ${needle}`);
      }
    }
  });
});

test('task review rejected then worker resume then approved', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const config = makeConfig({ flow: { maxAttempts: 2, warnings: 'record' } });
    const runRole = makeRunRole([
      workerOk(git),
      reviewerTurn(spec.specDir, { reviewer: 'rev-1', verdict: 'CHANGES REQUESTED', blockers: 1 }),
      workerOk(git, { commit: COMMIT2 }),
      reviewerTurn(spec.specDir, { reviewer: 'rev-2', base: CLAIM }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]), config });
    assert.deepEqual(result, { outcome: 'done' });
    assert.equal(runRole.calls.length, 4);
    const resumed = runRole.calls[2];
    assert.equal(resumed.roleName, 'worker');
    assert.equal(resumed.resume, true);
    assert.equal(resumed.session, 'ses_worker');
    assert.equal(resumed.base, CLAIM);
    assert.ok(resumed.promptText.includes('CHANGES REQUESTED'));
    assert.ok(resumed.promptText.includes('Previous attempt findings'));
    assert.equal(runRole.calls[3].roleName, 'reviewer');
    assert.equal(runRole.calls[3].resume, false);
    const events = readEvents(spec.root);
    const reviews = guardEvents(events, 'task-review');
    assert.equal(reviews.length, 2);
    assert.equal(reviews[0].ok, false);
    assert.equal(checkOf(reviews[0], 'review-approved').ok, false);
    assert.equal(reviews[1].ok, true);
    assert.equal(reviews[1].round, 2);
    assert.ok(events.some((event) => event.event === 'task_done'));
    assert.ok(events.some((event) => event.event === 'spec_closed'));
  });
});

test('reviewer crash retry: a crashed reviewer turn retries a fresh session for the same round then approves', async () => {
  const crash = { ok: false, checks: [{ id: 'session-continuity', ok: true, reason: null }, { id: 'turn-exit', ok: false, reason: 'role command exited 1' }], exit: 1, timedOut: false, durationMs: 3, session: null, result: null, stdout: '', stderr: 'crash' };
  const config = makeConfig({ flow: { maxAttempts: 2, warnings: 'record' } });
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const runRole = makeRunRole([workerOk(git), crash, reviewerTurn(spec.specDir)]);
    const { result } = await runEngine(spec, { cli: makeCli(spec.specDir), runRole, git, runCommand: makeRunCommand([]), config });
    const events = readEvents(spec.root);
    const reviews = guardEvents(events, 'task-review');
    const turns = events.filter((event) => event.event === 'turn_result' && event.step === 'task-review');
    assert.deepEqual(result, { outcome: 'done' });
    assert.deepEqual([runRole.calls[1].roleName, runRole.calls[1].resume, runRole.calls[1].session, runRole.calls[1].attempt], ['reviewer', false, undefined, 1]);
    assert.equal(runRole.calls[1].promptText, runRole.calls[2].promptText);
    assert.deepEqual([reviews.length, reviews[0].ok, reviews[1].ok], [2, false, true]);
    assert.deepEqual(turns.map((event) => [event.attempt, event.round, event.exit]), [[1, 1, 1], [2, 1, 0]]);
  });
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const runRole = makeRunRole([workerOk(git), crash, crash]);
    const { result } = await runEngine(spec, { cli: makeCli(spec.specDir), runRole, git, runCommand: makeRunCommand([]), config });
    const events = readEvents(spec.root);
    assert.equal(result.reason, 'task-review:turn-exit');
    assert.equal(runRole.calls.length, 3);
    assert.equal(runRole.calls[2].resume, false);
    assert.equal(guardEvents(events, 'task-review').length, 2);
    assert.equal(events.filter((event) => event.event === 'turn_result' && event.step === 'task-review').length, 2);
  });
});

test('task review self-approved blocks reviewer-distinct', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir, { reviewer: 'ses_worker' })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-review:reviewer-distinct');
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'reviewer-distinct').ok, false);
    assert.equal(checkOf(guard, 'review-approved').ok, true);
    assert.equal(cli.calls.some((args) => args[0] === 'done'), false);
  });
});

test('task review missing round blocks review-round-appended', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir, { write: false })]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.ok(result.reason.startsWith('task-review:'));
    assert.ok(result.reason.includes('review-round-appended'));
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'review-round-appended').ok, false);
  });
});

test('task review heading mismatch blocks review-result-match', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([
      workerOk(git),
      reviewerTurn(spec.specDir, { reviewer: 'rev-a', headingAgent: 'rev-b' }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-review:review-result-match');
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'review-round-appended').ok, true);
    assert.equal(checkOf(guard, 'review-result-match').ok, false);
  });
});

test('task review read-only violation blocks reviewer-readonly', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([
      workerOk(git),
      reviewerTurn(spec.specDir, {
        onTurn: () => writeFileSync(path.join(spec.specDir, 'notes.md'), 'reviewer wrote here\n', 'utf8'),
      }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-review:reviewer-readonly');
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'reviewer-readonly').ok, false);
  });
});

test('task review: runtime .run files in the spec dir do not fail reviewer-readonly', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([
      workerOk(git),
      reviewerTurn(spec.specDir, {
        onTurn: () => {
          writeFileSync(path.join(spec.specDir, '.run.json'), '{"verb":"check"}', 'utf8');
          writeFileSync(path.join(spec.specDir, '.run.jsonl'), '{"verb":"check"}\n', 'utf8');
        },
      }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'done');
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'reviewer-readonly').ok, true);
  });
});

test('task review: a real spec artifact edit during the reviewer turn still fails reviewer-readonly', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([
      workerOk(git),
      reviewerTurn(spec.specDir, {
        onTurn: () => writeFileSync(path.join(spec.specDir, 'architecture.md'), '# edited by reviewer\n', 'utf8'),
      }),
    ]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-review:reviewer-readonly');
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(checkOf(guard, 'reviewer-readonly').ok, false);
  });
});

test('a ledger with a human round before the task round is accepted', async () => {
  const review = [
    '## Round 1 — 2026-12-14 — human:requirements',
    '',
    '- kind: human:requirements',
    '',
    '**Verdict: APPROVED** · 0 blockers · mode heavy',
    '',
  ].join('\n');
  await withSpec({ review }, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir)]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.deepEqual(result, { outcome: 'done' });
    const guard = guardEvents(readEvents(spec.root), 'task-review')[0];
    assert.equal(guard.ok, true);
    assert.equal(guard.round, 2);
    assert.equal(checkOf(guard, 'review-round-appended').ok, true);
  });
});

test('done by script: a missing doneAt evidence record blocks task-done', async () => {
  await withSpec({}, async (spec) => {
    const git = makeGit();
    const cli = makeCli(spec.specDir, { done: { exitCode: 0, evidence: false } });
    const runRole = makeRunRole([workerOk(git), reviewerTurn(spec.specDir)]);
    const { result } = await runEngine(spec, { cli, runRole, git, runCommand: makeRunCommand([]) });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'task-done:evidence-present');
    const guard = guardEvents(readEvents(spec.root), 'task-done')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'evidence-present').ok, false);
    assert.equal(checkOf(guard, 'done-marker').ok, true);
  });
});

test('claimed task on entry blocks with claimed-task before any step', async () => {
  const tasks = ['- [~] 1. Claimed already', '  - Files: `src/a.js`', '  - _Verify: `node --test test/a.test.js`', ''].join('\n');
  await withSpec({ status: 'approved', tasks }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runRole = makeRunRole([]);
    const runCommand = makeRunCommand([]);
    const { result } = await runEngine(spec, { cli, runRole, runCommand });
    assert.deepEqual(result, { outcome: 'blocked', reason: 'claimed-task' });
    assert.equal(cli.calls.length, 0);
    assert.equal(runRole.calls.length, 0);
    assert.equal(runCommand.calls.length, 0);
    assert.deepEqual(readEvents(spec.root), []);
  });
});

test('manual task blocks with manual-task', async () => {
  const tasks = ['- [ ] 1. [M] Manual step', '  - Files: `src/a.js`', '  - _Verify: `node --test test/a.test.js`', ''].join('\n');
  await withSpec({ tasks }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]) });
    assert.deepEqual(result, { outcome: 'blocked', reason: 'manual-task' });
    assert.equal(cli.calls.length, 0);
  });
});

test('no ready task blocks with the open task numbers', async () => {
  const tasks = [
    '- [ ] 1. Waiting on nothing defined',
    '  - Files: `src/a.js`',
    '  - _Verify: `node --test test/a.test.js`',
    '  - _BlockedBy: 9',
    '',
  ].join('\n');
  await withSpec({ tasks }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]) });
    assert.deepEqual(result, { outcome: 'blocked', reason: 'no-ready-task:1' });
    assert.equal(cli.calls.length, 0);
  });
});

test('closing verify falls back to the first declared Verification command', async () => {
  const architecture = [
    '# Architecture',
    '',
    '## Verification',
    '',
    '```bash',
    'node --test test/all.js',
    '```',
    '',
  ].join('\n');
  await withSpec({ tasks: DONE_TASK, architecture }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const { result } = await runEngine(spec, {
      cli, runRole: makeRunRole([]), runCommand, config: makeConfig({ verify: undefined }),
    });
    assert.deepEqual(result, { outcome: 'done' });
    const guard = guardEvents(readEvents(spec.root), 'closing-verify')[0];
    assert.deepEqual(guard.argv, ['node', '--test', 'test/all.js']);
    assert.equal(guard.ok, true);
  });
});

test('closing verify missing command blocks closing-verify-declared', async () => {
  await withSpec({ tasks: DONE_TASK }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const runRole = makeRunRole([]);
    const { result } = await runEngine(spec, {
      cli, runRole, runCommand, config: makeConfig({ verify: undefined }),
    });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'closing-verify:closing-verify-declared,closing-verify-green,output-hash');
    assert.equal(runCommand.calls.length, 0);
    assert.equal(cli.calls.length, 0);
    const guard = guardEvents(readEvents(spec.root), 'closing-verify')[0];
    assert.equal(guard.ok, false);
    assert.equal(checkOf(guard, 'closing-verify-declared').ok, false);
    assert.deepEqual(guard.argv, []);
  });
});

test('closing verify red blocks closing-verify-green with argv, exit, duration and hash', async () => {
  await withSpec({ tasks: DONE_TASK }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([{ exitCode: 1, stdout: 'close-out', stderr: 'close-err', durationMs: 6 }]);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]), runCommand });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'closing-verify:closing-verify-green');
    const guard = guardEvents(readEvents(spec.root), 'closing-verify')[0];
    assert.equal(guard.ok, false);
    assert.deepEqual(guard.argv, CLOSING_ARGV);
    assert.equal(guard.exit, 1);
    assert.equal(guard.durationMs, 6);
    assert.equal(guard.outputHash, outputHash('close-out', 'close-err'));
    assert.equal(checkOf(guard, 'closing-verify-declared').ok, true);
    assert.equal(checkOf(guard, 'closing-verify-green').ok, false);
    assert.equal(checkOf(guard, 'output-hash').ok, true);
    assert.equal(cli.calls.length, 0);
  });
});

test('close boundary: status done is recorded by close, guard precedes spec_closed and ship is never called', async () => {
  await withSpec({ tasks: DONE_TASK }, async (spec) => {
    const cli = makeCli(spec.specDir);
    const runCommand = makeRunCommand([]);
    const { result } = await runEngine(spec, { cli, runRole: makeRunRole([]), runCommand });
    assert.deepEqual(result, { outcome: 'done' });
    const events = readEvents(spec.root);
    const closeGuards = guardEvents(events, 'close');
    assert.equal(closeGuards.length, 1);
    assert.equal(closeGuards[0].ok, true);
    assert.deepEqual(
      closeGuards[0].checks.map((entry) => entry.id),
      ['check-exit-zero', 'critical-zero', 'warnings-policy', 'close-recorded'],
    );
    assert.ok(closeGuards[0].checks.every((entry) => entry.ok === true));
    const index = events.findIndex((event) => event.event === 'spec_closed');
    assert.ok(index > 0);
    assert.equal(events[index - 1].event, 'guard');
    assert.equal(events[index - 1].step, 'close');
    assert.equal(events[index - 1].ok, true);
    assert.deepEqual(cli.calls.map((args) => args[0]), ['check', 'close']);
    assert.equal(cli.calls.some((args) => args[0] === 'ship'), false);
    assert.equal(readFileSync(path.join(spec.specDir, 'intent.md'), 'utf8').includes('status: done'), true);
  });
});

test('close boundary: KIND_UNDERSTATED only is ignored through the shared predicate; a real critical still blocks', async () => {
  await withSpec({ tasks: DONE_TASK }, async (spec) => {
    const baseCli = makeCli(spec.specDir);
    const checkWith = (findings) => async (args) => {
      if (args[0] === 'check') {
        const critical = findings.filter((finding) => finding.severity === 'critical').length;
        return {
          exitCode: critical > 0 ? 1 : 0,
          stdout: '',
          stderr: '',
          json: {
            event: 'report',
            report: {
              summary: { specs: 1, critical, warn: 0, info: 0 },
              checked: [{ spec: `specs/${SLUG}`, findings }],
            },
          },
        };
      }
      return baseCli(args);
    };
    const ignoredCli = checkWith([{
      code: 'KIND_UNDERSTATED', severity: 'critical', file: 'brief.md', line: null,
      message: 'light declared while triggers fired: breadth',
    }]);
    const { result } = await runEngine(spec, {
      cli: ignoredCli, runRole: makeRunRole([]), runCommand: makeRunCommand([]),
    });
    assert.equal(result.outcome, 'done');
    const closeGuards = guardEvents(readEvents(spec.root), 'close');
    assert.equal(closeGuards.length, 1);
    assert.equal(closeGuards[0].ok, true);
    assert.equal(checkOf(closeGuards[0], 'check-exit-zero').ok, true);
    assert.equal(checkOf(closeGuards[0], 'critical-zero').ok, true);
    assert.equal(checkOf(closeGuards[0], 'close-recorded').ok, true);
    assert.equal(baseCli.calls.some((args) => args[0] === 'close'), true);
  });

  await withSpec({ tasks: DONE_TASK }, async (spec) => {
    const baseCli = makeCli(spec.specDir);
    const blockingCli = async (args) => {
      if (args[0] === 'check') {
        return {
          exitCode: 1,
          stdout: '',
          stderr: '',
          json: {
            event: 'report',
            report: {
              summary: { specs: 1, critical: 1, warn: 0, info: 0 },
              checked: [{
                spec: `specs/${SLUG}`,
                findings: [{
                  code: 'FACT_CITATION_UNRESOLVED', severity: 'critical', file: 'intent.md', line: 4,
                  message: 'the cited file is missing',
                }],
              }],
            },
          },
        };
      }
      return baseCli(args);
    };
    const { result } = await runEngine(spec, {
      cli: blockingCli, runRole: makeRunRole([]), runCommand: makeRunCommand([]),
    });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /^close:check-exit-zero,critical-zero|^close:critical-zero|close:/);
    assert.equal(baseCli.calls.some((args) => args[0] === 'close'), false);
  });
});

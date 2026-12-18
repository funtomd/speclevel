// The flow role runner contract: fresh and resume argv, the flow environment and prompt file,
// role result validation and the session-continuity refusal.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { expandResumeArgv, runRoleTurn, validateRoleResult } from '../../src/orchestration/flow-roles.js';
import { roleArgv } from '../../src/orchestration/runner.js';

const FAKE = `import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
if (env.CAPTURE) writeFileSync(env.CAPTURE, JSON.stringify({
  argv: process.argv.slice(2), spec: env.SPECLEVEL_SPEC ?? null, role: env.SPECLEVEL_ROLE ?? null,
  task: Object.hasOwn(env, 'SPECLEVEL_TASK') ? env.SPECLEVEL_TASK : null,
  hasTask: Object.hasOwn(env, 'SPECLEVEL_TASK'), attempt: env.SPECLEVEL_ATTEMPT ?? null,
  base: env.SPECLEVEL_BASE ?? null,
  session: Object.hasOwn(env, 'SPECLEVEL_SESSION') ? env.SPECLEVEL_SESSION : null,
  hasSession: Object.hasOwn(env, 'SPECLEVEL_SESSION'), result: env.SPECLEVEL_RESULT ?? null,
  promptFile: env.SPECLEVEL_PROMPT_FILE ?? null,
  prompt: env.SPECLEVEL_PROMPT_FILE ? readFileSync(env.SPECLEVEL_PROMPT_FILE, 'utf8') : null,
}));
const mode = env.FAKE_MODE ?? 'ok';
if (mode === 'write') writeFileSync(env.SPECLEVEL_RESULT, env.FAKE_RESULT, 'utf8');
if (mode === 'bad-json') writeFileSync(env.SPECLEVEL_RESULT, 'not json', 'utf8');
if (env.FAKE_EXIT && env.FAKE_EXIT !== '0') process.exit(Number(env.FAKE_EXIT));
`;

async function withDir(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-roles-'));
  try {
    const fakePath = path.join(dir, 'fake.mjs');
    writeFileSync(fakePath, FAKE, 'utf8');
    return await body(dir, fakePath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fakeRole(fakePath, dir, extraEnv = {}, extra = {}) {
  return {
    runner: 'command',
    command: [process.execPath, fakePath],
    env: { CAPTURE: path.join(dir, 'capture.json'), ...extraEnv },
    timeoutSec: 10,
    ...extra,
  };
}

function turnOpts(dir, role, roleName, extra = {}) {
  return { projectRoot: dir, spec: 'demo-spec', role, roleName, promptText: 'p', attempt: 1, base: 'claim1', ...extra };
}

function check(turn, id) {
  return turn.checks.find((entry) => entry.id === id);
}

test('fresh session: spawns command with contract env, prompt file and copies the result session', async () => {
  await withDir(async (dir, fakePath) => {
    const role = fakeRole(fakePath, dir, {
      FAKE_MODE: 'write',
      FAKE_RESULT: JSON.stringify({ session: 'ses_fresh_1', summary: 'wrote the stage' }),
    });
    const turn = await runRoleTurn(turnOpts(dir, role, 'author', {
      promptText: '# prompt\nwrite the stage', attempt: 2,
    }));
    assert.equal(turn.ok, true, JSON.stringify(turn.checks));
    assert.equal(turn.exit, 0);
    assert.equal(turn.timedOut, false);
    assert.equal(turn.session, 'ses_fresh_1');
    assert.deepEqual(turn.result, { session: 'ses_fresh_1', summary: 'wrote the stage' });
    assert.equal(check(turn, 'turn-exit').ok, true);
    assert.equal(check(turn, 'session-continuity').ok, true);
    assert.equal(typeof turn.durationMs, 'number');
    assert.equal(typeof turn.stdout, 'string');
    assert.equal(typeof turn.stderr, 'string');

    const seen = JSON.parse(readFileSync(path.join(dir, 'capture.json'), 'utf8'));
    assert.deepEqual(seen.argv, []);
    assert.equal(seen.spec, 'demo-spec');
    assert.equal(seen.role, 'author');
    assert.equal(seen.hasTask, false);
    assert.equal(seen.attempt, '2');
    assert.equal(seen.base, 'claim1');
    assert.equal(seen.hasSession, false);
    assert.equal(seen.prompt, '# prompt\nwrite the stage');
    assert.equal(path.isAbsolute(seen.result), true);
    assert.equal(path.isAbsolute(seen.promptFile), true);
    assert.equal(existsSync(seen.result), false);
    assert.equal(existsSync(seen.promptFile), false);
  });
});

test('fresh session worker turn sets SPECLEVEL_TASK and default SPECLEVEL_BASE to HEAD', async () => {
  await withDir(async (dir, fakePath) => {
    const git = (args) => {
      const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    git(['init', '-q']);
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'base']);
    const head = git(['rev-parse', 'HEAD']);
    const role = fakeRole(fakePath, dir, {
      FAKE_MODE: 'write',
      FAKE_RESULT: JSON.stringify({
        commit: 'abcdef1', tests: [{ command: 'node --test', exit: 0 }], summary: 'done', session: 'ses_worker_1',
      }),
    });
    const turn = await runRoleTurn(turnOpts(dir, role, 'worker', { task: 4, base: undefined }));
    assert.equal(turn.ok, true, JSON.stringify(turn.checks));
    assert.equal(turn.session, 'ses_worker_1');
    assert.equal(turn.result.commit, 'abcdef1');
    const seen = JSON.parse(readFileSync(path.join(dir, 'capture.json'), 'utf8'));
    assert.equal(seen.role, 'worker');
    assert.equal(seen.hasTask, true);
    assert.equal(seen.task, '4');
    assert.equal(seen.base, head);
  });
});

test('resume turn expands {session} in resumeCommand and sets SPECLEVEL_SESSION (session-continuity)', async () => {
  await withDir(async (dir, fakePath) => {
    const role = fakeRole(fakePath, dir, {
      FAKE_MODE: 'write',
      FAKE_RESULT: JSON.stringify({ session: 'ses_next', summary: 'fixed' }),
    }, {
      model: 'model-x',
      agent: 'author-agent',
      resumeCommand: [process.execPath, fakePath, '--resume', '{session}', '--model', '{model}', '--agent', '{agent}'],
    });
    const turn = await runRoleTurn(turnOpts(dir, role, 'author', {
      promptText: 'fix findings', attempt: 3, resume: true, session: 'ses_prev',
    }));
    assert.equal(turn.ok, true, JSON.stringify(turn.checks));
    assert.equal(turn.session, 'ses_next');
    assert.equal(check(turn, 'session-continuity').ok, true);
    const seen = JSON.parse(readFileSync(path.join(dir, 'capture.json'), 'utf8'));
    assert.deepEqual(seen.argv, ['--resume', 'ses_prev', '--model', 'model-x', '--agent', 'author-agent']);
    assert.equal(seen.hasSession, true);
    assert.equal(seen.session, 'ses_prev');
    assert.equal(seen.prompt, 'fix findings');
  });
});

test('flow role spawn passes windowsShim so a .cmd role command runs through cmd.exe', { skip: process.platform !== 'win32' }, async () => {
  await withDir(async (dir, fakePath) => {
    const shim = path.join(dir, 'fake-role.cmd');
    writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${fakePath}" %*\r\n`);
    const role = {
      runner: 'command',
      command: [shim],
      env: {
        CAPTURE: path.join(dir, 'capture.json'),
        FAKE_MODE: 'write',
        FAKE_RESULT: JSON.stringify({ session: 'ses_shim_1', summary: 'ran through the shim' }),
      },
      timeoutSec: 10,
    };
    const turn = await runRoleTurn(turnOpts(dir, role, 'author'));
    assert.equal(turn.ok, true, JSON.stringify(turn.checks));
    assert.equal(turn.exit, 0);
    assert.equal(turn.session, 'ses_shim_1');
  });
});

test('session-continuity fails without spawning when a resume has no prior session', async () => {
  await withDir(async (dir, fakePath) => {
    const role = fakeRole(fakePath, dir, {
      FAKE_MODE: 'write', FAKE_RESULT: JSON.stringify({ session: 'ses_x', summary: 'x' }),
    }, { resumeCommand: [process.execPath, fakePath, '--resume', '{session}'] });
    const turn = await runRoleTurn(turnOpts(dir, role, 'author', { attempt: 2, resume: true }));
    assert.equal(turn.ok, false);
    assert.equal(check(turn, 'session-continuity').ok, false);
    assert.equal(check(turn, 'turn-exit').ok, false);
    assert.equal(turn.exit, null);
    assert.equal(turn.session, null);
    assert.equal(existsSync(path.join(dir, 'capture.json')), false);
  });
});

test('session-continuity fails without spawning when resumeCommand is missing or lacks {session}', async () => {
  await withDir(async (dir, fakePath) => {
    const role = fakeRole(fakePath, dir, {
      FAKE_MODE: 'write', FAKE_RESULT: JSON.stringify({ session: 'ses_x', summary: 'x' }),
    });
    const missing = await runRoleTurn(turnOpts(dir, role, 'author', { attempt: 2, resume: true, session: 'ses_prev' }));
    assert.equal(missing.ok, false);
    assert.equal(check(missing, 'session-continuity').ok, false);
    assert.equal(check(missing, 'turn-exit').ok, false);
    assert.equal(missing.exit, null);
    assert.equal(existsSync(path.join(dir, 'capture.json')), false);
  });
  const withoutSession = expandResumeArgv({ runner: 'command', command: ['cli'], resumeCommand: ['cli', '--resume'] }, 'ses_prev');
  assert.match(withoutSession.reason, /\{session\}/);
  const embedded = expandResumeArgv({ runner: 'command', command: ['cli'], resumeCommand: ['cli', '--resume={session}'] }, 'ses_prev');
  assert.match(embedded.reason, /whole argv item/);
});

test('turn-exit fails on non-zero exit, missing result file and invalid JSON', async () => {
  await withDir(async (dir, fakePath) => {
    const valid = JSON.stringify({ session: 'ses_x', summary: 'ok' });
    const nonZero = await runRoleTurn(turnOpts(dir, fakeRole(fakePath, dir, { FAKE_MODE: 'write', FAKE_RESULT: valid, FAKE_EXIT: '3' }), 'author'));
    assert.equal(nonZero.ok, false);
    assert.equal(nonZero.exit, 3);
    assert.equal(nonZero.result, null);
    assert.equal(check(nonZero, 'turn-exit').ok, false);

    const missing = await runRoleTurn(turnOpts(dir, fakeRole(fakePath, dir, { FAKE_MODE: 'ok' }), 'author'));
    assert.equal(missing.ok, false);
    assert.equal(check(missing, 'turn-exit').ok, false);
    assert.match(check(missing, 'turn-exit').reason, /not written/);

    const badJson = await runRoleTurn(turnOpts(dir, fakeRole(fakePath, dir, { FAKE_MODE: 'bad-json' }), 'author'));
    assert.equal(badJson.ok, false);
    assert.equal(check(badJson, 'turn-exit').ok, false);
    assert.match(check(badJson, 'turn-exit').reason, /invalid/);
  });
});

test('turn-exit fails for every wrong result shape and for a failing worker test entry', async () => {
  const cases = [
    ['author', { summary: 5 }],
    ['author', { summary: 'ok', session: '' }],
    ['author', []],
    ['worker', { commit: 'xyz', tests: [], summary: 's' }],
    ['worker', { commit: 'abcdef0', tests: 'nope', summary: 's' }],
    ['worker', { commit: 'abcdef0', tests: [{ command: 'node --test', exit: 1 }], summary: 's' }],
    ['worker', { commit: 'abcdef0', tests: [{ command: 5, exit: 0 }], summary: 's' }],
    ['worker', { commit: 'abcdef0', tests: [{ command: 'node --test', exit: 0 }], summary: 7 }],
    ['reviewer', { verdict: 'MAYBE', blockers: 0, reviewer: 'r', summary: 's' }],
    ['reviewer', { verdict: 'APPROVED', blockers: -1, reviewer: 'r', summary: 's' }],
    ['reviewer', { verdict: 'APPROVED', blockers: 1.5, reviewer: 'r', summary: 's' }],
    ['reviewer', { verdict: 'APPROVED', blockers: 0, reviewer: '', summary: 's' }],
    ['reviewer', { verdict: 'APPROVED', blockers: 0, reviewer: 'r', summary: 's', session: 5 }],
  ];
  await withDir(async (dir, fakePath) => {
    for (const [roleName, value] of cases) {
      const role = fakeRole(fakePath, dir, { FAKE_MODE: 'write', FAKE_RESULT: JSON.stringify(value) });
      const turn = await runRoleTurn(turnOpts(dir, role, roleName));
      assert.equal(turn.ok, false, `${roleName} ${JSON.stringify(value)}`);
      assert.equal(check(turn, 'turn-exit').ok, false, `${roleName} ${JSON.stringify(value)}`);
      assert.equal(turn.result, null);
    }
  });
  assert.equal(validateRoleResult('author', { session: 'ses_1', summary: 'x' }).ok, true);
  assert.equal(validateRoleResult('worker', { commit: 'abcdef0', tests: [{ command: 't', exit: 0 }], summary: 's', session: 'ses_1' }).ok, true);
  assert.equal(validateRoleResult('reviewer', { verdict: 'APPROVED', blockers: 0, reviewer: 'gate', summary: 'ok' }).ok, true);
  assert.equal(validateRoleResult('reviewer', { verdict: 'CHANGES REQUESTED', blockers: 2, reviewer: 'gate', summary: 'no' }).ok, true);
});

test('V4 reviewer result without blockers validates and derives blockers from findings', async () => {
  const approved = {
    verdict: 'APPROVED',
    reviewer: 'rev-v4',
    summary: 'the implementation matches the specification',
    findings: [],
    testsReviewed: ['test/a.test.js'],
    session: 'ses_review_v4',
  };
  const changes = {
    verdict: 'CHANGES REQUESTED',
    reviewer: 'rev-v4',
    summary: 'one blocker remains',
    findings: [{ id: 'F1', severity: 'blocker', file: 'src/a.js', line: 3, message: 'bad input' }],
    testsReviewed: ['test/a.test.js'],
  };
  assert.deepEqual(validateRoleResult('reviewer', approved), { ok: true, reason: null });
  assert.deepEqual(validateRoleResult('reviewer', changes), { ok: true, reason: null });

  const invalid = [
    { ...approved, findings: [{ id: 'F1', severity: 'blocker', file: 'src/a.js', line: 3, message: 'bad' }] },
    { ...approved, blockers: 1 },
    { ...changes, findings: [], blockers: 0 },
    { ...changes, findings: [], blockers: undefined },
    { ...changes, findings: 'nope' },
    { ...changes, findings: ['not-an-object'] },
    { verdict: 'APPROVED', reviewer: 'rev-v4', summary: 'ok' },
  ];
  for (const value of invalid) {
    assert.equal(validateRoleResult('reviewer', value).ok, false, JSON.stringify(value));
  }

  await withDir(async (dir, fakePath) => {
    const first = await runRoleTurn(turnOpts(dir, fakeRole(fakePath, dir, {
      FAKE_MODE: 'write', FAKE_RESULT: JSON.stringify(approved),
    }), 'reviewer'));
    assert.equal(first.ok, true, JSON.stringify(first.checks));
    assert.equal(first.session, 'ses_review_v4');
    assert.equal(first.result.verdict, 'APPROVED');
    assert.equal(first.result.blockers, 0, 'the blocker count is derived from findings');

    const second = await runRoleTurn(turnOpts(dir, fakeRole(fakePath, dir, {
      FAKE_MODE: 'write', FAKE_RESULT: JSON.stringify(changes),
    }), 'reviewer'));
    assert.equal(second.ok, true, JSON.stringify(second.checks));
    assert.equal(second.result.verdict, 'CHANGES REQUESTED');
    assert.equal(second.result.blockers, 1, 'the blocker finding is counted');
  });
});

test('a timed-out role turn fails turn-exit and kills the process tree through the runner', async () => {
  await withDir(async (dir) => {
    const pidFile = path.join(dir, 'child.pid');
    const script = path.join(dir, 'hang.mjs');
    writeFileSync(script, `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'ignore' });
writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
setTimeout(() => {}, 10000);
`, 'utf8');
    const role = { runner: 'command', command: [process.execPath, script], env: {}, timeoutSec: 0.8 };
    const turn = await runRoleTurn(turnOpts(dir, role, 'author'));
    assert.equal(turn.timedOut, true);
    assert.equal(turn.ok, false);
    assert.ok(turn.exit === null || turn.exit !== 0);
    assert.equal(check(turn, 'turn-exit').ok, false);
    assert.match(check(turn, 'turn-exit').reason, /timed out/);
    assert.ok(turn.durationMs < 5000);

    await new Promise((resolve) => setTimeout(resolve, 200));
    const childPid = Number(readFileSync(pidFile, 'utf8'));
    assert.ok(Number.isInteger(childPid) && childPid > 0);
    let alive = true;
    for (let index = 0; index < 30; index += 1) {
      try {
        process.kill(childPid, 0);
      } catch {
        alive = false;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (alive) {
      try {
        process.kill(childPid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    assert.equal(alive, false, 'the child process should be killed with the tree');
  });
});

test('the built-in opencode role builds its argv from the package adapter without a path in config', () => {
  const role = { runner: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', agent: 'speclevel-worker' };
  const command = roleArgv(role, 'command');
  assert.equal(command[0], process.execPath);
  assert.ok(command[1].endsWith(path.join('assets', 'adapters', 'opencode-exec.mjs')));
  assert.deepEqual(command.slice(2), ['--model', 'opencode-go/deepseek-v4.1-flash', '--agent', 'speclevel-worker']);
  const resumed = expandResumeArgv(role, 'ses_abc');
  assert.deepEqual(resumed.argv.slice(-2), ['--session', 'ses_abc']);
  assert.equal(resumed.argv[1], command[1]);
});

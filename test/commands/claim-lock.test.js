// The bookkeeping lock: concurrent claim processes serialise their read-modify-write+commit, a
// refusal releases the lock, and a held or stale lock times out instead of being stolen.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../../test-support/cli.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const TASKS = `# Tasks: demo

- [ ] 1. First task
- [x] 2. Finished task
- [ ] 3. [M] Manual step
- [ ] 4. Second open task
`;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function withRepo(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-lock-'));
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    git(dir, ['config', 'gc.auto', '0']);
    git(dir, ['config', 'maintenance.auto', 'false']);
    mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
    writeFileSync(path.join(dir, '.gitignore'), '.speclevel/\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'initial']);
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cli(dir, args, env = {}) {
  const result = runCli([...args, '--dir', dir], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '', ...env },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

function spawnCli(dir, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args, '--dir', dir], {
      cwd: dir,
      env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolve({ status: null, stdout, stderr: String(error) }));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function lockFile(dir) {
  return path.join(dir, '.git', 'speclevel-bookkeeping.lock');
}

cases("the bookkeeping lock serialises writers and is always released (+2)", {
  "two parallel child processes claim two tasks at once and both commits land": async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-lock-'));
    try {
      git(dir, ['init', '-q']);
      git(dir, ['config', 'core.autocrlf', 'false']);
      git(dir, ['config', 'commit.gpgsign', 'false']);
      git(dir, ['config', 'gc.auto', '0']);
      git(dir, ['config', 'maintenance.auto', 'false']);
      mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
      writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
      writeFileSync(path.join(dir, '.gitignore'), '.speclevel/\n');
      git(dir, ['add', '-A']);
      git(dir, ['commit', '-q', '-m', 'initial']);

      const results = await Promise.all([
        spawnCli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']),
        spawnCli(dir, ['claim', 'demo', '4', '--owner', 'agent-2']),
      ]);

      for (const result of results) {
        assert.equal(result.status, 0, result.stderr);
      }
      const tasks = readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8');
      assert.match(tasks, /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
      assert.match(tasks, /^- \[~\] 4\. Second open task <!-- owner: agent-2 -->$/m);
      assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'evidence', '1.json')), true);
      assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'evidence', '4.json')), true);
      assert.equal(git(dir, ['status', '--porcelain']), '', 'both claims were committed');
      assert.deepEqual(
        git(dir, ['ls-files', 'specs/demo/evidence']).split('\n').filter((line) => line !== '').sort(),
        ['specs/demo/evidence/1.json', 'specs/demo/evidence/4.json'],
      );
      assert.equal(existsSync(lockFile(dir)), false, 'the lock is removed after the last writer');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a sequential refusal releases the lock so the next command works": () => {
    withRepo((dir) => {
      const refused = cli(dir, ['claim', 'demo', '2', '--owner', 'agent-1']);

      assert.equal(refused.status, 1, refused.stderr);
      assert.match(refused.stderr, /^E_TASK_STATE: /m);
      assert.equal(existsSync(lockFile(dir)), false, 'refusal releases the lock');

      const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(claimed.status, 0, claimed.stderr);
      assert.equal(existsSync(lockFile(dir)), false);
    });
  },
  "a held stale lock times out with E_LOCK_TIMEOUT and is reported, not stolen": () => {
    withRepo((dir) => {
      const file = lockFile(dir);
      writeFileSync(file, `${JSON.stringify({ pid: 999999, at: '2026-01-01T00:00:00.000Z' })}\n`);
      const old = new Date(Date.now() - 10 * 60 * 1000);
      utimesSync(file, old, old);

      const result = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1'], {
        SPECLEVEL_LOCK_TIMEOUT_MS: '150',
      });

      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, /^E_LOCK_TIMEOUT: /m);
      assert.match(result.stderr, /stale/);
      assert.equal(existsSync(file), true, 'a stale lock is reported and left in place');
      assert.match(readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8'), /^- \[ \] 1\./m);

      rmSync(file, { force: true });
      const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']);
      assert.equal(claimed.status, 0, claimed.stderr);
    });
  },
});

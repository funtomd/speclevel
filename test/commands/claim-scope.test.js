// Evidence comes from the task's declared write set: a changed path outside `Files:`, `Outputs:`
// and `Modifies:` is E_SCOPE_VIOLATION unless another in-flight task declared it; a legacy task
// without a declared write set keeps recording every changed path.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCli } from '../../test-support/cli.js';

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const SINGLE_SCOPED_TASK = `# Tasks: demo

- [ ] 1. First task
  - Files: \`src/a.js\`
  - Outputs: \`src/a.js\`
`;

const SCOPED_TASKS = `# Tasks: demo

- [ ] 1. First task
  - Files: \`src/a.js\`
  - Outputs: \`src/a.js\`

- [ ] 2. Second task
  - Files: \`src/b.js\`
  - Outputs: \`src/b.js\`
`;

const LEGACY_TASKS = `# Tasks: demo

- [ ] 1. First task
- [ ] 2. Second task
`;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

const MANAGED_BLOCK = [
  '# speclevel: start',
  'specs/*/.run.json',
  'specs/*/.run.jsonl',
  '.speclevel/history.jsonl',
  '.speclevel/runs/',
  '.speclevel/orchestration.json',
  '# speclevel: end',
  '',
].join('\n');

function withRepo(tasks, body, gitignore = '.speclevel/\n') {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-scope-'));
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    git(dir, ['config', 'gc.auto', '0']);
    git(dir, ['config', 'maintenance.auto', 'false']);
    mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);
    writeFileSync(path.join(dir, '.gitignore'), gitignore);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'initial']);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cli(dir, args) {
  const result = runCli([...args, '--dir', dir], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

function tasksText(dir) {
  return readFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), 'utf8');
}

function recordFile(dir, task) {
  return path.join(dir, 'specs', 'demo', 'evidence', `${task}.json`);
}

function record(dir, task) {
  return JSON.parse(readFileSync(recordFile(dir, task), 'utf8'));
}

function snapshot(dir, task) {
  const file = recordFile(dir, task);
  return {
    head: git(dir, ['rev-parse', 'HEAD']),
    tasks: tasksText(dir),
    record: existsSync(file) ? readFileSync(file, 'utf8') : null,
  };
}

function writeWork(dir, files) {
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  for (const file of files) {
    writeFileSync(path.join(dir, file), `export const value = '${file}';\n`);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'the work']);
}

cases("done refuses a changed path outside the task's declared write set (+2)", {
  "a task declaring Files: src/a.js that changes src/a.js and src/b.js is refused with E_SCOPE_VIOLATION": () => {
    withRepo(SINGLE_SCOPED_TASK, (dir) => {
      assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
      writeWork(dir, ['src/a.js', 'src/b.js']);
      const before = snapshot(dir, '1');

      const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_SCOPE_VIOLATION: /m);
      assert.match(result.stderr, /src\/b\.js/);
      assert.doesNotMatch(result.stderr, /src\/a\.js/, 'the declared path is not named as offending');
      assert.deepEqual(snapshot(dir, '1'), before, 'a refusal writes no evidence and moves no marker');
      assert.equal(git(dir, ['status', '--porcelain']), '', 'nothing is left uncommitted or dirty');
      assert.equal(existsSync(path.join(dir, '.git', 'speclevel-bookkeeping.lock')), false);
    });
  },
  "a path another in-flight task declared is foreign: excluded from files and not a refusal": () => {
    withRepo(SCOPED_TASKS, (dir) => {
      assert.equal(cli(dir, ['claim', 'demo', '2', '--owner', 'agent-2']).status, 0);
      assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
      writeWork(dir, ['src/a.js', 'src/b.js']);

      const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(result.status, 0, result.stderr);
      const done = record(dir, '1');
      assert.deepEqual(done.files, ['src/a.js']);
      assert.deepEqual(done.commitPaths, ['src/a.js', 'src/b.js']);
      assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
      assert.match(tasksText(dir), /^- \[~\] 2\. Second task <!-- owner: agent-2 -->$/m);
      assert.equal(record(dir, '2').doneAt, null, 'the in-flight sibling is untouched');
    });
  },
  "a legacy task without Files/Outputs keeps recording every changed path": () => {
    withRepo(LEGACY_TASKS, (dir) => {
      assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
      writeWork(dir, ['src/a.js', 'src/b.js']);

      const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(result.status, 0, result.stderr);
      const done = record(dir, '1');
      assert.deepEqual(done.files, ['src/a.js', 'src/b.js']);
      assert.deepEqual(done.commitPaths, ['src/a.js', 'src/b.js']);
    });
  },
});

function writeIgnoredToolFiles(dir) {
  mkdirSync(path.join(dir, '.speclevel', 'runs'), { recursive: true });
  writeFileSync(path.join(dir, '.speclevel', 'orchestration.json'), '{"version":1}\n');
  writeFileSync(path.join(dir, '.speclevel', 'runs', '2026-01-01-run.jsonl'), '{"event":"run_started"}\n');
}

cases("ignored tool files stay out of done evidence", {
  "a scoped task succeeds with untracked ignored orchestration config and run logs present": () => {
    withRepo(SINGLE_SCOPED_TASK, (dir) => {
      writeIgnoredToolFiles(dir);
      assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
      writeWork(dir, ['src/a.js']);

      const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(result.status, 0, result.stderr);
      const done = record(dir, '1');
      assert.deepEqual(done.files, ['src/a.js']);
      assert.equal(done.files.some((file) => file.startsWith('.speclevel/')), false);
    }, MANAGED_BLOCK);
  },
  "a legacy task evidence excludes ignored orchestration config and run logs": () => {
    withRepo(LEGACY_TASKS, (dir) => {
      writeIgnoredToolFiles(dir);
      assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
      writeWork(dir, ['src/a.js']);

      const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

      assert.equal(result.status, 0, result.stderr);
      const done = record(dir, '1');
      assert.deepEqual(done.files, ['src/a.js']);
      assert.deepEqual(done.commitPaths, ['src/a.js']);
    }, MANAGED_BLOCK);
  },
});

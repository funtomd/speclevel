// The runner contract: direct spawn with a timeout kill, the attempt environment, and result
// validation against a real small git repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  declaredWriteSet, prepareAttempt, resolveWindowsExecutable, roleArgv, runCommand, validateResult,
} from '../../src/orchestration/runner.js';

function git(cwd, args) {
  const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
  });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function withRepo(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-orch-runner-'));
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'base']);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function commitFile(dir, file, text, message = 'change') {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
  git(dir, ['add', '--', file]);
  git(dir, ['commit', '-q', '-m', message]);
  return git(dir, ['rev-parse', 'HEAD']);
}

test('runCommand spawns argv directly, captures output and reports the exit code', async () => {
  const ok = await runCommand({
    argv: [process.execPath, '-e', 'process.stdout.write("hi"); process.exit(0)'],
    cwd: process.cwd(),
    env: process.env,
    timeoutSec: 10,
  });
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.timedOut, false);
  assert.equal(ok.stdout, 'hi');
  assert.equal(ok.spawnError, null);

  const bad = await runCommand({
    argv: [process.execPath, '-e', 'process.exit(3)'],
    cwd: process.cwd(),
    env: process.env,
    timeoutSec: 10,
  });
  assert.equal(bad.exitCode, 3);

  const missing = await runCommand({
    argv: ['speclevel-no-such-binary-xyz'],
    cwd: process.cwd(),
    env: process.env,
    timeoutSec: 10,
  });
  assert.notEqual(missing.spawnError, null);
});

test('runCommand enforces the timeout with a process-tree kill', async () => {
  const result = await runCommand({
    argv: [process.execPath, '-e', 'setTimeout(() => {}, 10000)'],
    cwd: process.cwd(),
    env: process.env,
    timeoutSec: 0.4,
  });
  assert.equal(result.timedOut, true);
  assert.ok(result.durationMs < 5000);
});

async function withShimDir(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-windows-shim-'));
  try {
    const echo = path.join(dir, 'echoargs.js');
    writeFileSync(echo, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
    const cmdShim = path.join(dir, 'echo.cmd');
    const batShim = path.join(dir, 'echo.bat');
    const line = `@echo off\r\n"${process.execPath}" "${echo}" %*\r\n`;
    writeFileSync(cmdShim, line);
    writeFileSync(batShim, line);
    return await body({ dir, echo, cmdShim, batShim });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('runCommand windows cmd shim: .cmd and .bat echo every argument verbatim', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ cmdShim, batShim }) => {
    const args = [
      'a b', 'q"uote', '%VAR%', '100% done', '!bang', '^caret', '&|<>', 'plain',
      'C:\\dir\\', 'a\\"b', 'x\\\\', '', 'he said "hi" ok',
    ];
    for (const shim of [cmdShim, batShim]) {
      const result = await runCommand({
        argv: [shim, ...args],
        cwd: process.cwd(),
        env: { ...process.env, VAR: 'expanded' },
        timeoutSec: 10,
        windowsShim: true,
      });
      assert.equal(result.spawnError, null, result.stderr);
      assert.equal(result.exitCode, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), args, `${path.extname(shim)}: ${result.stderr}`);
    }
  });
});

test('runCommand windows cmd shim: resolves a bare shim name through PATH and PATHEXT', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ dir }) => {
    const result = await runCommand({
      argv: ['echo', 'a b', '%VAR%'],
      cwd: process.cwd(),
      env: { ...process.env, PATH: `${dir};${process.env.PATH}`, PATHEXT: '.CMD;.BAT;.EXE' },
      timeoutSec: 10,
      windowsShim: true,
    });
    assert.equal(result.spawnError, null, result.stderr);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ['a b', '%VAR%']);
  });
});

test('resolveWindowsExecutable prefers .cmd/.bat shims when the command has no extension', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-windows-resolve-'));
  try {
    writeFileSync(path.join(dir, 'npm'), '#!/bin/sh\necho npm\n');
    writeFileSync(path.join(dir, 'npm.cmd'), '@echo off\r\n');
    writeFileSync(path.join(dir, 'only-shim.bat'), '@echo off\r\n');
    const env = { Path: dir, PATHEXT: '.com;.exe;.bat;.cmd' };
    assert.equal(resolveWindowsExecutable('npm', env, dir), path.join(dir, 'npm.cmd'));
    assert.equal(resolveWindowsExecutable('npm.cmd', env, dir), path.join(dir, 'npm.cmd'));
    assert.equal(resolveWindowsExecutable('./npm', env, dir), path.join(dir, 'npm.cmd'));
    assert.equal(resolveWindowsExecutable('only-shim', env, dir), path.join(dir, 'only-shim.bat'));
    writeFileSync(path.join(dir, 'tool.exe'), '');
    assert.equal(resolveWindowsExecutable('tool', env, dir), path.join(dir, 'tool.exe'));
    assert.equal(resolveWindowsExecutable('absent', env, dir), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runCommand windows cmd shim: bare npm resolves to npm.cmd even with an extensionless npm next to it', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ dir, echo }) => {
    writeFileSync(path.join(dir, 'npm'), '#!/bin/sh\necho not-a-windows-script\n');
    writeFileSync(path.join(dir, 'npm.cmd'), `@echo off\r\n"${process.execPath}" "${echo}" %*\r\n`);
    const result = await runCommand({
      argv: ['npm', 'a b'],
      cwd: process.cwd(),
      env: { ...process.env, PATH: `${dir};${process.env.PATH}`, PATHEXT: '.COM;.EXE;.BAT;.CMD' },
      timeoutSec: 10,
      windowsShim: true,
    });
    assert.equal(result.spawnError, null, result.stderr);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ['a b']);
  });
});

test('runCommand windows cmd shim: a relative shim path resolves in cwd and Path is found case-insensitively', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ dir }) => {
    const env = { ...process.env, PATHEXT: '.CMD;.BAT;.EXE' };
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path') {
        delete env[key];
      }
    }
    env.Path = `${dir};${process.env.PATH ?? ''}`;
    const relative = await runCommand({
      argv: ['.\\echo.cmd', 'a b'],
      cwd: dir,
      env,
      timeoutSec: 10,
      windowsShim: true,
    });
    assert.equal(relative.spawnError, null, relative.stderr);
    assert.equal(relative.exitCode, 0, relative.stderr);
    assert.deepEqual(JSON.parse(relative.stdout), ['a b']);
  });
});

test('runCommand windows cmd shim: timeout kills a long-running .cmd shim', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ dir }) => {
    const hang = path.join(dir, 'hang.cmd');
    writeFileSync(hang, `@echo off\r\n"${process.execPath}" -e "setTimeout(() => {}, 10000)"\r\n`);
    const result = await runCommand({
      argv: [hang, 'x'],
      cwd: process.cwd(),
      env: process.env,
      timeoutSec: 0.4,
      windowsShim: true,
    });
    assert.equal(result.timedOut, true);
    assert.ok(result.durationMs < 5000);
  });
});

test('runCommand windows cmd shim: a .exe still spawns directly', { skip: process.platform !== 'win32' }, async () => {
  const result = await runCommand({
    argv: [process.execPath, '-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', 'x y', 'a%b'],
    cwd: process.cwd(),
    env: { ...process.env, VAR: 'expanded' },
    timeoutSec: 10,
    windowsShim: true,
  });
  assert.equal(result.spawnError, null, result.stderr);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ['x y', 'a%b']);
});

test('runCommand windows cmd shim: the default call without the option does not use the shim', { skip: process.platform !== 'win32' }, async () => {
  await withShimDir(async ({ cmdShim }) => {
    const result = await runCommand({
      argv: [cmdShim, 'x'],
      cwd: process.cwd(),
      env: process.env,
      timeoutSec: 10,
    });
    assert.ok(result.spawnError !== null || result.exitCode !== 0, 'a .cmd must not run through the shim without the option');
  });
});

test('runCommand windows cmd shim: NUL, CR or LF arguments fail before spawning', async () => {
  await withShimDir(async ({ cmdShim }) => {
    for (const argv of [
      [cmdShim, 'ok', 'a\0b'],
      [cmdShim, 'a\rb'],
      [cmdShim, 'a\nb'],
      ['cmd-exe-with\nnewline', 'arg'],
    ]) {
      const result = await runCommand({
        argv,
        cwd: process.cwd(),
        env: process.env,
        timeoutSec: 10,
        windowsShim: true,
      });
      assert.equal(result.exitCode, null);
      assert.equal(result.signal, null);
      assert.equal(result.timedOut, false);
      assert.ok(typeof result.spawnError === 'string' && result.spawnError.length > 0);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr, '');
    }
  });
});

test('prepareAttempt writes the prompt and exposes the required environment, then cleans up', () => {
  const attempt = prepareAttempt({
    projectRoot: process.cwd(),
    spec: 'demo',
    taskNumber: '2',
    roleName: 'worker',
    attempt: 1,
    base: 'abc123',
    promptText: '# prompt\ndemo task 2',
    roleEnv: { EXTRA: 'yes' },
  });
  assert.equal(existsSync(attempt.promptPath), true);
  assert.equal(readFileSync(attempt.promptPath, 'utf8'), '# prompt\ndemo task 2');
  assert.equal(attempt.env.SPECLEVEL_SPEC, 'demo');
  assert.equal(attempt.env.SPECLEVEL_TASK, '2');
  assert.equal(attempt.env.SPECLEVEL_ROLE, 'worker');
  assert.equal(attempt.env.SPECLEVEL_ATTEMPT, '1');
  assert.equal(attempt.env.SPECLEVEL_BASE, 'abc123');
  assert.equal(attempt.env.SPECLEVEL_RESULT, attempt.resultPath);
  assert.equal(attempt.env.SPECLEVEL_PROMPT_FILE, attempt.promptPath);
  assert.equal(attempt.env.EXTRA, 'yes');
  attempt.cleanup();
  assert.equal(existsSync(attempt.promptPath), false);
  assert.equal(existsSync(attempt.resultPath), false);
});

test('roleArgv expands whole-item template variables', () => {
  assert.deepEqual(
    roleArgv({ command: ['cli', '--agent', '{agent}', '--model', '{model}'], agent: 'a', model: 'm' }),
    ['cli', '--agent', 'a', '--model', 'm'],
  );
  assert.equal(roleArgv({}, 'command'), null);
});

test('declaredWriteSet merges Files, Outputs and Modifies and normalises separators', () => {
  assert.equal(declaredWriteSet({ files: [], outputs: [], modifies: [] }), null);
  assert.deepEqual(
    declaredWriteSet({ files: ['src\\a.js'], outputs: ['src/b.js', 'src/a.js'], modifies: ['./src/c.js'] }),
    ['src/a.js', 'src/b.js', 'src/c.js'],
  );
});

test('validateResult fails closed on every contract violation', () => {
  withRepo((dir) => {
    const base = git(dir, ['rev-parse', 'HEAD']);
    const role = { readOnly: false };
    const task = { files: ['src/ok.js'], outputs: [], modifies: [] };
    const write = (value) => {
      const file = path.join(dir, 'result.json');
      writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
      return file;
    };
    const goodTests = [{ command: 'node -e "process.exit(0)"', exit: 0 }];

    assert.match(validateResult({ resultPath: path.join(dir, 'absent.json'), base, cwd: dir, role, task }).reason, /not written/);
    assert.match(validateResult({ resultPath: write('not json'), base, cwd: dir, role, task }).reason, /invalid/);
    assert.match(validateResult({ resultPath: write({ commit: 'xyz', tests: goodTests, summary: 's' }), base, cwd: dir, role, task }).reason, /7-40 hex/);
    assert.match(validateResult({ resultPath: write({ commit: 'abcdef0', tests: goodTests, summary: 's' }), base, cwd: dir, role, task }).reason, /does not resolve/);

    // Zero advance: the base itself is reported.
    const same = validateResult({ resultPath: write({ commit: base, tests: goodTests, summary: 's' }), base, cwd: dir, role, task });
    assert.equal(same.ok, false);
    assert.match(same.reason, /does not advance/);

    // A commit inside the declared write set passes.
    const okCommit = commitFile(dir, 'src/ok.js', 'ok\n');
    const ok = validateResult({ resultPath: write({ commit: okCommit, tests: goodTests, summary: 'done' }), base, cwd: dir, role, task });
    assert.equal(ok.ok, true, ok.reason);
    assert.equal(ok.validation.declaredWriteSet[0], 'src/ok.js');
    assert.deepEqual(ok.validation.changedPaths, ['src/ok.js']);

    // A changed path outside the write set fails.
    const badCommit = commitFile(dir, 'src/extra.js', 'extra\n');
    const outside = validateResult({ resultPath: write({ commit: badCommit, tests: goodTests, summary: 'done' }), base, cwd: dir, role, task });
    assert.equal(outside.ok, false);
    assert.match(outside.reason, /outside the task declared write set/);

    // A failing tests[] entry fails even when the commit is in scope.
    const failingTests = validateResult({
      resultPath: write({ commit: okCommit, tests: [{ command: 'npm test', exit: 1 }], summary: 'x' }),
      base, cwd: dir, role, task,
    });
    assert.equal(failingTests.ok, false);
    assert.match(failingTests.reason, /failing command/);

    // No declared set allows the commit and records the paths.
    const noSet = validateResult({
      resultPath: write({ commit: okCommit, tests: goodTests, summary: 'x' }),
      base, cwd: dir, role, task: { files: [], outputs: [], modifies: [] },
    });
    assert.equal(noSet.ok, true, noSet.reason);
    assert.equal(noSet.validation.declaredWriteSet, null);

    // A read-only role may not change the tree.
    const readOnly = validateResult({
      resultPath: write({ commit: okCommit, tests: goodTests, summary: 'x' }),
      base, cwd: dir, role: { readOnly: true }, task: { files: [], outputs: [], modifies: [] },
    });
    assert.equal(readOnly.ok, false);
    assert.match(readOnly.reason, /read-only role changed/);
  });
});

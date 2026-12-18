// The runner execution contract: spawn an argv directly (no shell), enforce a timeout with a
// process-tree kill, and validate the result a worker reports.
//
// This module never prints and never decides whether a task is done: it spawns one attempt and
// judges one result JSON. `src/commands/run.js` owns the loop, the events and the state moves.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

import { expandArgv } from './config.js';
import { changedBetween, countCommitsBetween, dirtyPaths, isAncestor, resolveRef } from '../git.js';

const OUTPUT_TAIL = 4096;
const HEX_SHA = /^[0-9a-fA-F]{7,40}$/;

function tail(text) {
  const value = String(text ?? '');
  return value.length <= OUTPUT_TAIL ? value : value.slice(-OUTPUT_TAIL);
}

// Kill the spawned process and its children. Windows has no process groups for this purpose:
// `taskkill /T /F` walks the tree; POSIX kills the group created by `detached: true`.
function killTree(child) {
  if (child === null || child.pid === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      shell: false,
    });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    if (typeof child.kill === 'function') {
      try {
        child.kill('SIGKILL');
      } catch {
        // the process already exited
      }
    }
  }
}

const BAD_SHIM_ARG = /[\0\r\n]/;

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

// Windows env keys are case-insensitive (`Path` vs `PATH`); find the key without caring about case,
// preferring an exact-case override when a caller built the env by spreading process.env.
function envLookup(env, name) {
  if (env === null || env === undefined) {
    return undefined;
  }
  if (Object.hasOwn(env, name)) {
    return env[name];
  }
  const wanted = name.toLowerCase();
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === wanted) {
      return env[key];
    }
  }
  return undefined;
}

// Resolve argv[0] to a real file the way cmd.exe would: an explicit path as written plus PATHEXT
// candidates, or PATH directories for a bare name. Returns null when nothing exists.
// A name with no extension prefers the `.cmd`/`.bat` shims ahead of an extensionless file and the
// other PATHEXT candidates, because nvm-windows ships both `npm` (a shell script) and `npm.cmd`,
// and a shell-less spawn cannot run the former.
export function resolveWindowsExecutable(argv0, env, cwd) {
  const pathext = envLookup(env, 'PATHEXT') ?? process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD';
  const extensions = pathext.split(';').filter(Boolean);
  const isShimExt = (ext) => ext.toLowerCase() === '.cmd' || ext.toLowerCase() === '.bat';
  const shimExtensions = ['.cmd', '.bat']
    .map((shim) => extensions.find((ext) => ext.toLowerCase() === shim))
    .filter((ext) => ext !== undefined);
  const otherExtensions = extensions.filter((ext) => !isShimExt(ext));
  const hasKnownExtension = (base) => extensions.some((ext) => base.toLowerCase().endsWith(ext.toLowerCase()));
  const candidates = (base) => (hasKnownExtension(base)
    ? [base]
    : [...shimExtensions, ...otherExtensions].map((ext) => base + ext).concat([base]));
  if (argv0.includes('/') || argv0.includes('\\')) {
    const full = path.resolve(cwd ?? process.cwd(), argv0);
    for (const candidate of candidates(full)) {
      if (isFile(candidate)) {
        return candidate;
      }
    }
    return null;
  }
  const pathValue = envLookup(env, 'PATH') ?? process.env.PATH ?? '';
  for (const rawDir of pathValue.split(';')) {
    const dir = rawDir.replace(/^"+|"+$/g, '');
    if (dir === '') {
      continue;
    }
    for (const candidate of candidates(path.join(dir, argv0))) {
      if (isFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

// One Windows-quoted token for cmd.exe: wrapped in quotes, embedded quotes doubled, `%` broken out
// as `"^%"` so cmd never expands a variable, and a backslash run before a quote or the end of the
// token doubled so the CRT parser does not eat the closing quote. The whole line gets one outer
// pair of quotes.
function quoteWindowsToken(token) {
  let out = '"';
  for (let index = 0; index < token.length; index += 1) {
    const char = token[index];
    if (char === '\\') {
      let run = 1;
      while (token[index + run] === '\\') {
        run += 1;
      }
      const next = token[index + run];
      out += '\\'.repeat(next === '"' || next === undefined ? run * 2 : run);
      index += run - 1;
    } else if (char === '"') {
      out += '""';
    } else if (char === '%') {
      out += '"^%"';
    } else {
      out += char;
    }
  }
  return `${out}"`;
}

function windowsShimCommandLine(argv) {
  return `"${argv.map(quoteWindowsToken).join(' ')}"`;
}

// Spawn one command directly and wait for it. Returns `{ exitCode, signal, timedOut, spawnError,
// durationMs, stdout, stderr }`. A spawn failure (no binary) resolves with `spawnError` instead of
// rejecting, so the caller can record a failed attempt. With `windowsShim: true` on Windows a
// resolved `.cmd`/`.bat` runs through `cmd.exe /d /s /c`; everything else stays shell-less.
export function runCommand({ argv, cwd, env, timeoutSec, windowsShim = false }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const fail = (spawnError) => ({
      exitCode: null,
      signal: null,
      timedOut: false,
      spawnError,
      durationMs: Date.now() - started,
      stdout: '',
      stderr: '',
    });
    if (windowsShim === true && argv.some((item) => typeof item === 'string' && BAD_SHIM_ARG.test(item))) {
      resolve(fail('argument contains NUL, CR or LF; refused before spawning through the Windows command shim'));
      return;
    }
    let file = argv[0];
    let args = argv.slice(1);
    let verbatim = false;
    if (windowsShim === true && process.platform === 'win32' && typeof argv[0] === 'string' && argv[0] !== '') {
      const resolved = resolveWindowsExecutable(argv[0], env, cwd);
      if (resolved !== null && /\.(cmd|bat)$/i.test(resolved)) {
        file = 'cmd.exe';
        args = ['/d', '/s', '/c', windowsShimCommandLine([resolved, ...args])];
        verbatim = true;
      }
    }
    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: verbatim,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        exitCode: null,
        signal: null,
        timedOut: false,
        spawnError: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started,
        stdout: '',
        stderr: '',
      });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      resolve({ ...result, durationMs: Date.now() - started, stdout: tail(stdout), stderr: tail(stderr) });
    };
    if (child.stdout !== null && child.stdout !== undefined) {
      child.stdout.on('data', (chunk) => {
        stdout += String(chunk);
      });
    }
    if (child.stderr !== null && child.stderr !== undefined) {
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });
    }
    child.on('error', (error) => {
      finish({
        exitCode: null,
        signal: null,
        timedOut,
        spawnError: error instanceof Error ? error.message : String(error),
      });
    });
    child.on('close', (code, signal) => {
      finish({ exitCode: code, signal: signal ?? null, timedOut, spawnError: null });
    });
    const ms = Math.max(1, Math.round(Number(timeoutSec) * 1000));
    timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, ms);
  });
}

// Per-attempt temp files and environment. The prompt and the result path live in one temp
// directory that is removed after the attempt is judged.
export function prepareAttempt({ projectRoot, spec, taskNumber, roleName, attempt, base, promptText, roleEnv }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-run-'));
  const promptPath = path.join(dir, 'prompt.md');
  const resultPath = path.join(dir, 'result.json');
  writeFileSync(promptPath, promptText, 'utf8');
  const env = {
    ...process.env,
    ...(roleEnv ?? {}),
    SPECLEVEL_SPEC: String(spec),
    SPECLEVEL_TASK: String(taskNumber),
    SPECLEVEL_ROLE: String(roleName),
    SPECLEVEL_ATTEMPT: String(attempt),
    SPECLEVEL_BASE: String(base),
    SPECLEVEL_RESULT: resultPath,
    SPECLEVEL_PROMPT_FILE: promptPath,
  };
  return {
    dir,
    promptPath,
    resultPath,
    env,
    cleanup() {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // best effort: a temp file the OS will clean is not a task failure
      }
    },
  };
}

export function roleValues(role) {
  return { model: role?.model, agent: role?.agent, effort: role?.effort };
}

// The built-in OpenCode adapter ships inside the package; a project names the runner "opencode"
// and never carries a path to the library's own adapter.
const OPENCODE_ADAPTER = fileURLToPath(new URL('../../assets/adapters/opencode-exec.mjs', import.meta.url));

export function builtinOpencodeArgv(role, { session } = {}) {
  const argv = [process.execPath, OPENCODE_ADAPTER];
  if (typeof role?.model === 'string' && role.model !== '') {
    argv.push('--model', role.model);
  }
  if (typeof role?.agent === 'string' && role.agent !== '') {
    argv.push('--agent', role.agent);
  }
  if (typeof session === 'string' && session !== '') {
    argv.push('--session', session);
  }
  return argv;
}

// The argv a role's command resolves to, with whole-item template variables substituted.
export function roleArgv(role, field = 'command') {
  if (role?.runner === 'opencode' && (field === 'command' || field === 'resumeCommand')) {
    return builtinOpencodeArgv(role, { session: field === 'resumeCommand' ? '{session}' : undefined });
  }
  const raw = role?.[field];
  if (!Array.isArray(raw)) {
    return null;
  }
  return expandArgv(raw, roleValues(role), `roles.worker.${field}`);
}

function normalisePath(value) {
  return String(value).replace(/\\/g, '/').replace(/^\.\//, '');
}

// The task's declared write set: Files, Outputs and Modifies of the parsed task block. An empty
// set is null ("no declared set"), so validation allows the commit but records what changed.
export function declaredWriteSet(task) {
  const paths = [];
  for (const list of [task?.files, task?.outputs, task?.modifies]) {
    for (const entry of Array.isArray(list) ? list : []) {
      const value = normalisePath(entry);
      if (value !== '' && !paths.includes(value)) {
        paths.push(value);
      }
    }
  }
  return paths.length === 0 ? null : paths;
}

// Judge the result file a command runner wrote. Returns `{ ok, reason, validation }`; validation
// carries what was measured even on failure so the event log tells the operator why.
export function validateResult({ resultPath, base, cwd, role, task }) {
  const validation = {
    base,
    changedPaths: [],
    declaredWriteSet: declaredWriteSet(task),
    readOnly: role?.readOnly === true,
  };
  const fail = (reason) => ({ ok: false, reason, validation: { ...validation, ok: false } });
  if (!existsSync(resultPath)) {
    return fail(`result file was not written: ${resultPath}`);
  }
  let result;
  try {
    result = JSON.parse(readFileSync(resultPath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail(`result JSON is invalid: ${message}`);
  }
  if (result === null || typeof result !== 'object' || Array.isArray(result)) {
    return fail('result must be a JSON object with commit, tests and summary');
  }
  if (typeof result.commit !== 'string' || !HEX_SHA.test(result.commit)) {
    return fail('result.commit must be a 7-40 hex commit sha');
  }
  if (!Array.isArray(result.tests)) {
    return fail('result.tests must be an array of { command, exit }');
  }
  for (const entry of result.tests) {
    if (entry === null || typeof entry !== 'object' || typeof entry.command !== 'string' || !Number.isFinite(entry.exit)) {
      return fail('every result.tests entry must carry a string command and a numeric exit');
    }
  }
  if (typeof result.summary !== 'string') {
    return fail('result.summary must be a string');
  }
  const baseFull = resolveRef(base, cwd);
  if (baseFull === null) {
    return fail(`dispatched base ${base} does not resolve`);
  }
  const commitFull = resolveRef(result.commit, cwd);
  if (commitFull === null) {
    return fail(`result.commit ${result.commit} does not resolve in git`);
  }
  validation.commit = commitFull;
  if (!isAncestor(baseFull, commitFull, cwd)) {
    return fail(`result.commit ${commitFull} is not a descendant of base ${baseFull}`);
  }
  const changed = changedBetween(baseFull, commitFull, cwd).map(normalisePath);
  validation.changedPaths = changed;
  if (validation.readOnly) {
    if (changed.length > 0) {
      return fail(`read-only role changed ${changed.length} path(s): ${changed.join(', ')}`);
    }
    const dirty = dirtyPaths(cwd);
    if (dirty.length > 0) {
      return fail(`read-only role left the working tree dirty: ${dirty.slice(0, 5).join(', ')}`);
    }
  } else {
    const advanced = commitFull !== baseFull && countCommitsBetween(baseFull, commitFull, cwd) > 0;
    if (!advanced) {
      return fail('result.commit does not advance the dispatched base');
    }
    if (validation.declaredWriteSet !== null) {
      const allowed = new Set(validation.declaredWriteSet);
      const outside = changed.filter((file) => !allowed.has(file));
      if (outside.length > 0) {
        return fail(
          `changed path(s) outside the task declared write set (${validation.declaredWriteSet.join(', ')}): ${outside.join(', ')}`,
        );
      }
    }
  }
  const failing = result.tests.find((entry) => entry.exit !== 0);
  if (failing !== undefined) {
    return fail(`tests reported a failing command: ${failing.command} (exit ${failing.exit})`);
  }
  validation.tests = result.tests.map((entry) => ({ command: entry.command, exit: entry.exit }));
  validation.summary = result.summary;
  return { ok: true, reason: null, validation: { ...validation, ok: true } };
}

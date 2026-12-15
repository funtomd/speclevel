// Cross-process bookkeeping lock for claim/done/release.
//
// One lock file inside the git directory (`.git/speclevel-bookkeeping.lock`, resolved through
// `git rev-parse --git-dir` so a linked worktree also finds it) serialises the read-modify-write and
// commit sequence of the three marker commands. `.git` is never part of the working tree, so the
// lock cannot dirty a status check or be swept into a commit.
//
// Acquired with an atomic exclusive create (`open(..., 'wx')`), retried with bounded backoff until
// the timeout, and always removed by the caller's `finally`. A lock older than `STALE_LOCK_MS` is
// named in the timeout error rather than stolen.

import { closeSync, openSync, statSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';

import { CliError, EXIT_ERROR } from './exit.js';
import { gitDir } from './git.js';

export const LOCK_FILE = 'speclevel-bookkeeping.lock';
export const DEFAULT_LOCK_TIMEOUT_MS = 30000;
export const STALE_LOCK_MS = 5 * 60 * 1000;
const INITIAL_RETRY_MS = 10;
const MAX_RETRY_MS = 200;

export function lockPath(projectRoot) {
  return path.join(gitDir(projectRoot), LOCK_FILE);
}

// A synchronous sleep: the commands are synchronous, and retrying must not spin the CPU.
function sleep(ms) {
  if (ms <= 0) {
    return;
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function timeoutMs(explicit) {
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit >= 0) {
    return explicit;
  }
  const fromEnv = Number.parseInt(String(process.env.SPECLEVEL_LOCK_TIMEOUT_MS ?? ''), 10);
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : DEFAULT_LOCK_TIMEOUT_MS;
}

function staleNote(file) {
  try {
    const age = Date.now() - statSync(file).mtimeMs;
    if (age > STALE_LOCK_MS) {
      const minutes = Math.floor(age / 60000);
      return `; the lock is stale (${minutes} min old): remove ${file} if no claim, done or release is running`;
    }
  } catch {
    // The lock disappeared between the timeout and this read.
  }
  return '';
}

function openLock(file) {
  const fd = openSync(file, 'wx');
  try {
    writeSync(fd, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
  } finally {
    closeSync(fd);
  }
}

function removeLock(file) {
  try {
    unlinkSync(file);
  } catch {
    // The lock is already gone; nothing else to release.
  }
}

// Run `body` while holding the project's bookkeeping lock. Throws `E_LOCK_TIMEOUT` (exit 2) when
// the lock cannot be acquired within the timeout.
export function withBookkeepingLock(projectRoot, body, { timeout } = {}) {
  const file = lockPath(projectRoot);
  const limit = timeoutMs(timeout);
  const deadline = Date.now() + limit;
  let delay = INITIAL_RETRY_MS;
  let acquired = false;

  while (!acquired) {
    try {
      openLock(file);
      acquired = true;
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw new CliError(
          'E_GIT',
          `cannot create bookkeeping lock ${file}: ${String(error?.message ?? error)}`,
          EXIT_ERROR,
        );
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new CliError(
          'E_LOCK_TIMEOUT',
          `timed out after ${limit}ms waiting for the bookkeeping lock ${file}${staleNote(file)}`,
          EXIT_ERROR,
        );
      }
      sleep(Math.min(delay, remaining));
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    }
  }

  try {
    return body();
  } finally {
    removeLock(file);
  }
}

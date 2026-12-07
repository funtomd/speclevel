// Run state for the command layer: the `.run.json` lock, the `.run.jsonl` stage
// event log, and the `--watch` tail (see specs/speclevel-mvp/contracts/cli.md and
// Requirement 25). This module owns both transient files; `check` writes nothing
// else and `status` reads the lock to say that a run is in progress.
//
// A `run` passed to `stage` is the object `begin` returns. `begin` keeps the four
// documented header fields enumerable — so the object, `JSON.stringify` and a deep
// comparison see exactly `{ command, startedAt, pid, args }` — and adds the spec
// directory as a non-enumerable `specDir`, which is how `stage` finds the log. A
// caller that already holds the directory may pass `{ specDir, out }` instead,
// where `out` is an optional line sink (the default is `process.stdout`).
//
// The watcher resolves with the exit code carried by the last event that has an
// `exitCode` field; `end` writes that event itself (`{"event":"run", ...}`) just
// before it removes the lock, which is the `contracts/cli.md` "Outputs" promise.
//
// The lock is published atomically: the header is written to a unique temp file and
// hard-linked onto the lock name, so `link` fails with EEXIST when a lock exists and
// a reader never observes an empty or half-written lock. A stale lock — a dead pid,
// or a broken file older than `STALE_MTIME_MS` — is moved aside and compared before
// it is deleted, so two reclaimers cannot delete each other's fresh lock. A broken
// lock younger than that threshold is treated as live and never reclaimed.
//
// A reused pid can keep a dead lock alive: `pidAlive` does not check the host,
// which is the documented limit of the staleness rule.

import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { CliError, EXIT_ERROR } from './exit.js';
import { readText, writeAtomic } from './fs-utils.js';

export const RUN_FILE = '.run.json';
export const LOG_FILE = '.run.jsonl';

const DEFAULT_POLL_MS = 200;

function ioError(description, cause) {
  const error = new CliError('E_IO', description, EXIT_ERROR);
  if (cause !== undefined) {
    error.cause = cause;
  }
  return error;
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

// Local wall clock for the start line: HH:MM:SS.
function clock(ms) {
  const date = new Date(ms);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

// Seconds with two decimals for the outcome line.
function seconds(ms) {
  return (ms / 1000).toFixed(2);
}

// The local start time of a stage event, parsed from its ISO `at` field; a
// missing or unparseable value falls back to the current time.
function clockAt(at) {
  const ms = typeof at === 'string' ? Date.parse(at) : NaN;
  return clock(Number.isFinite(ms) ? ms : Date.now());
}

// One text line for a watched event: the documented stage pair for a `stage`
// event and `<event> <name> <state>` for anything else. A `finished` event
// carries no target of its own, so the caller passes the one its `started` event
// announced; failure is read from `ok: false`, never from a third state.
function watchLine(event, target) {
  if (event.event === 'stage' && event.state === 'started') {
    return `stage ${event.name} ${event.target} start ${clockAt(event.at)}\n`;
  }
  if (event.event === 'stage' && event.state === 'finished') {
    const where = typeof target === 'string' ? target : '';
    const elapsed = typeof event.elapsedMs === 'number' ? event.elapsedMs : 0;
    if (event.ok === false) {
      return `stage ${event.name} ${where} failed ${seconds(elapsed)}s\n`;
    }
    const findings = typeof event.findings === 'number' ? event.findings : 0;
    return `stage ${event.name} ${where} ok ${findings} findings ${seconds(elapsed)}s\n`;
  }
  const name = typeof event.name === 'string' ? ` ${event.name}` : '';
  return `${event.event}${name} ${event.state}\n`;
}

function toIso(now) {
  if (now instanceof Date) {
    return now.toISOString();
  }
  if (typeof now === 'number' || typeof now === 'string') {
    return new Date(now).toISOString();
  }
  return new Date().toISOString();
}

// The text of a file, or null when it does not exist. Any other read fault is E_IO.
function readIfPresent(filePath) {
  try {
    return readText(filePath);
  } catch (error) {
    if (error instanceof CliError && error.cause?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, value: null };
  }
}

// A pid is alive only when signalling it with 0 succeeds or is refused for a live
// process (EPERM). Every other outcome — ESRCH and anything odd — is treated as
// gone, so a stale lock is reclaimed instead of blocking the directory forever.
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function isLiveLock(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return pidAlive(value.pid);
}

function withSpecDir(header, specDir) {
  Object.defineProperty(header, 'specDir', {
    value: specDir,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return header;
}

// How many times `begin` may try the exclusive create before giving up: one
// attempt plus two stale-lock reclaims. A lock that keeps reappearing is a live
// run, whatever its pid says.
const LOCK_ATTEMPTS = 3;

// A broken lock — empty or unparsable — is only trusted to be stale once it is this
// old. Anything younger may be the split second before another writer publishes a
// complete header, so it is treated as live instead of being deleted.
const STALE_MTIME_MS = 30 * 1000;

// Remove a file without letting a cleanup fault mask the real outcome.
function removeQuietly(filePath) {
  try {
    rmSync(filePath, { force: true });
  } catch {
    // a leftover temp file is harmless
  }
}

// Publish the lock header atomically. The header lands in a unique temp file first,
// and `link` either creates the lock name pointing at that complete content or fails
// with EEXIST when a lock already exists — it never leaves a partially written lock.
function publishLock(runFile, text) {
  const temp = `${runFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temp, text, 'utf8');
    linkSync(temp, runFile);
  } finally {
    removeQuietly(temp);
  }
}

// The age of the lock file in milliseconds, or null when it disappeared.
function lockAgeMs(runFile) {
  try {
    return Date.now() - statSync(runFile).mtimeMs;
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

// Whether the lock named by `text` holds a live run. A parsed header answers from
// its pid; a broken (empty or unparsable) one is live only while it is too young to
// be trusted as stale.
function inspectLock(text, runFile) {
  const parsed = parseJson(text);
  if (parsed.ok) {
    return isLiveLock(parsed.value) ? 'live' : 'stale';
  }
  const age = lockAgeMs(runFile);
  if (age === null) {
    return 'absent';
  }
  return age < STALE_MTIME_MS ? 'live' : 'stale';
}

// Delete a stale lock without racing another reclaimer. The rename is the atomic
// claim: only one reclaimer can move the lock aside, and what it moved is compared
// with what it judged stale. Equal content is really the stale lock and is deleted;
// different content is a fresh lock another caller published in between, which is put
// back untouched. Renaming aside and unlinking the copy is what makes the removal
// safe when two processes reclaim the same dead lock at once.
function reclaimLock(runFile, observed) {
  const temp = `${runFile}.${process.pid}.${Date.now()}.stale`;
  try {
    renameSync(runFile, temp);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return; // another caller released it between our read and the rename
    }
    throw error;
  }
  const moved = readIfPresent(temp);
  if (moved !== null && moved !== observed) {
    // Another caller won while we read: a fresh lock is in our temp file now, so put
    // it back (a lock that reappeared meanwhile wins) and delete nothing.
    try {
      linkSync(temp, runFile);
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        removeQuietly(temp);
        throw error;
      }
    }
  }
  removeQuietly(temp);
}

// Start a run: publish the lock header atomically, and only then empty the event log
// so the new run owns its own log. A stale lock — a dead pid, or a broken file past
// `STALE_MTIME_MS` — is moved aside and reclaimed; a live lock, including a broken
// one younger than that threshold, throws before the log is touched.
export function begin(specDir, options = {}) {
  const {
    command,
    args = [],
    pid = process.pid,
    now = new Date(),
  } = options ?? {};
  const dir = String(specDir);
  const runFile = path.join(dir, RUN_FILE);
  const logFile = path.join(dir, LOG_FILE);

  const header = {
    command,
    startedAt: toIso(now),
    pid,
    args: Array.isArray(args) ? [...args] : [],
  };
  const text = `${JSON.stringify(header)}\n`;

  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    throw ioError(`cannot create ${dir}: ${messageOf(error)}`, error);
  }

  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    try {
      publishLock(runFile, text);
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw ioError(`cannot write ${runFile}: ${messageOf(error)}`, error);
      }

      const existing = readIfPresent(runFile);
      if (existing === null) {
        // The holder released it between the failed link and the read: try again.
        continue;
      }
      let state;
      try {
        state = inspectLock(existing, runFile);
      } catch (inspectError) {
        throw ioError(`cannot read ${runFile}: ${messageOf(inspectError)}`, inspectError);
      }
      if (state === 'absent') {
        continue;
      }
      if (state === 'live') {
        throw new CliError('E_RUN_ACTIVE', 'another run already holds this specification');
      }
      try {
        reclaimLock(runFile, existing);
      } catch (reclaimError) {
        throw ioError(`cannot remove ${runFile}: ${messageOf(reclaimError)}`, reclaimError);
      }
      // The stale lock is gone, or a fresh lock another caller published was put
      // back. Either way the claim is retried: a fresh lock the next attempt meets
      // answers E_RUN_ACTIVE with nothing deleted.
      continue;
    }

    // The lock is ours, so the previous run's log can be emptied; a refused call
    // never reaches this line and never truncates a held run's events.
    writeAtomic(logFile, '');
    return withSpecDir(header, dir);
  }

  throw new CliError('E_RUN_ACTIVE', 'another run already holds this specification');
}

// Release the run. With a numeric `options.exitCode` the run first writes its final
// event `{"event":"run","state":"finished","exitCode":<n>}`, so a watcher resolves
// with the real code; without one the lock simply disappears and the log is left
// as it is. Never fails when the lock file is already gone.
export function end(specDir, options = {}) {
  const dir = String(specDir);
  const exitCode = options?.exitCode;
  if (typeof exitCode === 'number' && Number.isFinite(exitCode)) {
    appendEvent(dir, { event: 'run', state: 'finished', exitCode });
  }
  try {
    rmSync(path.join(dir, RUN_FILE), { force: true });
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error;
    }
  }
}

// True only when a lock exists and its pid is alive; an absent, unparseable or
// dead-pid lock is not a lock.
export function isLocked(specDir) {
  const text = readIfPresent(path.join(String(specDir), RUN_FILE));
  if (text === null) {
    return false;
  }
  const parsed = parseJson(text);
  return parsed.ok && isLiveLock(parsed.value);
}

// Append one event as a single JSON line.
export function appendEvent(specDir, event) {
  const dir = String(specDir);
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, LOG_FILE), `${JSON.stringify(event)}\n`, 'utf8');
  } catch (error) {
    throw ioError(`cannot append ${LOG_FILE}: ${messageOf(error)}`, error);
  }
}

// Every event in the log, in order. A missing log is an empty log; a trailing
// partial line (a write the reader caught mid-flight) is skipped.
export function readEvents(specDir) {
  const file = path.join(String(specDir), LOG_FILE);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return [];
    }
    throw ioError(`cannot read ${LOG_FILE}: ${messageOf(error)}`, error);
  }
  const events = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    try {
      events.push(JSON.parse(line));
    } catch {
      // a partial line between two appends; the next read sees it whole
    }
  }
  return events;
}

// How many findings fn's result carries: a number as is, an array or an object
// with a `findings` array by length, anything else zero.
function countFindings(result) {
  if (typeof result === 'number' && Number.isFinite(result)) {
    return result;
  }
  if (Array.isArray(result)) {
    return result.length;
  }
  if (result !== null && typeof result === 'object' && Array.isArray(result.findings)) {
    return result.findings.length;
  }
  return 0;
}

function specDirOf(run) {
  if (typeof run === 'string') {
    return run;
  }
  if (run !== null && typeof run === 'object') {
    if (typeof run.specDir === 'string') {
      return run.specDir;
    }
    if (typeof run.dir === 'string') {
      return run.dir;
    }
  }
  throw new CliError('E_INTERNAL', 'stage() needs a run that names its spec directory', EXIT_ERROR);
}

function outOf(run) {
  if (run !== null && typeof run === 'object' && typeof run.out === 'function') {
    return run.out;
  }
  return (text) => process.stdout.write(text);
}

// Announce a step, run it, and announce its outcome. The start line and start
// event land before fn runs; the outcome line and event land after it. Both
// outcomes are `state: 'finished'` — the vocabulary is exactly `started` and
// `finished` — with `ok: true` beside the result or `ok: false` and `error`
// beside the failure. A thrown fn is re-thrown unchanged after that event.
export async function stage(name, target, run, fn) {
  const dir = specDirOf(run);
  const out = outOf(run);
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  out(`stage ${name} ${target} start ${clock(startedMs)}\n`);
  appendEvent(dir, { event: 'stage', name, target, state: 'started', at: startedAt });

  let result;
  try {
    result = await fn();
  } catch (error) {
    const elapsedMs = Date.now() - startedMs;
    out(`stage ${name} ${target} failed ${seconds(elapsedMs)}s\n`);
    appendEvent(dir, {
      event: 'stage',
      name,
      state: 'finished',
      elapsedMs,
      ok: false,
      error: messageOf(error),
    });
    throw error;
  }

  const elapsedMs = Date.now() - startedMs;
  const findings = countFindings(result);
  out(`stage ${name} ${target} ok ${findings} findings ${seconds(elapsedMs)}s\n`);
  appendEvent(dir, { event: 'stage', name, state: 'finished', elapsedMs, ok: true, findings });
  return result;
}

// Follow the event log until the lock disappears, forwarding each event appended
// after the call started. `options.json` prints the raw JSON line, the default
// prints the documented stage line, and `options.onEvent` receives each forwarded
// event as an object. Resolves with the exit code the last event records (or 0);
// `options.timeoutMs` resolves 1 instead.
export function watch(specDir, options = {}) {
  const dir = String(specDir);
  const runFile = path.join(dir, RUN_FILE);
  const intervalMs = Number.isFinite(options.intervalMs) && options.intervalMs > 0
    ? options.intervalMs
    : DEFAULT_POLL_MS;
  const out = typeof options.out === 'function'
    ? options.out
    : (text) => process.stdout.write(text);
  const json = options.json === true;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs >= 0
    ? options.timeoutMs
    : null;

  // The target of each stage, remembered from its `started` event, because the
  // `finished` and `failed` events carry no target of their own.
  const targets = new Map();
  let seen = 0;
  let lastExit;

  // Record what an event contributes to the resolver state, without printing it.
  const note = (event) => {
    if (event.event === 'stage' && event.state === 'started' && typeof event.target === 'string') {
      targets.set(event.name, event.target);
    }
    if (typeof event.exitCode === 'number') {
      lastExit = event.exitCode;
    }
  };

  // Read what is already on disk without printing it; only events appended from
  // here on belong to this watcher.
  for (const event of readEvents(dir)) {
    note(event);
    seen += 1;
  }

  // Forward one newly observed event: onEvent first, then the chosen rendering.
  const forward = (event) => {
    if (onEvent !== null) {
      onEvent(event);
    }
    if (json) {
      out(`${JSON.stringify(event)}\n`);
    } else {
      out(watchLine(event, targets.get(event.name)));
    }
    note(event);
  };

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;
    let timeoutTimer = null;

    const settle = (code) => {
      if (settled) {
        return;
      }
      settled = true;
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
      }
      resolve(code);
    };

    // Forward every event the log gained since the last pass; returns true when it
    // found any, so a caller can drain a log that is still growing.
    const drain = () => {
      const events = readEvents(dir);
      let grew = false;
      while (seen < events.length) {
        forward(events[seen]);
        seen += 1;
        grew = true;
      }
      return grew;
    };

    const poll = () => {
      if (settled) {
        return;
      }
      drain();
      if (!existsSync(runFile)) {
        // The lock can go between the read and this check, so drain the log once
        // more: a final event written just before the removal, and the exit code
        // it carries, must not be missed. A partially written last line is not
        // re-read here — acceptable, because appends are synchronous.
        while (drain()) {
          // keep reading while the log keeps growing
        }
        settle(lastExit === undefined ? 0 : lastExit);
        return;
      }
      // A watcher that outlives its run and meets a new `begin` (which truncates
      // the log) stops forwarding; `watch` is meant to end with the lock.
      pollTimer = setTimeout(poll, intervalMs);
    };

    if (timeoutMs !== null) {
      timeoutTimer = setTimeout(() => settle(1), timeoutMs);
    }
    pollTimer = setTimeout(poll, intervalMs);
  });
}

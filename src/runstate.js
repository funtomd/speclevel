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
// `exitCode` field; a run writes such an event itself (task 24 is the producer,
// and `contracts/cli.md:243-249` shows no such example).
//
// A reused pid can keep a dead lock alive: `pidAlive` does not check the host,
// which is the documented limit of the staleness rule.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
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
// event and `<event> <name> <state>` for anything else. A `finished` or `failed`
// event carries no target of its own, so the caller passes the one its `started`
// event announced.
function watchLine(event, target) {
  if (event.event === 'stage' && event.state === 'started') {
    return `stage ${event.name} ${event.target} start ${clockAt(event.at)}\n`;
  }
  if (event.event === 'stage' && (event.state === 'finished' || event.state === 'failed')) {
    const where = typeof target === 'string' ? target : '';
    const outcome = event.state === 'finished' ? 'ok' : 'failed';
    const findings = typeof event.findings === 'number' ? event.findings : 0;
    const elapsed = typeof event.elapsedMs === 'number' ? event.elapsedMs : 0;
    return `stage ${event.name} ${where} ${outcome} ${findings} findings ${seconds(elapsed)}s\n`;
  }
  return `${event.event} ${event.name} ${event.state}\n`;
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

// Start a run: refuse a live lock, otherwise replace a stale one, write the header
// and empty the event log so the new run owns its own log.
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

  const existing = readIfPresent(runFile);
  if (existing !== null) {
    const parsed = parseJson(existing);
    if (parsed.ok && isLiveLock(parsed.value)) {
      throw new CliError('E_RUN_ACTIVE', 'another run already holds this specification');
    }
  }

  const header = {
    command,
    startedAt: toIso(now),
    pid,
    args: Array.isArray(args) ? [...args] : [],
  };
  // Empty the log first: if the header write then fails, the run never appears
  // locked, so a half-started run cannot block the next one.
  writeAtomic(logFile, '');
  writeAtomic(runFile, `${JSON.stringify(header)}\n`);
  return withSpecDir(header, dir);
}

// Remove the lock. Never fails when the file is already gone.
export function end(specDir) {
  try {
    rmSync(path.join(String(specDir), RUN_FILE), { force: true });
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
// event land before fn runs; the outcome line and event land after it. A thrown
// fn is re-thrown unchanged after a `failed` event records its message.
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
      state: 'failed',
      elapsedMs,
      error: messageOf(error),
    });
    throw error;
  }

  const elapsedMs = Date.now() - startedMs;
  const findings = countFindings(result);
  out(`stage ${name} ${target} ok ${findings} findings ${seconds(elapsedMs)}s\n`);
  appendEvent(dir, { event: 'stage', name, state: 'finished', elapsedMs, findings });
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
        // it carries, must not be missed.
        while (drain()) {
          // keep reading while the log keeps growing
        }
        settle(lastExit === undefined ? 0 : lastExit);
        return;
      }
      pollTimer = setTimeout(poll, intervalMs);
    };

    if (timeoutMs !== null) {
      timeoutTimer = setTimeout(() => settle(1), timeoutMs);
    }
    pollTimer = setTimeout(poll, intervalMs);
  });
}

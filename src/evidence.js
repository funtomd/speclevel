// The per-task evidence file: the only record of what a task actually did.
// `open` creates it at claim time, `complete` fills the done time and the files
// the task touched, `release` leaves the attempt a release made, and `read`
// reports a malformed record instead of repairing it. This module owns that one
// path and never invents a missing field.
//
// `attempts` is the task's history — one entry per claim, release and close — so a
// second run starts from why the first one stopped. It is optional on disk: a
// record written before the field existed still reads, with an empty history, and
// is rewritten with it only when a command writes the record again.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { CliError } from './exit.js';
import { mkParent, readText, writeAtomic } from './fs-utils.js';

export const EVIDENCE_DIR = 'evidence';

// The history keeps the newest entries only: a task released five times is five
// attempts, not a file that grows with every pass.
export const MAX_ATTEMPTS = 5;

export const ATTEMPT_OUTCOMES = Object.freeze(['claimed', 'released', 'done']);

const FIELDS = ['task', 'owner', 'claimedAt', 'claimCommit', 'doneAt', 'files'];
// `commitPaths` is the full changed-path list found at done, while `files` holds the delivered
// declared paths (or every changed path for a legacy record with no declared write set). A record
// written before the field existed still reads; `complete` always writes it.
const OPTIONAL_FIELDS = ['commitPaths', 'attempts'];
const ATTEMPT_FIELDS = ['owner', 'at', 'outcome'];

function fault(filePath, reason) {
  return new CliError('E_IO', `${filePath}: ${reason}`);
}

// The first reason the history is not the documented shape, or null.
function attemptProblem(attempt) {
  if (attempt === null || typeof attempt !== 'object' || Array.isArray(attempt)) {
    return 'an attempt is not an object';
  }
  for (const field of ATTEMPT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(attempt, field)) {
      return `an attempt is missing field "${field}"`;
    }
    if (typeof attempt[field] !== 'string') {
      return `an attempt's field "${field}" must be a string`;
    }
  }
  if (!ATTEMPT_OUTCOMES.includes(attempt.outcome)) {
    return `an attempt's outcome "${attempt.outcome}" is not one of ${ATTEMPT_OUTCOMES.join(', ')}`;
  }
  const extra = Object.keys(attempt).filter((field) => field !== 'reason' && !ATTEMPT_FIELDS.includes(field));
  if (extra.length > 0) {
    return `an attempt carries unexpected field "${extra[0]}"`;
  }
  if (Object.hasOwn(attempt, 'reason') && attempt.reason !== null && typeof attempt.reason !== 'string') {
    return 'an attempt\'s field "reason" must be a string or null';
  }
  return null;
}

// The first reason the record is not the documented shape, or null. Pure and
// total: `isValid` is this check with the reason dropped.
function shapeProblem(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return 'the record is not an object';
  }
  for (const field of FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) {
      return `missing field "${field}"`;
    }
  }
  for (const field of Object.keys(record)) {
    if (!FIELDS.includes(field) && !OPTIONAL_FIELDS.includes(field)) {
      return 'unexpected extra fields';
    }
  }
  if (typeof record.task !== 'string') return 'field "task" must be a string';
  if (typeof record.owner !== 'string') return 'field "owner" must be a string';
  if (typeof record.claimedAt !== 'string') return 'field "claimedAt" must be a string';
  if (typeof record.claimCommit !== 'string') return 'field "claimCommit" must be a string';
  if (record.doneAt !== null && typeof record.doneAt !== 'string') {
    return 'field "doneAt" must be a string or null';
  }
  if (!Array.isArray(record.files)) return 'field "files" must be an array';
  if (!record.files.every((entry) => typeof entry === 'string')) {
    return 'field "files" must hold strings';
  }
  if (Object.hasOwn(record, 'commitPaths')) {
    if (!Array.isArray(record.commitPaths)) return 'field "commitPaths" must be an array';
    if (!record.commitPaths.every((entry) => typeof entry === 'string')) {
      return 'field "commitPaths" must hold strings';
    }
  }
  if (Object.hasOwn(record, 'attempts')) {
    if (!Array.isArray(record.attempts)) return 'field "attempts" must be an array';
    if (record.attempts.length > MAX_ATTEMPTS) {
      return `field "attempts" must hold at most ${MAX_ATTEMPTS} entries`;
    }
    for (const attempt of record.attempts) {
      const problem = attemptProblem(attempt);
      if (problem !== null) {
        return problem;
      }
    }
  }
  return null;
}

export function evidencePath(specDir, task) {
  return path.join(String(specDir), EVIDENCE_DIR, `${task}.json`);
}

export function isValid(record) {
  return shapeProblem(record) === null;
}

// The history a record carries, copied: a reader never hands out the array it
// would then mutate. A record written before the field existed has none, which is
// an empty history and not a fault.
function attemptsOf(record) {
  if (record === null || record === undefined || !Array.isArray(record.attempts)) {
    return [];
  }
  return record.attempts.map((attempt) => ({ ...attempt }));
}

// The history with one attempt appended, the newest last and the oldest dropped
// past the cap.
function grown(attempts, attempt) {
  return [...attempts, attempt].slice(-MAX_ATTEMPTS);
}

export function read(specDir, task) {
  const filePath = evidencePath(specDir, task);
  if (!existsSync(filePath)) {
    return null;
  }
  const text = readText(filePath);
  let record;
  try {
    record = JSON.parse(text);
  } catch (error) {
    throw fault(filePath, `invalid JSON: ${error.message}`);
  }
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `invalid evidence record: ${problem}`);
  }
  return { ...record, attempts: attemptsOf(record) };
}

export function open(specDir, task, { owner, claimCommit, claimedAt } = {}) {
  const filePath = evidencePath(specDir, task);
  // Never replace a record silently: a malformed one is reported, not rewritten.
  const current = existsSync(filePath) ? read(specDir, task) : null;
  const record = {
    task: String(task),
    owner,
    claimedAt,
    claimCommit,
    doneAt: null,
    files: [],
    commitPaths: [],
    attempts: grown(attemptsOf(current), {
      owner,
      at: claimedAt,
      outcome: 'claimed',
      reason: null,
    }),
  };
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `cannot write the record: ${problem}`);
  }
  mkParent(filePath);
  writeAtomic(filePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

// The attempt a release leaves. A task released with no readable record — claimed
// before the field existed, or written by hand — keeps working and records
// nothing: the marker move is the release, and the attempt is the note it leaves
// when there is a record to leave it on.
export function release(specDir, task, { at, reason } = {}) {
  let current;
  try {
    current = read(specDir, task);
  } catch {
    return null;
  }
  if (current === null || current.owner === '') {
    return null;
  }
  const filePath = evidencePath(specDir, task);
  const record = {
    ...current,
    attempts: grown(attemptsOf(current), {
      owner: current.owner,
      at,
      outcome: 'released',
      reason: typeof reason === 'string' && reason !== '' ? reason : null,
    }),
  };
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `cannot write the record: ${problem}`);
  }
  writeAtomic(filePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export function complete(specDir, task, { doneAt, files, commitPaths } = {}) {
  const filePath = evidencePath(specDir, task);
  const current = read(specDir, task);
  if (current === null) {
    throw fault(filePath, 'there is no evidence record to complete');
  }
  if (current.owner === '') {
    throw fault(filePath, 'the record has no owner');
  }
  const record = {
    task: current.task,
    owner: current.owner,
    claimedAt: current.claimedAt,
    claimCommit: current.claimCommit,
    doneAt,
    files: Array.isArray(files) ? [...files] : files,
    commitPaths: Array.isArray(commitPaths)
      ? [...commitPaths]
      : (Array.isArray(files) ? [...files] : files),
    attempts: grown(attemptsOf(current), {
      owner: current.owner,
      at: doneAt,
      outcome: 'done',
      reason: null,
    }),
  };
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `cannot write the record: ${problem}`);
  }
  writeAtomic(filePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

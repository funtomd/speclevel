// The per-task evidence file: the only record of what a task actually did.
// `open` creates it at claim time, `complete` fills the done time and the files
// the task touched, and `read` reports a malformed record instead of repairing
// it. This module owns that one path and never invents a missing field.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { CliError } from './exit.js';
import { mkParent, readText, writeAtomic } from './fs-utils.js';

export const EVIDENCE_DIR = 'evidence';

const FIELDS = ['task', 'owner', 'claimedAt', 'claimCommit', 'doneAt', 'files'];

function fault(filePath, reason) {
  return new CliError('E_IO', `${filePath}: ${reason}`);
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
  if (Object.keys(record).length !== FIELDS.length) {
    return 'unexpected extra fields';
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
  return null;
}

export function evidencePath(specDir, task) {
  return path.join(String(specDir), EVIDENCE_DIR, `${task}.json`);
}

export function isValid(record) {
  return shapeProblem(record) === null;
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
  return record;
}

export function open(specDir, task, { owner, claimCommit, claimedAt } = {}) {
  const filePath = evidencePath(specDir, task);
  if (existsSync(filePath)) {
    // Never replace a record silently: a malformed one is reported, not rewritten.
    read(specDir, task);
  }
  const record = {
    task: String(task),
    owner,
    claimedAt,
    claimCommit,
    doneAt: null,
    files: [],
  };
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `cannot write the record: ${problem}`);
  }
  mkParent(filePath);
  writeAtomic(filePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export function complete(specDir, task, { doneAt, files } = {}) {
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
  };
  const problem = shapeProblem(record);
  if (problem !== null) {
    throw fault(filePath, `cannot write the record: ${problem}`);
  }
  writeAtomic(filePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

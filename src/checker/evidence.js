// Evidence and drift checker: a done task whose record is missing, and an open
// task whose every declared output already exists in the working tree.
//
// Pure: a parsed task set, an evidence reader and a Tree port in, findings out.
// The module imports no filesystem module of its own - the reader is the
// caller's binding of src/evidence.js, and the Tree port answers exactly one
// question, whether an output path exists. A caller that hands over no reader,
// or no tree, proves nothing, so that finding does not fire.
//
// The evidence finding sits on the task line, because the marker is the claim
// that disagrees with the record; its file is the record the task should have,
// `evidence/<task>.json`, relative to the spec directory, and its message names
// the same path under `specDir`. The drift finding names `tasks.md`, where the
// open marker stands.

import { makeFinding } from '../findings.js';

const TASKS_FILE = 'tasks.md';
const EVIDENCE_DIR = 'evidence';

const OPEN_MARKERS = new Set([' ', '~']);

function isTaskSet(value) {
  return value !== null && typeof value === 'object' && value.items instanceof Map;
}

// The record's path inside the spec directory - the finding's `file` field.
function evidenceFile(number) {
  return `${EVIDENCE_DIR}/${number}.json`;
}

// The same path under the caller's spec directory, for the message only.
function recordPath(specDir, number) {
  const base = typeof specDir === 'string' ? specDir.replace(/[\\/]+$/, '') : '';
  return base === '' ? evidenceFile(number) : `${base}/${evidenceFile(number)}`;
}

// A record is absent only when the reader proves it. No reader proves nothing,
// so the finding cannot fire, exactly like the drift finding without a tree.
function hasRecord(readEvidence, number) {
  if (typeof readEvidence !== 'function') {
    return true;
  }
  const record = readEvidence(number);
  return record !== null && record !== undefined;
}

function existsIn(tree, target) {
  if (tree === null || tree === undefined || typeof tree.exists !== 'function') {
    return false;
  }
  const path = String(target ?? '').trim();
  if (path === '') {
    return false;
  }
  try {
    return tree.exists(path) === true;
  } catch {
    return false;
  }
}

// An empty list is not "all outputs exist": `Outputs: none` says the task writes
// nothing, so no tree can prove it done.
function allOutputsExist(tree, outputs) {
  return outputs.length > 0 && outputs.every((output) => existsIn(tree, output));
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left - right;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

/**
 * Check the two marker lies of a plan.
 *
 * `tasks` is a `parseTasks` result, `readEvidence(taskNumber)` returns the
 * record or null, `tree` is the Tree port (absent when the caller cannot look at
 * the working tree), and `specDir` is the specification directory the evidence
 * paths are relative to.
 *
 * Returns findings ordered by file, line and code, one per task per code.
 */
export function checkEvidence({ tasks, tree, readEvidence, specDir } = {}) {
  const findings = [];
  if (!isTaskSet(tasks)) {
    return findings;
  }

  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null || task.manual === true) {
      continue;
    }
    const label = String(task.number ?? number);
    const line = task.line === undefined ? null : task.line;

    if (task.marker === 'x') {
      if (!hasRecord(readEvidence, label)) {
        findings.push(
          makeFinding(
            'TASK_EVIDENCE_MISSING',
            evidenceFile(label),
            line,
            `task ${label} is marked done and ${recordPath(specDir, label)} is missing`,
          ),
        );
      }
      continue;
    }

    if (OPEN_MARKERS.has(task.marker)) {
      const outputs = Array.isArray(task.outputs) ? task.outputs : [];
      if (allOutputsExist(tree, outputs)) {
        findings.push(
          makeFinding(
            'TASK_ALREADY_IMPLEMENTED',
            TASKS_FILE,
            line,
            `task ${label} is open and every output it declares already exists: ${outputs.join(', ')}`,
          ),
        );
      }
    }
  }

  findings.sort(compareFindings);
  return findings;
}

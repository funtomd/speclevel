// The project's append-only run history: one line per verb invocation, never rewritten.
//
// `<spec>/.run.jsonl` is rebuilt by every run, so it says what the last run did and nothing about how
// often a verb ran. This file is that count: `.speclevel/history.jsonl` at the project root, one
// `{"verb":"check","spec":"demo","at":"<iso>","exit":0}` line per call, and a verb that names no
// specification records `"spec":null`. Nothing truncates it and nothing rewrites it; `check` reads it
// back for its `RUN_OFF_LOOP` finding and every other verb appends the same shape so the record is
// complete.
//
// The reader is silent about a line it cannot use - a broken JSON line, a record whose verb the table
// does not carry, a field of the wrong type, or a missing file - because an old or damaged history is
// a project with nothing to say, never a crash and never a finding of its own. `init` adds the file
// to the project's ignore block (`IGNORE_PATTERNS` in `src/commands/init.js`).

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { isKnown } from './verbs.js';

export const HISTORY_DIR = '.speclevel';
export const HISTORY_FILE = 'history.jsonl';

// The verbs whose own command already writes to the project or the specification. The dispatch
// boundary records exactly these and leaves the read-only verbs alone: `plan`, `next`, `lane`,
// `list`, `show`, `schema`, `resolve`, `context` and `status` promise to write nothing, and `init`
// scaffolds the workspace, owns the ignore block and must write nothing on `--dry-run`, so a line of
// its own log would break both promises. They are named as a set rather than inferred, so the rule
// sits where the file is written.
const UNLOGGED = new Set([
  'init', 'plan', 'next', 'lane', 'list', 'show', 'schema', 'resolve', 'context', 'status',
]);

export function isLogged(verb) {
  return !UNLOGGED.has(String(verb));
}

export function historyPath(rootDir) {
  return path.join(String(rootDir), HISTORY_DIR, HISTORY_FILE);
}

// One record, or null when the parsed value is not one this tool wrote.
function asRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  if (!isKnown(value.verb) || (value.spec !== null && typeof value.spec !== 'string')) {
    return null;
  }
  return {
    verb: String(value.verb),
    spec: typeof value.spec === 'string' ? value.spec : null,
    at: typeof value.at === 'string' ? value.at : null,
    exit: Number.isInteger(value.exit) ? value.exit : null,
  };
}

// Every usable record, in file order. A missing file is an empty history.
export function readHistory(rootDir) {
  let text;
  try {
    text = readFileSync(historyPath(rootDir), 'utf8');
  } catch {
    return [];
  }
  const records = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const record = asRecord(parsed);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

// How often `verb` ran on `spec` in these records; `spec` may be null for a verb that names none.
export function countRuns(records, verb, spec) {
  let count = 0;
  for (const record of Array.isArray(records) ? records : []) {
    if (record.verb === verb && record.spec === spec) {
      count += 1;
    }
  }
  return count;
}

// Append one run. A history line records the run and never decides it: a project whose
// `.speclevel/` cannot be written keeps its command's own result instead of failing on its log.
export function appendRun(rootDir, { verb, spec, exit }) {
  const record = {
    verb: String(verb),
    spec: typeof spec === 'string' && spec !== '' ? spec : null,
    at: new Date().toISOString(),
    exit: Number.isInteger(exit) ? exit : null,
  };
  try {
    mkdirSync(path.join(String(rootDir), HISTORY_DIR), { recursive: true });
    appendFileSync(historyPath(rootDir), `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // shortcut: a failed append leaves no line, the way a project on a read-only volume has no
    // history; the command's own output is the record of that run. Upgrade if a caller ever needs
    // the write failure itself to be visible.
  }
}

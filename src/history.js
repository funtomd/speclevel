// The project's append-only run history: one line per verb invocation, never rewritten.
//
// `<spec>/.run.jsonl` is rebuilt by every run, so it says what the last run did and nothing about how
// often a verb ran. This file is that log: `.speclevel/history.jsonl` at the project root, one
// `{"verb":"check","spec":"demo","at":"<iso>","exit":0,"hash":"<hex>"}` line per call, and a verb that
// names no specification records `"spec":null`. Nothing truncates it and nothing rewrites it; `check`
// reads it back for its `RUN_REDUNDANT_CHECK` finding and every other verb appends the same shape so
// the record is complete.
//
// A line that names a specification also carries `hash`: a stable digest of that specification's files
// (paths and contents, sorted, no timestamps) together with the project-level files the run read
// (`PROJECT_FILES`: the rule register and the configuration), so `check` can tell a pass that had
// something new to read from a pass that read exactly what the previous one did. A `claim`, `done` or
// `release` adds the `owner` it acted as, which is how a shell that cannot export `SPECLEVEL_OWNER`
// still hands the owner to the next call.
//
// The reader is silent about a line it cannot use - a broken JSON line, a record whose verb the table
// does not carry, a field of the wrong type, or a missing file - because an old or damaged history is
// a project with nothing to say, never a crash and never a finding of its own. `init` adds the file
// to the project's ignore block (`IGNORE_PATTERNS` in `src/commands/init.js`).

import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

// The three verbs that act as an owner. Their runs are the ones a later call can inherit an owner
// from, and the only ones whose history line carries the name.
export const OWNER_VERBS = new Set(['claim', 'done', 'release']);

// The two files a run writes into the specification it reads. Hashing them would make every call
// differ from the one before it, which is the opposite of what the hash is for.
const RUN_FILES = new Set(['.run.json', '.run.jsonl']);

// The project-level files a run reads outside the specification directory: the rule register every
// block is judged against and the configuration that decides which files the run reads at all. They
// change what the next pass has to read exactly as an edit inside the specification does, so they are
// part of the digest; a project that carries neither hashes what it has.
const PROJECT_FILES = Object.freeze([
  ['principles.md'],
  ['.speclevel', 'config.json'],
]);

export function isLogged(verb) {
  return !UNLOGGED.has(String(verb));
}

export function isOwnerVerb(verb) {
  return OWNER_VERBS.has(String(verb));
}

export function historyPath(rootDir) {
  return path.join(String(rootDir), HISTORY_DIR, HISTORY_FILE);
}

// One record, or null when the parsed value is not one this tool wrote. A field of the wrong type is
// read as absent, the way the reader treats every other damaged value: silence, never a refusal.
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
    hash: typeof value.hash === 'string' && value.hash !== '' ? value.hash : null,
    owner: typeof value.owner === 'string' && value.owner !== '' ? value.owner : null,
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

// Every regular file under `dir`, as posix-relative paths, in one sorted order: the digest must not
// depend on the order the filesystem hands the names back.
function collectFiles(dir, prefix, out) {
  let entries;
  try {
    entries = readdirSync(path.join(dir, prefix), { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((left, right) => (left.name < right.name ? -1 : (left.name > right.name ? 1 : 0)));
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      collectFiles(dir, relative, out);
      continue;
    }
    if (!entry.isFile() || (prefix === '' && RUN_FILES.has(entry.name))) {
      continue;
    }
    out.push(relative);
  }
}

/**
 * A stable digest of one specification's files at the moment of the call: paths and contents, sorted,
 * with no timestamp and nothing the run itself writes into that directory. When `projectRoot` is given,
 * the project-level files the run read (`PROJECT_FILES`) are folded in under their project paths, so an
 * edit to the rule register or the configuration also answers a different digest. The same tree read
 * twice answers the same value, which is the whole point. A path that is not a directory has no digest,
 * and a caller reads null as "nothing to compare".
 */
export function specificationHash(specDir, projectRoot = null) {
  if (typeof specDir !== 'string' || specDir === '') {
    return null;
  }
  try {
    if (!statSync(specDir).isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }
  const files = [];
  collectFiles(specDir, '', files);
  const digest = createHash('sha256');
  for (const relative of files) {
    let bytes;
    try {
      bytes = readFileSync(path.join(specDir, relative));
    } catch {
      continue;
    }
    digest.update(relative);
    digest.update('\u0000');
    digest.update(bytes);
    digest.update('\u0000');
  }
  if (typeof projectRoot === 'string' && projectRoot !== '') {
    for (const parts of PROJECT_FILES) {
      let bytes;
      try {
        if (!statSync(path.join(projectRoot, ...parts)).isFile()) {
          continue;
        }
        bytes = readFileSync(path.join(projectRoot, ...parts));
      } catch {
        continue;
      }
      digest.update(parts.join('/'));
      digest.update('\u0000');
      digest.update(bytes);
      digest.update('\u0000');
    }
  }
  return digest.digest('hex').slice(0, 16);
}

// The owner the most recent owner-taking run of the project acted as, or '' when the project has
// none. It is the project's answer rather than one specification's: a run started in a fresh shell
// inherits the owner the last `claim`, `done` or `release` recorded, whatever it worked on.
export function lastOwner(records) {
  const list = Array.isArray(records) ? records : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const record = list[index];
    if (isOwnerVerb(record.verb) && typeof record.owner === 'string' && record.owner !== '') {
      return record.owner;
    }
  }
  return '';
}

// Append one run. A history line records the run and never decides it: a project whose
// `.speclevel/` cannot be written keeps its command's own result instead of failing on its log.
export function appendRun(rootDir, { verb, spec, exit, hash, owner }) {
  const record = {
    verb: String(verb),
    spec: typeof spec === 'string' && spec !== '' ? spec : null,
    at: new Date().toISOString(),
    exit: Number.isInteger(exit) ? exit : null,
  };
  if (typeof hash === 'string' && hash !== '') {
    record.hash = hash;
  }
  if (typeof owner === 'string' && owner !== '') {
    record.owner = owner;
  }
  try {
    mkdirSync(path.join(String(rootDir), HISTORY_DIR), { recursive: true });
    appendFileSync(historyPath(rootDir), `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // shortcut: a failed append leaves no line, the way a project on a read-only volume has no
    // history; the command's own output is the record of that run. Upgrade if a caller ever needs
    // the write failure itself to be visible.
  }
}

// The recorded review round: the scope a round read, compared with the set the specification
// implies (`specs/schema-profiles-explore/contracts/record.md`, "What the scope must cover").
//
// The recording verb writes what the round read; this checker is the judge of whether that was
// everything. A round reads the artifacts of the specification, every file under `contracts/`, the
// task output paths that exist in the tree at the time of the round, and the paths its amendments
// fragment — the one definition, stated identically in the review skill's `SKILL.md`. The review
// ledger itself is excluded: it is written by the round, so requiring it would make every recorded
// scope narrow. A scope smaller than that set is `RECORD_SCOPE_NARROW` at critical, so a delta-only
// round becomes detectable instead of discouraged.
//
// A path a task writes is required only once it exists in the tree: a pre-implementation round
// cannot have read a file nobody has written yet, so requiring it would make the criterion
// impossible by construction. A file that is there and was not read is still narrow. `record` runs
// the same comparison before it writes (`src/commands/record.js`), through `missingScopePaths`.
//
// Pure with respect to the filesystem: every read goes through the Tree port, so the comparison is
// proved against an in-memory specification and touches no disk. A specification that carries no
// recorded scope produces no finding: the record is a review act, and its absence is the gate's
// `GATE_NOT_APPROVED`, not this checker's.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

import { primaryArtifact, readSpecFiles } from './discover.js';

const AMENDMENTS_DIR = 'amendments';
const FILES_LINE = /^\s*-\s*Files:\s*(.*)$/;
const FRAGMENT_HEADING = /^###\s+`([^`]+)`/;

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function asText(value) {
  return typeof value === 'string' ? value : null;
}

function readText(tree, file) {
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return null;
  }
  try {
    const text = tree.read(file);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

// A scope entry as the checker compares it: no backticks or quotes, '/' separators, no leading
// './', no `:line` suffix and no specification-directory prefix, so `specs/x/intent.md`,
// `x/intent.md` and `intent.md` are one path.
function clean(raw) {
  return String(raw ?? '')
    .replace(/[`"']/g, '')
    .replace(/\\/g, '/')
    .replace(/:\d+$/, '')
    .replace(/^\.\//, '')
    .trim();
}

function normalize(raw, dir) {
  let value = clean(raw);
  const prefix = dir === '' ? '' : `${dir}/`;
  if (prefix !== '' && value.startsWith(prefix)) {
    value = value.slice(prefix.length);
  }
  return value;
}

// The `Files:` paths of the task plan: every path a task writes, because a round that judged a unit
// without opening the files that unit writes did not read it.
function taskPaths(text) {
  const paths = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = FILES_LINE.exec(line);
    if (match === null) {
      continue;
    }
    for (const raw of match[1].split(',')) {
      const value = raw.trim();
      if (value !== '') {
        paths.push(value);
      }
    }
  }
  return paths;
}

// The paths the specification's own amendments fragment: each fragment is headed by the file it
// supersedes, and a round that never opened it cannot have judged the supersession.
function amendmentPaths(tree, dir) {
  const base = join(dir, AMENDMENTS_DIR);
  if (tree === null || tree === undefined || typeof tree.list !== 'function' || !tree.isDir(base)) {
    return [];
  }
  const paths = [];
  for (const name of tree.list(base)) {
    if (!name.endsWith('.md') || tree.isDir(join(base, name))) {
      continue;
    }
    const text = readText(tree, join(base, name));
    for (const line of String(text ?? '').split(/\r?\n/)) {
      const match = FRAGMENT_HEADING.exec(line);
      if (match !== null) {
        paths.push(match[1]);
      }
    }
  }
  return paths;
}

// True when the tree holds the path. A caller with no Tree port knows nothing about existence,
// and requiring the path is the conservative answer: nothing is dropped silently.
function existsIn(tree, path) {
  if (tree === null || tree === undefined || typeof tree.exists !== 'function') {
    return true;
  }
  try {
    return tree.exists(path);
  } catch {
    return false;
  }
}

// The paths a round of this specification must have read, without duplicates.
function requiredPaths(files, tree, dir) {
  const required = [];
  const add = (raw) => {
    const path = clean(raw);
    if (path !== '' && !required.includes(path)) {
      required.push(path);
    }
  };

  add(primaryArtifact(files).file);
  if (asText(files.architecture) !== null) {
    add('architecture.md');
  }
  for (const name of Array.isArray(files.contracts) ? files.contracts : []) {
    add(`contracts/${name}`);
  }
  if (asText(files.tasks) !== null) {
    add('tasks.md');
  }
  if (asText(files.grill) !== null) {
    add('grill.md');
  }
  // The review ledger is written by the round that records this scope, so requiring it would make
  // every recorded round narrow by construction. It is read as context, never as a required read.
  for (const path of taskPaths(files.tasks)) {
    if (existsIn(tree, clean(path))) {
      add(path);
    }
  }
  for (const path of amendmentPaths(tree, dir)) {
    add(path);
  }
  return required;
}

// The recorded scope: the frontmatter field the recording verb writes as comma-separated paths.
function recordedScope(text) {
  if (typeof text !== 'string') {
    return [];
  }
  const parsed = parseFrontmatter(text);
  const raw = parsed.ok && typeof parsed.fields.scope === 'string' ? parsed.fields.scope : '';
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/**
 * The paths a round of this specification must have read that `scope` leaves out.
 *
 * The one comparison both callers make: `checkRecord` reports it as `RECORD_SCOPE_NARROW` and
 * `record` refuses the write with `E_RECORD_SCOPE_NARROW` before the field lands, so the two can
 * never drift about what a complete scope is. `dir` is specification-relative, `files` the
 * `readSpecFiles` result (read through `tree` when absent), `tree` the Tree port and `scope` the
 * raw `--scope` entries.
 */
export function missingScopePaths({ dir = '', files = null, tree = null, scope = [] } = {}) {
  const specDir = String(dir ?? '');
  const discovered = files !== null && files !== undefined && typeof files === 'object'
    ? files
    : readSpecFiles(tree, specDir);
  const recorded = (Array.isArray(scope) ? scope : []).map((entry) => normalize(entry, specDir));
  return requiredPaths(discovered, tree, specDir)
    .filter((path) => !recorded.some((entry) => entry === path || entry.endsWith(`/${path}`)));
}

/**
 * The scope finding of one specification directory, or an empty list.
 *
 * `dir` is specification-relative, `files` the `readSpecFiles` result (read through `tree` when
 * absent) and `tree` the Tree port. A specification with no recorded `scope` produces nothing.
 */
export function checkRecord({ dir = '', files = null, tree = null } = {}) {
  const specDir = String(dir ?? '');
  const discovered = files !== null && files !== undefined && typeof files === 'object'
    ? files
    : readSpecFiles(tree, specDir);
  const primary = primaryArtifact(discovered);
  const scope = recordedScope(primary.text);
  if (scope.length === 0) {
    return [];
  }

  const missing = missingScopePaths({ dir: specDir, files: discovered, tree, scope });
  if (missing.length === 0) {
    return [];
  }
  return [
    makeFinding(
      'RECORD_SCOPE_NARROW',
      primary.file,
      null,
      `the recorded scope omits ${missing.length} path(s) the specification implies: ${missing.join(', ')}`,
    ),
  ];
}

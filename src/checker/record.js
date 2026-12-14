// The recorded review round: the scope a round read, compared with the set the specification
// implies (`specs/schema-profiles-explore/contracts/record.md`, "What the scope must cover").
//
// The recording verb writes what the round read; this checker is the judge of whether that was
// everything. A round reads the artifacts of the specification, every file under `contracts/` and the
// paths its amendments fragment — the one definition the review skill's `SKILL.md` repeats. The review
// ledger itself is excluded: it is written by the round, so requiring it would make every recorded
// scope narrow. A scope smaller than that set is `RECORD_SCOPE_NARROW` at critical, so a delta-only
// round becomes detectable instead of discouraged.
//
// A task's own files are never required: a round is recorded before the code it approves exists, and a
// file a task creates afterwards must not make that correct review read narrow. The work a task
// produced is guarded by `done` and by its evidence record, not by the scope. `record` runs the same
// comparison before it writes (`src/commands/record.js`), through `missingScopePaths`.
//
// Pure with respect to the filesystem: every read goes through the Tree port, so the comparison is
// proved against an in-memory specification and touches no disk. A specification that carries no
// recorded scope produces no finding: the record is a review act, and its absence is the gate's
// `GATE_NOT_APPROVED`, not this checker's.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';
import { parseTasks } from '../markers.js';

import { primaryArtifact, readSpecFiles } from './discover.js';

const AMENDMENTS_DIR = 'amendments';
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
// `x/intent.md` and `intent.md` are one path. Exported so the recording command normalises a
// `--scope` entry by the same rule before it stores the field and compares it.
function clean(raw) {
  return String(raw ?? '')
    .replace(/[`"']/g, '')
    .replace(/\\/g, '/')
    .replace(/:\d+$/, '')
    .replace(/^\.\//, '')
    .trim();
}

export function normalizeScopeEntry(raw, dir) {
  let value = clean(raw);
  const prefix = dir === '' ? '' : `${dir}/`;
  if (prefix !== '') {
    const at = value.indexOf(prefix);
    if (at !== -1) {
      // A path below the specification names the same file whether it is spec-relative, rooted at the
      // project or absolute (`C:/repo/specs/demo/intent.md`): its tail below `dir` is the entry.
      value = value.slice(at + prefix.length);
    }
  }
  return value;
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

// The paths a round of this specification must have read, without duplicates: the artifacts of the
// unit, every file under `contracts/`, and the paths its amendments fragment. A task's own files are
// not here — the code it approves may not exist yet when the round is recorded, and a file that
// appears afterwards is the task's business, guarded by `done` and its evidence record.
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
  for (const path of amendmentPaths(tree, dir)) {
    add(path);
  }
  return required;
}

/**
 * The specification's own scope, for a `review --scope` call that names no paths: the artifacts, the
 * contracts, the amendment fragments and the outputs of the tasks the round read. This is the
 * default the verb records; an explicit path list still wins when the caller gives one.
 */
export function specificationScopePaths({ dir = '', files = null, tree = null } = {}) {
  const specDir = String(dir ?? '');
  const discovered = files !== null && files !== undefined && typeof files === 'object'
    ? files
    : readSpecFiles(tree, specDir);
  const paths = requiredPaths(discovered, tree, specDir);
  const add = (raw) => {
    const path = clean(raw);
    if (path !== '' && !paths.includes(path)) {
      paths.push(path);
    }
  };
  const text = typeof discovered.tasks === 'string' ? discovered.tasks : '';
  const taskSet = parseTasks(text);
  for (const number of taskSet.order) {
    const task = taskSet.items.get(number);
    if (task === null || task === undefined) {
      continue;
    }
    for (const output of Array.isArray(task.outputs) ? task.outputs : []) {
      add(output);
    }
  }
  return paths;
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
  const recorded = (Array.isArray(scope) ? scope : []).map((entry) => normalizeScopeEntry(entry, specDir));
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

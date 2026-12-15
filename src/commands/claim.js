// `claim`, `done` and `release`: move one task line between the three markers and
// keep `evidence/<task>.json` in step.
//
// The three forms share one rule set (contracts/cli.md). Every refusal is decided
// before the first byte is written: the specification is located, `tasks.md` is
// read and parsed, the task is found, the owner and the state are judged, and only
// then is the line rewritten. The change is committed through `commitOnly`, scoped
// to `tasks.md` (and the brief, on the light lane) and the evidence file, so
// unrelated work in the tree never reaches that commit and never refuses it: the one
// uncommitted thing a committing claim refuses is another claim's pending marker,
// which that commit would carry along.
//
// The evidence record is opened at claim time with the commit that was HEAD then
// and completed at done time with the done instant and the paths changed between
// that commit and the working tree, minus the specification's own bookkeeping.
// Every one of the three moves appends its own attempt to the record, so a task
// that was released keeps why it was released and the next claim prints it.
// `src/evidence.js` owns the file; this module owns when it is written and what the
// two moments mean.

import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { parseAmendment } from '../amend.js';
import { parseBrief } from '../checker/brief.js';
import { parseGraph } from '../checker/graph.js';
import { stateOrdinal } from '../checker/lifecycle.js';
import { buildTaskBundle } from './context.js';
import { readInstallRecord } from './init.js';
import { renderBundle } from '../context.js';
import {
  complete,
  evidencePath,
  open,
  read as readEvidence,
  release as releaseEvidence,
} from '../evidence.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { changedSince, commitOnly, dirtyPaths, resolveRef, showFileAt, untrackedPaths } from '../git.js';
import { lastOwner, readHistory } from '../history.js';
import {
  BRIEF_STATES,
  parseStateLine,
  parseTaskLine,
  parseTasks,
  planStateOf,
  rewriteLifecycle,
  rewriteLine,
  rewriteState,
} from '../markers.js';
import { assertValid } from '../schema.js';
import { withBookkeepingLock } from '../lock.js';
import { writeSetCovers, writeSetOf } from '../write-set.js';
import { createTree } from '../tree.js';
import { briefBlockedBy, lightEligible, makeBlockedBy, readAfter, readWaves } from './plan.js';
import { readPlan } from './next.js';

const TASKS_FILE = 'tasks.md';
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';
const DEFAULT_SPECS_DIR = 'specs';
const COMMANDS = new Set(['claim', 'done', 'release']);

// What a release records when the caller gives no `--reason`: the run still works, and the record
// says plainly that nobody explained it.
const RELEASE_NO_REASON = 'no reason given';

// The deviation heading and the two fields the done check reads. `src/amend.js`
// parses the same file for the lane boundary but hands back neither field; the
// decision "a deviation still open on this task blocks done" belongs to this
// command, so the two fields are read here and nothing else is duplicated.
const DEVIATION_HEADING = /^##\s+D(\d+)\s+\u2014\s+\S.*$/;
const DEVIATION_FIELD = /^\s*[-*]\s*(task|status)\s*:\s*(.*)$/;
const H2 = /^##(?:\s|$)/;
// The status that settles a deviation: any value but `open` closes the entry, and `applied` is the one
// the deviation lane writes, so the refusal names it instead of leaving the reader to guess.
const DEVIATION_CLOSED = 'applied';

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains is the
// two positionals plus this command group's own flags.
function parseArgs(argv) {
  const positionals = [];
  let owner;
  let specsDir;
  let noCommit = false;
  let next = false;
  let reason;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--no-commit' || token.startsWith('--no-commit=')) {
      noCommit = true;
    } else if (token === '--next' || token.startsWith('--next=')) {
      next = true;
    } else if (token === '--reason') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--reason'");
      }
      reason = value;
      index += 1;
    } else if (token.startsWith('--reason=')) {
      reason = token.slice('--reason='.length);
    } else if (token === '--owner') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--owner'");
      }
      owner = value;
      index += 1;
    } else if (token.startsWith('--owner=')) {
      owner = token.slice('--owner='.length);
    } else if (token === '--specs-dir') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token.startsWith('--')) {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, owner, specsDir, noCommit, next, reason };
}

// The specification slug, and the task number when one was given. The light lane's family takes
// its subject from the plan when no number is passed (contracts/brief.md, 4.10); the heavy lane
// still refuses a missing number, as it always has, because only the light lane's contract gained
// the default subject.
function pickSubject(positionals) {
  if (positionals.length < 1) {
    throw usage('expected <spec> [<task>]');
  }
  if (positionals.length > 2) {
    throw usage(`unexpected argument '${positionals[2]}'`);
  }
  return { spec: positionals[0], task: positionals.length === 2 ? positionals[1] : null };
}

// `--owner` wins; otherwise the environment variable. An empty value at either
// level is treated as absent, so `SPECLEVEL_OWNER=` never claims anonymously.
function ownerOrEmpty(flag) {
  const fromEnv = typeof process.env.SPECLEVEL_OWNER === 'string' ? process.env.SPECLEVEL_OWNER.trim() : '';
  const fromFlag = typeof flag === 'string' ? flag.trim() : '';
  return fromFlag !== '' ? fromFlag : fromEnv;
}

function noOwner() {
  return new CliError('E_NO_OWNER', 'pass --owner or set SPECLEVEL_OWNER');
}

// The owner the project's last owner-taking run acted as, announced once so the run says where the
// name came from. It is the third answer, after the flag and the environment variable, and it exists
// because a harness that starts a fresh shell per command cannot export a variable to the next call.
// A project whose history carries no owner answers '' and the refusal stands unchanged.
//
// The note travels on stdout: a shell turns any stderr write of a native command into a failure even
// when the exit code is 0 (PowerShell 5.1), and a claim that committed must not read as a failed one.
// Under `--json` stdout carries the payload and nothing else, and the payload already names the owner.
function ownerFromHistory(projectRoot, json) {
  const owner = lastOwner(readHistory(projectRoot));
  if (owner !== '' && json !== true) {
    process.stdout.write(`owner ${owner} (from the project's history)\n`);
  }
  return owner;
}

// The owner `done` acts as when no flag names one: the owner the task's own claim recorded. The
// reader reports a malformed record itself; a task never claimed has no record and falls through to
// the project's history.
function claimedOwner(specDir, taskNumber) {
  const record = readEvidence(specDir, taskNumber);
  return record === null ? '' : record.owner;
}

// The specification directory under the specs root. A name with a separator or a
// dot-only segment is not a specification name; it matches no directory.
function specDirectory(projectRoot, specsDirFlag, spec) {
  const root = typeof specsDirFlag === 'string' && specsDirFlag !== '' ? specsDirFlag : DEFAULT_SPECS_DIR;
  const name = typeof spec === 'string' ? spec.trim() : '';
  const valid = name !== '' && name !== '.' && name !== '..'
    && !name.includes('/') && !name.includes('\\');
  if (!valid) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${spec}' under ${root}`);
  }
  const target = path.resolve(projectRoot, root, name);
  let isDirectory = false;
  try {
    isDirectory = statSync(target).isDirectory();
  } catch {
    isDirectory = false;
  }
  if (!isDirectory) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${name}' under ${root}`);
  }
  return target;
}

// The path a git command accepts: repository-relative, with `/` separators.
function repositoryPath(projectRoot, file) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// A working file under `core.autocrlf` is CRLF while `git show` returns the
// stored LF bytes; that difference is a checkout artifact, never an edit.
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

// True when the working copy differs from the committed text only on the subject
// task's own line, and only in that line's marker and owner comment. Every other
// line must equal `HEAD` byte for byte, so a pending marker left on a *different*
// task by another `--no-commit` run is "any other uncommitted change" and the
// caller refuses it, exactly as contracts/cli.md requires.
//
// The committed subject line is rebuilt with the marker and the owner the working
// line already carries — the state this command has judged — so an equality here
// proves the title, the block fields and every other byte of that line are
// untouched. The rebuild is what lets `done`/`release` complete or undo a task an
// earlier `claim --no-commit` left as `[~]` in the working copy: that pending line
// is the subject line, the one line this command may find already changed.
function markerOnlyDiff(committed, working, subjectLine) {
  const before = normalizeEol(committed).split('\n');
  const now = normalizeEol(working).split('\n');
  if (before.length !== now.length) {
    return false;
  }
  const subjectIndex = subjectLine - 1;
  for (let index = 0; index < before.length; index += 1) {
    if (before[index] === now[index]) {
      continue;
    }
    if (index !== subjectIndex) {
      return false;
    }
    const base = parseTaskLine(before[index]);
    const line = parseTaskLine(now[index]);
    if (base === null || line === null || base.number !== line.number) {
      return false;
    }
    if (rewriteLine(before[index], { marker: line.marker, owner: line.owner }) !== now[index]) {
      return false;
    }
  }
  return true;
}

// The brief rule beside the task rule: the working copy must differ from
// `HEAD` on the state line alone, and only in its state and owner. The proof is
// the same one `markerOnlyDiff` makes — the committed line rebuilt with the
// working state must equal the working line byte for byte, so nothing else on
// it moved.
function stateOnlyDiff(committed, working, subjectLine) {
  const before = normalizeEol(committed).split('\n');
  const now = normalizeEol(working).split('\n');
  if (before.length !== now.length) {
    return false;
  }
  const subjectIndex = subjectLine - 1;
  for (let index = 0; index < before.length; index += 1) {
    if (before[index] === now[index]) {
      continue;
    }
    if (index !== subjectIndex) {
      return false;
    }
    const base = parseStateLine(before[index]);
    const line = parseStateLine(now[index]);
    if (base === null || line === null || !BRIEF_STATES.includes(line.state)) {
      return false;
    }
    if (rewriteState(before[index], { state: line.state, owner: line.owner }).text !== now[index]) {
      return false;
    }
  }
  return true;
}

// Refuse a file whose uncommitted difference is more than the subject line: the
// marker commit must never sweep another task's pending marker, another state
// line or an unrelated edit into itself. The evidence record is this command's
// own output — written and committed here, or left uncommitted by an earlier
// `--no-commit` — so it never refuses on its own; the query is scoped to the two
// paths that commit can carry (this task's file and this task's record), so
// untracked work elsewhere is irrelevant, and it goes through `git.js`, the only
// module that spawns a process.
function assertClean({ projectRoot, taskFile, recordFile, subjectLine, sameLine = markerOnlyDiff }) {
  const relative = repositoryPath(projectRoot, taskFile);
  const record = repositoryPath(projectRoot, recordFile);
  const dirty = dirtyPaths(projectRoot, [relative, record]);
  if (!dirty.includes(relative)) {
    return;
  }
  const committed = showFileAt(relative, 'HEAD', projectRoot);
  if (committed !== null && sameLine(committed, readText(taskFile), subjectLine)) {
    return;
  }
  throw new CliError('E_DIRTY', `${relative} has an uncommitted change; commit or revert it first`, EXIT_FINDINGS);
}

// True when a task line other than the subject moves its marker or its owner: another claim's
// pending `[~]`, which is never this claim's to carry. The comparison is by task number, so an
// inserted or removed line cannot hide a pending marker; every other difference — a note, a new
// block, a retitled line — travels only because git adds a file whole, and is not a refusal.
function foreignPendingMarker(committed, working, subjectLine) {
  const committedLines = normalizeEol(committed).split('\n');
  const subject = parseTaskLine(committedLines[subjectLine - 1] ?? '');
  const subjectNumber = subject === null ? null : subject.number;
  const before = new Map();
  for (const line of committedLines) {
    const task = parseTaskLine(line);
    if (task !== null) {
      before.set(task.number, task);
    }
  }
  for (const line of normalizeEol(working).split('\n')) {
    const task = parseTaskLine(line);
    if (task === null || task.number === subjectNumber) {
      continue;
    }
    const base = before.get(task.number);
    if (base !== undefined && (base.marker !== task.marker || base.owner !== task.owner)) {
      return true;
    }
  }
  return false;
}

// The one thing a committing claim refuses: another claim's pending marker, which the marker commit
// would carry along and close for a caller that never claimed it. Every other uncommitted path —
// outside the specification, or inside it and not the marker — is left exactly as it is, committed by
// nobody: a claim is a bookkeeping act, and it must never refuse because something else in the tree is
// uncommitted. `--no-commit` writes its files and refuses nothing.
function assertNoForeignMarker({ projectRoot, taskFile, subjectLine, noCommit }) {
  if (noCommit) {
    return;
  }
  const relative = repositoryPath(projectRoot, taskFile);
  const committed = showFileAt(relative, 'HEAD', projectRoot);
  if (committed !== null && foreignPendingMarker(committed, readText(taskFile), subjectLine)) {
    throw new CliError(
      'E_DIRTY',
      `${relative} carries another task's uncommitted marker; commit or revert it first`,
      EXIT_FINDINGS,
    );
  }
}

// The paths `init` wrote are the project's scaffolding, not the work a task delivered. The install
// record names them, and a path a task happened to modify that the record also names stays the
// specification's: the whole list is excluded, with no exception. A project with no record, or one
// written before the list existed, excludes nothing — today's behaviour, and never a guess at what an
// install wrote. A record this run cannot read is treated the same way: `done` is the task's
// bookkeeping, and it must not refuse over another file's bytes.
function installScaffolding(projectRoot) {
  let record;
  try {
    record = readInstallRecord(projectRoot);
  } catch {
    return new Set();
  }
  if (record === null || record.paths === null) {
    return new Set();
  }
  return new Set(record.paths);
}

// The paths a `done` records as delivered: everything between the claim commit and the working tree —
// committed or still uncommitted — plus the untracked files `git diff` cannot see, with the
// specification's own directory and the scaffolding `init` wrote removed. The record is about the
// implementation the task changed; the marker, the state line and the evidence file are bookkeeping,
// and counting them as changed paths would fire the lane's breadth trigger on a unit whose tasks
// touched one file each.
function deliveredFiles(claimCommit, projectRoot, specDir) {
  const specRelative = repositoryPath(projectRoot, specDir);
  const bookkeeping = (file) => file === specRelative || file.startsWith(`${specRelative}/`);
  const scaffolding = installScaffolding(projectRoot);
  return [
    ...changedSince(claimCommit, projectRoot),
    ...untrackedPaths(projectRoot),
  ].filter((file) => !bookkeeping(file) && !scaffolding.has(file));
}

// The project's own state directory is written by the tool (run history, install record), never by
// the task, so a declared task's scope check ignores it.
function projectBookkeeping(file) {
  return file === '.speclevel' || file.startsWith('.speclevel/');
}

// The paths a `done` records and whether every changed path belongs to the task. A task with a
// declared write set (`Files:`, `Outputs:`, `Modifies:`) refuses any changed path that is neither in
// its own write set nor in another not-done task's write set (a foreign concurrent task, excluded
// from `files` and not a refusal). A legacy task with no declared write set keeps recording every
// changed path as its delivered files.
function scopedDelivery({ tasks, taskNumber, changed }) {
  const task = tasks.items.get(taskNumber);
  const declared = writeSetOf(task);
  if (declared.length === 0) {
    return { files: changed, commitPaths: [...changed] };
  }
  const foreign = [];
  for (const [number, other] of tasks.items) {
    if (number === taskNumber || other.marker === 'x') {
      continue;
    }
    const set = writeSetOf(other);
    if (set.length > 0) {
      foreign.push(set);
    }
  }
  const files = [];
  const violations = [];
  for (const file of changed) {
    if (projectBookkeeping(file)) {
      continue;
    }
    if (writeSetCovers(declared, file)) {
      files.push(file);
    } else if (foreign.some((set) => writeSetCovers(set, file))) {
      // A path another in-flight task declared; it is not this task's delivery and not a refusal.
      continue;
    } else {
      violations.push(file);
    }
  }
  if (violations.length > 0) {
    const offending = [...new Set(violations)].sort();
    throw new CliError(
      'E_SCOPE_VIOLATION',
      `done for task ${taskNumber} changed path(s) outside its declared write set: ${offending.join(', ')}`,
      EXIT_FINDINGS,
    );
  }
  return {
    files: files.sort(),
    commitPaths: [...changed].sort(),
  };
}

// The light lane's artifact whose frontmatter declares the lane: a `brief.md` whose `kind` is
// `light`. The plan (`tasks.md`) is the lane's second artifact and the two commands that read it
// resolve the lane through this same rule.
function lightBrief(specDir) {
  const file = path.join(specDir, BRIEF_FILE);
  if (!existsSync(file)) {
    return null;
  }
  const text = readText(file);
  const parsed = parseFrontmatter(text);
  if (!parsed.ok || parsed.fields.kind !== 'light') {
    return null;
  }
  return { file, text };
}

// Rewrite exactly one line of the file, every other byte untouched.
function patchLine(text, lineNumber, patch) {
  const lines = text.split('\n');
  const index = lineNumber - 1;
  lines[index] = rewriteLine(lines[index], patch);
  return lines.join('\n');
}

// Repository-relative paths only: an entry that escapes the root or is absolute
// cannot name a file of this task.
function relativeOnly(paths) {
  const seen = new Set();
  const result = [];
  for (const entry of paths) {
    const value = String(entry).split(path.sep).join('/');
    if (value === '' || path.isAbsolute(value) || value === '..' || value.startsWith('../')) {
      continue;
    }
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function isoNow() {
  return new Date().toISOString();
}

// The bundle `context` would print for the task just claimed, so the executor needs no second call.
// The JSON result a machine reads is unchanged: the Markdown bundle follows the result line only in
// the text mode, where a person or an agent reads it.
function printBundle({ projectRoot, specDir, spec, taskNumber, json }) {
  if (json) {
    return;
  }
  const tree = createTree(projectRoot);
  const relative = path.relative(projectRoot, specDir).split(path.sep).join('/');
  const payload = buildTaskBundle({ projectRoot, tree, specDir: relative, spec, taskNumber });
  process.stdout.write(renderBundle(payload));
}

// The attempts a previous run left on this task, one line each, before the bundle: a second run
// starts from why the first one stopped instead of paying for the same failure again. A first claim
// has no history and prints nothing extra.
function printAttempts(record, json) {
  if (json || record === null || !Array.isArray(record.attempts)) {
    return;
  }
  const lines = record.attempts.map((attempt, index) => {
    const day = String(attempt.at ?? '').slice(0, 10);
    const why = typeof attempt.reason === 'string' && attempt.reason !== '' ? ` - ${attempt.reason}` : '';
    return `attempt ${index + 1}: ${attempt.outcome} ${day} by ${attempt.owner}${why}\n`;
  });
  process.stdout.write(lines.join(''));
}

// The task `claim --next` takes: the plan's own `next`, the same field `next` and `plan` print, so
// the executor reads the plan once instead of after every `done`. A plan with nothing ready is the
// skill's own stop, `D_NOT_READY`, and it names the tasks that still stand in the way.
function nextSubject(plan) {
  if (plan.next !== null) {
    return plan.next;
  }
  const open = plan.rows.filter((row) => row.state !== 'done').map((row) => row.number);
  const described = open.length === 0
    ? 'the plan has no ready task; every task is done'
    : `the plan has no ready task; still open: ${open.join(', ')}`;
  throw new CliError('D_NOT_READY', described, EXIT_FINDINGS);
}

// True when an amendment names this task and is neither applied nor rejected.
// The status set is the contract's four; a malformed status is treated as open,
// because the change has not been settled.
function amendmentOpen(specDir, taskNumber) {
  const directory = path.join(specDir, 'amendments');
  let names;
  try {
    if (!statSync(directory).isDirectory()) {
      return false;
    }
    names = readdirSync(directory);
  } catch {
    return false;
  }
  for (const name of names) {
    if (!name.endsWith('.md')) {
      continue;
    }
    const file = path.join(directory, name);
    const parsed = parseAmendment(readText(file), file);
    if (parsed.status === 'applied' || parsed.status === 'rejected') {
      continue;
    }
    if (Array.isArray(parsed.affects) && parsed.affects.includes(String(taskNumber))) {
      return true;
    }
  }
  return false;
}

// True when an entry of `deviations.md` names this task and is still `open`.
function deviationOpen(specDir, taskNumber) {
  const file = path.join(specDir, 'deviations.md');
  if (!existsSync(file)) {
    return false;
  }
  const entries = [];
  let current = null;
  for (const line of readText(file).split(/\r?\n/)) {
    if (DEVIATION_HEADING.test(line)) {
      current = { task: null, status: null };
      entries.push(current);
      continue;
    }
    if (H2.test(line)) {
      current = null;
      continue;
    }
    if (current === null) {
      continue;
    }
    const field = DEVIATION_FIELD.exec(line);
    if (field === null) {
      continue;
    }
    if (current[field[1]] === null) {
      current[field[1]] = field[2].trim();
    }
  }
  return entries.some((entry) => entry.task === String(taskNumber) && entry.status === 'open');
}

// The refusal a `done` call raises while a deviation naming the task is still open: the entry is
// settled by its status, so the message names the value the checker accepts instead of leaving the
// reader to find it in the source.
function deviationRefusal(taskNumber) {
  return new CliError(
    'E_DEVIATION_OPEN',
    `a deviation naming task ${taskNumber} is still open; set status ${DEVIATION_CLOSED} in deviations.md`,
    EXIT_FINDINGS,
  );
}

function emit({ command, spec, task, from, to, owner, commit, json }) {
  if (json) {
    process.stdout.write(`${JSON.stringify({
      event: 'result',
      command,
      spec,
      task,
      from,
      to,
      owner,
      commit,
    })}\n`);
    return;
  }
  process.stdout.write(`${spec}#${task}: ${from} -> ${to}\n`);
}

// Write the two files, then commit exactly them. `--no-commit` keeps the writes
// and reports a null commit.
function commitChange({ projectRoot, taskFile, recordFile, message, noCommit }) {
  if (noCommit) {
    return null;
  }
  const paths = [repositoryPath(projectRoot, taskFile)];
  if (existsSync(recordFile)) {
    paths.push(repositoryPath(projectRoot, recordFile));
  }
  const { sha } = commitOnly(paths, message, projectRoot);
  return sha;
}

function unchanged({ command, spec, task, marker, owner, json }) {
  emit({ command, spec, task, from: marker, to: marker, owner, commit: null, json });
  return EXIT_OK;
}

// The light lane's plan file and graph, read together: a task's marker lives in `tasks.md`, and
// the wave order the default subject follows comes from the same file's graph.
function readLightPlan(specDir) {
  const file = path.join(specDir, TASKS_FILE);
  const text = existsSync(file) ? readText(file) : '';
  return { file, text, tasks: parseTasks(text), graph: parseGraph(text) };
}

// The plan's task numbers in wave order: waves ascending, then the tasks the graph assigns nowhere
// in document order, so a plan with a broken graph still hands out its work. The waves come from
// `plan`'s own reader, so both commands walk the graph the same way.
function waveOrderedNumbers(waves, tasks) {
  const order = [];
  const placed = new Set();
  for (const wave of waves) {
    for (const number of wave.tasks) {
      if (!placed.has(number) && tasks.items.has(number)) {
        placed.add(number);
        order.push(number);
      }
    }
  }
  for (const number of tasks.order) {
    if (!placed.has(number)) {
      order.push(number);
    }
  }
  return order;
}

// The subject a light command takes when it is given no number: `claim` takes the first block whose
// marker is `[ ]` and which is not manual, `done` and `release` the first block whose marker is `[~]`
// and whose owner comment names the caller, and never an unclaimed block. `claim` holds every
// candidate to the plan's own eligibility rule — a block whose dependency is not finished is never
// the subject, exactly as `plan` never hands it out — so a default claim cannot reach dependent work
// early. The blockers are the plan's union of the derived and the declared set, the brief's declared
// ids handed over exactly as the plan's two readers do, so the default subject can never take a
// block the plan calls blocked. `done` and `release` are not filtered by eligibility: a block that is
// already claimed is already in hand, and the contract says the `[~]` they take is the caller's own
// (contracts/brief.md, the open task).
function defaultSubject(name, tasks, graph, owner, briefText, specName) {
  const waves = readWaves(graph);
  const declared = briefBlockedBy(briefText, specName, tasks, waves);
  const { setOf } = makeBlockedBy(waves, readAfter(graph), tasks.items, declared);
  for (const number of waveOrderedNumbers(waves, tasks)) {
    const task = tasks.items.get(number);
    if (task === undefined) {
      continue;
    }
    if (name === 'claim') {
      if (!lightEligible(tasks.items, [...setOf(number)])) {
        continue;
      }
      if (task.marker === ' ' && task.manual !== true) {
        return number;
      }
    } else if (task.marker === '~' && task.owner === owner) {
      return number;
    }
  }
  return null;
}

function noSubjectMessage(name) {
  return name === 'claim'
    ? 'the plan holds no open [ ] task to claim'
    : `the plan holds no [~] task claimed by this owner to ${name}`;
}

// The heavy lane's primary artifact, read for the one status its claim refuses on. A specification
// without the file, or without a status the lifecycle knows, has nothing to refuse and keeps the
// base behaviour: only a status earlier than `in-progress` stops the claim.
function heavyStatus(specDir) {
  const file = path.join(specDir, INTENT_FILE);
  if (!existsSync(file)) {
    return null;
  }
  const parsed = parseFrontmatter(readText(file));
  return parsed.ok && typeof parsed.fields.status === 'string' ? parsed.fields.status : null;
}

// The state the plan derives once `number` carries `marker`.
function nextPlanState(tasks, number, marker) {
  const items = new Map(tasks.items);
  items.set(number, { ...tasks.items.get(number), marker });
  return planStateOf(items);
}

// Write the two files a light move owns — the marker in `tasks.md` and the recomputed state line in
// the brief — then commit them with the evidence record as one change.
function commitLight({ projectRoot, plan, briefFile, recordFile, message, noCommit }) {
  if (noCommit) {
    return null;
  }
  const paths = [
    repositoryPath(projectRoot, plan.file),
    repositoryPath(projectRoot, briefFile),
  ];
  if (existsSync(recordFile)) {
    paths.push(repositoryPath(projectRoot, recordFile));
  }
  return commitOnly(paths, message, projectRoot).sha;
}

// The light lane's three moves. A light unit carries a plan of its own: `claim`, `done` and
// `release` move a task marker of `tasks.md` and record the evidence it opens, exactly as the
// heavy family does. The brief's `State:` line is the plan's summary, recomputed with every move
// and rewritten in the same commit as the marker, never in a commit of its own, and the
// frontmatter `status` moves with it through `rewriteLifecycle` — one writer for both halves of
// the lifecycle state. The task number is optional: without one, `claim` takes the first open task
// and `done`/`release` the first task this owner claimed, and a plan with no such block is
// `E_NO_SUBJECT_TASK`.
function runLight(name, { spec, task, specDir, brief, projectRoot, options, json }) {
  let owner = ownerOrEmpty(options.owner);
  const plan = readLightPlan(specDir);
  const relative = repositoryPath(projectRoot, brief.file);

  const requested = task === null || task === undefined ? null : String(task);
  let taskNumber = requested;
  if (taskNumber === null) {
    // The default subject is the block this caller's own marker names, so that form needs the owner.
    owner = owner === '' ? ownerFromHistory(projectRoot, json) : owner;
    if (owner === '') {
      throw noOwner();
    }
    taskNumber = defaultSubject(name, plan.tasks, plan.graph, owner, brief.text, spec);
    if (taskNumber === null) {
      throw new CliError('E_NO_SUBJECT_TASK', noSubjectMessage(name), EXIT_FINDINGS);
    }
  }
  const found = plan.tasks.items.get(taskNumber);
  if (found === undefined) {
    throw new CliError('E_TASK_NOT_FOUND', `${TASKS_FILE} defines no task ${taskNumber}`, 2);
  }
  const marker = found.marker;
  const recordFile = evidencePath(specDir, taskNumber);

  if (found.manual === true) {
    throw new CliError('E_TASK_MANUAL', `task ${taskNumber} is manual and is not moved by the tool`, EXIT_FINDINGS);
  }

  // `done` acts as the owner its own claim recorded when no flag names one; every move then falls
  // back to the owner the project's history recorded, and a project with neither keeps the refusal.
  if (owner === '') {
    if (name === 'done') {
      owner = claimedOwner(specDir, taskNumber);
    }
    if (owner === '') {
      owner = ownerFromHistory(projectRoot, json);
    }
    if (owner === '') {
      throw noOwner();
    }
  }
  const base = { command: name, spec, task: taskNumber, owner, json };

  const { model } = parseBrief(brief.text, { file: relative });
  const state = model.state;
  if (!BRIEF_STATES.includes(state)) {
    throw new CliError(
      'E_IO',
      `${relative} has no "State:" line naming one of open, claimed and done`,
      2,
    );
  }
  // The writer locates the same line the reader read, so the two grammars cannot
  // disagree about which line of the brief is the state line.
  const stateLine = rewriteState(brief.text, { state }).line;
  const clean = () => {
    assertClean({ projectRoot, taskFile: plan.file, recordFile, subjectLine: found.line });
    assertClean({
      projectRoot,
      taskFile: brief.file,
      recordFile,
      subjectLine: stateLine,
      sameLine: stateOnlyDiff,
    });
  };

  if (name === 'claim') {
    // Requirement 5.2: a defect proves itself before the work starts, and a
    // specification that was never started has no task to claim.
    const status = model.lifecycle.status;
    const ordinal = stateOrdinal(status);
    if (ordinal === null || ordinal < stateOrdinal('in-progress')) {
      const described = ordinal === null
        ? `specification status "${status ?? ''}" is not one of the lifecycle states`
        : `specification status "${status}" is earlier than in-progress`;
      throw new CliError('E_NOT_STARTED', described, EXIT_FINDINGS);
    }
    const diagnosis = model.diagnosis;
    if (model.type === 'bug' && (diagnosis === null || diagnosis.command === null || diagnosis.exit === 0)) {
      throw new CliError(
        'E_DIAGNOSIS_MISSING',
        `${relative} is a bug brief with no failing command in its "## Diagnosis" block`,
        EXIT_FINDINGS,
      );
    }
    if (marker === 'x') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is already done`, EXIT_FINDINGS);
    }
    if (marker === '~') {
      if (found.owner === owner) {
        const code = unchanged({ ...base, marker });
        printBundle({ projectRoot, specDir, spec, taskNumber, json });
        return code;
      }
      throw new CliError('E_TASK_CLAIMED', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }

    assertNoForeignMarker({
      projectRoot,
      taskFile: plan.file,
      subjectLine: found.line,
      noCommit: options.noCommit,
    });
    const claimCommit = resolveRef('HEAD', projectRoot);
    if (claimCommit === null) {
      throw new CliError('E_GIT', 'git could not resolve HEAD to a commit', 2);
    }
    // A malformed existing record is reported before anything is written.
    const previous = readEvidence(specDir, taskNumber);
    const claimedAt = isoNow();
    assertValid('evidence', {
      task: taskNumber,
      owner,
      claimedAt,
      claimCommit,
      doneAt: null,
      files: [],
    });
    const nextState = nextPlanState(plan.tasks, taskNumber, '~');
    // The status and the `State:` line move in one text: a claim is work under way, so the
    // specification is in-progress and the brief reads `claimed` (`src/markers.js`).
    const briefOut = rewriteLifecycle(brief.text, {
      target: 'in-progress',
      state: nextState,
      owner: null,
    });
    writeAtomic(plan.file, patchLine(plan.text, found.line, { marker: '~', owner }));
    writeAtomic(brief.file, briefOut.text);
    open(specDir, taskNumber, { owner, claimCommit, claimedAt });
    const commit = commitLight({
      projectRoot,
      plan,
      briefFile: brief.file,
      recordFile,
      message: `claim ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: marker, to: '~', commit });
    printAttempts(previous, json);
    printBundle({ projectRoot, specDir, spec, taskNumber, json });
    return EXIT_OK;
  }

  if (name === 'done') {
    if (marker === 'x') {
      return unchanged({ ...base, marker });
    }
    if (marker !== '~') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is not claimed`, EXIT_FINDINGS);
    }
    if (found.owner !== owner) {
      throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }
    if (amendmentOpen(specDir, taskNumber)) {
      throw new CliError('E_AMEND_OPEN', `an amendment naming task ${taskNumber} is still open`, EXIT_FINDINGS);
    }
    if (deviationOpen(specDir, taskNumber)) {
      throw deviationRefusal(taskNumber);
    }

    clean();
    const record = readEvidence(specDir, taskNumber);
    if (record === null) {
      throw new CliError('E_IO', `${repositoryPath(projectRoot, recordFile)}: there is no evidence record to complete`, 2);
    }
    const changed = relativeOnly(deliveredFiles(record.claimCommit, projectRoot, specDir));
    const { files, commitPaths } = scopedDelivery({
      tasks: plan.tasks,
      taskNumber,
      changed,
    });
    const doneAt = isoNow();
    assertValid('evidence', {
      task: record.task,
      owner: record.owner,
      claimedAt: record.claimedAt,
      claimCommit: record.claimCommit,
      doneAt,
      files,
      commitPaths,
    });
    const nextState = nextPlanState(plan.tasks, taskNumber, 'x');
    // The last done moves the lifecycle itself: the status becomes `done` and the brief reads
    // `done`, so `check` sees no status drift and no state mismatch before `close` runs.
    const briefOut = rewriteLifecycle(brief.text, {
      target: nextState === 'done' ? 'done' : 'in-progress',
      state: nextState,
      owner: null,
    });
    writeAtomic(plan.file, patchLine(plan.text, found.line, { marker: 'x', owner: null }));
    writeAtomic(brief.file, briefOut.text);
    complete(specDir, taskNumber, { doneAt, files, commitPaths });
    const commit = commitLight({
      projectRoot,
      plan,
      briefFile: brief.file,
      recordFile,
      message: `done ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: '~', to: 'x', commit });
    return EXIT_OK;
  }

  // release
  if (marker === ' ') {
    return unchanged({ ...base, marker });
  }
  if (marker === 'x') {
    throw new CliError('E_TASK_STATE', `task ${taskNumber} is done and cannot be released`, EXIT_FINDINGS);
  }
  if (found.owner !== owner) {
    throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
  }

  clean();
  // The release note is written before the commit, so the record lands in the same change as the
  // marker it explains.
  releaseEvidence(specDir, taskNumber, { at: isoNow(), reason: options.reason ?? RELEASE_NO_REASON });
  const nextState = nextPlanState(plan.tasks, taskNumber, ' ');
  const briefOut = rewriteLifecycle(brief.text, {
    target: 'in-progress',
    state: nextState,
    owner: null,
  });
  writeAtomic(plan.file, patchLine(plan.text, found.line, { marker: ' ', owner: null }));
  writeAtomic(brief.file, briefOut.text);
  const commit = commitLight({
    projectRoot,
    plan,
    briefFile: brief.file,
    recordFile,
    message: `release ${spec}#${taskNumber}`,
    noCommit: options.noCommit,
  });
  emit({ ...base, from: '~', to: ' ', commit });
  return EXIT_OK;
}

export async function run(name, argv, globals = {}) {
  if (!COMMANDS.has(name)) {
    throw usage(`unknown command '${name}'`);
  }
  const options = parseArgs(Array.isArray(argv) ? argv : []);
  const { spec, task: named } = pickSubject(options.positionals);
  const projectRoot = path.resolve(typeof globals.dir === 'string' && globals.dir !== '' ? globals.dir : '.');
  // The root is the project's own: `--specs-dir` first, then the configured value, exactly as
  // `check`, `start` and `close` read it, so a project that named `specs-v2` claims there.
  const specsDir = resolveSpecsDir({ flag: options.specsDir, config: readConfig(projectRoot) });
  const specDir = specDirectory(projectRoot, specsDir, spec);

  // `--next` takes its subject from the plan and never from the command line: two sources for the
  // same claim is the disagreement the flag exists to end.
  if (options.next) {
    if (name !== 'claim') {
      throw usage(`'--next' is a claim flag, not a ${name} one`);
    }
    if (named !== null) {
      throw usage(`'--next' takes no <task>; the plan names it, and '${named}' was given as well`);
    }
  }
  // One cross-process lock covers the read, rewrite and commit of all three commands, so two
  // concurrent runs never lose an update or collide on git's index.
  return withBookkeepingLock(projectRoot, () => runLocked(name, {
    spec,
    named,
    options,
    specDir,
    projectRoot,
    json: globals.json === true,
  }));
}

function runLocked(name, { spec, named, options, specDir, projectRoot, json }) {
  const task = options.next ? nextSubject(readPlan(specDir, projectRoot)) : named;

  const brief = lightBrief(specDir);
  if (brief !== null) {
    return runLight(name, {
      spec,
      task,
      specDir,
      brief,
      projectRoot,
      options,
      json,
    });
  }

  // The heavy family still names its task: only the light lane's contract gained a default subject.
  if (task === null) {
    throw usage('expected <spec> <task>');
  }

  const taskFile = path.join(specDir, TASKS_FILE);
  const text = readText(taskFile);
  const tasks = parseTasks(text);
  const found = tasks.items.get(task);
  if (found === undefined) {
    throw new CliError('E_TASK_NOT_FOUND', `${TASKS_FILE} defines no task ${task}`, 2);
  }
  let owner = ownerOrEmpty(options.owner);
  const taskNumber = String(found.number);
  const recordFile = evidencePath(specDir, taskNumber);

  if (found.manual === true) {
    throw new CliError('E_TASK_MANUAL', `task ${taskNumber} is manual and is not moved by the tool`, EXIT_FINDINGS);
  }

  // `done` acts as the owner its own claim recorded when no flag names one; every move then falls
  // back to the owner the project's history recorded, and a project with neither keeps the refusal.
  if (owner === '') {
    if (name === 'done') {
      owner = claimedOwner(specDir, taskNumber);
    }
    if (owner === '') {
      owner = ownerFromHistory(projectRoot, json);
    }
    if (owner === '') {
      throw noOwner();
    }
  }
  const base = { command: name, spec, task: taskNumber, owner, json };

  if (name === 'claim') {
    // The started rule of both lanes: a specification earlier than `in-progress` has no branch and
    // no task to claim, and the answer is the light lane's own refusal.
    const status = heavyStatus(specDir);
    const ordinal = status === null ? null : stateOrdinal(status);
    if (ordinal !== null && ordinal < stateOrdinal('in-progress')) {
      throw new CliError(
        'E_NOT_STARTED',
        `specification status "${status}" is earlier than in-progress`,
        EXIT_FINDINGS,
      );
    }
    if (found.marker === 'x') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is already done`, EXIT_FINDINGS);
    }
    if (found.marker === '~') {
      if (found.owner === owner) {
        const code = unchanged({ ...base, marker: '~' });
        printBundle({ projectRoot, specDir, spec, taskNumber, json });
        return code;
      }
      throw new CliError('E_TASK_CLAIMED', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }

    assertNoForeignMarker({ projectRoot, taskFile, subjectLine: found.line, noCommit: options.noCommit });
    const claimCommit = resolveRef('HEAD', projectRoot);
    if (claimCommit === null) {
      throw new CliError('E_GIT', 'git could not resolve HEAD to a commit', 2);
    }
    // A malformed existing record is reported before anything is written.
    const previous = readEvidence(specDir, taskNumber);
    const claimedAt = isoNow();
    assertValid('evidence', {
      task: taskNumber,
      owner,
      claimedAt,
      claimCommit,
      doneAt: null,
      files: [],
    });
    writeAtomic(taskFile, patchLine(text, found.line, { marker: '~', owner }));
    open(specDir, taskNumber, { owner, claimCommit, claimedAt });
    const commit = commitChange({
      projectRoot,
      taskFile,
      recordFile,
      message: `claim ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: ' ', to: '~', commit });
    printAttempts(previous, json);
    printBundle({ projectRoot, specDir, spec, taskNumber, json });
    return EXIT_OK;
  }

  if (name === 'done') {
    if (found.marker === 'x') {
      return unchanged({ ...base, marker: 'x' });
    }
    if (found.marker !== '~') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is not claimed`, EXIT_FINDINGS);
    }
    if (found.owner !== owner) {
      throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }
    if (amendmentOpen(specDir, taskNumber)) {
      throw new CliError('E_AMEND_OPEN', `an amendment naming task ${taskNumber} is still open`, EXIT_FINDINGS);
    }
    if (deviationOpen(specDir, taskNumber)) {
      throw deviationRefusal(taskNumber);
    }

    assertClean({ projectRoot, taskFile, recordFile, subjectLine: found.line });
    const record = readEvidence(specDir, taskNumber);
    if (record === null) {
      throw new CliError('E_IO', `${repositoryPath(projectRoot, recordFile)}: there is no evidence record to complete`, 2);
    }
    // Everything between the claim commit and the working tree, plus untracked files, with the
    // specification's own directory left out: the work the task delivered, whether committed or not,
    // and none of the bookkeeping the claim wrote.
    const changed = relativeOnly(deliveredFiles(record.claimCommit, projectRoot, specDir));
    const { files, commitPaths } = scopedDelivery({
      tasks,
      taskNumber,
      changed,
    });
    const doneAt = isoNow();
    assertValid('evidence', {
      task: record.task,
      owner: record.owner,
      claimedAt: record.claimedAt,
      claimCommit: record.claimCommit,
      doneAt,
      files,
      commitPaths,
    });
    writeAtomic(taskFile, patchLine(text, found.line, { marker: 'x', owner: null }));
    complete(specDir, taskNumber, { doneAt, files, commitPaths });
    const commit = commitChange({
      projectRoot,
      taskFile,
      recordFile,
      message: `done ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: '~', to: 'x', commit });
    return EXIT_OK;
  }

  // release
  if (found.marker === ' ') {
    return unchanged({ ...base, marker: ' ' });
  }
  if (found.marker === 'x') {
    throw new CliError('E_TASK_STATE', `task ${taskNumber} is done and cannot be released`, EXIT_FINDINGS);
  }
  if (found.owner !== owner) {
    throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
  }

  assertClean({ projectRoot, taskFile, recordFile, subjectLine: found.line });
  // The release note is written before the commit, so the record lands in the same change as the
  // marker it explains.
  releaseEvidence(specDir, taskNumber, { at: isoNow(), reason: options.reason ?? RELEASE_NO_REASON });
  writeAtomic(taskFile, patchLine(text, found.line, { marker: ' ', owner: null }));
  const commit = commitChange({
    projectRoot,
    taskFile,
    recordFile,
    message: `release ${spec}#${taskNumber}`,
    noCommit: options.noCommit,
  });
  emit({ ...base, from: '~', to: ' ', commit });
  return EXIT_OK;
}

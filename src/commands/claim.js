// `claim`, `done` and `release`: move one task line between the three markers and
// keep `evidence/<task>.json` in step.
//
// The three forms share one rule set (contracts/cli.md). Every refusal is decided
// before the first byte is written: the specification is located, `tasks.md` is
// read and parsed, the task is found, the owner and the state are judged, and only
// then is the line rewritten. The change is committed through `commitOnly`, scoped
// to `tasks.md` and the evidence file, so unrelated work in the tree never reaches
// that commit; a `tasks.md` that differs from `HEAD` by more than the subject
// task's own marker line is refused outright.
//
// The evidence record is opened at claim time with the commit that was HEAD then
// and completed at done time with the done instant and the paths changed between
// that commit and HEAD. `src/evidence.js` owns the file; this module owns when it is
// written and what the two moments mean.

import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { parseAmendment } from '../amend.js';
import { parseBrief } from '../checker/brief.js';
import { stateOrdinal } from '../checker/lifecycle.js';
import { complete, evidencePath, open, read as readEvidence } from '../evidence.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { changedSince, commitOnly, dirtyPaths, resolveRef, showFileAt } from '../git.js';
import { BRIEF_STATES, parseStateLine, parseTaskLine, parseTasks, rewriteLine, rewriteState } from '../markers.js';
import { assertValid } from '../schema.js';

const TASKS_FILE = 'tasks.md';
const BRIEF_FILE = 'brief.md';
const DEFAULT_SPECS_DIR = 'specs';
const COMMANDS = new Set(['claim', 'done', 'release']);

// One brief is one task, and its id is always `1` (contracts/brief.md, "The
// state line"); the heavy lane keeps its own task numbering.
const LIGHT_TASK = '1';

// The deviation heading and the two fields the done check reads. `src/amend.js`
// parses the same file for the lane boundary but hands back neither field; the
// decision "a deviation still open on this task blocks done" belongs to this
// command, so the two fields are read here and nothing else is duplicated.
const DEVIATION_HEADING = /^##\s+D(\d+)\s+\u2014\s+\S.*$/;
const DEVIATION_FIELD = /^\s*[-*]\s*(task|status)\s*:\s*(.*)$/;
const H2 = /^##(?:\s|$)/;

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
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--no-commit' || token.startsWith('--no-commit=')) {
      noCommit = true;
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
  return { positionals, owner, specsDir, noCommit };
}

// Exactly the specification slug and the task number; a missing or extra
// positional is a usage error, never a guess.
function pickSubject(positionals) {
  if (positionals.length < 2) {
    throw usage('expected <spec> <task>');
  }
  if (positionals.length > 2) {
    throw usage(`unexpected argument '${positionals[2]}'`);
  }
  return { spec: positionals[0], task: positionals[1] };
}

// `--owner` wins; otherwise the environment variable. An empty value at either
// level is treated as absent, so `SPECLEVEL_OWNER=` never claims anonymously.
function resolveOwner(flag) {
  const fromEnv = typeof process.env.SPECLEVEL_OWNER === 'string' ? process.env.SPECLEVEL_OWNER.trim() : '';
  const fromFlag = typeof flag === 'string' ? flag.trim() : '';
  const owner = fromFlag !== '' ? fromFlag : fromEnv;
  if (owner === '') {
    throw new CliError('E_NO_OWNER', 'pass --owner or set SPECLEVEL_OWNER');
  }
  return owner;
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

// The light lane's one artifact: a `brief.md` whose frontmatter declares
// `kind: light` (contracts/lanes.md, "the primary artifact"). Returns
// `{ file, text }`, or null when the directory is not a light specification —
// an absent or heavy declaration keeps the base `tasks.md` path untouched.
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

// The light lane's three moves. One brief is one task: the `State:` line is its
// marker, `open`, `claimed` and `done` take the place of ` `, `~` and `x`, and
// the evidence record is `evidence/1.json`. Everything else — the owner comment,
// the dirty guard, the claim commit, the diff that completes the record — is the
// base family's own rule, so the two lanes differ by the file and the grammar of
// one line, never by the contract.
function runLight(name, { spec, task, specDir, brief, projectRoot, options, json }) {
  if (String(task) !== LIGHT_TASK) {
    throw new CliError(
      'E_TASK_NOT_FOUND',
      `${BRIEF_FILE} defines no task ${task}; the light lane's single task is ${LIGHT_TASK}`,
      2,
    );
  }
  const owner = resolveOwner(options.owner);
  const taskNumber = LIGHT_TASK;
  const recordFile = evidencePath(specDir, taskNumber);
  const relative = repositoryPath(projectRoot, brief.file);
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
  const subjectLine = rewriteState(brief.text, { state }).line;
  const clean = () => assertClean({
    projectRoot,
    taskFile: brief.file,
    recordFile,
    subjectLine,
    sameLine: stateOnlyDiff,
  });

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
    if (state === 'done') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is already done`, EXIT_FINDINGS);
    }
    if (state === 'claimed') {
      if (model.owner === owner) {
        return unchanged({ ...base, marker: state });
      }
      throw new CliError('E_TASK_CLAIMED', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }

    clean();
    const claimCommit = resolveRef('HEAD', projectRoot);
    if (claimCommit === null) {
      throw new CliError('E_GIT', 'git could not resolve HEAD to a commit', 2);
    }
    // A malformed existing record is reported before anything is written.
    readEvidence(specDir, taskNumber);
    const claimedAt = isoNow();
    assertValid('evidence', {
      task: taskNumber,
      owner,
      claimedAt,
      claimCommit,
      doneAt: null,
      files: [],
    });
    writeAtomic(brief.file, rewriteState(brief.text, { state: 'claimed', owner }).text);
    open(specDir, taskNumber, { owner, claimCommit, claimedAt });
    const commit = commitChange({
      projectRoot,
      taskFile: brief.file,
      recordFile,
      message: `claim ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: state, to: 'claimed', commit });
    return EXIT_OK;
  }

  if (name === 'done') {
    if (state === 'done') {
      return unchanged({ ...base, marker: state });
    }
    if (state !== 'claimed') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is not claimed`, EXIT_FINDINGS);
    }
    if (model.owner !== owner) {
      throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }
    if (amendmentOpen(specDir, taskNumber)) {
      throw new CliError('E_AMEND_OPEN', `an amendment naming task ${taskNumber} is still open`, EXIT_FINDINGS);
    }
    if (deviationOpen(specDir, taskNumber)) {
      throw new CliError('E_DEVIATION_OPEN', `a deviation naming task ${taskNumber} is still open`, EXIT_FINDINGS);
    }

    clean();
    const record = readEvidence(specDir, taskNumber);
    if (record === null) {
      throw new CliError('E_IO', `${repositoryPath(projectRoot, recordFile)}: there is no evidence record to complete`, 2);
    }
    const files = relativeOnly(changedSince(`${record.claimCommit}..HEAD`, projectRoot));
    const doneAt = isoNow();
    assertValid('evidence', {
      task: record.task,
      owner: record.owner,
      claimedAt: record.claimedAt,
      claimCommit: record.claimCommit,
      doneAt,
      files,
    });
    writeAtomic(brief.file, rewriteState(brief.text, { state: 'done', owner: null }).text);
    complete(specDir, taskNumber, { doneAt, files });
    const commit = commitChange({
      projectRoot,
      taskFile: brief.file,
      recordFile,
      message: `done ${spec}#${taskNumber}`,
      noCommit: options.noCommit,
    });
    emit({ ...base, from: state, to: 'done', commit });
    return EXIT_OK;
  }

  // release
  if (state === 'open') {
    return unchanged({ ...base, marker: state });
  }
  if (state === 'done') {
    throw new CliError('E_TASK_STATE', `task ${taskNumber} is done and cannot be released`, EXIT_FINDINGS);
  }
  if (model.owner !== owner) {
    throw new CliError('E_TASK_FOREIGN', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
  }

  clean();
  writeAtomic(brief.file, rewriteState(brief.text, { state: 'open', owner: null }).text);
  const commit = commitChange({
    projectRoot,
    taskFile: brief.file,
    recordFile,
    message: `release ${spec}#${taskNumber}`,
    noCommit: options.noCommit,
  });
  emit({ ...base, from: state, to: 'open', commit });
  return EXIT_OK;
}

export async function run(name, argv, globals = {}) {
  if (!COMMANDS.has(name)) {
    throw usage(`unknown command '${name}'`);
  }
  const options = parseArgs(Array.isArray(argv) ? argv : []);
  const { spec, task } = pickSubject(options.positionals);
  const projectRoot = path.resolve(typeof globals.dir === 'string' && globals.dir !== '' ? globals.dir : '.');
  const specDir = specDirectory(projectRoot, options.specsDir, spec);

  const brief = lightBrief(specDir);
  if (brief !== null) {
    return runLight(name, {
      spec,
      task,
      specDir,
      brief,
      projectRoot,
      options,
      json: globals.json === true,
    });
  }

  const taskFile = path.join(specDir, TASKS_FILE);
  const text = readText(taskFile);
  const tasks = parseTasks(text);
  const found = tasks.items.get(task);
  if (found === undefined) {
    throw new CliError('E_TASK_NOT_FOUND', `${TASKS_FILE} defines no task ${task}`, 2);
  }
  const owner = resolveOwner(options.owner);
  const taskNumber = String(found.number);
  const recordFile = evidencePath(specDir, taskNumber);
  const base = { command: name, spec, task: taskNumber, owner, json: globals.json === true };

  if (found.manual === true) {
    throw new CliError('E_TASK_MANUAL', `task ${taskNumber} is manual and is not moved by the tool`, EXIT_FINDINGS);
  }

  if (name === 'claim') {
    if (found.marker === 'x') {
      throw new CliError('E_TASK_STATE', `task ${taskNumber} is already done`, EXIT_FINDINGS);
    }
    if (found.marker === '~') {
      if (found.owner === owner) {
        return unchanged({ ...base, marker: '~' });
      }
      throw new CliError('E_TASK_CLAIMED', `task ${taskNumber} is claimed by another owner`, EXIT_FINDINGS);
    }

    assertClean({ projectRoot, taskFile, recordFile, subjectLine: found.line });
    const claimCommit = resolveRef('HEAD', projectRoot);
    if (claimCommit === null) {
      throw new CliError('E_GIT', 'git could not resolve HEAD to a commit', 2);
    }
    // A malformed existing record is reported before anything is written.
    readEvidence(specDir, taskNumber);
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
      throw new CliError('E_DEVIATION_OPEN', `a deviation naming task ${taskNumber} is still open`, EXIT_FINDINGS);
    }

    assertClean({ projectRoot, taskFile, recordFile, subjectLine: found.line });
    const record = readEvidence(specDir, taskNumber);
    if (record === null) {
      throw new CliError('E_IO', `${repositoryPath(projectRoot, recordFile)}: there is no evidence record to complete`, 2);
    }
    // The contract is `git diff --name-only <claimCommit>..HEAD` (contracts/cli.md):
    // the range stops at HEAD, so uncommitted work is never reported as delivered.
    const files = relativeOnly(changedSince(`${record.claimCommit}..HEAD`, projectRoot));
    const doneAt = isoNow();
    assertValid('evidence', {
      task: record.task,
      owner: record.owner,
      claimedAt: record.claimedAt,
      claimCommit: record.claimCommit,
      doneAt,
      files,
    });
    writeAtomic(taskFile, patchLine(text, found.line, { marker: 'x', owner: null }));
    complete(specDir, taskNumber, { doneAt, files });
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

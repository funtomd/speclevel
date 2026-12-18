// `speclevel status`, `start`, `ship` and `archive`: the thin wrappers around the
// lifecycle guard (contracts/lifecycle.md, contracts/cli.md).
//
// This module owns the disk: it resolves the specification, reads `intent.md`,
// `tasks.md` and the amendments directory, runs the in-process mechanical check
// for the archive target, and writes the block the guard returned. Refusals are
// raised as `CliError` and printed by the command boundary; the command itself
// never calls `process.exit` and never reports success it did not reach.
//
// Two forms are new to this task and both are read-only: `status` with no state prints one line
// per specification (its lane, its status and its done tasks) and writes nothing, and `start`
// prints the work batch the transition has just opened — the wave of the plan's next task, each row
// with its three lines, the bundle `context` prints for it and the line that claims it. Neither
// form calls a model or opens a socket.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { AMENDMENT_DIR, parseAmendment } from '../amend.js';
import { discoverSpecs } from '../checker/discover.js';
import { checkGrill } from '../checker/grill.js';
import { checkTree, specLane } from '../checker/index.js';
import { SHA_PATTERN, stateOrdinal } from '../checker/lifecycle.js';
import { parseRounds } from '../checker/review.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { buildBundle, renderBundle, taskContractRefs } from '../context.js';
import { read as readEvidence } from '../evidence.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { configValue, resolveRef } from '../git.js';
import { hasBlockers, transition } from '../lifecycle.js';
import { independentReview } from '../orchestration/guards.js';
import { specDigest } from '../spec-digest.js';
import { firstIncomplete, stageCommand, stageMode, stateLabel } from '../stages.js';
import { parseStateLine, parseTasks, rewriteLifecycle } from '../markers.js';
import { RUN_FILE, isLocked } from '../runstate.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { lightEligible } from './plan.js';
import { assertCheckIsGreen, projectDataFor } from './check.js';
import { specRow, renderLine } from './list.js';
import { readPlan } from './next.js';

const VALUE_FLAGS = new Set(['--specs-dir', '--branch', '--commit', '--agreed-by']);
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';
const GRILL_FILE = 'grill.md';
const REVIEW_FILE = 'review.md';

// The three states a plain `status <slug> <state>` may not write (contracts/lifecycle.md,
// "Which verb writes which state"). Each belongs to one verb that checks it.
const STATE_OWNER = Object.freeze({
  'in-progress': (slug) => `speclevel start ${slug} --branch <branch>`,
  done: (slug) => `speclevel close ${slug}`,
  shipped: (slug) => `speclevel ship ${slug} --commit <sha>`,
});

// The shipped grandfather list: a unit named there reached its state before the attestation rule
// and is exempt from the start lock (contracts/lifecycle.md, "The grandfather"). The data file is
// the catalogue task's output, so a build without it exempts nothing rather than refusing to run.
const GRANDFATHER_URL = new URL('../lifecycle/grandfathered.json', import.meta.url);

function usage(description) {
  return new CliError('E_USAGE', description);
}

function notFound(description) {
  return new CliError('E_SPEC_NOT_FOUND', description);
}

function refusal(code, description, fix) {
  const suffix = fix === undefined ? '' : ` · run: ${fix}`;
  return new CliError(code, `${description}${suffix}`, EXIT_FINDINGS);
}

// The value the approval is recorded against, in the contract's order: the flag when given and
// non-empty, then `user.name`, then `user.email`. An empty result is no attestor at all.
function attestorOf(flagValue, cwd) {
  const flag = typeof flagValue === 'string' ? flagValue.trim() : '';
  if (flag !== '') {
    return flag;
  }
  return configValue('user.name', cwd) || configValue('user.email', cwd) || '';
}

function isDirectory(absolute) {
  try {
    return statSync(absolute).isDirectory();
  } catch {
    return false;
  }
}

// Splits the tokens the boundary forwarded into named flags and positionals.
// `src/cli.js` already refused an unknown flag and a missing value, so this pass
// exists for a direct call as well as for the installed binary.
function parseArgs(argv) {
  const flags = Object.create(null);
  const positional = [];
  const tokens = Array.isArray(argv) ? argv.map(String) : [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token.startsWith('-') || token === '-') {
      positional.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    let value = equals === -1 ? undefined : token.slice(equals + 1);

    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    if (value === undefined) {
      value = tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      index += 1;
    }
    flags[name] = value;
  }

  return { flags, positional };
}

// What a command form needs, decided per verb. A command's own flags are refused by the other
// forms here, so `status` can never carry a branch and `start` can never carry a commit. `status`
// has three forms: no argument is the whole report, one argument is that specification's line, and
// two arguments are the transition.
function request(name, parsed) {
  const { flags, positional } = parsed;
  const specsDir = flags['--specs-dir'];
  const agreedBy = flags['--agreed-by'];
  const attestation = agreedBy !== undefined;

  if (name === 'status') {
    if (positional.length > 2) {
      throw usage(`unexpected argument '${positional[2]}'`);
    }
    if (flags['--branch'] !== undefined || flags['--commit'] !== undefined) {
      throw usage("'status' takes neither '--branch' nor '--commit'");
    }
    if (positional.length < 2) {
      if (attestation) {
        throw usage("the attestation belongs to 'status <spec> approved'");
      }
      return {
        form: 'report',
        specName: positional.length === 1 ? positional[0] : null,
        target: undefined,
        specsDir,
      };
    }
    if (attestation && positional[1] !== 'approved') {
      throw usage("the attestation belongs to 'status <spec> approved'");
    }
    return {
      form: 'transition',
      specName: positional[0],
      target: positional[1],
      specsDir,
      branch: undefined,
      commitFlag: undefined,
      branchRef: undefined,
      agreedBy,
    };
  }

  if (attestation) {
    throw usage(`'${name}' takes no attestation`);
  }

  if (name === 'start') {
    const specName = pickName(positional);
    if (flags['--commit'] !== undefined) {
      throw usage("'start' does not take '--commit'");
    }
    const branch = flags['--branch'];
    if (branch === undefined || branch === '') {
      throw new CliError('E_NO_BRANCH', "'start' requires a non-empty '--branch'");
    }
    return {
      form: 'transition',
      specName,
      target: 'in-progress',
      specsDir,
      branch,
      commitFlag: undefined,
      branchRef: undefined,
    };
  }

  // `archive <slug>` is the shipped verb whose row carries no state argument: the archive target is
  // fixed by the command, and the guard reads the tasks, the amendments and the mechanical check for
  // it (`contracts/cli.md`, "### The verbs").
  if (name === 'archive') {
    const specName = pickName(positional);
    if (flags['--branch'] !== undefined || flags['--commit'] !== undefined) {
      throw usage("'archive' takes neither '--branch' nor '--commit'");
    }
    return {
      form: 'transition',
      specName,
      target: 'archived',
      specsDir,
      branch: undefined,
      commitFlag: undefined,
      branchRef: undefined,
    };
  }

  if (name === 'ship') {
    const specName = pickName(positional);
    const commitFlag = flags['--commit'];
    const branchRef = flags['--branch'];
    if ((commitFlag === undefined) === (branchRef === undefined)) {
      throw usage("'ship' takes exactly one of '--commit' and '--branch'");
    }
    return { form: 'transition', specName, target: 'shipped', specsDir, branch: undefined, commitFlag, branchRef };
  }

  throw usage(`unknown command '${name}'`);
}

function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <name>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// The absolute directory of the specification and its path relative to the
// project root, in the '/' form the Tree port expects. A name that leaves the
// specification root matches no specification, so it is not a second error.
function resolveSpec(rootDir, specsDir, specName) {
  if (typeof specName !== 'string' || specName.trim() === '') {
    throw notFound('no specification name was given');
  }
  const specsAbsolute = path.resolve(rootDir, specsDir);
  const absolute = path.resolve(specsAbsolute, specName);
  const inside = path.relative(specsAbsolute, absolute);
  if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) {
    throw notFound(`no specification named "${specName}" under "${specsDir}"`);
  }
  if (!isDirectory(absolute)) {
    throw notFound(`no specification directory "${specName}" under "${specsDir}"`);
  }
  return {
    absolute,
    relative: path.relative(path.resolve(rootDir), absolute).split(path.sep).join('/'),
  };
}

function readIfExists(file) {
  return existsSync(file) ? readText(file) : '';
}

function readTasks(specAbsolute) {
  const file = path.join(specAbsolute, 'tasks.md');
  return parseTasks(existsSync(file) ? readText(file) : '');
}

// The lane's primary artifact: the file that carries the lifecycle block
// (contracts/lanes.md). A directory whose brief declares `kind: light` is
// rewritten through the brief; every other directory keeps `intent.md`, so the
// heavy path is byte for byte what it was.
function readPrimary(specAbsolute) {
  const briefFile = path.join(specAbsolute, BRIEF_FILE);
  if (existsSync(briefFile)) {
    const briefText = readText(briefFile);
    const parsed = parseFrontmatter(briefText);
    if (parsed.ok && parsed.fields.kind === 'light') {
      return { file: briefFile, text: briefText, light: true };
    }
  }
  const intentFile = path.join(specAbsolute, INTENT_FILE);
  return { file: intentFile, text: readText(intentFile), light: false };
}

// The status of the primary artifact, or null when its block cannot be read; the guard owns the
// refusal for a block it cannot parse, so the lock and the ship check only speak about a state they
// actually read.
function statusOf(text) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  if (!parsed.ok || typeof parsed.fields.status !== 'string') {
    return null;
  }
  return parsed.fields.status;
}

// Every amendment of the specification, in file-name order. An amendment that
// does not parse carries a null status, which is not settled, so an archive or a
// ship refuses instead of assuming the amendment was closed.
function readAmendments(specAbsolute) {
  const directory = path.join(specAbsolute, AMENDMENT_DIR);
  if (!isDirectory(directory)) {
    return [];
  }
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
  const amendments = [];
  for (const file of files) {
    const full = path.join(directory, file);
    const parsed = parseAmendment(readText(full), full);
    amendments.push({ id: parsed.id, status: parsed.status });
  }
  return amendments;
}

/**
 * The held-run line for `status` (Requirement 25.4). A live lock is proven by
 * `isLocked`, so a stale, dead-pid or broken one adds nothing; the header is read
 * only after that proof, and its `startedAt` becomes the local wall clock. An
 * unparseable header or timestamp yields no line at all, leaving the state output
 * byte-identical.
 */
function heldLine(specAbsolute) {
  if (!isLocked(specAbsolute)) {
    return null;
  }
  let startedAt;
  try {
    const header = JSON.parse(readText(path.join(specAbsolute, RUN_FILE)));
    startedAt = header?.startedAt;
  } catch {
    return null;
  }
  const ms = typeof startedAt === 'string' ? Date.parse(startedAt) : NaN;
  if (!Number.isFinite(ms)) {
    return null;
  }
  const date = new Date(ms);
  const hhmm = `${String(date.getHours()).padStart(2, '0')}`
    + `:${String(date.getMinutes()).padStart(2, '0')}`;
  return `reviewing since ${hhmm}\n`;
}

// The brief's own `State:` line, the light lane's progress word, or `open` when the line is absent
// (the state a specification starts in).
function briefState(text) {
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const parsed = parseStateLine(line);
    if (parsed !== null) {
      return parsed.state === '' ? 'open' : parsed.state;
    }
  }
  return 'open';
}

// The progress column of one specification: the done and total task counts, or — for a light lane
// whose brief carries no plan — the brief's own state, which is what `list` prints for it.
function progressOf(spec) {
  const tasks = parseTasks(spec.files.tasks ?? '');
  const total = tasks.order.length;
  const done = tasks.order.filter((number) => tasks.items.get(number).marker === 'x').length;
  if (total > 0) {
    return { done, tasks: total, text: `${done}/${total} done` };
  }
  if (specLane({ files: spec.files }) === 'light') {
    return { done, tasks: total, text: `brief ${briefState(spec.files.brief)}` };
  }
  return { done, tasks: total, text: '0/0 done' };
}

// The line `status` prints for one specification when the whole report is asked for: the padded
// columns and the progress word of its own lane (`12/14 done`, or `brief open`). The one-slug read
// form prints `list`'s line instead (`renderLine`), which is where Requirement 11.3 puts it.
function specLine(spec) {
  const lane = specLane({ files: spec.files });
  const status = spec.status ?? 'unknown';
  const progress = progressOf(spec);
  return `${spec.dir.padEnd(20)}${lane.padEnd(7)}${status.padEnd(13)}${progress.text}`.trimEnd();
}

// The whole tree, in name order, from the one discovery every reader uses. A directory holding no
// artifact is a finding, not a specification (`list`, `show` and `review` all read it that way), so
// it never becomes a row whose null status the `list` schema would refuse.
function discover(rootDir, specsDir) {
  const specsDirPath = path.resolve(rootDir, specsDir);
  if (!isDirectory(specsDirPath)) {
    return [];
  }
  return discoverSpecs(createTree(rootDir), specsDir).specs
    .filter((spec) => spec.empty !== true)
    .slice()
    .sort((left, right) => (left.dir < right.dir ? -1 : left.dir > right.dir ? 1 : 0));
}

// The `status` command's read-only forms: the whole report, or one specification's line, which is
// byte-identical to what `list` will print for it. The one-slug text and JSON are composed from the
// same builder `list` uses (`specRow`/`renderLine`), so the two verbs cannot disagree about a row;
// the JSON element is the `list` row, so it is validated against that schema, while the envelope
// keeps the base `status` payload's own `command`.
function reportStatus({ rootDir, specsDir, specName, json, out }) {
  const projectRoot = path.resolve(rootDir);
  const specs = discover(rootDir, specsDir);
  const selected = specName === null
    ? specs
    : specs.filter((spec) => spec.name === specName || spec.dir === specName);

  if (specName !== null && selected.length === 0) {
    throw notFound(`no specification named "${specName}" under "${specsDir}"`);
  }

  const rows = selected.map((spec) => specRow(spec, projectRoot));

  if (json) {
    assertValid('list', { event: 'result', command: 'list', specs: rows });
    out(`${JSON.stringify({ event: 'result', command: 'status', specs: rows })}\n`);
    return EXIT_OK;
  }

  if (specName !== null) {
    out(`${renderLine(rows[0])}\n`);
    return EXIT_OK;
  }

  if (specs.length === 0) {
    return EXIT_OK;
  }
  out(`${specs.map(specLine).join('\n')}\n`);
  return EXIT_OK;
}

// The grandfather exemption for the start lock: the unit's directory name is in the shipped list.
function isGrandfathered(spec) {
  let data;
  try {
    data = JSON.parse(readFileSync(GRANDFATHER_URL, 'utf8'));
  } catch {
    return false;
  }
  const units = Array.isArray(data?.units) ? data.units : [];
  const unit = path.basename(spec.absolute);
  return units.some((row) => row !== null && typeof row === 'object' && row.unit === unit);
}

// The bundle `context <slug> <n>` prints for one task, built by the same builder from the same
// files, so the batch and the command produce one string. Evidence, when it names files, replaces
// the task's list exactly as `context` does.
function bundleFor({ specAbsolute, specDirRelative, slug, task, taskText }) {
  const contractTexts = [];
  for (const target of taskContractRefs(task, specDirRelative)) {
    const file = path.resolve(specAbsolute, target);
    if (existsSync(file)) {
      contractTexts.push({ path: target, text: readText(file) });
    }
  }

  // The contracts the specification holds, so the contract section of a task that names none names
  // them instead of reading as a heading over nothing: the files inside its own `contracts/`.
  const contractsDirectory = path.join(specAbsolute, 'contracts');
  const heldContracts = isDirectory(contractsDirectory)
    ? readdirSync(contractsDirectory, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => `contracts/${entry.name}`)
        .sort()
    : [];

  let evidence = null;
  try {
    const record = readEvidence(specAbsolute, task.number);
    if (record !== null && Array.isArray(record.files) && record.files.length > 0) {
      evidence = { files: record.files.map(String), source: `evidence/${task.number}.json` };
    }
  } catch {
    evidence = null;
  }

  return buildBundle({
    specName: slug,
    specDir: specDirRelative,
    intentText: readIfExists(path.join(specAbsolute, INTENT_FILE)),
    briefText: readIfExists(path.join(specAbsolute, BRIEF_FILE)),
    architectureText: readIfExists(path.join(specAbsolute, 'architecture.md')),
    grillText: readIfExists(path.join(specAbsolute, 'grill.md')),
    taskText,
    task,
    contractTexts,
    heldContracts,
    evidence,
  });
}

// The rows of the batch: the wave of the plan's next task, within it every task that is open, not
// manual and blocked by nothing open, in block order. `plan` is the rule's owner and `readPlan` is
// that owner's reading, so the batch and `next` agree by construction.
function batchRows(plan) {
  if (plan.next === null) {
    return { wave: null, rows: [] };
  }
  const nextRow = plan.rows.find((row) => row.number === plan.next);
  const wave = nextRow === undefined ? null : nextRow.wave;
  if (wave === null) {
    return { wave: null, rows: [] };
  }
  const rows = plan.rows.filter((row) => {
    if (row.wave !== wave) {
      return false;
    }
    const task = plan.items.get(row.number);
    if (task === undefined || task.manual === true || task.marker !== ' ') {
      return false;
    }
    // The eligibility is the plan's own: a heavy task is ready when every task it waits for is
    // done; a light task waits only for a blocker that is neither done nor manual.
    return plan.light ? lightEligible(plan.items, row.blockedBy) : row.state === 'ready';
  });
  return { wave, rows };
}

function joinList(values) {
  return values.length === 0 ? 'none' : values.join(', ');
}

// One row of the text batch: the title at column 0, the three lines at two spaces and the claim
// line that ends the row and names the next command. The bundle is `claim`'s to print once, so the
// batch carries the task list, the wave and the next command without repeating it.
function renderRow({ slug, row, task }) {
  return [
    `${row.number}. ${row.title}`,
    `  Files: ${joinList(task.files)}`,
    `  Outputs: ${joinList(task.outputs)}`,
    `  Inputs: ${joinList(task.inputs)}`,
    `  claim: speclevel claim ${slug} ${row.number}`,
  ].join('\n');
}

// The whole batch after the transition line: the header, one blank line and the rows separated by
// blank lines, or the one line that says nothing is ready.
function renderBatch({ slug, from, wave, rows, tasks }) {
  const lines = [`${slug}: ${from} -> in-progress`];
  if (rows.length === 0) {
    lines.push('no task is ready to claim');
    return `${lines.join('\n')}\n`;
  }
  lines.push(`wave ${wave} \u00b7 ${rows.length} open`, '');
  const rendered = rows.map((row) => renderRow({
    slug,
    row,
    task: tasks.get(row.number),
  }));
  lines.push(rendered.join('\n\n'));
  return `${lines.join('\n')}\n`;
}

// The object `contracts/schemas.md` declares, in its key order. A task identifier is a decimal
// string everywhere, the wave is an integer or null, and an empty batch is the same object with a
// null wave and no rows.
function startPayload({ slug, branch, wave, rows, tasks, bundles, next }) {
  const payload = {
    event: 'result',
    command: 'start',
    spec: slug,
    status: 'in-progress',
    branch,
    wave,
    tasks: rows.map((row) => {
      const task = tasks.get(row.number);
      return {
        number: row.number,
        title: row.title,
        wave: row.wave,
        files: task.files,
        outputs: task.outputs,
        inputs: task.inputs,
        blockedBy: row.blockedBy,
        bundle: bundles.get(row.number),
      };
    }),
    next: rows.length === 0 ? null : next,
  };
  return payload;
}

// The recorded branch of the primary artifact, read the way the guard reads it.
function recordedBranch(text) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  return parsed.ok ? parsed.fields.branch ?? '' : '';
}

// The grill lock of `status <slug> grilled` (contracts/lifecycle.md, "The review lock"): the heavy
// lane's `grill.md` must hold no critical finding before the state is entered. The light lane keeps
// its round in the brief's changed lines and has no `grill.md` to judge, so it is never refused here.
// Only the forward entrance is judged: a same-state no-op and a backward move stay the guard's.
// Exported because `review` is the other verb that opens the text gate at `grilled`, and both must
// apply the same lock.
export function assertGrillIsGreen({ spec, primary, slug, label = `status ${slug} grilled` }) {
  if (primary.light || statusOf(primary.text) !== 'draft') {
    return;
  }
  const relative = `${spec.relative}/${GRILL_FILE}`;
  const file = path.join(spec.absolute, GRILL_FILE);
  const findings = checkGrill({ file: relative, text: existsSync(file) ? readText(file) : null });
  const first = findings.find((finding) => finding.severity === 'critical');
  if (first === undefined) {
    return;
  }
  throw refusal(
    'R_GRILL',
    `${label}: the grill reports a critical finding: ${first.code}: ${first.message}`,
    `speclevel add ${slug} question`,
  );
}

// The three approval locks (contracts/lifecycle.md, "The review lock"): the state is earned by the
// artifacts behind it — a grill that reached `grilled`, a review round with an `APPROVED` verdict in
// the frontmatter, and no open blocker. Only the entrance from `grilled` is judged: a same-state
// no-op, a backward move and an unknown state are the guard's to answer.
function assertApprovalLocks({ spec, primary, slug }) {
  const parsed = parseFrontmatter(typeof primary.text === 'string' ? primary.text : '');
  const fields = parsed.ok ? parsed.fields : {};
  const status = typeof fields.status === 'string' ? fields.status : null;

  // `draft` is the only state earlier than `grilled`.
  if (status === 'draft') {
    throw refusal(
      'R_NOT_GRILLED',
      `status ${slug} approved: the status is "draft", earlier than "grilled"`,
      `speclevel status ${slug} grilled`,
    );
  }
  if (status !== 'grilled') {
    return;
  }

  const reviewFile = path.join(spec.absolute, REVIEW_FILE);
  const rounds = parseRounds(existsSync(reviewFile) ? readText(reviewFile) : '');
  const verdict = typeof fields.verdict === 'string' ? fields.verdict.trim() : null;
  if (rounds.length === 0 || verdict !== 'APPROVED') {
    const what = rounds.length === 0
      ? 'review.md holds no round'
      : `the frontmatter verdict is "${verdict ?? ''}", not "APPROVED"`;
    throw refusal('R_NOT_REVIEWED', `status ${slug} approved: ${what}`, `speclevel review ${slug}`);
  }

  if (hasBlockers(fields)) {
    throw refusal(
      'R_BLOCKERS',
      `status ${slug} approved: ${fields.blockers} blocker(s) are open`,
      `speclevel review ${slug}`,
    );
  }
}

// The start locks and the batch. `E_NO_PLAN` comes first, before the transition writes and before
// anything prints (Requirement 10.6); the approval lock follows (Requirement 12.3), with the
// grandfather list as its one exemption; a repeated start on the same branch is the no-op the guard
// already defines and still prints, and a different branch is the base `E_TRANSITION` with no
// output at all. On an `approved` specification the in-process check runs next and a critical
// finding refuses with `R_CHECK` before the write; a same-state no-op skips it, because a gate
// never turns the repeat into a refusal (contracts/lifecycle.md, "The start lock").
function startBatch({ rootDir, specsDir, spec, primary, wanted, json, out, config }) {
  const tasksFile = path.join(spec.absolute, 'tasks.md');
  const plan = readPlan(spec.absolute, path.resolve(rootDir));
  if (plan.items.size === 0) {
    const what = existsSync(tasksFile)
      ? 'tasks.md holds no task block'
      : 'the specification has no tasks.md';
    throw refusal('E_NO_PLAN', `start ${wanted.specName}: ${what}, so there is no batch to open`,
      `speclevel spec ${wanted.specName}`);
  }

  const status = statusOf(primary.text);
  if (status !== null && status !== 'approved' && status !== 'in-progress' && !isGrandfathered(spec)) {
    throw refusal(
      'R_APPROVED',
      `start ${wanted.specName}: the status is "${status}", not "approved"`,
      `speclevel review ${wanted.specName}, then speclevel status ${wanted.specName} approved `
        + '--agreed-by <you> (or set git config user.name)',
    );
  }

  // A bound approval: a specification carrying `spec_digest` must still match the digested content;
  // the independent-review requirement is checked once the stage walk is complete below.
  const parsedPrimary = parseFrontmatter(typeof primary.text === 'string' ? primary.text : '');
  const fields = parsedPrimary.ok ? parsedPrimary.fields : {};
  const declaredDigest = typeof fields.spec_digest === 'string' ? fields.spec_digest.trim() : '';
  if (declaredDigest !== '' && (status === 'approved' || status === 'in-progress')) {
    const tree = createTree(path.resolve(rootDir));
    const current = specDigest({ dir: spec.relative, tree });
    if (current !== declaredDigest) {
      throw refusal(
        'E_APPROVAL_STALE',
        `start ${wanted.specName}: the specification changed after approval (recorded spec_digest ${declaredDigest} != current ${current})`,
        `speclevel stage ${wanted.specName} requirements --reopen --note "<why>"`,
      );
    }
  }
  const assertIndependentReview = () => {
    if (declaredDigest === '') {
      return;
    }
    const reviewText = readIfExists(path.join(spec.absolute, REVIEW_FILE));
    const independent = independentReview(reviewText, { requireApproved: true });
    if (!independent.ok) {
      throw refusal(
        'E_INDEPENDENT_REVIEW',
        `start ${wanted.specName}: an independent non-mechanical APPROVED text round in ${REVIEW_FILE} is required before start`,
        `speclevel review ${wanted.specName}`,
      );
    }
  };

  // A repeated start: the same branch is the guard's no-op and still prints the batch; another
  // branch is the base `E_TRANSITION` before the write and with nothing on stdout.
  if (status === 'in-progress') {
    const recorded = recordedBranch(primary.text);
    if (wanted.branch !== recorded) {
      throw new CliError('E_TRANSITION',
        `"in-progress" is current and the recorded branch differs: "${wanted.branch}"`);
    }
    assertIndependentReview();
  } else if (status === 'approved') {
    // The stage walk gates the start: every stage of the lane must reach its required level first.
    const lane = primary.light ? 'light' : 'heavy';
    const mode = stageMode(primary.text, config?.stages);
    const missing = firstIncomplete({ text: primary.text ?? '', lane, mode });
    if (missing !== null) {
      throw refusal(
        'E_STAGES_INCOMPLETE',
        `start ${wanted.specName}: stage "${missing.name}" is ${stateLabel(missing.state)},`
          + ` below its required level "${missing.required}"`,
        stageCommand(wanted.specName, missing.name, missing.state, missing.required, mode, lane),
      );
    }
    assertIndependentReview();
    // `start` opens the work, so a red specification hands out no task (contracts/cli.md, `R_CHECK`).
    assertCheckIsGreen({ rootDir, specsDir, spec, slug: wanted.specName, command: 'start', code: 'R_CHECK' });
  }

  const result = transition(primary.text, {
    target: 'in-progress',
    branch: wanted.branch,
    today: new Date().toISOString().slice(0, 10),
  });
  writer(primary.file, result);

  const taskText = readIfExists(tasksFile);
  const { wave, rows } = batchRows(plan);

  if (json) {
    const bundles = new Map();
    for (const row of rows) {
      bundles.set(row.number, bundleFor({
        specAbsolute: spec.absolute,
        specDirRelative: spec.relative,
        slug: wanted.specName,
        task: plan.items.get(row.number),
        taskText,
      }));
    }
    const payload = startPayload({
      slug: wanted.specName,
      branch: wanted.branch,
      wave,
      rows,
      tasks: plan.items,
      bundles,
      next: plan.next,
    });
    assertValid('start', payload);
    out(`${JSON.stringify(payload)}\n`);
    return EXIT_OK;
  }

  out(renderBatch({
    slug: wanted.specName,
    from: result.from,
    wave,
    rows,
    tasks: plan.items,
  }));
  return EXIT_OK;
}

// A command that may write: the no-op writes nothing, and a changed block goes through the atomic
// writer so a reader never observes a half-written file.
function writer(file, result) {
  if (result.changed) {
    writeAtomic(file, result.text);
  }
}

/**
 * The command body. `name` is the typed form (`status`, `start`, `ship` or
 * `archive`) and `globals` carries `{ dir, json }` from the boundary; `out` is
 * an optional sink a test can capture, defaulting to stdout for the installed
 * binary.
 */
export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const wanted = request(name, parseArgs(argv));

  const config = readConfig(rootDir);
  const specsDir = resolveSpecsDir({ flag: wanted.specsDir, config });

  if (wanted.form === 'report') {
    return reportStatus({ rootDir, specsDir, specName: wanted.specName, json, out });
  }

  const spec = resolveSpec(rootDir, specsDir, wanted.specName);
  const primary = readPrimary(spec.absolute);

  // The three states a verb owns cannot be written by the plain transition, and the approval needs
  // an attestor (contracts/lifecycle.md). Both refusals come before the guard writes.
  if (name === 'status' && wanted.target !== undefined && Object.hasOwn(STATE_OWNER, wanted.target)) {
    throw refusal(
      'R_STATE_OWNED',
      `status ${wanted.specName}: "${wanted.target}" is written by its own verb, not by a transition`,
      STATE_OWNER[wanted.target](wanted.specName),
    );
  }
  // `grilled` is the state that opens the text gate, so a specification already at or past it has
  // nothing to move: the call is a no-op that says so, instead of the backward-move refusal the guard
  // would report for a step the loop documents (`review` reaches the same state on its own path).
  if (name === 'status' && wanted.target === 'grilled') {
    const current = statusOf(primary.text);
    const at = current === null ? null : stateOrdinal(current);
    if (at !== null && at >= stateOrdinal('grilled')) {
      if (json) {
        out(`${JSON.stringify({
          event: 'result', command: 'status', name: wanted.specName, from: current, to: current, already: true,
        })}\n`);
      } else {
        out(`${wanted.specName}: already grilled\n`);
      }
      return EXIT_OK;
    }
  }
  let agreedBy;
  let specDigestValue;
  if (wanted.target === 'approved') {
    agreedBy = attestorOf(wanted.agreedBy, rootDir);
    if (agreedBy === '') {
      throw refusal(
        'R_NO_ATTESTATION',
        `status ${wanted.specName} approved: no attestor; pass --agreed-by, or set git config user.name`,
        `speclevel status ${wanted.specName} approved --agreed-by <you>`,
      );
    }
    assertApprovalLocks({ spec, primary, slug: wanted.specName });
    // The manual approval path binds the approval to the exact content it approves.
    specDigestValue = specDigest({ dir: spec.relative, tree: createTree(path.resolve(rootDir)) });
  }

  if (wanted.target === 'grilled') {
    assertGrillIsGreen({ spec, primary, slug: wanted.specName });
  }

  // `start` opens the work and answers with the batch it opened.
  if (name === 'start') {
    return startBatch({ rootDir, specsDir, spec, primary, wanted, json, out, config });
  }

  // `ship` records the commit of a specification that was closed, never of one that merely ran
  // (contracts/lifecycle.md, "`ship` after `close`"); a disagreement names the step that is missing.
  if (name === 'ship') {
    const status = statusOf(primary.text);
    if (status !== null && status !== 'done') {
      throw refusal(
        'E_TRANSITION',
        `ship ${wanted.specName}: the status is "${status}", not "done"`,
        `speclevel close ${wanted.specName}`,
      );
    }
  }

  const primaryFile = primary.file;
  const primaryText = primary.text;

  let commit;
  if (wanted.branchRef !== undefined) {
    const resolved = resolveRef(wanted.branchRef, path.resolve(rootDir));
    if (resolved === null || !SHA_PATTERN.test(resolved)) {
      throw new CliError('E_GIT', `git could not resolve "${wanted.branchRef}" to a commit sha`);
    }
    commit = resolved;
  } else if (wanted.commitFlag !== undefined) {
    if (!SHA_PATTERN.test(wanted.commitFlag)) {
      throw new CliError('E_BAD_COMMIT', `"${wanted.commitFlag}" does not match ${SHA_PATTERN.source}`);
    }
    commit = wanted.commitFlag;
  }

  // The guard reads the task list and the mechanical check only for the archive,
  // and the amendments only for `ship` and the archive. A plain `status` reads
  // `intent.md` alone: it must not pay for a whole-tree pass, and a broken
  // `tasks.md` or amendments file must not turn its own answer into a foreign
  // `E_IO`.
  let tasks;
  let amendments;
  let mechanical;
  if (wanted.target === 'archived') {
    tasks = readTasks(spec.absolute);
    amendments = readAmendments(spec.absolute);
    const { report } = checkTree({
      rootDir,
      specsDir,
      // The same project data `start` gives the tree: without the bundled lanes a specification
      // whose lane falls back to `heavy` is read as an unknown lane and every archive is refused.
      options: { target: spec.relative, ...projectDataFor(rootDir) },
    });
    mechanical = { critical: report.summary.critical };
  } else if (wanted.target === 'shipped') {
    amendments = readAmendments(spec.absolute);
  }

  const move = {
    target: wanted.target,
    branch: wanted.branch,
    commit,
    today: new Date().toISOString().slice(0, 10),
    amendments,
    tasks,
    mechanical,
    agreedBy,
    specDigest: specDigestValue,
  };
  // A light brief's `ship` writes the lifecycle state pair in one text: `status: shipped` and
  // `State: done`, the pair the brief checker reads as consistent (`src/markers.js`).
  const result = primary.light && wanted.target === 'shipped'
    ? rewriteLifecycle(primaryText, { ...move, state: 'done' })
    : transition(primaryText, move);

  writer(primaryFile, result);

  if (json) {
    out(`${JSON.stringify({
      event: 'result',
      command: name,
      name: wanted.specName,
      from: result.from,
      to: result.to,
    })}\n`);
  } else {
    if (name === 'status') {
      const held = heldLine(spec.absolute);
      if (held !== null) {
        out(held);
      }
    }
    // A move to the state the specification already holds is a no-op, and says so: `grilled ->
    // grilled` is a line that moved nothing.
    if (name === 'status' && result.from === result.to) {
      out(`${wanted.specName}: already ${result.to}\n`);
    } else {
      out(`${wanted.specName}: ${result.from} -> ${result.to}\n`);
    }
  }

  return EXIT_OK;
}

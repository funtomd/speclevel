// `amend apply` applies an approved amendment: it writes the three artifacts and commits the ones
// git's index holds (Requirement 39).
//
// The amendment is a delta against a specification that has already been reviewed, so applying it
// means editing three artifacts at once and recording them together: `intent.md` moves to the next
// revision, every done task the amendment names is reopened against the new text, the blocks under
// `## New tasks` join the task list in one new final wave, and the amendment itself becomes
// `applied`. The graph rewrite and the number assignment are `add`'s: this module composes
// `appendWave` instead of keeping a second counter (Requirement 39.3-39.4).
//
// Every refusal is decided before the first write, so a refused amendment leaves the tree exactly as
// it was (Requirement 39.5). The three files are written first, and the subset git's index holds is
// then committed through `commitOnly`; an index that holds none of them leaves the tree applied with
// no commit and one notice on standard error, because the tree is the operation and the commit is
// only what git can record of it.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { AMENDMENT_DIR, parseAmendment } from '../amend.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { parseFrontmatter, setFields } from '../frontmatter.js';
import { commitOnly, trackedPaths } from '../git.js';
import { parseTasks, rewriteLine } from '../markers.js';
import { assertValid } from '../schema.js';
import { appendWave } from './add.js';

// The slug rule of `new`, `raise` and `add`: a name that cannot match it names no specification.
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The artifacts that make a directory a specification, and the subdirectories that count as one when
// they hold a file (the discovery rule of contracts/spec-format.md).
const ARTIFACT_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'review.md',
  'deviations.md',
]);
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

// A fenced block: three or more backticks or tildes, at most three leading spaces, the same shape
// `markers.js` accepts.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const NEW_TASKS_HEADING = /^##\s+New tasks\s*$/;
const H2 = /^##(?:\s|$)/;

// The three task fields an amendment's new block must carry, so the graph can be checked against it.
const REQUIRED_FIELDS = Object.freeze(['Files', 'Outputs', 'Inputs']);

function usage(description) {
  return new CliError('E_USAGE', description);
}

// This command's own flags. `--json` and `--dir` are lifted by the command boundary.
const VALUE_FLAGS = new Set(['--specs-dir']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    const value = inline === undefined ? argv[index + 1] : inline;
    if (value === undefined) {
      throw usage(`missing value for '${name}'`);
    }
    flags[name.slice(2)] = value;
    if (inline === undefined) {
      index += 1;
    }
  }
  return { positionals, flags };
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function holdsArtifact(target) {
  if (ARTIFACT_FILES.some((file) => existsSync(path.join(target, file)))) {
    return true;
  }
  return ARTIFACT_DIRS.some((directory) => isNonEmptyDir(path.join(target, directory)));
}

// An existing specification, or E_SPEC_NOT_FOUND. The slug is checked before a path is built, so a
// traversal attempt never reaches the filesystem.
function resolveSpec(projectRoot, specsDir, spec) {
  if (!NAME_PATTERN.test(spec)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}'`);
  }
  const specDir = path.resolve(projectRoot, specsDir, spec);
  if (!holdsArtifact(specDir)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}' under ${specsDir}`);
  }
  return specDir;
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// The amendment file whose stem starts with the number as written (`001`). A number that matches no
// file is `E_AMEND_NOT_FOUND`, never a guessed path.
function findAmendment(specDir, number) {
  const directory = path.join(specDir, AMENDMENT_DIR);
  if (!/^\d{3}$/.test(number)) {
    throw new CliError('E_AMEND_NOT_FOUND', `no amendment '${number}' under ${display(directory, specDir)}`);
  }
  if (existsSync(directory)) {
    for (const name of readdirSync(directory).sort()) {
      if (name.startsWith(`${number}-`) && name.endsWith('.md')) {
        return path.join(directory, name);
      }
    }
  }
  throw new CliError('E_AMEND_NOT_FOUND', `no amendment '${number}' under ${display(directory, specDir)}`);
}

// The live body of the `## New tasks` section: the section runs to the next `## ` heading, and an
// HTML comment is an example, never a section. The returned text is what a fence would hold: the
// fence markers themselves are dropped, so the task grammar reads the blocks.
function newTasksBody(text) {
  const live = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const lines = live.split(/\r?\n/);
  let start = -1;
  let fence = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const match = FENCE.exec(line);
    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      continue;
    }
    if (start === -1) {
      if (NEW_TASKS_HEADING.test(line)) {
        start = index;
      }
      continue;
    }
    if (H2.test(line)) {
      return lines.slice(start + 1, index).join('\n');
    }
  }

  return start === -1 ? '' : lines.slice(start + 1).join('\n');
}

// Every task block of the section, in file order. A fenced section is read block by block; a
// hand-written one is read directly, because both shapes use the task grammar.
function newTaskBlocks(body) {
  const lines = String(body ?? '').split('\n');
  const collected = [];
  let fence = null;
  let inner = null;

  for (const raw of lines) {
    const line = stripCr(raw);
    const match = FENCE.exec(line);
    if (fence === null) {
      if (match !== null) {
        fence = { char: match[1][0], length: match[1].length };
        inner = [];
      } else {
        collected.push(line);
      }
      continue;
    }
    if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
      collected.push(inner.join('\n'));
      fence = null;
      inner = null;
      continue;
    }
    inner.push(line);
  }
  if (fence !== null) {
    collected.push(inner.join('\n'));
  }

  const bodyText = collected.join('\n');
  const bodyLines = bodyText.split('\n');
  const parsed = parseTasks(bodyText);
  return parsed.order.map((number) => {
    const block = parsed.items.get(number).block;
    return bodyLines.slice(block.start - 1, block.end).join('\n');
  });
}

// `E_AMEND_BAD_TASKS` for a block that cannot become a task: a missing field line, or an output path
// another task already owns. New blocks are added to the index as they are read, so two blocks that
// write the same file are refused too.
function assertNewTasks(blocks, tasksText) {
  const parsed = parseTasks(String(tasksText ?? ''));
  const owned = new Set();
  for (const number of parsed.order) {
    for (const output of parsed.items.get(number).outputs) {
      owned.add(output);
    }
  }

  for (const block of blocks) {
    const lines = String(block).split('\n');
    for (const field of REQUIRED_FIELDS) {
      const pattern = new RegExp(`^\\s*-\\s*${field}\\s*:`);
      if (!lines.some((line) => pattern.test(stripCr(line)))) {
        throw new CliError('E_AMEND_BAD_TASKS', `a "## New tasks" block carries no ${field}: line`);
      }
    }

    const parsedBlock = parseTasks(block);
    const number = parsedBlock.order[0];
    const outputs = number === undefined ? [] : parsedBlock.items.get(number).outputs;
    for (const output of outputs) {
      if (owned.has(output)) {
        throw new CliError('E_AMEND_BAD_TASKS', `the output '${output}' already belongs to an existing task`);
      }
      owned.add(output);
    }
  }
}

// Reopen the done tasks the amendment names: the marker returns to `[ ]`, an owner comment is
// dropped and the line gains `<!-- reopened-by: NNN -->`. A task that is not done is untouched, and
// a contract id in `affects` names no task line. Returns the text and the numbers it reopened.
function reopenTasks(tasksText, affects, number) {
  const lines = String(tasksText ?? '').split('\n');
  const parsed = parseTasks(String(tasksText ?? ''));
  const reopened = [];

  for (const entry of affects) {
    const task = parsed.items.get(String(entry));
    if (task === undefined || task.marker !== 'x') {
      continue;
    }
    const at = task.line - 1;
    const rewritten = rewriteLine(lines[at], { marker: ' ', owner: null });
    const carriageReturn = rewritten.endsWith('\r') ? '\r' : '';
    const body = carriageReturn === '' ? rewritten : rewritten.slice(0, -1);
    lines[at] = `${body.trimEnd()} <!-- reopened-by: ${number} -->${carriageReturn}`;
    reopened.push(Number(entry));
  }

  return { text: lines.join('\n'), reopened };
}

function emit(spec, number, from, to, reopened, added, json) {
  if (json) {
    process.stdout.write(
      `${JSON.stringify({
        event: 'result',
        command: 'amend',
        spec,
        revision: { from, to },
        reopened,
        added,
      })}\n`,
    );
    return;
  }
  process.stdout.write(
    `amend apply ${spec} ${number}: revision ${from} -> ${to}, reopened ${reopened.length}, added ${added.length}\n`,
  );
}

export async function run(name, argv, globals) {
  if (name !== 'amend') {
    throw usage("the amendment command is 'speclevel amend apply <spec> <n>'");
  }
  const { positionals, flags } = parseArgs(argv);
  const [form, spec, number, ...extra] = positionals;
  if (form !== 'apply') {
    throw usage(`unknown form '${form ?? ''}'; expected 'speclevel amend apply <spec> <n>'`);
  }
  if (spec === undefined) {
    throw usage('missing <spec>');
  }
  if (number === undefined) {
    throw usage('missing <n>');
  }
  if (extra.length > 0) {
    throw usage(`unexpected argument '${extra[0]}'`);
  }

  const projectRoot = path.resolve(globals.dir);
  const specsDir = resolveSpecsDir({ flag: flags['specs-dir'], config: readConfig(globals.dir) });
  const specDir = resolveSpec(projectRoot, specsDir, spec);

  const amendmentFile = findAmendment(specDir, number);
  const amendmentText = readText(amendmentFile);
  const parsed = parseAmendment(amendmentText, path.basename(amendmentFile));

  if (parsed.status === 'applied') {
    throw new CliError('E_AMEND_APPLIED', `amendment ${number} is already applied`, EXIT_FINDINGS);
  }
  if (parsed.status !== 'approved') {
    throw new CliError(
      'E_AMEND_NOT_APPROVED',
      `amendment ${number} is '${parsed.status ?? 'unset'}', not 'approved'`,
      EXIT_FINDINGS,
    );
  }

  const tasksFile = path.join(specDir, 'tasks.md');
  const intentFile = path.join(specDir, 'intent.md');
  const tasksText = readText(tasksFile);
  const intentText = readText(intentFile);

  const blocks = newTaskBlocks(newTasksBody(amendmentText));
  assertNewTasks(blocks, tasksText);

  const reopen = reopenTasks(tasksText, parsed.affects, number);
  const appended = appendWave(reopen.text, { blocks });

  const intentFields = parseFrontmatter(intentText).fields;
  const rawRevision = Number(intentFields.revision);
  const from = Number.isInteger(rawRevision) ? rawRevision : 0;
  const to = from + 1;
  const intentOut = setFields(intentText, { revision: to, updated: today() });

  const amendmentOut = setFields(amendmentText, { status: 'applied' });
  // The amendment keeps its own revision: it describes the change made to revision `from`, while the
  // specification has already moved on to `to`.
  assertValid('amendment', {
    status: 'applied',
    revision: parsed.revision,
    affects: parsed.affects,
    evidence: parsed.evidence,
  });

  writeAtomic(intentFile, intentOut);
  writeAtomic(tasksFile, appended.text);
  writeAtomic(amendmentFile, amendmentOut);

  const written = [
    display(intentFile, projectRoot),
    display(tasksFile, projectRoot),
    display(amendmentFile, projectRoot),
  ];
  const tracked = trackedPaths(written, projectRoot);
  if (tracked.length === 0) {
    process.stderr.write(
      `amend apply ${spec} ${number}: applied, no commit (none of the three files is tracked)\n`,
    );
  } else {
    commitOnly(tracked, `amend apply ${spec} ${number}: revision ${from} -> ${to}`, projectRoot);
  }

  emit(
    spec,
    number,
    from,
    to,
    reopen.reopened,
    appended.numbers.map(Number),
    globals.json,
  );
  return EXIT_OK;
}

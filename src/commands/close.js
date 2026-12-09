// `close`: the specification-level counterpart of `done` (contracts/lifecycle.md, "The close lock
// and the state done").
//
// The command runs three mechanical checks and then three review checks, in this order, each refusing
// with its own code before anything is written: every task is `[x]`, every done task has an evidence
// record, `check` reports no critical finding, a review round of kind `close` exists, that round's
// verdict is `APPROVED`, and that round was written by someone other than the owner of the
// highest-numbered done task. Only then does it write `status: done` — never `shipped`, which records
// the commit and belongs to `ship`.
//
// The report is the evidence of the check rather than a claim that it happened: the state line the
// transition wrote, then one line per check. Both forms answer from the files alone.

import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import { checkTree } from '../checker/index.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { read as readEvidence } from '../evidence.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { transition } from '../lifecycle.js';
import { parseTasks } from '../markers.js';

const VALUE_FLAGS = new Set(['--specs-dir']);
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';
const REVIEW_FILE = 'review.md';
const DONE = 'x';
const ROUND_HEADING = /^##\s+Round\s+(\d+)\b/;
const LEVEL_TWO = /^##(?:\s|$)/;
const FIELD_LINE = /^\s*(?:-\s*)?([A-Za-z_]+):\s*(.*)$/;
// The round's verdict line is the base contract's `**Verdict: <V>**` (contracts/review.md, "The round",
// and the checker that reads it), so it is read here the same way; the field form is the same value.
const VERDICT_LINE = /^\*\*Verdict:\s*([A-Z ]+)\*\*/;

// The five checks, in the contract's order. Each line names what was proved, so a reader sees the
// claim and its evidence together.
const CHECKS = Object.freeze([
  'every task is closed',
  'every done task has an evidence record',
  'check reports no critical finding',
  'a closing review round exists',
  'the closing review is not the last task\'s author',
]);

function usage(description) {
  return new CliError('E_USAGE', description);
}

function refusal(code, description, fix) {
  const suffix = fix === undefined ? '' : ` · run: ${fix}`;
  return new CliError(code, `${description}${suffix}`, EXIT_FINDINGS);
}

function notFound(description) {
  return new CliError('E_SPEC_NOT_FOUND', description);
}

function isDirectory(absolute) {
  try {
    return statSync(absolute).isDirectory();
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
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
    specsDir = value;
  }
  return { positionals, specsDir };
}

function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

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

/**
 * The review rounds of a `review.md` text, each carrying the three fields this unit adds: `kind`
 * (`text` when absent), `reviewer` (the claim family's identifier, null when absent) and `verdict`
 * (the first verdict line or field of the round, null when it carries neither). The base round
 * grammar is read only for those fields; the heading belongs to the checker.
 */
export function parseClosures(text) {
  const rounds = [];
  let current = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (LEVEL_TWO.test(line)) {
      const match = ROUND_HEADING.exec(line);
      current = match === null
        ? null
        : { number: Number(match[1]), kind: 'text', reviewer: null, verdict: null };
      if (current !== null) {
        rounds.push(current);
      }
      continue;
    }
    if (current === null) {
      continue;
    }
    const bold = VERDICT_LINE.exec(line);
    if (bold !== null) {
      if (current.verdict === null) {
        current.verdict = bold[1].trim();
      }
      continue;
    }
    const field = FIELD_LINE.exec(line);
    if (field === null) {
      continue;
    }
    const key = field[1].toLowerCase();
    const value = field[2].trim();
    if (key === 'kind') {
      current.kind = value === '' ? 'text' : value;
    } else if (key === 'reviewer') {
      current.reviewer = value === '' ? null : value;
    } else if (key === 'verdict' && value !== '' && current.verdict === null) {
      current.verdict = value;
    }
  }
  return rounds;
}

/**
 * The closing round of a review log, or null: the last round of kind `close` that names a reviewer.
 * A closing round without a reviewer cannot prove anyone other than the last author wrote it, so it
 * is not a closing review.
 */
function closingRound(text) {
  const closings = parseClosures(text).filter((round) => round.kind === 'close'
    && typeof round.reviewer === 'string' && round.reviewer !== '');
  return closings.length === 0 ? null : closings[closings.length - 1];
}

// Every task must be closed; `[~]` and `[ ]` alike are open work, and the message names the first.
function assertEveryTaskClosed(slug, tasks) {
  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task.marker === DONE) {
      continue;
    }
    const claimed = task.marker === '~';
    throw refusal(
      'E_CLOSE_OPEN_TASKS',
      `close ${slug}: task ${number} is not closed ([${task.marker}]); every task must be [x]`,
      claimed ? `speclevel done ${slug} ${number}` : `speclevel claim ${slug} ${number}`,
    );
  }
}

// Every done task carries the evidence record the claim family writes.
function assertEveryEvidence(specAbsolute, slug, tasks) {
  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task.marker !== DONE) {
      continue;
    }
    const record = readEvidence(specAbsolute, number);
    if (record === null) {
      throw refusal(
        'E_CLOSE_NO_EVIDENCE',
        `close ${slug}: task ${number} is [x] and has no evidence/${number}.json`,
        `speclevel claim ${slug} ${number}`,
      );
    }
  }
}

// The specification must pass its own mechanical check; the message carries the first critical.
function assertCheckIsGreen({ rootDir, specsDir, spec, slug }) {
  const { report } = checkTree({
    rootDir,
    specsDir,
    options: { target: spec.relative, specPathOf: (dir) => path.resolve(rootDir, dir) },
  });
  if (!(report.summary.critical > 0)) {
    return;
  }
  const first = [...report.checked.flatMap((entry) => entry.findings), ...report.global]
    .find((finding) => finding.severity === 'critical');
  const where = first.line === null || first.line === undefined
    ? String(first.file)
    : `${first.file}:${first.line}`;
  throw refusal(
    'E_CLOSE_CHECK',
    `close ${slug}: check reports a critical finding: ${where} ${first.code}: ${first.message}`,
    `speclevel check ${spec.dir}`,
  );
}

// The last done task, by number, not by clock.
function lastDoneTask(tasks) {
  let highest = null;
  for (const number of tasks.order) {
    if (tasks.items.get(number).marker !== DONE) {
      continue;
    }
    if (highest === null || Number(number) > Number(highest)) {
      highest = number;
    }
  }
  return highest;
}

function ownerOf(specAbsolute, number) {
  if (number === null) {
    return null;
  }
  const record = readEvidence(specAbsolute, number);
  return record === null ? null : record.owner;
}

/**
 * The command body. `globals` carries `{ dir, json }` from the boundary and an optional `out` sink a
 * test captures instead of stdout.
 */
export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, specsDir: specsDirFlag } = parseArgs(argv);
  const specName = pickName(positionals);

  const config = readConfig(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const spec = resolveSpec(rootDir, specsDir, specName);
  const primary = readPrimary(spec.absolute);

  const tasksFile = path.join(spec.absolute, 'tasks.md');
  const tasks = parseTasks(existsSync(tasksFile) ? readText(tasksFile) : '');

  // The three mechanical checks first, then the two review checks: a person is never asked to
  // commission a review of a specification that still has open tasks (contracts/lifecycle.md).
  assertEveryTaskClosed(specName, tasks);
  assertEveryEvidence(spec.absolute, specName, tasks);
  assertCheckIsGreen({ rootDir, specsDir, spec, slug: specName });

  const reviewFile = path.join(spec.absolute, REVIEW_FILE);
  const closing = closingRound(existsSync(reviewFile) ? readText(reviewFile) : '');
  if (closing === null) {
    throw refusal(
      'E_CLOSE_NO_REVIEW',
      `close ${specName}: review.md holds no closing round of kind "close" with a reviewer`,
      `speclevel review ${specName} --close`,
    );
  }

  // The contract's sixth check: a closing round whose verdict is not `APPROVED` — `CHANGES REQUESTED`,
  // `BLOCKED` or unrecorded — is a review that closed nothing, so it cannot unlock the state `done`.
  if (closing.verdict !== 'APPROVED') {
    const found = closing.verdict === null ? 'unrecorded' : `"${closing.verdict}"`;
    throw refusal(
      'E_CLOSE_VERDICT',
      `close ${specName}: the closing review's verdict is ${found}, not APPROVED`,
      `speclevel review ${specName} --close`,
    );
  }

  const last = lastDoneTask(tasks);
  const owner = ownerOf(spec.absolute, last);
  if (owner !== null && closing.reviewer === owner) {
    throw refusal(
      'E_CLOSE_SELF_REVIEW',
      `close ${specName}: the closing review was written by ${owner}, who closed task ${last}`,
      `speclevel review ${specName} --close`,
    );
  }

  const result = transition(primary.text, {
    target: 'done',
    today: new Date().toISOString().slice(0, 10),
  });
  if (result.changed) {
    writeAtomic(primary.file, result.text);
  }

  if (json) {
    out(`${JSON.stringify({
      event: 'result',
      command: 'close',
      name: specName,
      from: result.from,
      to: result.to,
      checks: CHECKS.slice(),
    })}\n`);
    return EXIT_OK;
  }

  out(`${specName}: ${result.from} -> ${result.to}\n`);
  for (let index = 0; index < CHECKS.length; index += 1) {
    out(`check ${index + 1}/5: ${CHECKS[index]}\n`);
  }
  return EXIT_OK;
}

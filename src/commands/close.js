// `close`: the specification-level counterpart of `done` (contracts/lifecycle.md, "The close lock
// and the state done").
//
// The command runs five checks, in this order, each refusing with its own code before anything is
// written: every task is `[x]`, every done task has an evidence record, `check` reports no critical
// finding, a closing round that exists carries an APPROVED verdict, and the five lines stay the
// report. A specification with no closing round gets one written here from the last APPROVED text
// round plus those mechanical facts: `kind: close`, the closer as its reviewer and an APPROVED
// verdict, so no second semantic read is required. Only then does it write `status: done` — never
// `shipped`, which records the commit and belongs to `ship` — and on the light lane the same write
// keeps the brief's `State:` line at `done`, through the one writer both halves of the pair share
// (`src/markers.js` `rewriteLifecycle`).
//
// `--self-review --reason <why>` stays legal and records the reason as the round's own stamp: a
// closing round the author wrote and nobody stamped gets the reason written into it, and a log with
// no closing round gets the round written with that stamp. A round whose stamp names a different
// reason is refused exactly as the rule always did; a recorded stamp is what `check --strict`
// reports as REVIEW_SELF_CLOSED.
//
// The report is the evidence of the check rather than a claim that it happened: the state line the
// transition wrote, then one line per check. Both forms answer from the files alone.

import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import { readConfig, resolveSpecsDir } from '../config.js';
import { read as readEvidence } from '../evidence.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { transition } from '../lifecycle.js';
import { parseTasks, rewriteLifecycle } from '../markers.js';

import { assertCheckIsGreen } from './check.js';

const VALUE_FLAGS = new Set(['--specs-dir']);
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';
const REVIEW_FILE = 'review.md';
const DONE = 'x';
const ROUND_HEADING = /^##\s+Round\s+(\d+)\b/;
const LEVEL_TWO = /^##(?:\s|$)/;
const FIELD_LINE = /^\s*(?:-\s*)?([A-Za-z_-]+):\s*(.*)$/;
// The round's verdict line is the base contract's `**Verdict: <V>**` (contracts/review.md, "The round",
// and the checker that reads it), so it is read here the same way; the field form is the same value.
const VERDICT_LINE = /^\*\*Verdict:\s*([A-Z ]+)\*\*/;
// The fields a round carries about itself; the self-review stamp lands after the last of them.
const ROUND_FIELDS = new Set(['agent', 'model', 'date', 'kind', 'reviewer']);
// The agent sentence a round `close --self-review` writes carries: it is the command that judged the
// finished work on the caller's word, not a reviewing agent that never ran.
const SELF_REVIEW_AGENT = 'speclevel close --self-review';

// The five checks, in the contract's order. Each line names what was proved, so a reader sees the
// claim and its evidence together. The fifth line is the one a self-review moves: the author's own
// close is recorded under the reason, never printed as a second reviewer's verdict.
const CHECKS = Object.freeze([
  'every task is closed',
  'every done task has an evidence record',
  'check reports no critical finding',
  'a closing review round exists',
  'the closing review is not the last task\'s author',
]);

function checksFor(selfReviewReason) {
  if (selfReviewReason === null) {
    return CHECKS.slice();
  }
  return [
    ...CHECKS.slice(0, CHECKS.length - 1),
    `the closing review is the author's, recorded under self-review: ${selfReviewReason}`,
  ];
}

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

// The reason `--self-review` carries: mandatory, non-empty and on one line, so it can be compared
// with the stamp the closing round records and read back as one field.
function selfReviewText(reason) {
  const value = typeof reason === 'string' ? reason.trim() : '';
  if (value === '') {
    throw usage("'--self-review' needs --reason <why>: an empty reason cannot stand for the rule");
  }
  if (/[\r\n]/.test(value)) {
    throw usage("'--reason' names the self-review on one line");
  }
  return value;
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
  let reason;
  let selfReview = false;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--self-review') {
      selfReview = true;
      continue;
    }
    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    let value = equals === -1 ? undefined : token.slice(equals + 1);
    if (name === '--reason') {
      if (value === undefined) {
        value = tokens[index + 1];
        if (value === undefined) {
          throw usage("missing value for '--reason'");
        }
        index += 1;
      }
      reason = value;
      continue;
    }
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
  return { positionals, specsDir, selfReview, reason };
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
 * The review rounds of a `review.md` text, each carrying the four fields this unit adds: `kind`
 * (`text` when absent), `reviewer` (the claim family's identifier, null when absent), `verdict`
 * (the first verdict line or field of the round, null when it carries neither) and `selfReview` (the
 * reason a round the author wrote carries as its stamp, null when absent). The base round grammar is
 * read only for those fields; the heading belongs to the checker.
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
        : { number: Number(match[1]), kind: 'text', reviewer: null, verdict: null, selfReview: null };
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
    const key = field[1].toLowerCase().replace(/[-_]/g, '');
    const value = field[2].trim();
    if (key === 'kind') {
      current.kind = value === '' ? 'text' : value;
    } else if (key === 'reviewer') {
      current.reviewer = value === '' ? null : value;
    } else if (key === 'selfreview') {
      current.selfReview = value === '' ? null : value;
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

function withoutCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/**
 * The same review log with `- self-review: <reason>` written into round `number`, after the last
 * field line that round carries, or null when no such round exists. This is the stamp `review`
 * writes when it opens the round; here the round is already open, so `close --self-review` writes
 * the reason into it instead of asking a person to edit the file by hand.
 */
export function stampSelfReview(text, number, reason) {
  const lines = String(text ?? '').split('\n');
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const match = ROUND_HEADING.exec(withoutCr(lines[index]));
    if (match !== null && Number(match[1]) === number) {
      start = index;
      break;
    }
  }
  if (start === -1) {
    return null;
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (LEVEL_TWO.test(withoutCr(lines[index]))) {
      end = index;
      break;
    }
  }
  let at = start + 1;
  for (let index = start + 1; index < end; index += 1) {
    const field = FIELD_LINE.exec(withoutCr(lines[index]));
    if (field !== null && ROUND_FIELDS.has(field[1].toLowerCase().replace(/[-_]/g, ''))) {
      at = index + 1;
    }
  }
  lines.splice(at, 0, `- self-review: ${reason}`);
  return lines.join('\n');
}

/**
 * The closing round a log with none gets, written by `--self-review`: the heading and the two fields
 * `review --close` opens a round with, the reason as the author's own stamp, and the verdict the flag
 * stands for. Written in the grammar the checker reads (`src/checker/review.js`), so `check` reports
 * the self-close it records.
 */
function closingRoundBlock(number, date, reviewer, reason, agent = 'speclevel close') {
  const lines = [
    `## Round ${number} \u2014 ${date} \u2014 ${agent}`,
    '',
    '- kind: close',
    `- reviewer: ${reviewer}`,
  ];
  if (reason !== null) {
    lines.push(`- self-review: ${reason}`);
  }
  lines.push('', '**Verdict: APPROVED** \u00b7 0 blockers', '');
  return lines.join('\n');
}

// The number the next round takes: one past the highest heading the log carries, 1 when it holds none.
function nextRoundNumber(text) {
  return parseClosures(text).reduce((highest, round) => Math.max(highest, round.number), 0) + 1;
}

// One block appended to a review log, leaving every existing byte where it was.
function appendRound(existing, block) {
  const text = typeof existing === 'string' ? existing : '';
  if (text.trim() === '') {
    return block;
  }
  return `${text.endsWith('\n') ? text : `${text}\n`}\n${block}`;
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

  const { positionals, specsDir: specsDirFlag, selfReview, reason } = parseArgs(argv);
  const specName = pickName(positionals);

  // The self-review exception is explicit and recorded: the flag without a reason would stand for
  // the rule silently, and a reason without the flag would be dropped, so both are refusals.
  if (reason !== undefined && !selfReview) {
    throw usage("'--reason' is the self-review's reason: pass it with '--self-review'");
  }
  const selfReviewReason = selfReview ? selfReviewText(reason) : null;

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
  const checkResult = assertCheckIsGreen({
    rootDir, specsDir, spec, slug: specName, command: 'close', code: 'E_CLOSE_CHECK', phase: 'close',
  });
  const ignored = Array.isArray(checkResult?.ignored) ? checkResult.ignored : [];

  const reviewFile = path.join(spec.absolute, REVIEW_FILE);
  const reviewText = existsSync(reviewFile) ? readText(reviewFile) : '';
  const closing = closingRound(reviewText);
  const last = lastDoneTask(tasks);
  const owner = ownerOf(spec.absolute, last);
  let reviewOut = reviewText;

  if (closing === null) {
    // No closing round at all: `close` writes the closing round itself from the last APPROVED text
    // round plus the mechanical facts, so no second semantic read is required. With
    // `--self-review --reason` the round carries the reason as its stamp; without it the round is
    // plain and the closer is the last task's owner (or the verb itself when no owner is recorded).
    if (selfReview && owner === null) {
      throw refusal(
        'E_CLOSE_NO_REVIEW',
        `close ${specName}: no done task names an owner, so there is no author to self-review`,
        `speclevel review ${specName} --close --owner <name>`,
      );
    }
    if (!selfReview) {
      const textRounds = parseClosures(reviewText)
        .filter((round) => round.kind !== 'close' && !/^(stage|human|reopen):/.test(round.kind));
      const lastText = textRounds.length === 0 ? null : textRounds[textRounds.length - 1];
      if (lastText !== null && lastText.verdict !== 'APPROVED') {
        const found = lastText.verdict === null ? 'unrecorded' : `"${lastText.verdict}"`;
        throw refusal(
          'E_CLOSE_VERDICT',
          `close ${specName}: the last text review's verdict is ${found}, not APPROVED`,
          `/speclevel-review ${specName}`,
        );
      }
    }
    const date = new Date().toISOString().slice(0, 10);
    const reviewer = owner ?? 'speclevel close';
    reviewOut = appendRound(
      reviewText,
      closingRoundBlock(
        nextRoundNumber(reviewText),
        date,
        reviewer,
        selfReview ? selfReviewReason : null,
        selfReview ? SELF_REVIEW_AGENT : 'speclevel close',
      ),
    );
  } else {
    // The contract's sixth check: a closing round whose verdict is not `APPROVED` — `CHANGES
    // REQUESTED`, `BLOCKED` or unrecorded — is a review that closed nothing, so it cannot unlock the
    // state `done`. The remedy is the reviewing agent's own session, which appends the verdict under
    // the round that already exists; `review --close` would be refused, because the finished work is
    // judged once.
    if (closing.verdict !== 'APPROVED') {
      const found = closing.verdict === null ? 'unrecorded' : `"${closing.verdict}"`;
      throw refusal(
        'E_CLOSE_VERDICT',
        `close ${specName}: the closing review's verdict is ${found}, not APPROVED`,
        `/speclevel-review ${specName}`,
      );
    }

    if (selfReview) {
      // The exception the flag buys is narrow: the closing round carries the author's own stamp, and
      // its reason must be the one this call repeats. A mismatch is a refusal, never a silent pick.
      if (closing.selfReview !== null && closing.selfReview !== selfReviewReason) {
        throw refusal(
          'E_CLOSE_SELF_REASON',
          `close ${specName}: --reason "${selfReviewReason}" does not match the closing round's self-review "${closing.selfReview}"`,
        );
      }
      // A round the author wrote and nobody stamped is stamped here: the door exists, and now the flag
      // that asks for it writes its own sign instead of leaving an edit by hand as the only way in.
      if (closing.selfReview === null && owner !== null && closing.reviewer === owner) {
        const stamped = stampSelfReview(reviewText, closing.number, selfReviewReason);
        if (stamped !== null) {
          reviewOut = stamped;
        }
      }
    }
    // Without the flag the closing round is accepted regardless of who wrote it: the last APPROVED
    // text round plus the mechanical facts are the closing evidence, and the five checks stay.
  }

  if (reviewOut !== reviewText) {
    writeAtomic(reviewFile, reviewOut);
  }

  const today = new Date().toISOString().slice(0, 10);
  // The light lane's state pair moves together: `status: done` and `State: done` in one text. A
  // brief that already reads `done` (the last `done` moved it) is left byte-identical here.
  const result = primary.light
    ? rewriteLifecycle(primary.text, { target: 'done', state: 'done', today })
    : transition(primary.text, { target: 'done', today });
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
      checks: checksFor(selfReviewReason),
      ...(ignored.length > 0
        ? {
          ignored: ignored.map((finding) => ({
            code: finding.code,
            file: finding.file,
            line: finding.line ?? null,
            message: finding.message,
          })),
        }
        : {}),
    })}\n`);
    return EXIT_OK;
  }

  const checks = checksFor(selfReviewReason);
  out(`${specName}: ${result.from} -> ${result.to}\n`);
  for (let index = 0; index < checks.length; index += 1) {
    out(`check ${index + 1}/5: ${checks[index]}\n`);
  }
  for (const finding of ignored) {
    const where = finding.line === null || finding.line === undefined
      ? String(finding.file)
      : `${finding.file}:${finding.line}`;
    out(`ignored: ${where} ${finding.code}: ${finding.message} (non-blocking at close)\n`);
  }
  return EXIT_OK;
}

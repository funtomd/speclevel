// `record <slug> --scope <paths>`: the one writer of the fields the merge gate reads
// (`specs/schema-profiles-explore/contracts/record.md`).
//
// It copies the last review round instead of trusting a flag: the round number and the date come
// from the ledger's last `## Round <N> - <date> - <agent>` heading, the verdict from that round's
// `**Verdict: <V>**` line and the blocker count from the text after it. `--verdict APPROVED
// --blockers 0` against a round that reports three blockers is a record nobody could have produced
// by reading, so the command accepts no such flag and refuses a round it cannot copy faithfully.
//
// The write is one `setFields` call: `verdict`, `reviewed`, `blockers` and `scope` join the
// frontmatter, `updated` moves to today, `status` moves to `approved` only on `APPROVED` with zero
// blockers, and every other byte of the primary artifact stays where it was. Every refusal writes
// nothing and exits 2. The command never calls a model: it copies what a reviewer session wrote.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { parseRounds, REVIEW_VERDICTS } from '../checker/review.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_ERROR, EXIT_OK } from '../exit.js';
import { setFields } from '../frontmatter.js';
import { writeAtomic } from '../fs-utils.js';
import { createTree } from '../tree.js';

const LEDGER = 'review.md';
const LEVEL_TWO = /^##(?:\s|$)/;
const VERDICT_TAIL = /^\*\*Verdict:.*?\*\*(.*)$/;

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

// A refusal writes nothing, so it is a CliError with the contract's exit 2 and one sentence naming
// the fact that stopped it.
function refusal(code, description) {
  return new CliError(code, description, EXIT_ERROR);
}

// The slug, `--scope` and this command's `--specs-dir`. A flag the row does not carry is a usage
// error, and a missing value is one too.
function parseArgs(argv) {
  const positionals = [];
  let scope;
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const equals = token.indexOf('=');
    const name = token.startsWith('-') && equals !== -1 ? token.slice(0, equals) : token;
    const inline = token.startsWith('-') && equals !== -1 ? token.slice(equals + 1) : undefined;
    if (name === '--scope' || name === '--specs-dir') {
      const value = inline !== undefined ? inline : tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      if (name === '--scope') {
        scope = value;
      } else {
        specsDir = value;
      }
      index += inline === undefined ? 1 : 0;
      continue;
    }
    if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    }
    positionals.push(token);
  }
  return { positionals, scope, specsDir };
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

// The specification, resolved through the one discovery `review` and `list` read.
function findSpec(projectRoot, specsDir, specName) {
  const found = discoverSpecs(createTree(projectRoot), specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

// The comma-separated paths of `--scope`, trimmed; an absent or empty value is refused rather than
// recorded, because an unrecorded scope cannot be verified.
function scopePaths(value) {
  const paths = String(value ?? '')
    .split(',')
    .map((entry) => entry.trim().replace(/[`"']/g, ''))
    .filter((entry) => entry !== '');
  if (paths.length === 0) {
    throw refusal(
      'E_RECORD_NO_SCOPE',
      'record needs --scope: the paths this round read, comma-separated',
    );
  }
  return paths;
}

// The text after the verdict line of the round that starts at `line` (1-based), or null when the
// round carries no verdict line at all.
function verdictTail(text, line) {
  const lines = String(text ?? '').split('\n');
  for (let index = line; index < lines.length; index += 1) {
    const current = lines[index].replace(/\r$/, '');
    if (LEVEL_TWO.test(current)) {
      return null;
    }
    const match = VERDICT_TAIL.exec(current.trim());
    if (match !== null) {
      return match[1];
    }
  }
  return null;
}

// The blocker count that follows the verdict line: zero when the line carries none, and a refusal
// when it carries a count that is not a non-negative integer.
function blockerCount(tail) {
  if (tail === null) {
    return 0;
  }
  const match = /(\d+)\s+blockers?\b/.exec(tail);
  if (match !== null) {
    return Number.parseInt(match[1], 10);
  }
  if (/\bblockers?\b/.test(tail)) {
    throw refusal('E_RECORD_BAD_VERDICT', 'the blocker count after the verdict line is not a non-negative integer');
  }
  return 0;
}

// The last round of the ledger, read out of the ledger's own parser so the command and the checker
// cannot disagree about where a round starts or what its verdict is.
function lastRound(text) {
  const rounds = parseRounds(text);
  if (rounds.length === 0) {
    throw refusal('E_RECORD_NO_ROUND', `${LEDGER} carries no round to record`);
  }
  let previous = null;
  for (const round of rounds) {
    if (previous !== null && round.number <= previous.number) {
      throw refusal(
        'E_RECORD_NOT_LAST',
        `round ${round.number} follows round ${previous.number}, so the ledger is out of order and its last round is not the current one`,
      );
    }
    previous = round;
  }
  const round = rounds[rounds.length - 1];
  if (round.date === null) {
    throw refusal('E_RECORD_BAD_VERDICT', `round ${round.number} heading carries no ISO date to copy`);
  }
  if (round.verdict === null || !REVIEW_VERDICTS.includes(round.verdict)) {
    const named = round.verdict === null ? 'no verdict line' : `a verdict outside the three: "${round.verdict}"`;
    throw refusal('E_RECORD_BAD_VERDICT', `round ${round.number} carries ${named}`);
  }
  const blockers = blockerCount(verdictTail(text, round.line));
  if (round.verdict === 'APPROVED' && blockers > 0) {
    throw refusal(
      'E_RECORD_CONTRADICTION',
      `round ${round.number} says APPROVED while its own verdict line reports ${blockers} blocker(s)`,
    );
  }
  return { number: round.number, date: round.date, verdict: round.verdict, blockers };
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, scope: scopeFlag, specsDir: specsDirFlag } = parseArgs(argv);
  const specName = pickName(positionals);
  const scope = scopePaths(scopeFlag);

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const spec = findSpec(projectRoot, specsDir, specName);

  const primary = primaryArtifact(spec.files);
  const round = lastRound(typeof spec.files.review === 'string' ? spec.files.review : '');

  const approved = round.verdict === 'APPROVED' && round.blockers === 0;
  const patch = {
    verdict: round.verdict,
    reviewed: round.date,
    blockers: round.blockers,
    scope: scope.join(', '),
    updated: new Date().toISOString().slice(0, 10),
  };
  if (approved) {
    patch.status = 'approved';
  }
  writeAtomic(
    path.resolve(projectRoot, spec.dir, primary.file),
    setFields(typeof primary.text === 'string' ? primary.text : '', patch),
  );

  const status = approved ? 'approved' : 'unchanged';
  out(`record ${specName} \u00b7 round ${round.number} \u00b7 verdict ${round.verdict} \u00b7 reviewed ${round.date} \u00b7 blockers ${round.blockers} \u00b7 scope ${scope.length} path(s) \u00b7 status ${status}\n`);
  return EXIT_OK;
}

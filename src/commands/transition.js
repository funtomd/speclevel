// `speclevel status`, `start`, `ship` and `archive`: the thin wrappers around the
// lifecycle guard (contracts/lifecycle.md, contracts/cli.md).
//
// This module owns the disk: it resolves the specification, reads `intent.md`,
// `tasks.md` and the amendments directory, runs the in-process mechanical check
// for the archive target, and writes the block the guard returned. Refusals are
// raised as `CliError` and printed by the command boundary; the command itself
// never calls `process.exit` and never reports success it did not reach.

import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { AMENDMENT_DIR, parseAmendment } from '../amend.js';
import { checkTree } from '../checker/index.js';
import { SHA_PATTERN } from '../checker/lifecycle.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { resolveRef } from '../git.js';
import { transition } from '../lifecycle.js';
import { parseTasks } from '../markers.js';
import { RUN_FILE, isLocked } from '../runstate.js';

const VALUE_FLAGS = new Set(['--specs-dir', '--branch', '--commit']);
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';

function usage(description) {
  return new CliError('E_USAGE', description);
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

function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <name>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// What the guard needs, decided per command form. A command's own flags are
// refused by the other forms here, so `status` can never carry a branch and
// `start` can never carry a commit.
function request(name, parsed) {
  const { flags, positional } = parsed;
  const specsDir = flags['--specs-dir'];

  if (name === 'status') {
    if (positional.length < 2) {
      throw usage('missing <name> or <state>');
    }
    if (positional.length > 2) {
      throw usage(`unexpected argument '${positional[2]}'`);
    }
    if (flags['--branch'] !== undefined || flags['--commit'] !== undefined) {
      throw usage("'status' takes neither '--branch' nor '--commit'");
    }
    return {
      specName: positional[0],
      target: positional[1],
      specsDir,
      branch: undefined,
      commitFlag: undefined,
      branchRef: undefined,
    };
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
    return { specName, target: 'shipped', specsDir, branch: undefined, commitFlag, branchRef };
  }

  throw usage(`unknown command '${name}'`);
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

// The light lane's plan is `tasks.md` like the heavy lane's: `claim`, `done` and `release` move
// its markers and the brief's `State:` line is only the plan's summary, so the archive guard reads
// the plan and never the summary. A light unit with no plan keeps an empty set, which the archive
// guard reads as "nothing is open" — the same reading the grandfathered units need.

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
  const spec = resolveSpec(rootDir, specsDir, wanted.specName);

  const primary = readPrimary(spec.absolute);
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
      options: { target: spec.relative },
    });
    mechanical = { critical: report.summary.critical };
  } else if (wanted.target === 'shipped') {
    amendments = readAmendments(spec.absolute);
  }

  const result = transition(primaryText, {
    target: wanted.target,
    branch: wanted.branch,
    commit,
    today: new Date().toISOString().slice(0, 10),
    amendments,
    tasks,
    mechanical,
  });

  if (result.changed) {
    writeAtomic(primaryFile, result.text);
  }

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
    out(`${wanted.specName}: ${result.from} -> ${result.to}\n`);
  }

  return EXIT_OK;
}

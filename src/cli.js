// The command boundary: it prints nothing but results on stdout and nothing but diagnostics on
// stderr, and every command module is imported lazily, so a command a later wave has not written
// yet cannot break the dispatcher.
//
// The list of verbs is not here: it is `src/verbs/table.json`, read through `src/verbs.js`. `--help`
// renders it, the dispatch accepts exactly its rows, and a bare call prints its order with the state
// report. The dispatch decides nothing beyond acceptance: a precondition is a door the command that
// owns the fact calls with the state it measured (`src/commands/raise.js`), so the boundary passes no
// invented state and a verb the table does not carry answers as unknown. The table names only verbs
// whose module ships, because a row for a verb that does not exist yet is a lie.

import { statSync } from 'node:fs';
import path from 'node:path';

import { readConfig, resolveSpecsDir } from './config.js';
import { discoverSpecs } from './checker/discover.js';
import { specLane } from './checker/index.js';
import { CliError, EXIT_ERROR, EXIT_OK } from './exit.js';
import { createTree } from './tree.js';
import { version } from './version.js';
import { findVerb, helpText, verbCommands, verbTable } from './verbs.js';

export { helpText };

// Globals this boundary consumes itself and passes down as `{ dir, json }`.
const GLOBAL_BOOLEAN_FLAGS = new Set(['--json']);
const GLOBAL_VALUE_FLAGS = new Set(['--dir']);

// Flags that take the next token as their value. Everything else is a boolean flag.
const VALUE_FLAGS = new Set([
  '--dir', '--specs-dir', '--agent', '--fail-on', '--file', '--only',
  '--base', '--branch', '--commit', '--out', '--owner', '--kind', '--title',
  '--task', '--evidence', '--affects', '--as', '--wave', '--domain', '--code',
  '--amendment', '--slug', '--agreed-by', '--agreed-words',
]);

const REQUIRED_NODE_MAJOR = 20;

// The default sinks: a `main` call with no `deps.io` behaves exactly like the installed binary.
const DEFAULT_IO = Object.freeze({
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
});

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

// Splits `--flag=value` from `--flag`; a token that is not a flag has no name.
function splitFlag(token) {
  if (!token.startsWith('-') || token === '-') {
    return { name: null, value: undefined };
  }
  const equals = token.indexOf('=');
  if (equals === -1) {
    return { name: token, value: undefined };
  }
  return { name: token.slice(0, equals), value: token.slice(equals + 1) };
}

// A `--version` or `--help` counts only ahead of every command word and only when every token
// before it is a known global flag (or the value of one). Anything else is left to the normal pass,
// so `speclevel --bogus --version` stays a usage error rather than printing the semver.
function findEarlyForm(tokens) {
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === '--version' || token === '--help') {
      return token;
    }
    const { name, value } = splitFlag(token);
    if (name === null) {
      return null;
    }
    if (GLOBAL_BOOLEAN_FLAGS.has(name)) {
      index += 1;
      continue;
    }
    if (GLOBAL_VALUE_FLAGS.has(name)) {
      index += value !== undefined ? 1 : 2;
      continue;
    }
    return null;
  }
  return null;
}

// Consumes the leading globals and returns the index of the command token.
function findCommand(tokens, globals) {
  let index = 0;
  while (index < tokens.length) {
    const { name, value } = splitFlag(tokens[index]);
    if (name === null) {
      return index;
    }
    if (GLOBAL_BOOLEAN_FLAGS.has(name)) {
      globals.json = true;
      index += 1;
      continue;
    }
    if (GLOBAL_VALUE_FLAGS.has(name)) {
      if (value !== undefined) {
        globals.dir = value;
        index += 1;
        continue;
      }
      if (tokens[index + 1] === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      globals.dir = tokens[index + 1];
      index += 2;
      continue;
    }
    throw usage(`unknown flag '${name}'`);
  }
  return index;
}

// Rejects an unknown flag after the command, lifts the globals out of the command's arguments and
// keeps everything else verbatim, values included.
function collectCommandArgs(tokens, row, globals) {
  const allowed = new Set([
    ...GLOBAL_BOOLEAN_FLAGS,
    ...GLOBAL_VALUE_FLAGS,
    ...(Array.isArray(row.flags) ? row.flags : []),
  ]);
  const kept = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    const { name, value } = splitFlag(token);
    if (name === null) {
      kept.push(token);
      index += 1;
      continue;
    }
    if (!allowed.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    if (name === '--json') {
      globals.json = true;
      index += 1;
      continue;
    }
    if (name === '--dir') {
      const target = value !== undefined ? value : tokens[index + 1];
      if (target === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      globals.dir = target;
      index += value !== undefined ? 1 : 2;
      continue;
    }
    if (VALUE_FLAGS.has(name) && value === undefined) {
      const next = tokens[index + 1];
      if (next === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      kept.push(token, next);
      index += 2;
      continue;
    }
    kept.push(token);
    index += 1;
  }
  return kept;
}

function nodeMajor(versionString) {
  return Number.parseInt(String(versionString).split('.')[0], 10);
}

function isDirectory(absolute) {
  try {
    return statSync(absolute).isDirectory();
  } catch {
    return false;
  }
}

// The bare call: the usage line with the table's verbs, then a report of every specification with
// its lane, its status and nothing else. It decides nothing, reads no request and dispatches no
// skill; a project with no specification root reports zero rather than a fault. The verb list comes
// from the same table the dispatch read, injected or shipped, so the usage line and the accepted
// verbs cannot disagree.
function bareReport(dir, table) {
  const rootDir = typeof dir === 'string' && dir !== '' ? dir : '.';
  const lines = ['speclevel <verb> <argument>', `  ${verbCommands(table).join('  ')}`, ''];

  let specs = [];
  const specsDir = resolveSpecsDir({ config: readConfig(rootDir) });
  if (isDirectory(path.resolve(rootDir, specsDir))) {
    specs = discoverSpecs(createTree(rootDir), specsDir).specs;
  }

  const inProgress = specs.filter((spec) => spec.status === 'in-progress').length;
  const approved = specs.filter((spec) => spec.status === 'approved').length;
  const noun = specs.length === 1 ? 'specification' : 'specifications';
  lines.push(`${specs.length} ${noun} \u00b7 ${inProgress} in progress \u00b7 ${approved} approved`);
  if (specs.length > 0) {
    lines.push('');
    for (const spec of specs) {
      lines.push(`${spec.dir}  ${specLane({ files: spec.files })}  ${spec.status ?? 'unknown'}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

// The import is lazy and per invocation. A module a later wave has not written yet degrades to
// `E_INTERNAL` and exit 2 inside the boundary instead of a load-time crash.
async function dispatch(row, argv, globals, io) {
  const specifier = row.module;
  if (typeof specifier !== 'string' || specifier === '') {
    // A row that names a skill and no module is a door, not a fault: the verb prints the skill it
    // dispatches to and the argument it was given, and the agent loads exactly that skill
    // (`contracts/cli.md`, "Dispatch and refusal"). Nothing is imported and nothing is measured, so
    // the line carries no tree read: a slug that names no specification still dispatches, because
    // the skill is what decides whether the work can be opened.
    if (typeof row.skill === 'string' && row.skill !== '') {
      const argument = argv[0];
      if (typeof argument !== 'string' || argument.startsWith('-')) {
        throw usage(`missing argument for '${row.command}'`);
      }
      io.out(`${row.command} ${argv.join(' ')} \u00b7 load ${row.skill}\n`);
      return EXIT_OK;
    }
    throw new CliError('E_INTERNAL', `verb '${row.command}' names no module`, EXIT_ERROR);
  }
  let loaded;
  try {
    loaded = await import(specifier);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError('E_INTERNAL', `command module '${specifier}' is not available: ${reason}`, EXIT_ERROR);
  }
  if (typeof loaded.run !== 'function') {
    throw new CliError('E_INTERNAL', `command module '${specifier}' exports no run()`, EXIT_ERROR);
  }
  return await loaded.run(row.command, argv, globals);
}

function report(error, io) {
  if (error instanceof CliError) {
    io.err(`${error.code}: ${error.description}\n`);
    return error.exit;
  }
  const message = error instanceof Error ? error.message : String(error);
  io.err(`E_INTERNAL: ${message}\n`);
  return EXIT_ERROR;
}

export async function main(argv, deps = {}) {
  const io = deps.io === undefined ? DEFAULT_IO : deps.io;
  const nodeVersion = deps.nodeVersion === undefined ? process.versions.node : deps.nodeVersion;
  const table = deps.table === undefined ? verbTable() : deps.table;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];

  try {
    // The order is deliberate and it is an exit-code contract:
    //   1. `--version` and `--help` ahead of every command word — they run on any Node version;
    //   2. the command word and its flags — a typo is a usage error on any Node version;
    //   3. a bare call prints the usage and the report and dispatches nothing;
    //   4. the Node major gate — raised before a single command module is imported;
    //   5. dispatch. A precondition is the command's own door, measured where the facts are.
    const early = findEarlyForm(tokens);
    if (early === '--version') {
      io.out(`${version()}\n`);
      return EXIT_OK;
    }
    if (early === '--help') {
      io.out(helpText(table));
      return EXIT_OK;
    }

    const globals = { dir: '.', json: false };
    const commandIndex = findCommand(tokens, globals);
    const name = tokens[commandIndex];
    if (name === undefined) {
      io.out(bareReport(globals.dir, table));
      return EXIT_OK;
    }
    const row = findVerb(name, table);
    if (row === null) {
      throw usage(`unknown command '${name}'; expected one of ${verbCommands(table).join(', ')}`);
    }
    const rest = collectCommandArgs(tokens.slice(commandIndex + 1), row, globals);

    if (!(nodeMajor(nodeVersion) >= REQUIRED_NODE_MAJOR)) {
      io.err(`E_NODE_VERSION: Node ${nodeVersion} is not supported; ${REQUIRED_NODE_MAJOR} or newer is required.\n`);
      return EXIT_ERROR;
    }

    return await dispatch(row, rest, globals, io);
  } catch (error) {
    return report(error, io);
  }
}

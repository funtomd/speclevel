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

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readConfig, resolveSpecsDir } from './config.js';
import { discoverSpecs } from './checker/discover.js';
import { specLane } from './checker/index.js';
import { CliError, EXIT_ERROR, EXIT_OK } from './exit.js';
import {
  appendRun,
  isLogged,
  isOwnerVerb,
  lastOwner,
  readHistory,
  specificationHash,
} from './history.js';
import { parseProfile, resolveProfile } from './profile.js';
import { createTree } from './tree.js';
import { version } from './version.js';
import { findVerb, helpText, verbCommands, verbHelp, verbTable } from './verbs.js';

export { helpText };

// Globals this boundary consumes itself and passes down as `{ dir, profile, json }`.
const GLOBAL_BOOLEAN_FLAGS = new Set(['--json']);
const GLOBAL_VALUE_FLAGS = new Set(['--dir', '--profile']);

// The profile data files: the project's set wins over the bundled file of the same name
// (`contracts/data-files.md`), so a project can replace `default` without deleting anything.
const PROFILE_DIR = ['.speclevel', 'profiles'];
const BUNDLED_PROFILES = fileURLToPath(new URL('../assets/profiles/', import.meta.url));

// Flags that take the next token as their value. Everything else is a boolean flag.
const VALUE_FLAGS = new Set([
  '--dir', '--specs-dir', '--agent', '--fail-on', '--file', '--only',
  '--base', '--branch', '--commit', '--out', '--owner', '--kind', '--title',
  '--task', '--evidence', '--affects', '--as', '--wave', '--domain', '--code',
  '--amendment', '--slug', '--agreed-by', '--scope', '--reason', '--source',
  '--note', '--notes', '--reviewer', '--stage', '--orchestration', '--run-id', '--reopen', '--section',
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
      const target = value !== undefined ? value : tokens[index + 1];
      if (target === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      globals[name.slice(2)] = target;
      index += value !== undefined ? 1 : 2;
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
    if (GLOBAL_VALUE_FLAGS.has(name)) {
      const target = value !== undefined ? value : tokens[index + 1];
      if (target === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      globals[name.slice(2)] = target;
      index += value !== undefined ? 1 : 2;
      continue;
    }
    if (VALUE_FLAGS.has(name) && value === undefined && !(name === '--agent' && row.command !== 'init')) {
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

// The specification a call names, for the history line: its first positional token, reduced to a
// directory base name (`check specs/demo` and `check demo` are one specification). `amend` is the one
// row whose usage puts the slug after its subcommand (`amend apply <spec> <n>`), so the subcommand is
// dropped first. A call that names no specification - `init`, `list`, a bare `check` - records null.
function specArgument(command, tokens) {
  const positional = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const { name, value } = splitFlag(tokens[index]);
    if (name === null) {
      positional.push(tokens[index]);
      continue;
    }
    if (name !== '--json' && VALUE_FLAGS.has(name) && value === undefined
      && !(name === '--agent' && command !== 'init')) {
      index += 1;
    }
  }
  if (command === 'amend' && positional[0] === 'apply') {
    positional.shift();
  }
  const first = positional[0];
  if (first === undefined) {
    return null;
  }
  const base = path.posix.basename(String(first).replace(/\\/g, '/'));
  return base === '' || base === '.' || base === '..' ? null : base;
}

// The directory a specification name points at, for the history's hash: the configured root first,
// then the project root itself, because `check specs/demo` and `check demo` name one specification.
// A name no directory answers has no hash, and the line is written without one.
function specDirOf(rootDir, spec) {
  if (spec === null) {
    return null;
  }
  const roots = [resolveSpecsDir({ config: readConfig(rootDir) }), ''];
  for (const root of roots) {
    const candidate = path.resolve(rootDir, root, spec);
    try {
      if (statSync(candidate).isDirectory()) {
        return candidate;
      }
    } catch {
      // The next candidate, and a name nothing answers stays null.
    }
  }
  return null;
}

// The owner a `--owner` value names in a command's own arguments, or ''.
function flagValue(tokens, name) {
  for (let index = 0; index < tokens.length; index += 1) {
    const { name: flag, value } = splitFlag(tokens[index]);
    if (flag !== name) {
      continue;
    }
    if (value !== undefined) {
      return value.trim();
    }
    const next = tokens[index + 1];
    return next === undefined ? '' : String(next).trim();
  }
  return '';
}

// The owner an owner-taking run acts as, for the history line: its `--owner`, then
// `SPECLEVEL_OWNER`, then the owner the project's last owner-taking run recorded. `claim` and
// `release` resolve exactly these three (`src/commands/claim.js`), so a line names the owner the run
// used and the next call in a fresh shell can inherit it; `done` prefers the owner its own claim
// recorded, which is the same name on any project whose last claim is that task's.
function historyOwner(command, rest, rootDir) {
  if (!isOwnerVerb(command)) {
    return null;
  }
  const fromFlag = flagValue(rest, '--owner');
  if (fromFlag !== '') {
    return fromFlag;
  }
  const fromEnv = typeof process.env.SPECLEVEL_OWNER === 'string' ? process.env.SPECLEVEL_OWNER.trim() : '';
  return fromEnv !== '' ? fromEnv : lastOwner(readHistory(rootDir));
}

// Every profile file in one directory: the parsed profiles keyed by their declared name, and the
// files that exist but cannot be read or parsed, keyed by their base name. A broken file is kept
// aside rather than reported here, because only a name the resolution actually picks is a fault
// (`E_DATA_FILE`); one nobody selects is the `check` run's finding.
function readProfiles(dir) {
  const profiles = {};
  const broken = {};
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return { profiles, broken };
  }
  for (const name of names.sort()) {
    if (!name.endsWith('.json')) {
      continue;
    }
    const file = path.join(dir, name);
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      broken[name.slice(0, -'.json'.length)] = file;
      continue;
    }
    const parsed = parseProfile(text, file);
    if (parsed.ok) {
      profiles[parsed.profile.name] = parsed.profile;
    } else {
      broken[name.slice(0, -'.json'.length)] = file;
    }
  }
  return { profiles, broken };
}

// The project's profiles over the bundled ones, file by file, and the profile resolution the
// contract states: the flag, then the configuration key, then `expanded`. A chosen name that maps
// to a file which exists but cannot be read or parsed is `E_DATA_FILE` naming it; only a name no
// file declares is `E_PROFILE_NOT_FOUND`.
function activeProfile(globals) {
  const rootDir = typeof globals.dir === 'string' && globals.dir !== '' ? globals.dir : '.';
  const bundled = readProfiles(BUNDLED_PROFILES);
  const project = readProfiles(path.join(rootDir, ...PROFILE_DIR));
  const files = { ...bundled.profiles, ...project.profiles };
  const broken = { ...bundled.broken, ...project.broken };
  const resolved = resolveProfile({ flag: globals.profile, config: readConfig(rootDir), files });
  // The project's file shadows the bundled one by name, so a broken project file is the fault even
  // when a bundled file of the same name still parses.
  const file = broken[resolved.name];
  if (file !== undefined) {
    throw new CliError(
      'E_DATA_FILE',
      `profile '${resolved.name}' is declared by ${file}, which cannot be read or parsed`,
      EXIT_ERROR,
    );
  }
  if (resolved.profile === null) {
    throw new CliError(
      'E_PROFILE_NOT_FOUND',
      `profile '${resolved.name}' is declared by no profile file`,
      EXIT_ERROR,
    );
  }
  return { ...resolved, files };
}

// The refusal of a verb the active profile does not expose: the object carries the active profile
// name (requirement 9.4), while the message names the profile that does expose the verb.
function hiddenVerb(row, active) {
  const exposing = Object.keys(active.files).sort()
    .find((name) => active.files[name].verbs.includes(row.command));
  const detail = exposing === undefined
    ? `verb '${row.command}' is not in the active profile '${active.name}'`
    : `verb '${row.command}' is hidden by profile '${active.name}'; --profile ${exposing} exposes it`;
  return {
    event: { event: 'error', code: 'E_VERB_HIDDEN', verb: row.command, profile: active.name },
    detail,
  };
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
// `E_INTERNAL` and exit 2 inside the boundary instead of a load-time crash. A row that names no
// module is the same fault and not a dispatch: the verb a row advertises always has a command that
// measures its door, and the skill line is that command's own output (`src/commands/spec.js`).
async function dispatch(row, argv, globals) {
  const specifier = row.module;
  if (typeof specifier !== 'string' || specifier === '') {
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

    const globals = { dir: '.', profile: '', json: false };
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

    // `--help` is a global flag, so every verb accepts it: the verb's own usage line and flags print
    // before the Node gate and the profile gate, exactly as the top-level `--help` does, and no
    // command module is imported for it.
    const after = tokens.slice(commandIndex + 1);
    if (after.some((token) => splitFlag(token).name === '--help')) {
      io.out(verbHelp(row));
      return EXIT_OK;
    }
    const rest = collectCommandArgs(after, row, globals);

    if (!(nodeMajor(nodeVersion) >= REQUIRED_NODE_MAJOR)) {
      io.err(`E_NODE_VERSION: Node ${nodeVersion} is not supported; ${REQUIRED_NODE_MAJOR} or newer is required.\n`);
      return EXIT_ERROR;
    }

    // The profile gates the call and never the help text: a verb the active profile hides is still
    // listed by `--help`, which reads no file, and refuses here before its module is imported.
    const active = activeProfile(globals);
    if (!active.profile.verbs.includes(row.command)) {
      const hidden = hiddenVerb(row, active);
      if (globals.json) {
        io.err(`${JSON.stringify(hidden.event)}\n`);
        return EXIT_ERROR;
      }
      throw new CliError('E_VERB_HIDDEN', hidden.detail, EXIT_ERROR);
    }

    // The run is recorded after the command answers, so its own exit code is the line's: the history
    // is a log of what happened, and a refusal that threw before this point is not a run. The
    // read-only verbs and `init` are left alone (`isLogged` in `src/history.js`).
    const code = await dispatch(row, rest, globals);
    if (isLogged(row.command)) {
      const rootDir = globals.dir ?? '.';
      const spec = specArgument(row.command, rest);
      appendRun(rootDir, {
        verb: row.command,
        spec,
        exit: code,
        hash: specificationHash(specDirOf(rootDir, spec), rootDir),
        owner: historyOwner(row.command, rest, rootDir),
      });
    }
    return code;
  } catch (error) {
    return report(error, io);
  }
}

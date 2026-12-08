// The command boundary: it prints nothing but results on stdout and nothing but diagnostics on
// stderr, and every command module is imported lazily, so a command a later wave has not written
// yet cannot break the dispatcher.

import { CliError, EXIT_ERROR, EXIT_OK } from './exit.js';
import { version } from './version.js';

// Which module answers which typed form. Three pairs share one module, so each module receives the
// form as its first argument and cannot mistake `status` for `start` or `done` for `claim`.
//
// every command module exports: export async function run(name, argv, globals) -> Promise<number>
//   name    — the command form as typed ('status', 'done', ...)
//   argv    — the remaining positional/flag tokens after the command name
//   globals — { dir, json }
const COMMANDS = {
  init:     './commands/init.js',
  new:      './commands/new.js',
  check:    './commands/check.js',
  status:   './commands/transition.js',
  start:    './commands/transition.js',
  ship:     './commands/transition.js',
  context:  './commands/context.js',
  plan:     './commands/plan.js',
  lane:     './commands/lane.js',
  baseline: './commands/baseline.js',
  raise:    './commands/raise.js',
  add:      './commands/add.js',
  amend:    './commands/amend.js',
  claim:    './commands/claim.js',
  done:     './commands/claim.js',
  release:  './commands/claim.js',
};

// The sixteen command forms, their flags and their one-line purpose. Flags are data here because
// this boundary decides what is an unknown flag; value validation belongs to each command.
const COMMAND_FORMS = Object.freeze([
  {
    name: 'init',
    usage: 'speclevel init',
    summary: 'Write the workspace, the templates and the agent integration',
    flags: ['--agent', '--force', '--dry-run'],
  },
  {
    name: 'new',
    usage: 'speclevel new <name>',
    summary: 'Create specs/<name>/ from the templates',
    flags: ['--specs-dir', '--force', '--kind'],
  },
  {
    name: 'check',
    usage: 'speclevel check [<path>]',
    summary: 'Validate one specification or all of them',
    flags: [
      '--specs-dir', '--fail-on', '--all', '--file', '--only',
      '--refs', '--gate', '--base', '--watch', '--no-color',
    ],
  },
  {
    name: 'status',
    usage: 'speclevel status <name> <state>',
    summary: 'Move a specification to a forward state',
    flags: ['--specs-dir'],
  },
  {
    name: 'start',
    usage: 'speclevel start <name> --branch <branch>',
    summary: 'Move a specification to in-progress and record its branch',
    flags: ['--branch', '--specs-dir'],
  },
  {
    name: 'ship',
    usage: 'speclevel ship <name> --commit <sha>',
    summary: 'Move a specification to shipped and record its commit',
    flags: ['--commit', '--branch', '--specs-dir'],
  },
  {
    name: 'context',
    usage: 'speclevel context <spec> <task>',
    summary: 'Print the execution bundle for one task',
    flags: ['--out', '--specs-dir'],
  },
  {
    name: 'plan',
    usage: 'speclevel plan <spec>',
    summary: "Print the waves, each task's blocked-by set, and the next task",
    flags: ['--json', '--specs-dir'],
  },
  {
    name: 'lane',
    usage: 'speclevel lane <spec>',
    summary: 'Print the declared lane, its facts, the triggers that fired and the verdict',
    flags: ['--specs-dir', '--base'],
  },
  {
    name: 'baseline',
    usage: 'speclevel baseline <name>',
    summary: 'Scaffold a specification from the code that already exists',
    flags: ['--dir', '--force', '--json'],
  },
  {
    name: 'raise',
    usage: 'speclevel raise <spec> --kind <deviation|amendment|scope-change>',
    summary: 'Scaffold the artifact the lane requires',
    flags: ['--kind', '--title', '--task', '--evidence', '--affects', '--as'],
  },
  {
    name: 'add',
    usage: 'speclevel add <spec> <kind>',
    summary: 'Append a block skeleton of that kind and assign its number',
    flags: ['--wave', '--domain', '--code', '--task', '--amendment'],
  },
  {
    name: 'amend',
    usage: 'speclevel amend apply <spec> <n>',
    summary: 'Apply an approved amendment',
    flags: ['--specs-dir'],
  },
  {
    name: 'claim',
    usage: 'speclevel claim <spec> <task>',
    summary: 'Claim a task and commit the marker line plus its evidence file',
    flags: ['--owner', '--specs-dir', '--no-commit'],
  },
  {
    name: 'done',
    usage: 'speclevel done <spec> <task>',
    summary: 'Mark a claimed task done and commit the marker line plus its evidence file',
    flags: ['--owner', '--specs-dir', '--no-commit'],
  },
  {
    name: 'release',
    usage: 'speclevel release <spec> <task>',
    summary: 'Return a claimed task to unchecked and commit the marker line plus its evidence file',
    flags: ['--owner', '--specs-dir', '--no-commit'],
  },
]);

const COMMAND_FORM_BY_NAME = new Map(COMMAND_FORMS.map((command) => [command.name, command]));

// Globals this boundary consumes itself and passes down as `{ dir, json }`.
const GLOBAL_BOOLEAN_FLAGS = new Set(['--json']);
const GLOBAL_VALUE_FLAGS = new Set(['--dir']);

// Flags that take the next token as their value. Everything else is a boolean flag.
const VALUE_FLAGS = new Set([
  '--dir', '--specs-dir', '--agent', '--fail-on', '--file', '--only',
  '--base', '--branch', '--commit', '--out', '--owner', '--kind', '--title',
  '--task', '--evidence', '--affects', '--as', '--wave', '--domain', '--code',
  '--amendment',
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

// One line of the help text: the usages are aligned at 44 characters, and a usage longer than that
// keeps one space before its summary instead of running into it.
function pad(left, right) {
  if (left.length >= 44) {
    return `${left} ${right}`;
  }
  return `${left.padEnd(44)}${right}`;
}

export function helpText() {
  const lines = ['speclevel', '', 'Commands:'];
  lines.push(pad('  speclevel --version', 'Print the package semver'));
  lines.push(pad('  speclevel --help', 'List the commands and the global flags'));
  for (const command of COMMAND_FORMS) {
    lines.push(pad(`  ${command.usage}`, command.summary));
  }
  lines.push('', 'Global flags:');
  lines.push(pad('  --dir <path>', 'Project root (default: .)'));
  lines.push(pad('  --json', 'Machine-readable output'));
  lines.push(pad('  --help', 'Usage text'));
  lines.push(pad('  --version', 'Semver line'));
  lines.push('');
  return lines.join('\n');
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
function collectCommandArgs(tokens, command, globals) {
  const allowed = new Set([...GLOBAL_BOOLEAN_FLAGS, ...GLOBAL_VALUE_FLAGS, ...command.flags]);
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

// The import is lazy and per invocation. A module a later wave has not written yet degrades to
// `E_INTERNAL` and exit 2 inside the boundary instead of a load-time crash.
async function dispatch(name, argv, globals) {
  const specifier = COMMANDS[name];
  if (specifier === undefined) {
    throw usage(`unknown command '${name}'`);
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
  return await loaded.run(name, argv, globals);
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
  const tokens = Array.isArray(argv) ? argv.map(String) : [];

  try {
    // The order is deliberate and it is an exit-code contract:
    //   1. `--version` and `--help` ahead of every command word — they run on any Node version;
    //   2. the command word and its flags — a typo is a usage error on any Node version;
    //   3. the Node major gate — raised before a single command module is imported;
    //   4. dispatch.
    const early = findEarlyForm(tokens);
    if (early === '--version') {
      io.out(`${version()}\n`);
      return EXIT_OK;
    }
    if (early === '--help') {
      io.out(helpText());
      return EXIT_OK;
    }

    const globals = { dir: '.', json: false };
    const commandIndex = findCommand(tokens, globals);
    const name = tokens[commandIndex];
    if (name === undefined) {
      throw usage('missing command');
    }
    const command = COMMAND_FORM_BY_NAME.get(name);
    if (command === undefined) {
      throw usage(`unknown command '${name}'`);
    }
    const rest = collectCommandArgs(tokens.slice(commandIndex + 1), command, globals);

    if (!(nodeMajor(nodeVersion) >= REQUIRED_NODE_MAJOR)) {
      io.err(`E_NODE_VERSION: Node ${nodeVersion} is not supported; ${REQUIRED_NODE_MAJOR} or newer is required.\n`);
      return EXIT_ERROR;
    }

    return await dispatch(name, rest, globals);
  } catch (error) {
    return report(error, io);
  }
}

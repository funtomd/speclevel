// The command boundary: it prints nothing but results on stdout and nothing but diagnostics on
// stderr, and every command module is imported lazily, so a command a later wave has not written
// yet cannot break the dispatcher.

import { CliError, EXIT_ERROR, EXIT_OK } from './exit.js';
import { version } from './version.js';

// The twelve command forms, their flags and their one-line purpose. Flags are data here because
// this boundary decides what is an unknown flag; value validation belongs to each command.
const COMMANDS = Object.freeze([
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
    flags: ['--specs-dir', '--force'],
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
    name: 'baseline',
    usage: 'speclevel baseline <name>',
    summary: 'Scaffold a specification from the code that already exists',
    flags: ['--dir', '--force', '--json'],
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

const COMMAND_BY_NAME = new Map(COMMANDS.map((command) => [command.name, command]));

// Globals this boundary consumes itself and passes down as `{ dir, json }`.
const GLOBAL_BOOLEAN_FLAGS = new Set(['--json']);
const GLOBAL_VALUE_FLAGS = new Set(['--dir']);

// Flags that take the next token as their value. Everything else is a boolean flag.
const VALUE_FLAGS = new Set([
  '--dir', '--specs-dir', '--agent', '--fail-on', '--file', '--only',
  '--base', '--branch', '--commit', '--out', '--owner',
]);

const REQUIRED_NODE_MAJOR = 20;

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

function writeLine(stream, text) {
  stream.write(`${text}\n`);
}

function pad(left, right) {
  return `${left.padEnd(44)}${right}`;
}

export function helpText() {
  const lines = ['speclevel', '', 'Commands:'];
  lines.push(pad('  speclevel --version', 'Print the package semver'));
  lines.push(pad('  speclevel --help', 'List the commands and the global flags'));
  for (const command of COMMANDS) {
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

function nodeMajor() {
  return Number.parseInt(String(process.versions.node).split('.')[0], 10);
}

async function dispatch(name, argv, globals) {
  switch (name) {
    case 'init': {
      const { run } = await import('../src/commands/init.js');
      return await run(argv, globals);
    }
    case 'new': {
      const { run } = await import('../src/commands/new.js');
      return await run(argv, globals);
    }
    case 'check': {
      const { run } = await import('../src/commands/check.js');
      return await run(argv, globals);
    }
    case 'status': {
      const { run } = await import('../src/commands/status.js');
      return await run(argv, globals);
    }
    case 'start': {
      const { run } = await import('../src/commands/start.js');
      return await run(argv, globals);
    }
    case 'ship': {
      const { run } = await import('../src/commands/ship.js');
      return await run(argv, globals);
    }
    case 'context': {
      const { run } = await import('../src/commands/context.js');
      return await run(argv, globals);
    }
    case 'plan': {
      const { run } = await import('../src/commands/plan.js');
      return await run(argv, globals);
    }
    case 'baseline': {
      const { run } = await import('../src/commands/baseline.js');
      return await run(argv, globals);
    }
    case 'claim': {
      const { run } = await import('../src/commands/claim.js');
      return await run(argv, globals);
    }
    case 'done': {
      const { run } = await import('../src/commands/done.js');
      return await run(argv, globals);
    }
    case 'release': {
      const { run } = await import('../src/commands/release.js');
      return await run(argv, globals);
    }
    default:
      throw usage(`unknown command '${name}'`);
  }
}

function report(error) {
  if (error instanceof CliError) {
    writeLine(process.stderr, `${error.code}: ${error.description}`);
    return error.exit;
  }
  const message = error instanceof Error ? error.message : String(error);
  writeLine(process.stderr, `E_INTERNAL: ${message}`);
  return EXIT_ERROR;
}

export async function main(argv) {
  const tokens = Array.isArray(argv) ? argv.map(String) : [];

  try {
    // These two forms never pass the version gate and never read the project tree.
    if (tokens.includes('--version')) {
      writeLine(process.stdout, version());
      return EXIT_OK;
    }
    if (tokens.includes('--help')) {
      writeLine(process.stdout, helpText());
      return EXIT_OK;
    }

    if (!(nodeMajor() >= REQUIRED_NODE_MAJOR)) {
      writeLine(
        process.stderr,
        `E_NODE_VERSION: Node ${process.versions.node} is not supported; ${REQUIRED_NODE_MAJOR} or newer is required.`,
      );
      return EXIT_ERROR;
    }

    const globals = { dir: '.', json: false };
    const commandIndex = findCommand(tokens, globals);
    const name = tokens[commandIndex];
    if (name === undefined) {
      throw usage('missing command');
    }
    const command = COMMAND_BY_NAME.get(name);
    if (command === undefined) {
      throw usage(`unknown command '${name}'`);
    }
    const rest = collectCommandArgs(tokens.slice(commandIndex + 1), command, globals);
    return await dispatch(name, rest, globals);
  } catch (error) {
    return report(error);
  }
}

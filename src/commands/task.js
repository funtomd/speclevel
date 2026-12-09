// `task` opens the authoring skill for the brief of a light task-sized change.
//
// The row's precondition — the lane verdict is light — is a fact about the request, and the request
// is what the skill reads: no file of the repository carries it, so this command measures nothing
// beyond the argument it was given. The door is still the table's own (`src/verbs.js`) and is called
// with that state, so a later unit that measures the request's triggers hands them over here and the
// refusal (`R_HEAVY_TRIGGER`, exit 1) arrives without a second rule. A passing call prints the
// dispatch line and nothing else.

import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { door, findVerb } from '../verbs.js';

function usage(message) {
  return new CliError('E_USAGE', message);
}

// The row's own value flags. `--json` and `--dir` are lifted by the command boundary and an unknown
// flag is a usage error there, so this parser sees only flags the row declares.
const VALUE_FLAGS = new Set(['--specs-dir']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    if (!VALUE_FLAGS.has(name)) {
      continue;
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

function pickSlug(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <ticket>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

export async function run(name, argv) {
  const { positionals } = parseArgs(argv);
  const slug = pickSlug(positionals);
  const row = findVerb(name);

  const refused = door(row, { slug });
  if (refused !== null) {
    throw new CliError(refused.code, `${refused.reason} \u00b7 run: ${refused.fix}`, EXIT_FINDINGS);
  }

  process.stdout.write(`${name} ${positionals.join(' ')} \u00b7 load ${row.skill}\n`);
  return EXIT_OK;
}

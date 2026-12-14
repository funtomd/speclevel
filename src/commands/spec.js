// `spec` opens the authoring skill for the heavy suite a slug is missing.
//
// The row's precondition is a door, not a fault (`contracts/cli.md`, "The door"): an approved or a
// shipped specification already covers the slug, so the command measures that one fact, hands it to
// the table's own door and prints the skill the row dispatches to only when the door holds. A
// refusal names the reason and the verb that fixes it, exits 1 and writes nothing; the line a
// passing call prints is the dispatch line, and the skill it names is the one the agent loads.
// `--json` replaces that line with the one result object the contract defines for a dispatching
// verb, so a caller reads the same skill from either form.

import { discoverSpecs } from '../checker/discover.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { createTree } from '../tree.js';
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
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// What covers the slug, as the door reads it: the status of the specification directory of that
// name, or null when no directory of that name holds a specification. A slug that exists and is
// neither approved nor shipped is not a refusal — `spec` authors the artifacts it is missing — and
// discovery compares names rather than building a path from the argument, so a slug can never
// escape the specs root.
function coverage(tree, specsDir, slug) {
  const found = discoverSpecs(tree, specsDir).specs.find((spec) => spec.name === slug);
  if (found === undefined || found.status === null) {
    return null;
  }
  return { status: found.status };
}

export async function run(name, argv, globals) {
  const { positionals, flags } = parseArgs(argv);
  const slug = pickSlug(positionals);
  const row = findVerb(name);

  const specsDir = resolveSpecsDir({ flag: flags['specs-dir'], config: readConfig(globals.dir) });
  const coveredBy = coverage(createTree(globals.dir), specsDir, slug);

  const refused = door(row, { slug, coveredBy });
  if (refused !== null) {
    throw new CliError(refused.code, `${refused.reason} \u00b7 run: ${refused.fix}`, EXIT_FINDINGS);
  }

  if (globals?.json === true) {
    process.stdout.write(`${JSON.stringify({ event: 'result', command: name, argument: slug, skill: row.skill })}\n`);
    return EXIT_OK;
  }
  const guide = [
    `${name} ${positionals.join(' ')} \u00b7 load ${row.skill}`,
    '',
    'Author every artifact of the lane from one block file:',
    '  markers, heavy lane: @@intent, @@architecture, @@contracts/<name>, @@tasks, @@grill',
    '  markers, light lane: @@brief, @@tasks, @@grill (optional)',
    'Three-line example:',
    '  speclevel spec <slug>',
    '  speclevel author <slug> --file <path>',
    '  speclevel check specs/<slug> --all',
    '`--file -` reads the block file from stdin; one marker line per block, in the lane\'s artifact order.',
    '',
  ].join('\n');
  process.stdout.write(guide);
  return EXIT_OK;
}

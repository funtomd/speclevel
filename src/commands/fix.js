// `fix` opens the authoring skill for a defect, and only when the defect proves itself first.
//
// The row's precondition is that a command which already fails is recorded with its non-zero exit
// code (`contracts/brief.md`, "The diagnostic block"): a fix whose red command is missing has proved
// nothing, so the command measures the brief's `## Diagnosis` block and hands it to the table's own
// door. The refusal (`R_NO_RED_COMMAND`, exit 1) names the verb that writes the diagnosis, and a
// passing call prints the dispatch line and nothing else - or, under `--json`, the one result object
// the contract defines for a dispatching verb, which carries the same skill. The door is measured
// first either way, so a refused call prints the refusal and never the object.

import { parseBrief } from '../checker/brief.js';
import { normalizeSpecsDir } from '../checker/discover.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { createTree } from '../tree.js';
import { door, findVerb } from '../verbs.js';

const BRIEF_FILE = 'brief.md';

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

// The brief's path under the specs root, or null when the argument is not a plain directory name: a
// slug with a separator or a `..` segment names no brief, so it can never reach a file outside the
// specifications.
function briefPath(specsDir, slug) {
  const base = normalizeSpecsDir(specsDir);
  if (slug === '' || slug === '.' || slug === '..' || slug.includes('/') || slug.includes('\\')) {
    return null;
  }
  return base === '' ? `${slug}/${BRIEF_FILE}` : `${base}/${slug}/${BRIEF_FILE}`;
}

// The failing command a brief records, as the door reads it: the pair `{ command, exit }` of its
// `## Diagnosis` block, or null when the slug has no brief, the brief does not parse or it records
// no command. An exit of zero is not a failing command, so the pair is still measured and the door
// refuses it by its own rule.
function recordedRedCommand(tree, file) {
  if (file === null || !tree.exists(file) || tree.isDir(file)) {
    return null;
  }
  const { model } = parseBrief(tree.read(file), { file });
  const diagnosis = model?.diagnosis;
  if (diagnosis === null || diagnosis === undefined || diagnosis.command === null) {
    return null;
  }
  return { command: diagnosis.command, exit: diagnosis.exit };
}

export async function run(name, argv, globals) {
  const { positionals, flags } = parseArgs(argv);
  const slug = pickSlug(positionals);
  const row = findVerb(name);

  const specsDir = resolveSpecsDir({ flag: flags['specs-dir'], config: readConfig(globals.dir) });
  const redCommand = recordedRedCommand(createTree(globals.dir), briefPath(specsDir, slug));

  const refused = door(row, { slug, redCommand });
  if (refused !== null) {
    throw new CliError(refused.code, `${refused.reason} \u00b7 run: ${refused.fix}`, EXIT_FINDINGS);
  }

  if (globals?.json === true) {
    process.stdout.write(`${JSON.stringify({ event: 'result', command: name, argument: slug, skill: row.skill })}\n`);
    return EXIT_OK;
  }
  process.stdout.write(`${name} ${positionals.join(' ')} \u00b7 load ${row.skill}\n`);
  return EXIT_OK;
}

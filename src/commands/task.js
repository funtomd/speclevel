// `task` opens the authoring skill for the brief of a light task-sized change.
//
// The row's precondition — the lane verdict is light — is a fact about the request, and the request
// is what the skill reads: no file of the repository carries it, so the argument itself is the
// measurement. The command tokenises it into the `words` fact `src/lanes.js` measures and hands the
// fired triggers to the table's own door (`src/verbs.js`), the way `raise --kind light` hands the
// facts of a specification: one trigger table and one refusal format, so a request that names a
// migration, money or a deletion cannot reach the light lane through this door. A refused call
// (`R_HEAVY_TRIGGER`, exit 1) names the fired trigger and the `spec` verb; a passing call prints the
// dispatch line and nothing else, or - under `--json` - the one result object the contract defines
// for a dispatching verb, which carries the same skill.

import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { laneFacts, laneVerdict } from '../lanes.js';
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

// The request's own words: lowercased, split on anything that is not a letter, and deduplicated,
// which is the shape `laneFacts` measures for `words`. The trigger table reads a request's word
// exactly as it reads a specification's, so the two doors cannot disagree on what a migration is.
function requestWords(request) {
  const words = String(request)
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== '');
  return [...new Set(words)];
}

export async function run(name, argv, globals) {
  const { positionals } = parseArgs(argv);
  const slug = pickSlug(positionals);
  const row = findVerb(name);

  // The request is the only fact this command can measure, and the lane's own module judges it: no
  // second copy of the trigger rule lives here, so `task` and `raise --kind light` fire together.
  const facts = laneFacts({ words: requestWords(slug) });
  const verdict = laneVerdict('light', facts);

  const refused = door(row, { slug, triggers: verdict.triggers });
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

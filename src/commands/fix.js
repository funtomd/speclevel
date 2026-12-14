// `fix` opens the authoring skill for the brief of a defect, like `task` does for a light task.
//
// The brief is authored with its diagnosis: the command that already fails, the exit code it
// returned and the output line it printed (`contracts/brief.md`, "The diagnostic block"). The door
// therefore measures the request the way `task` does — the lane verdict the words fire — because a
// fresh slug has no brief to read yet; a bug brief with no diagnosis fails `check` as the critical
// finding `BRIEF_DIAGNOSIS_MISSING` and is refused at `claim` as `E_DIAGNOSIS_MISSING`.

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
  // second copy of the trigger rule lives here, so `fix` and `task` refuse a heavy request together.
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

// `go` opens the executor skill for a specification whose plan has a ready task.
//
// The row's precondition is a door, not a fault (`contracts/cli.md`, "The door"): the status is
// `approved` and the plan hands out a ready task. The command measures those two facts — discovery's
// reading of the primary artifact, and the task `next`'s own plan reader hands out — and hands them
// to the table's own door. A refusal names the reason and the verb that fixes it, exits 1 and writes
// nothing; a passing call prints the dispatch line, and the skill it names is the one the agent
// loads. `--json` replaces that line with the one result object the contract defines for a
// dispatching verb, so a caller reads the same skill from either form. `implement` is the same row
// under its alias, so it lands here with no second module.

import path from 'node:path';

import { discoverSpecs } from '../checker/discover.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { createTree } from '../tree.js';
import { door, findVerb } from '../verbs.js';
import { readPlan } from './next.js';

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

// The specification, resolved through the one discovery `review` reads.
function findSpec(tree, specsDir, slug) {
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === slug || spec.dir === slug));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${slug}'`);
  }
  return found;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, flags } = parseArgs(argv);
  const slug = pickSlug(positionals);
  const row = findVerb(name);

  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: flags['specs-dir'], config: readConfig(rootDir) });
  const spec = findSpec(createTree(rootDir), specsDir, slug);

  // The two facts the row's precondition names: the status discovery read, and whether the plan
  // hands out a task at all. The door owns the refusal, so no rule is restated here.
  const ready = readPlan(path.resolve(projectRoot, spec.dir), projectRoot).next !== null;

  const refused = door(row, { slug, status: spec.status, ready });
  if (refused !== null) {
    throw new CliError(refused.code, `${refused.reason} \u00b7 run: ${refused.fix}`, EXIT_FINDINGS);
  }

  if (options.json === true) {
    out(`${JSON.stringify({ event: 'result', command: name, argument: slug, skill: row.skill })}\n`);
    return EXIT_OK;
  }
  out(`go ${slug} \u00b7 load ${row.skill}\n`);
  return EXIT_OK;
}

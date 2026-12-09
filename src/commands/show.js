// `show <slug>`: one specification (Requirement 11.2, contracts/cli.md, "The read-only verbs";
// the payload is the `show` row of contracts/schemas.md).
//
// Four blocks, in this order: the relative path of the primary artifact, that file's text unchanged
// at column 0, a `contracts:` line with one path per contract file in name order (or `none`), and
// the marker counts followed by the plan's `next` in the shape `list` prints. A name that matches
// no specification is the base `E_SPEC_NOT_FOUND` with no partial output. Nothing is written.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { parseTasks } from '../markers.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { nextLabel, nextOf } from './list.js';

function usage(description) {
  return new CliError('E_USAGE', description);
}

function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--json') {
      continue;
    }
    if (token === '--specs-dir') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir };
}

function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// The specification, found through the one discovery every reader uses: the row `list` prints is
// the row `show` resolves, so the two cannot disagree about which directories are specifications.
// A directory that holds no artifact is a finding, not a specification, so it is not found here.
function findSpec(projectRoot, specsDir, specName) {
  const found = discoverSpecs(createTree(projectRoot), specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

// The four marker counts the `show` object declares: `[x]` done, `[~]` claimed, `[ ]` open, and the
// blocks the plan holds.
function countsOf(tasksText) {
  const tasks = parseTasks(tasksText ?? '');
  const counts = { done: 0, claimed: 0, open: 0, total: tasks.order.length };
  for (const number of tasks.order) {
    const marker = tasks.items.get(number).marker;
    if (marker === 'x') {
      counts.done += 1;
    } else if (marker === '~') {
      counts.claimed += 1;
    } else {
      counts.open += 1;
    }
  }
  return counts;
}

function renderText({ artifact, text, contracts, tasks, next }) {
  const body = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  const contractBlock = contracts.length === 0
    ? 'contracts: none'
    : `contracts:\n${contracts.join('\n')}`;
  return `${artifact}\n${body}\n${contractBlock}\n\n`
    + `tasks: ${tasks.done}/${tasks.total} done, ${tasks.claimed} claimed, ${tasks.open} open\n`
    + `next: ${nextLabel(next)}\n`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, specsDir: specsDirFlag } = parseArgs(argv);
  const specName = pickName(positionals);

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const spec = findSpec(projectRoot, specsDir, specName);

  const primary = primaryArtifact(spec.files);
  const artifact = `${spec.dir}/${primary.file}`;
  const text = typeof primary.text === 'string' ? primary.text : '';
  const contracts = spec.files.contracts.map((file) => `contracts/${file}`);
  const tasks = countsOf(spec.files.tasks);
  const next = nextOf(path.resolve(projectRoot, spec.dir), projectRoot);

  if (json) {
    const payload = {
      event: 'result',
      command: 'show',
      spec: spec.dir,
      artifact,
      text,
      contracts,
      tasks,
      next,
    };
    assertValid('show', payload);
    out(`${JSON.stringify(payload)}\n`);
  } else {
    out(renderText({ artifact, text, contracts, tasks, next }));
  }
  return EXIT_OK;
}

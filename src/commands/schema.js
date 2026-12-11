// `schema` prints the declared lanes and their records (contracts/data-files.md,
// `### speclevel schema [<lane>]`).
//
// It acts on the data files instead of validating them, so an unreadable or unparsable file is
// `E_DATA_FILE` at exit 2 rather than a finding: there is no report to carry it. A project file in
// `.speclevel/schema/` wins over the bundled file of the same name in `assets/schema/`, which is
// resolved beside this module and never beside the working directory. It writes nothing.

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CliError, EXIT_OK } from '../exit.js';
import { parseLane } from '../schema.js';

// Bundled assets live beside `src/`, not beside the project the command reads.
const BUNDLED_DIR = fileURLToPath(new URL('../../assets/schema/', import.meta.url));
const PROJECT_DIR = '.speclevel/schema';
const LANE_EXT = '.yaml';

function usage(description) {
  return new CliError('E_USAGE', description);
}

function dataError(description) {
  return new CliError('E_DATA_FILE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains is the optional lane.
function parseArgs(argv) {
  const positionals = [];
  for (const token of argv) {
    if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    }
    positionals.push(token);
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0] ?? null;
}

// The lane files of one directory, or none when it does not exist. A directory that exists and
// cannot be listed is the same defect as a file that cannot be read, so it is E_DATA_FILE too.
function laneNames(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return [];
    }
    throw dataError(`cannot read ${dir}: ${error?.message ?? error}`);
  }
  return names.filter((name) => name.endsWith(LANE_EXT)).sort();
}

// Every declared lane: bundled first, then the project's, whose file of the same name replaces the
// bundled one. `display` is the path a reader knows: the project-relative one for a project file,
// the package path for a bundled one.
function declared(root) {
  const files = new Map();
  for (const [dir, source] of [[BUNDLED_DIR, 'bundled'], [path.join(root, ...PROJECT_DIR.split('/')), 'project']]) {
    for (const name of laneNames(dir)) {
      const lane = name.slice(0, -LANE_EXT.length);
      if (source === 'bundled' && files.has(lane)) {
        continue;
      }
      const display = source === 'bundled' ? `assets/schema/${name}` : `${PROJECT_DIR}/${name}`;
      files.set(lane, { lane, source, file: path.join(dir, name), display });
    }
  }
  return [...files.values()].sort((left, right) => (left.lane < right.lane ? -1 : left.lane > right.lane ? 1 : 0));
}

// The lane a file declares, or E_DATA_FILE. `parseLane` is the loader the checker uses, so the
// command cannot accept a file the check would reject.
function readLane(entry) {
  let text;
  try {
    text = readFileSync(entry.file, 'utf8');
  } catch (error) {
    throw dataError(`${entry.display} cannot be read: ${error?.message ?? error}`);
  }
  const parsed = parseLane(text, entry.display);
  if (!parsed.ok) {
    throw dataError(`${parsed.error.message} (line ${parsed.error.line})`);
  }
  return { lane: parsed.lane.lane, source: entry.source, file: entry.display, artifacts: parsed.lane.artifacts };
}

function emit(lanes, lane, json) {
  if (json) {
    const payload = { event: 'result', command: 'schema', lane, lanes };
    process.stdout.write(`${JSON.stringify(payload)}\n`);
    return;
  }
  const lines = lanes.map((entry) => (lane === null
    ? `${entry.lane}  ${entry.file}  ${entry.artifacts.map((artifact) => artifact.id).join(', ')}`
    : entry.artifacts.map((artifact) => `${artifact.id}  path=${artifact.path}  kind=${artifact.kind}`
      + `  required=${artifact.required}  requires=${artifact.requires.join(',')}`
      + `  sections=${artifact.sections.join(',')}`).join('\n')));
  process.stdout.write(`${lines.join('\n')}\n`);
}

export async function run(name, argv, globals) {
  const requested = parseArgs(argv);
  const root = path.resolve(typeof globals?.dir === 'string' && globals.dir !== '' ? globals.dir : '.');
  const entries = declared(root);
  const selected = requested === null ? entries : entries.filter((entry) => entry.lane === requested);
  if (requested !== null && selected.length === 0) {
    throw new CliError('E_SCHEMA_NOT_FOUND', `the lane '${requested}' is not declared`);
  }

  emit(selected.map(readLane), requested, globals?.json === true);
  return EXIT_OK;
}

// `next`: the task the plan would give the executor, with its wave and its open blockers
// (Requirement 6.2, contracts/cli.md). The command answers from the files alone: no model, no
// network, no agent.
//
// The reading of the plan is shared with the work batch `start` prints, so the deterministic
// fallback and the batch can never disagree about what is ready. `plan` stays the plan payload's
// owner and these are its rules (`src/commands/plan.js`): the waves, the `after` edges, the union of
// derived and declared blockers, the frontier, the open subset and `stateOf` are its exported
// readers, and this module imports them rather than restating one. A test pins `next` to the
// `plan` payload for the same specification, so a rule that drifts fails there instead of in a
// coordinator's hands.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { parseBrief } from '../checker/brief.js';
import { parseGraph } from '../checker/graph.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText } from '../fs-utils.js';
import { parseTasks } from '../markers.js';
import { writeSetFacts } from '../write-set.js';
import { NAME_PATTERN, holdsArtifact } from './new.js';
import {
  briefBlockedBy, frontierOf, makeBlockedBy, openBlockers, readAfter, readWaves, stateOf,
} from './plan.js';

const BRIEF = 'brief.md';
const MARKER_STATE = Object.freeze({ ' ': 'open', '~': 'claimed', x: 'done' });

function usage(description) {
  return new CliError('E_USAGE', description);
}

function ascending(a, b) {
  return Number(a) - Number(b);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the one positional
// spec name plus this command's own `--specs-dir`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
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

// The specification names the project holds, in name order: a directory that is a slug and holds an
// artifact, which is the same rule `resolveSpec` judges a named one by.
function specificationNames(specsRoot) {
  let entries;
  try {
    entries = readdirSync(specsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && NAME_PATTERN.test(entry.name)
      && holdsArtifact(path.join(specsRoot, entry.name)))
    .map((entry) => entry.name)
    .sort();
}

// The name a projection names. With one specification in the project, `next` uses it as the subject,
// so a project that holds exactly one is never asked to repeat it; with none the prompt is the bare
// `missing <spec>`, and with several the refusal stands and lists the candidates, because picking one
// would be a guess.
function pickName(positionals, specsRoot) {
  if (positionals.length === 0) {
    const names = specificationNames(specsRoot);
    if (names.length === 1) {
      return names[0];
    }
    if (names.length > 1) {
      throw usage(`missing <spec>; the project holds ${names.join(', ')}`);
    }
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// The specification directory, resolved as `plan` resolves one: the name must be a slug and the
// directory must hold an artifact, so a scaffold such as `_template` is never a plan's subject.
function resolveSpec(specsRoot, specName) {
  if (NAME_PATTERN.test(specName)) {
    const specDir = path.resolve(specsRoot, specName);
    if (holdsArtifact(specDir)) {
      return specDir;
    }
  }
  throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${specName}'`);
}

// The lane is the primary artifact's declaration, read exactly as `plan` reads it.
function readBrief(specDir) {
  const file = path.join(specDir, BRIEF);
  return existsSync(file) ? readText(file) : null;
}

function readSpecDir(projectRoot, specsDirFlag) {
  const config = readConfig(projectRoot);
  return path.resolve(projectRoot, resolveSpecsDir({ flag: specsDirFlag, config }));
}

/**
 * Read the plan of one specification from its `tasks.md` and its wave graph.
 *
 * Returns `{ light, waves, rows, items, next, frontier, waveOf }`: `rows` is one entry per block in
 * block order, carrying its number, title, wave, the union `blockedBy`, its open subset and the
 * state; `frontier` is the tasks the plan may hand out, in wave order, and `next` is its first entry
 * (a decimal string, or null). Read by `next` and by the work batch `start` prints.
 */
export function readPlan(specDir, projectRoot) {
  const tasksFile = path.join(specDir, 'tasks.md');
  const text = existsSync(tasksFile) ? readText(tasksFile) : '';
  const tasks = parseTasks(text);
  const graph = parseGraph(text);
  const waves = readWaves(graph);

  const briefText = readBrief(specDir);
  const brief = briefText === null ? null : parseBrief(briefText);
  const light = brief !== null && brief.model.kind === 'light';
  const declared = light ? briefBlockedBy(briefText, path.basename(specDir), tasks, waves) : null;
  const { waveOf, setOf } = makeBlockedBy(waves, readAfter(graph), tasks.items, declared);
  const facts = writeSetFacts(tasks);

  const rows = tasks.order.map((number) => {
    const task = tasks.items.get(number);
    const blockedBy = [...setOf(number)].sort(ascending);
    const fact = facts.get(number);
    return {
      number,
      title: task.title,
      wave: waveOf.has(number) ? waveOf.get(number) : null,
      blockedBy,
      blockedByOpen: openBlockers(blockedBy, tasks.items, light),
      // The light lane reads its state from the marker (`open`, `claimed`, `done`), the heavy lane
      // from the dependency rule — the two vocabularies `plan` prints.
      state: light ? (MARKER_STATE[task.marker] ?? 'open') : stateOf(blockedBy, tasks.items, task.marker),
      writeSet: fact.writeSet,
      parallelSafe: fact.parallelSafe,
      conflictGroup: fact.conflictGroup,
    };
  });

  const frontier = frontierOf(waves, rows, tasks.items, light);
  const next = frontier.length === 0 ? null : frontier[0];

  return { light, waves, rows, items: tasks.items, next, frontier, waveOf };
}

// The line `next` prints: the task, its wave and its open blockers. A plan with nothing ready has
// one line and no task, because "nothing to hand out" is a result and not a fault.
export function nextLine(row, wave, blockers) {
  if (row === null) {
    return 'no task is ready\n';
  }
  const blocked = blockers.length === 0 ? 'none' : blockers.join(', ');
  return `${row.number} ${row.title} · wave ${wave ?? 'none'} · blocked by ${blocked}\n`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';
  const json = options.json === true;

  const { positionals, specsDir } = parseArgs(argv);

  const projectRoot = path.resolve(rootDir);
  const specsRoot = readSpecDir(projectRoot, specsDir);
  const specName = pickName(positionals, specsRoot);
  const specDir = resolveSpec(specsRoot, specName);
  const plan = readPlan(specDir, projectRoot);

  const number = plan.next;
  const row = number === null ? null : plan.rows.find((candidate) => candidate.number === number) ?? null;
  const wave = row === null ? null : row.wave;
  // The open subset the plan computed from the union, never a second reading of the derived half.
  const blockers = row === null ? [] : row.blockedByOpen;

  if (json) {
    assertShape({ number, row, wave, blockers });
    out(`${JSON.stringify({
      event: 'result',
      command: 'next',
      spec: specName,
      task: number,
      title: row === null ? null : row.title,
      wave,
      blockedByOpen: blockers,
      // The plan task's write facts, so an orchestrator can batch the next task without a second
      // plan call. With no task ready the write set is empty, parallelSafe is vacuously true and
      // conflictGroup is null.
      writeSet: row === null ? [] : row.writeSet,
      parallelSafe: row === null ? true : row.parallelSafe,
      conflictGroup: row === null ? null : row.conflictGroup,
      skill: null,
    })}\n`);
  } else {
    out(nextLine(row, wave, blockers));
  }

  return EXIT_OK;
}

// The `next` object is declared in contracts/cli.md's Outputs table, not in the payload schema
// file: a task identifier is a decimal string, the wave is an integer or null, and the blocker list
// holds decimal strings. A value outside that shape is the tool's fault, never the caller's.
function assertShape({ number, row }) {
  if (number !== null && (typeof number !== 'string' || !/^\d+$/.test(number))) {
    throw new CliError('E_INTERNAL', `next: task identifier ${String(number)} is not a decimal string`, 2);
  }
  if (row !== null && typeof row.title !== 'string') {
    throw new CliError('E_INTERNAL', 'next: the task carries no title', 2);
  }
}

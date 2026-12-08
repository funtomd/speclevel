// `next`: the task the plan would give the executor, with its wave and its open blockers
// (Requirement 6.2, contracts/cli.md). The command answers from the files alone: no model, no
// network, no agent.
//
// The reading of the plan is shared with the work batch `start` prints, so the deterministic
// fallback and the batch can never disagree about what is ready. `plan` stays the plan payload's
// owner and these are its rules (`src/commands/plan.js`): the waves and the `after` edges are its
// exported readers, and `stateOf`, `firstNext` and `firstOpenTask` are the same three rules stated
// here because `plan` keeps them private. A test pins `next` to the `plan` payload for the same
// specification, so a rule that drifts fails there instead of in a coordinator's hands.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { parseBrief } from '../checker/brief.js';
import { parseGraph } from '../checker/graph.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText } from '../fs-utils.js';
import { parseTasks } from '../markers.js';
import { createTree } from '../tree.js';
import { NAME_PATTERN, holdsArtifact } from './new.js';
import { lightEligible, makeBlockedBy, readAfter, readWaves } from './plan.js';

const DONE = 'x';
const OPEN = ' ';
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

function pickName(positionals) {
  if (positionals.length === 0) {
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
  return existsSync(file) ? parseBrief(readText(file)) : null;
}

function readSpecDir(projectRoot, specsDirFlag, specName) {
  const config = readConfig(projectRoot);
  const specsRoot = path.resolve(projectRoot, resolveSpecsDir({ flag: specsDirFlag, config }));
  return resolveSpec(specsRoot, specName);
}

// An empty `Outputs:` list proves nothing: `Outputs: none` says the task writes nothing, so it can
// never be already implemented (the rule `plan` states).
function allOutputsExist(tree, outputs) {
  if (outputs.length === 0) {
    return false;
  }
  return outputs.every((output) => {
    const target = String(output ?? '').trim();
    if (target === '') {
      return false;
    }
    try {
      return tree.exists(target) === true;
    } catch {
      return false;
    }
  });
}

// The three states `plan` derives for a heavy task, in the same precedence.
function stateOf(task, blockedBy, items, tree) {
  if (task.manual !== true && task.marker === OPEN && allOutputsExist(tree, task.outputs)) {
    return 'already-implemented';
  }
  const ready = blockedBy.every((number) => items.get(number)?.marker === DONE);
  return ready ? 'ready' : 'blocked';
}

// The first task a heavy plan hands out: unchecked, not manual, ready, in wave order.
function firstNext(waves, rows, items) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  for (const wave of waves) {
    for (const number of wave.tasks) {
      const row = byNumber.get(number);
      if (row === undefined || row.state !== 'ready') {
        continue;
      }
      const task = items.get(number);
      if (task === undefined || task.manual || task.marker !== OPEN) {
        continue;
      }
      return number;
    }
  }
  return null;
}

// The first task a light plan hands out: the first open block whose dependencies are finished, in
// wave order and then in block order, with the graph's unassigned blocks last.
function firstOpenTask(waves, rows, items) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  const seen = new Set();
  const takeable = (number) => {
    const row = byNumber.get(number);
    if (row === undefined) {
      return false;
    }
    const task = items.get(number);
    return task !== undefined
      && task.manual !== true
      && task.marker === OPEN
      && lightEligible(items, row.blockedBy);
  };
  for (const wave of waves) {
    for (const number of wave.tasks) {
      seen.add(number);
      if (takeable(number)) {
        return number;
      }
    }
  }
  for (const row of rows) {
    if (!seen.has(row.number) && takeable(row.number)) {
      return row.number;
    }
  }
  return null;
}

/**
 * Read the plan of one specification from its `tasks.md` and its wave graph.
 *
 * Returns `{ light, waves, rows, items, next, waveOf }`: `rows` is one entry per block in block
 * order, carrying its number, title, wave, `blockedBy` and state; `next` is the task the plan hands
 * out, a decimal string, or null. Read by `next` and by the work batch `start` prints.
 */
export function readPlan(specDir, projectRoot) {
  const tasksFile = path.join(specDir, 'tasks.md');
  const text = existsSync(tasksFile) ? readText(tasksFile) : '';
  const tasks = parseTasks(text);
  const graph = parseGraph(text);
  const waves = readWaves(graph);
  const { waveOf, setOf } = makeBlockedBy(waves, readAfter(graph), tasks.items);
  const tree = createTree(projectRoot);

  const brief = readBrief(specDir);
  const light = brief !== null && brief.model.kind === 'light';

  const rows = tasks.order.map((number) => {
    const task = tasks.items.get(number);
    const blockedBy = [...setOf(number)].sort(ascending);
    return {
      number,
      title: task.title,
      wave: waveOf.has(number) ? waveOf.get(number) : null,
      blockedBy,
      // The light lane reads its state from the marker (`open`, `claimed`, `done`), the heavy lane
      // from the dependency and drift rules — the two vocabularies `plan` prints.
      state: light ? (MARKER_STATE[task.marker] ?? 'open') : stateOf(task, blockedBy, tasks.items, tree),
    };
  });

  const next = light
    ? firstOpenTask(waves, rows, tasks.items)
    : firstNext(waves, rows, tasks.items);

  return { light, waves, rows, items: tasks.items, next, waveOf };
}

// A task's open blockers: the tasks it waits for that are not `[x]`. A manual task is open — it is
// never closed by the tool — so it is named here for what it is.
function openBlockers(row, items) {
  return row.blockedBy.filter((number) => {
    const blocker = items.get(number);
    return blocker === undefined || blocker.marker !== DONE;
  });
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
  const specName = pickName(positionals);

  const projectRoot = path.resolve(rootDir);
  const specDir = readSpecDir(projectRoot, specsDir, specName);
  const plan = readPlan(specDir, projectRoot);

  const number = plan.next;
  const row = number === null ? null : plan.rows.find((candidate) => candidate.number === number) ?? null;
  const wave = row === null ? null : row.wave;
  const blockers = row === null ? [] : openBlockers(row, plan.items);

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

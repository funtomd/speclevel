// `plan` derives the execution order of one specification (Requirements 29.1-29.9, 30.2, 4.6).
//
// The plan comes from `tasks.md` and the wave graph alone: the markers, each task's `Outputs:`, the
// waves and the `after` edges. The only question asked of the working tree is the one `drifted`
// answers — whether every output a task declares already exists — so the command reads and writes
// nothing else.
//
// A light specification is planned from its own task list: `tasks.md` carries the blocks, the graph
// carries the waves and `next` is the first open task in wave order, exactly as the heavy lane is
// planned. The lane comes from the primary artifact's frontmatter by the rule the checker uses — a
// directory holding a `brief.md` whose `kind` is `light` is light — so the two lanes differ in what
// a row's `state` is read from (the plan's marker for light, the drift and dependency reading for
// heavy), never in where the tasks come from. The brief is the description and appears in no row.
//
// Both lanes take `blockedBy` from the same computation and gate `next` by it: a task is handed out
// only when every task it waits for is finished. `lightEligible` is that rule for the marker lane
// and `stateOf` derives `ready` from the same set for the drift lane, so a payload can never carry
// `blockedBy: [1]` beside `next: 2`. `claim`/`done`/`release` import the same three readers and the
// same rule (see `src/commands/claim.js`), so the default subject obeys exactly what `next` obeys.
//
// Wire shape: `src/schema.js` declares the task `number`, the `wave` and every `blockedBy` entry of
// the `plan` payload as integers, and `next` and `drifted` as decimal strings. The text form is
// decimal throughout, and the conversion happens once, in `toWire`/`renderText`. A task the graph
// assigns nowhere keeps `wave: null` — the contract's "do not invent a wave" — which the payload
// schema does not declare, so `--json` refuses such a specification (one already `critical` under
// `check`) while the text form lists it under `wave none`.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { parseBrief } from '../checker/brief.js';
import { parseGraph } from '../checker/graph.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText } from '../fs-utils.js';
import { parseTasks } from '../markers.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { NAME_PATTERN, holdsArtifact } from './new.js';

// The marker that says the work is finished, and the one that says the work is not started.
// `~` is claimed — work in flight — and is neither: it waits, and it is never drift.
const DONE = 'x';
const OPEN = ' ';

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the positional
// spec name plus this command's own `--specs-dir`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--json') {
      continue;
    }
    if (token === '--specs-dir') {
      const value = argv[index + 1];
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

// Exactly one positional, and it is the spec name. Missing or extra is a usage error, never a guess.
function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// The specification directory, resolved exactly as `raise` and `add` resolve one: the slug must be
// one the CLI accepts, and the directory must hold an artifact. Both halves matter — a scaffold such
// as `_template` holds a `tasks.md` full of placeholders, and a plan derived from it would hand
// scaffold text to the execution skill as work — so a name that is not a slug or a directory without
// an artifact is E_SPEC_NOT_FOUND. The name is checked before a path is built, so a traversal
// attempt never reaches the filesystem.
function resolveSpec(specsRoot, specName) {
  if (NAME_PATTERN.test(specName)) {
    const specDir = path.resolve(specsRoot, specName);
    if (holdsArtifact(specDir)) {
      return specDir;
    }
  }
  throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${specName}'`);
}

// The path a reader types: relative to the project root, always with `/` separators.
function relativePath(projectRoot, target) {
  return path.relative(projectRoot, target).split(path.sep).join('/');
}

// The light lane's plan is the plan of its own task list (`contracts/brief.md`, "The state line";
// intent 4.6): one row per block, its wave from the graph, its state from the marker, and `next`
// the first open task in wave order. The brief's title is the description and never a task, so it
// appears in no row. The lane is decided by the primary artifact's frontmatter, exactly as the
// checker decides it: only a brief whose `kind` is `light` is light.
const BRIEF = 'brief.md';
const MARKER_STATE = Object.freeze({ ' ': 'open', '~': 'claimed', x: 'done' });

function readBrief(specDir) {
  const file = path.join(specDir, BRIEF);
  return existsSync(file) ? parseBrief(readText(file)) : null;
}

// The marker's three values as the plan's own vocabulary: a light row carries `open`, `claimed` or
// `done`, which the plan schema's closed set already holds. An unknown marker reads `open`, the
// state a specification starts in.
function markerState(task) {
  return MARKER_STATE[task.marker] ?? 'open';
}

// A wave id is a non-negative integer, written as a number or as its decimal string. Anything else
// is the graph checker's business, not this command's, so the entry is skipped rather than guessed.
function waveId(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

// The graph's waves in ascending id order, the first entry of a repeated id winning, each holding
// its task numbers as strings. A malformed wave entry is skipped, never repaired. Exported because
// the claim family reads the plan's wave order from the same rule.
export function readWaves(graph) {
  const waves = [];
  const seen = new Set();
  for (const entry of Array.isArray(graph.waves) ? graph.waves : []) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const id = waveId(entry.id);
    if (id === null || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const tasks = Array.isArray(entry.tasks) ? entry.tasks.map((task) => String(task)) : [];
    waves.push({ id, tasks });
  }
  waves.sort((a, b) => a.id - b.id);
  return waves;
}

// The `after` edges as a map from a task number to the tasks it must follow.
export function readAfter(graph) {
  const after = new Map();
  const raw = graph.after;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return after;
  }
  for (const [key, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) {
      continue;
    }
    after.set(String(key), list.map((task) => String(task)));
  }
  return after;
}

function ascending(a, b) {
  return Number(a) - Number(b);
}

// The dependency set of every task. A task must wait for every task of every lower wave — a manual
// step included: `contracts/cli.md` defines `blockedBy` as "every task that must finish first, from
// both the wave order and the `after` edges", and a manual task may stay open indefinitely, so it is
// exactly what must keep an agent away from the work that depends on it (`contracts/delegation.md`).
// Inside one wave only an `after` edge orders tasks, so a manual task of the same wave is a
// dependency only when an edge names it. The memo doubles as the cycle guard, so a broken graph
// yields a set rather than a hang. Exported with `readWaves`/`readAfter`: the claim family takes the
// plan's `blockedBy` from here, so the two commands can never disagree about what waits for what.
export function makeBlockedBy(waves, after, items) {
  const waveOf = new Map();
  for (const wave of waves) {
    for (const number of wave.tasks) {
      if (!waveOf.has(number)) {
        waveOf.set(number, wave.id);
      }
    }
  }

  const memo = new Map();

  function setOf(number) {
    const known = memo.get(number);
    if (known !== undefined) {
      return known;
    }
    const set = new Set();
    memo.set(number, set);

    const wave = waveOf.get(number);
    if (wave !== undefined) {
      for (const lower of waves) {
        if (lower.id >= wave) {
          break;
        }
        for (const other of lower.tasks) {
          if (items.has(other)) {
            set.add(other);
          }
        }
      }
    }

    for (const before of after.get(number) ?? []) {
      if (!items.has(before)) {
        continue;
      }
      set.add(before);
      for (const nested of setOf(before)) {
        set.add(nested);
      }
    }

    // A cyclic edge must never report the task as its own blocker.
    set.delete(number);
    return set;
  }

  return { waveOf, setOf };
}

// The marker lane's eligibility rule, shared by `next` and the claim family's default subject: a
// task may be taken only when every task it waits for is finished — `[x]`, or a manual block, which
// the tool never moves and which therefore never holds the plan back. A task named as a dependency
// that the plan does not define cannot be finished, so it keeps its dependants out rather than
// letting a broken graph hand work out early.
export function lightEligible(items, blockedBy) {
  return blockedBy.every((number) => {
    const blocker = items.get(number);
    return blocker !== undefined && (blocker.marker === DONE || blocker.manual === true);
  });
}

// An empty `Outputs:` list proves nothing: `Outputs: none` says the task writes nothing, so it can
// never be already implemented.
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

// The three states of the contract, in their own precedence. A task is drifted only when its marker
// is ` ` and it is not manual: `~` is claimed — work in flight, which the drift code must not
// contradict — and a manual task's work is not in the tree at all, so both are exempt exactly as the
// evidence checker exempts them (`src/checker/evidence.js`). Otherwise the task is ready when
// everything it waits for is done, and blocked when it is not.
function stateOf(task, blockedBy, items, tree) {
  if (task.manual !== true && task.marker === OPEN && allOutputsExist(tree, task.outputs)) {
    return 'already-implemented';
  }
  const ready = blockedBy.every((number) => items.get(number)?.marker === DONE);
  return ready ? 'ready' : 'blocked';
}

// The first task a worker may take: unchecked (Requirement 29.2 says `unchecked`, so a done or a
// claimed task is never handed out again), not manual, ready, in wave order — the waves ascending
// and, inside a wave, the graph's own order. A drifted task is `already-implemented`, never ready,
// so it is skipped on the way. A task the graph assigns nowhere is outside the wave order and is
// never `next`.
function firstNext(waves, rows, items) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  for (const wave of waves) {
    for (const number of wave.tasks) {
      const row = byNumber.get(number);
      if (row === undefined) {
        continue;
      }
      const task = items.get(number);
      if (task === undefined || task.manual || task.marker !== OPEN) {
        continue;
      }
      if (row.state !== 'ready') {
        continue;
      }
      return number;
    }
  }
  return null;
}

// The first task a light plan hands out: the first block whose marker is `[ ]`, which is not manual,
// and whose every dependency is finished, in wave order — waves ascending and, inside a wave, the
// graph's own order. A task the graph assigns nowhere is still handed out rather than leaving the
// plan with nothing to offer, because a plan that answers nothing is the defect this rule exists to
// remove; the `after` edges are the only dependency it can carry. A task whose dependency is still
// open is never offered, so the payload's `blockedBy` and its `next` cannot contradict each other.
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

// The payload shape `src/schema.js` declares: integers inside `tasks`, decimal strings beside them.
function toWire(row) {
  return {
    number: Number(row.number),
    title: row.title,
    wave: row.wave,
    state: row.state,
    blockedBy: row.blockedBy.map((number) => Number(number)),
  };
}

function taskLine(row) {
  const blocked = row.blockedBy.length === 0 ? 'none' : row.blockedBy.join(',');
  const wave = row.wave === null ? 'none' : row.wave;
  return `${row.number} ${row.state} wave ${wave} blocked-by ${blocked} ${row.title}`;
}

// One block per wave in ascending order, one line per task, then `next` and — when it is not empty
// — `drifted`. A task the graph assigns nowhere has no wave block of its own, so it is listed under
// `wave none` after the waves; a spec in that state is already `critical` under `check`.
function renderText(waves, rows, next, drifted) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  const printed = new Set();
  const lines = [];

  for (const wave of waves) {
    lines.push(`wave ${wave.id}`);
    for (const number of wave.tasks) {
      const row = byNumber.get(number);
      if (row === undefined || printed.has(number)) {
        continue;
      }
      printed.add(number);
      lines.push(taskLine(row));
    }
  }

  const unassigned = rows.filter((row) => !printed.has(row.number));
  if (unassigned.length > 0) {
    lines.push('wave none');
    for (const row of unassigned) {
      lines.push(taskLine(row));
    }
  }

  lines.push(`next: ${next === null ? 'none' : next}`);
  if (drifted.length > 0) {
    lines.push(`drifted: ${drifted.join(',')}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function run(name, argv, globals = {}) {
  const { positionals, specsDir } = parseArgs(Array.isArray(argv) ? argv : []);
  const specName = pickName(positionals);

  const dir = typeof globals.dir === 'string' && globals.dir !== '' ? globals.dir : '.';
  const json = globals.json === true;

  const config = readConfig(dir);
  const projectRoot = path.resolve(dir);
  const specsRoot = path.resolve(projectRoot, resolveSpecsDir({ flag: specsDir, config }));
  const specDir = resolveSpec(specsRoot, specName);

  // The lane is the primary artifact's declaration, read exactly as the checker reads it: only a
  // brief that says `kind: light` makes the lane light; an absent field reads heavy, the way
  // `KIND_ABSENT` reads it, and a heavy specification keeps its plan derived from `tasks.md`.
  const brief = readBrief(specDir);
  const light = brief !== null && brief.model.kind === 'light';

  let waves;
  let rows;
  let next;
  let drifted;

  {
    const tasksFile = path.join(specDir, 'tasks.md');
    const text = existsSync(tasksFile) ? readText(tasksFile) : '';
    const tasks = parseTasks(text);
    const graph = parseGraph(text);
    waves = readWaves(graph);
    const after = readAfter(graph);
    const tree = createTree(projectRoot);
    const { waveOf, setOf } = makeBlockedBy(waves, after, tasks.items);

    rows = tasks.order.map((number) => {
      const task = tasks.items.get(number);
      const blockedBy = [...setOf(number)].sort(ascending);
      return {
        number,
        title: task.title,
        wave: waveOf.has(number) ? waveOf.get(number) : null,
        state: light ? markerState(task) : stateOf(task, blockedBy, tasks.items, tree),
        blockedBy,
      };
    });

    drifted = light
      ? []
      : rows.filter((row) => row.state === 'already-implemented').map((row) => row.number);
    next = light ? firstOpenTask(waves, rows, tasks.items) : firstNext(waves, rows, tasks.items);
  }

  const payload = {
    event: 'result',
    command: 'plan',
    spec: relativePath(projectRoot, specDir),
    waves: waves.map((wave) => wave.id),
    tasks: rows.map(toWire),
    next,
    drifted,
  };

  if (json) {
    assertValid('plan', payload);
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    process.stdout.write(renderText(waves, rows, next, drifted));
  }
  return EXIT_OK;
}

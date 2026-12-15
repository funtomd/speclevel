// `plan` derives the execution order of one specification (Requirements 29.1-29.9, 30.2, 4.6).
//
// The plan comes from `tasks.md` and the wave graph alone: the markers, each task's `Outputs:`, the
// waves and the `after` edges. The only question asked of the working tree is the one `drifted`
// answers — whether a task marked `[x]` has no `evidence/<task>.json` behind it — so the command
// reads and writes nothing else.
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
// and `stateOf` derives `ready` from the same set for the heavy lane, so a payload can never carry
// `blockedBy: [1]` beside `next: 2`. An existing output is never drift: the marker alone says a
// task is done, so an open task stays `ready` and `claim` accepts what `next` offers, while
// `drifted` names only a done task whose evidence record is missing. `claim`/`done`/`release` import
// the same three readers and the
// same rule (see `src/commands/claim.js`), so the default subject obeys exactly what `next` obeys.
//
// `blockedBy` is the union of the derived set (the wave order and the `after` edges) and the
// declared one (`_BlockedBy:` on a task block and on a light brief), computed once, in
// `makeBlockedBy`, so the plan and the shared reader behind `next`, `list`, `go` and the `start`
// batch never answer readiness a second way. `blockedByOpen` is the lane's open subset of it, and
// `frontier` is every task the plan may hand out in wave order; `next` is its first entry.
//
// Wire shape: `src/schema.js` declares the task `number`, the `wave` and every `blockedBy` entry of
// the `plan` payload as integers, and `next` and `drifted` as decimal strings. The text form is
// decimal throughout, and the conversion happens once, in `toWire`/`renderText`. A task the graph
// assigns nowhere keeps `wave: null` — the contract's "do not invent a wave" — which the payload
// schema does not declare, so `--json` refuses such a specification (one already `critical` under
// `check`) while the text form lists it under `wave none`.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { carrierBlock } from '../checker/blockedby.js';
import { parseBrief } from '../checker/brief.js';
import { parseGraph } from '../checker/graph.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText } from '../fs-utils.js';
import { parseBlockedBy, parseTasks } from '../markers.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { writeSetFacts } from '../write-set.js';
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

// The brief's `_BlockedBy:` line, above the first `##` heading and outside a fenced block. The
// marker reader owns the field's value grammar; the line scan mirrors the one
// `src/checker/blockedby.js` makes, because the brief's text is the plan's own input here.
const BLOCKED_BY_LINE = /^\s*(?:-\s*)?_BlockedBy:\s*(.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^##(?:[ \t]|$)/;

function briefBlockedByLine(text) {
  const lines = String(text).split(/\r?\n/);
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].endsWith('\r') ? lines[index].slice(0, -1) : lines[index];
    const open = FENCE.exec(line);
    if (fence !== null) {
      if (open !== null && open[1][0] === fence.char && open[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (open !== null) {
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }
    if (HEADING.test(line)) {
      return null;
    }
    const match = BLOCKED_BY_LINE.exec(line);
    if (match !== null) {
      return match[1];
    }
  }
  return null;
}

// The brief's declared set, attached to the first block in wave order — the one rule `carrierBlock`
// in the checker owns, so the plan and `check` never name two carriers: an id whose specification
// half names this specification joins that block's blockers as its number; an id naming another
// specification joins no list, because a number of another plan is no member of this object.
export function briefBlockedBy(text, specName, tasks, waves) {
  const declared = new Map();
  const value = text === null || text === undefined ? null : briefBlockedByLine(text);
  if (value === null) {
    return declared;
  }
  const first = carrierBlock(tasks, waves);
  if (first === null) {
    return declared;
  }
  const ids = [];
  for (const id of parseBlockedBy(value, 'brief').ids) {
    const cut = id.indexOf('#');
    const number = id.slice(cut + 1);
    if (id.slice(0, cut) === specName && /^\d+$/.test(number)) {
      ids.push(number);
    }
  }
  if (ids.length > 0) {
    declared.set(first, ids);
  }
  return declared;
}

function readBrief(specDir) {
  const file = path.join(specDir, BRIEF);
  return existsSync(file) ? readText(file) : null;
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
// dependency only when an edge names it. The union with the declared half — a block's own
// `_BlockedBy:` and the brief's set (the `declared` map, keyed by task number) — is computed here and
// nowhere else, so the plan, the shared reader and the claim family take one set. The memo doubles
// as the cycle guard, so a broken graph yields a set rather than a hang. Exported with
// `readWaves`/`readAfter`: the claim family takes the plan's `blockedBy` from here, so the two
// commands can never disagree about what waits for what.
export function makeBlockedBy(waves, after, items, declared = null) {
  const waveOf = new Map();
  for (const wave of waves) {
    for (const number of wave.tasks) {
      if (!waveOf.has(number)) {
        waveOf.set(number, wave.id);
      }
    }
  }

  const extra = declared instanceof Map ? declared : new Map();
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

    for (const id of items.get(number)?.blockedBy?.ids ?? []) {
      set.add(String(id));
    }
    for (const id of extra.get(number) ?? []) {
      set.add(String(id));
    }

    // A cyclic edge must never report the task as its own blocker.
    set.delete(number);
    return set;
  }

  return { waveOf, setOf };
}

// The open subset of a task's blockers: those that are not finished. The heavy lane waits until
// every blocker is `[x]`; the light lane never waits for a manual block, which the tool never moves.
export function openBlockers(blockedBy, items, light) {
  return blockedBy.filter((number) => {
    const blocker = items.get(number);
    if (blocker === undefined) {
      return true;
    }
    if (blocker.marker === DONE) {
      return false;
    }
    return !(light && blocker.manual === true);
  });
}

// The frontier: every task the plan may hand out, in wave order — waves ascending, each wave's own
// order, a task the graph places nowhere after every placed one. A manual task, a `claimed` or
// `done` one and one whose open subset is not empty are never members, whatever their blockers.
export function frontierOf(waves, rows, items, light) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  const order = [];
  const placed = new Set();
  for (const wave of waves) {
    for (const number of wave.tasks) {
      if (placed.has(number)) {
        continue;
      }
      placed.add(number);
      order.push(number);
    }
  }
  for (const row of rows) {
    if (!placed.has(row.number)) {
      order.push(row.number);
    }
  }

  return order.filter((number) => {
    const row = byNumber.get(number);
    const task = items.get(number);
    if (row === undefined || task === undefined) {
      return false;
    }
    if (task.manual === true || task.marker !== OPEN) {
      return false;
    }
    if (row.state !== (light ? 'open' : 'ready')) {
      return false;
    }
    return row.blockedByOpen.length === 0;
  });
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

// The two states of the contract, in their own precedence. A task is ready when everything it
// waits for is done, and blocked when it is not. An open task whose outputs already exist is not a
// third state: `check` reports it as `TASK_ALREADY_IMPLEMENTED`, an informational observation, while
// `claim` accepts the task — so the plan keeps it ready and `next` offers it, never `none`. A done
// task is finished work, never ready and never blocked: it is `done`, the state its own marker names.
// Exported because `next` and the `start` batch read the plan through this one rule instead of
// restating it.
export function stateOf(blockedBy, items, marker = null) {
  if (marker === DONE) {
    return 'done';
  }
  const ready = blockedBy.every((number) => items.get(number)?.marker === DONE);
  return ready ? 'ready' : 'blocked';
}

// The done tasks whose evidence record the claim family did not write, read from the specification's
// own `evidence/<task>.json`. A task marked `[x]` with no record is the one disagreement the plan
// reports: the marker says finished and no measurement stands behind it. An open task whose
// `Outputs:` already exist is not drift — with no evidence there is nothing to disagree with, and
// that observation belongs to `check` as the informational `TASK_ALREADY_IMPLEMENTED`.
function driftedTasks(tasks, tree, specDir) {
  return tasks.order.filter((number) => {
    const task = tasks.items.get(number);
    if (task.manual === true || task.marker !== DONE) {
      return false;
    }
    return tree.exists(`${specDir === '' ? '' : `${specDir}/`}evidence/${number}.json`) !== true;
  });
}

// The payload shape `src/schema.js` declares: integers inside `tasks`, decimal strings beside them.
// `writeSet` is the sorted normalised union of Files/Outputs/Modifies; `parallelSafe` is false when
// the write set overlaps another not-done task or contains a shared/generated path; `conflictGroup`
// is the sorted comma-joined task numbers of the connected component of tasks sharing paths.
function toWire(row) {
  return {
    number: Number(row.number),
    title: row.title,
    wave: row.wave,
    state: row.state,
    blockedBy: row.blockedBy.map((number) => Number(number)),
    blockedByOpen: row.blockedByOpen.map((number) => Number(number)),
    writeSet: row.writeSet,
    parallelSafe: row.parallelSafe,
    conflictGroup: row.conflictGroup,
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
  const briefText = readBrief(specDir);
  const brief = briefText === null ? null : parseBrief(briefText);
  const light = brief !== null && brief.model.kind === 'light';

  let waves;
  let rows;
  let next;
  let frontier;
  let drifted;

  {
    const tasksFile = path.join(specDir, 'tasks.md');
    const text = existsSync(tasksFile) ? readText(tasksFile) : '';
    const tasks = parseTasks(text);
    const graph = parseGraph(text);
    waves = readWaves(graph);
    const after = readAfter(graph);
    const tree = createTree(projectRoot);
    // The light lane's declared set reaches the union through the same reader the shared plan takes.
    const declared = light ? briefBlockedBy(briefText, specName, tasks, waves) : null;
    const { waveOf, setOf } = makeBlockedBy(waves, after, tasks.items, declared);
    const facts = writeSetFacts(tasks);

    rows = tasks.order.map((number) => {
      const task = tasks.items.get(number);
      const blockedBy = [...setOf(number)].sort(ascending);
      const fact = facts.get(number);
      return {
        number,
        title: task.title,
        wave: waveOf.has(number) ? waveOf.get(number) : null,
        state: light ? markerState(task) : stateOf(blockedBy, tasks.items, task.marker),
        blockedBy,
        blockedByOpen: openBlockers(blockedBy, tasks.items, light),
        writeSet: fact.writeSet,
        parallelSafe: fact.parallelSafe,
        conflictGroup: fact.conflictGroup,
      };
    });

    drifted = light ? [] : driftedTasks(tasks, tree, relativePath(projectRoot, specDir));
    frontier = frontierOf(waves, rows, tasks.items, light);
    next = frontier.length === 0 ? null : frontier[0];
  }

  const payload = {
    event: 'result',
    command: 'plan',
    spec: relativePath(projectRoot, specDir),
    waves: waves.map((wave) => wave.id),
    tasks: rows.map(toWire),
    frontier,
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

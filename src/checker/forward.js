// Forward-consumption checker: `Outputs:` of every task against `Inputs:` of the
// wave graph.
//
// Pure: a parsed task set and graph in, findings out. It reads no file, spawns
// nothing and prints nothing. The Tree port answers exactly one question - does
// a repository file already provide a path that no task outputs - so a checker
// handed no tree still reports every unowned input.
//
// Identity is the resolved repository-relative path: `./`, backslashes and
// duplicate or trailing slashes are normalised, and a path written with a
// trailing slash (or as a `/**` glob) is a directory that covers every path
// beneath it. Bare file names never compare equal across directories, so
// `src/a.js` and `lib/a.js` are different outputs.

import { makeFinding } from '../findings.js';
import { parseTasks } from '../markers.js';
import { parseGraph } from './graph.js';

function toList(value) {
  return Array.isArray(value) ? value : [];
}

function isTaskSet(value) {
  return value !== null && typeof value === 'object' && value.items instanceof Map;
}

function isGraph(value) {
  return value !== null && typeof value === 'object' && Array.isArray(value.waves);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Resolve one written path to `{ path, directory }`: `path` carries no leading
// `./`, no backslash, no duplicate slash and no trailing slash, and `directory`
// records whether the writer marked it as a directory.
export function resolvePath(raw) {
  let text = String(raw ?? '').trim().replace(/\\/g, '/');
  let directory = false;

  if (text === '**') {
    text = '';
    directory = true;
  } else if (text.endsWith('/**')) {
    text = text.slice(0, -3);
    directory = true;
  }

  if (text.endsWith('/')) {
    directory = true;
  }

  const path = text
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');

  if (path === '') {
    directory = true;
  }

  return { path, directory };
}

// The map key of a resolved path: a directory keeps its trailing slash so
// `buildOutputIndex` never returns two different meanings under one key.
export function keyOf(resolved) {
  return resolved.directory ? `${resolved.path}/` : resolved.path;
}

function plainPath(key) {
  return key.endsWith('/') ? key.slice(0, -1) : key;
}

// Does an output at `outputKey` cover an input at `inputKey`? A directory on
// either side covers the paths beneath it; otherwise the paths must be equal.
export function covers(outputKey, inputKey) {
  const output = plainPath(outputKey);
  const input = plainPath(inputKey);
  if (output === input) {
    return true;
  }
  if (outputKey.endsWith('/')) {
    return output === '' || input.startsWith(`${output}/`);
  }
  if (inputKey.endsWith('/')) {
    return input === '' || output.startsWith(`${input}/`);
  }
  return false;
}

/**
 * Index every task's `Outputs:` by resolved path.
 *
 * `tasks` is a `parseTasks` result. The returned map is `path -> task numbers`
 * in the task order of that result; a directory output keys as `dir/`.
 */
export function buildOutputIndex(tasks) {
  const index = new Map();
  const order = isTaskSet(tasks) ? tasks.order : [];

  for (const number of order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null) {
      continue;
    }
    const label = String(task.number ?? number);
    for (const output of toList(task.outputs)) {
      const resolved = resolvePath(output);
      if (resolved.path === '') {
        continue;
      }
      const key = keyOf(resolved);
      const producers = index.get(key);
      if (producers === undefined) {
        index.set(key, [label]);
      } else if (!producers.includes(label)) {
        producers.push(label);
      }
    }
  }

  return index;
}

// Task number -> { rank, id } from the graph's waves, in wave order. A wave list
// whose ids are all numeric is sorted numerically; otherwise the listed order
// is the wave order. The first wave naming a task wins.
function waveRanks(graph) {
  const waves = Array.isArray(graph?.waves) ? graph.waves : [];
  const entries = waves.map((wave) => {
    const entry = isPlainObject(wave) ? wave : {};
    return {
      id: String(entry.id),
      tasks: toList(entry.tasks),
    };
  });

  if (entries.every((entry) => /^-?[0-9]+$/.test(entry.id))) {
    entries.sort((a, b) => Number(a.id) - Number(b.id));
  }

  const ranks = new Map();
  entries.forEach((entry, rank) => {
    for (const raw of entry.tasks) {
      const number = String(raw);
      if (!ranks.has(number)) {
        ranks.set(number, { rank, id: entry.id });
      }
    }
  });
  return ranks;
}

// The tasks `consumer` is declared after, from the graph's `after` edges:
// `"9": ["8"]` means task 9 consumes only when task 8 came first.
function afterSet(after, consumer) {
  const list = isPlainObject(after) ? after[consumer] : undefined;
  return new Set(toList(list).map(String));
}

// Does the Tree provide this path? No tree proves nothing, so an input stays
// unowned and is reported.
function providesPath(tree, path) {
  if (tree === null || tree === undefined || typeof tree.exists !== 'function') {
    return false;
  }
  if (path === '') {
    return true;
  }
  try {
    return tree.exists(path) === true;
  } catch {
    return false;
  }
}

function labelOf(raw) {
  return String(raw ?? '').trim();
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left - right;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

/**
 * Check every `Inputs:` entry against the tasks that output it.
 *
 * `graph` may be a `parseGraph` result or absent, in which case it is parsed
 * from `text`; `tasks` likewise falls back to `parseTasks(text)`. `tree` is the
 * Tree port and is consulted only for an input no task outputs.
 *
 * Returns findings ordered by file, line and code.
 */
export function checkForward(options = {}) {
  const file = options.file ?? 'tasks.md';
  const tasks = isTaskSet(options.tasks) ? options.tasks : parseTasks(options.text);
  const graph = isGraph(options.graph) ? options.graph : parseGraph(options.text);
  const index = buildOutputIndex(tasks);
  const ranks = waveRanks(graph);
  const after = isPlainObject(graph.after) ? graph.after : {};
  const findings = [];

  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null) {
      continue;
    }
    const consumer = String(task.number ?? number);
    const consumerWave = ranks.get(consumer);
    const orderedAfter = afterSet(after, consumer);
    const line = task.line === undefined ? null : task.line;

    for (const input of toList(task.inputs)) {
      const resolved = resolvePath(input);
      const key = keyOf(resolved);

      const producers = [];
      for (const [outputKey, numbers] of index) {
        if (covers(outputKey, key)) {
          for (const producer of numbers) {
            producers.push(producer);
          }
        }
      }

      // A task that outputs a path may consume it without a finding.
      if (producers.includes(consumer)) {
        continue;
      }

      if (producers.length === 0) {
        if (!providesPath(options.tree, resolved.path)) {
          findings.push(
            makeFinding(
              'GRAPH_UNOWNED_INPUT',
              file,
              line,
              `task ${consumer} consumes "${labelOf(input)}", which no task outputs and no repository file provides`,
            ),
          );
        }
        continue;
      }

      if (consumerWave === undefined) {
        continue;
      }

      // A path the repository already holds exists from wave 0 even when a later task modifies it.
      if (providesPath(options.tree, resolved.path)) {
        continue;
      }

      for (const producer of producers) {
        const producerWave = ranks.get(producer);
        if (producerWave === undefined) {
          continue;
        }
        if (producerWave.rank > consumerWave.rank) {
          findings.push(
            makeFinding(
              'GRAPH_FORWARD_CONSUMPTION',
              file,
              line,
              `task ${consumer} consumes "${labelOf(input)}", which task ${producer} outputs in wave ${producerWave.id}`,
            ),
          );
          break;
        }
        if (producerWave.rank === consumerWave.rank && !orderedAfter.has(producer)) {
          findings.push(
            makeFinding(
              'GRAPH_FORWARD_CONSUMPTION',
              file,
              line,
              `task ${consumer} consumes "${labelOf(input)}", which task ${producer} outputs in the same wave ${producerWave.id} without an "after" edge`,
            ),
          );
          break;
        }
      }
    }
  }

  findings.sort(compareFindings);
  return findings;
}

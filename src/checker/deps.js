// Specification-order checker: the top-level `dependsOn` of a task graph
// (specs/blocked-frontier/contracts/frontier.md, "The specification order").
//
// Pure: the checked text and a Tree in, findings out. A named specification is
// resolved and expanded through the tree port, so this module reads no directory
// itself, imports no filesystem and spawns nothing.

import { makeFinding } from '../findings.js';
import { parseGraph } from './graph.js';

const DEPENDS_ON_KEY = /"dependsOn"\s*:/;
const SPEC_NAME = /^[A-Za-z0-9._-]+$/;
const TASKS = 'tasks.md';

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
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

// The specification root above a specification directory: `specs` for
// `specs/demo`, null when the directory has no parent.
function specRoot(spec) {
  const parts = asText(spec).split('/').filter((part) => part !== '' && part !== '.');
  return parts.length < 2 ? null : parts.slice(0, -1).join('/');
}

function specName(spec) {
  const parts = asText(spec).split('/').filter((part) => part !== '' && part !== '.');
  return parts.length === 0 ? null : parts[parts.length - 1];
}

// The graph's declared names and the line the key sits on, or null when no key
// is stated. A graph that did not parse states no order: its own findings are
// the graph checker's.
function orderOf(text) {
  const graph = parseGraph(text);
  if (!graph.found || graph.error !== null) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(graph.json);
  } catch {
    return null;
  }
  const names = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.dependsOn)
    ? parsed.dependsOn
      .filter((name) => typeof name === 'string')
      .map((name) => name.trim())
      .filter((name) => name !== '')
    : [];
  if (names.length === 0) {
    return null;
  }
  const lines = asText(text).split(/\r?\n/);
  let line = null;
  for (let index = Math.max(0, (graph.line ?? 1) - 1); index < lines.length; index += 1) {
    if (DEPENDS_ON_KEY.test(lines[index])) {
      line = index + 1;
      break;
    }
  }
  return { names, line };
}

// One named specification's declared order, read through the port; null when it
// holds no graph or no key.
function orderOfSpec(tree, root, name) {
  if (tree === null || root === null || !SPEC_NAME.test(name)) {
    return null;
  }
  const path = `${root}/${name}/${TASKS}`;
  try {
    if (!tree.exists(path)) {
      return null;
    }
    return orderOf(tree.read(path));
  } catch {
    return null;
  }
}

// Whether the name resolves to a specification directory under `root`.
function isSpec(tree, root, name) {
  return tree !== null && root !== null && SPEC_NAME.test(name) && tree.isDir(`${root}/${name}`);
}

// A path from `start` back to itself through the named specifications, or null:
// the start's own dependency closure carries a cycle only when it returns here.
function cycleFrom(start, edges) {
  const path = [start];
  const onPath = new Set([start]);
  const visit = (node) => {
    for (const next of edges.get(node) ?? []) {
      if (next === start) {
        return [...path];
      }
      if (onPath.has(next)) {
        continue;
      }
      path.push(next);
      onPath.add(next);
      const found = visit(next);
      if (found !== null) {
        return found;
      }
      path.pop();
      onPath.delete(next);
    }
    return null;
  };
  return visit(start);
}

/**
 * Check the specification order of one specification.
 *
 * `text` is its `tasks.md` and `file` its name in the report; `spec` is its
 * directory (`specs/demo`) and `tree` the port every named specification is
 * resolved and expanded through. A name that resolves to no specification is
 * `SPEC_DEP_UNKNOWN`; a cycle the checked specification sits on is
 * `SPEC_DEP_CYCLE`, reported once for it with the cycle named, so a run over the
 * whole tree prints one row per specification on a cycle. Findings come back
 * ordered by file, line and code, the way `checkGraph` returns them.
 */
export function checkSpecDeps({ text, file = TASKS, spec = null, tree = null } = {}) {
  const findings = [];
  const root = specRoot(spec);
  const self = specName(spec);
  const order = orderOf(asText(text));
  if (order === null || self === null || tree === null || root === null) {
    return findings;
  }

  for (const name of order.names) {
    if (!isSpec(tree, root, name)) {
      findings.push(
        makeFinding(
          'SPEC_DEP_UNKNOWN',
          file,
          order.line,
          `${self} must be merged after "${name}", which is no specification under ${root}`,
        ),
      );
    }
  }

  // The checked specification's own dependency closure: every edge whose target
  // is a specification that exists, so an unknown name never widens the search.
  const edges = new Map();
  const seen = new Set([self]);
  const queue = [self];
  while (queue.length > 0) {
    const node = queue.shift();
    const declared = node === self ? order : orderOfSpec(tree, root, node);
    const targets = [];
    for (const name of declared === null ? [] : declared.names) {
      if (name === node || isSpec(tree, root, name)) {
        targets.push(name);
      }
    }
    edges.set(node, targets);
    for (const name of targets) {
      if (!seen.has(name)) {
        seen.add(name);
        queue.push(name);
      }
    }
  }

  const cycle = cycleFrom(self, edges);
  if (cycle !== null) {
    findings.push(
      makeFinding(
        'SPEC_DEP_CYCLE',
        file,
        order.line,
        `the specification order of ${[...cycle, self].join(' -> ')} forms a cycle`,
      ),
    );
  }

  findings.sort(compareFindings);
  return findings;
}

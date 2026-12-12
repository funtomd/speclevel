// Declared-blocker checker: the `_BlockedBy:` line of a task block and of a
// light lane brief (specs/blocked-frontier/contracts/frontier.md, "The declared
// blocker").
//
// Pure: text and a Tree in, findings out. A brief's `<spec>#<task>` id is
// resolved through the tree port the caller hands over, so the checker reads no
// directory, imports no filesystem and spawns nothing.

import { makeFinding } from '../findings.js';
import { parseBlockedBy, parseTasks } from '../markers.js';
import { parseGraph } from './graph.js';

const HEADING = /^##(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// The brief writes the line bare, a metadata list writes it under a dash; both
// are the field.
const BLOCKED_BY_LINE = /^\s*(?:-\s*)?_BlockedBy:\s*(.*)$/;
const SPEC_NAME = /^[A-Za-z0-9._-]+$/;
const TASK_NUMBER = /^[0-9]+$/;

const BRIEF_FILE = 'brief.md';

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

function compareNumbers(a, b) {
  return Number(a) - Number(b);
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

// The graph's waves in wave order, each holding its task numbers as strings in
// the order the graph lists them. A graph that did not parse places nothing, so
// an edge it might have stated cannot be judged and is not invented.
function waveOrder(graph) {
  const waves = [];
  if (!graph.found || graph.error !== null) {
    return waves;
  }
  for (const raw of Array.isArray(graph.waves) ? graph.waves : []) {
    const entry = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    waves.push({
      id: String(entry.id),
      tasks: Array.isArray(entry.tasks) ? entry.tasks.map((task) => String(task)) : [],
    });
  }
  // "Earlier wave" is numeric when every id is a number; otherwise the listed
  // order is the wave order, the same reading `checkGraph` makes.
  if (waves.every((wave) => /^-?[0-9]+$/.test(wave.id))) {
    waves.sort((a, b) => Number(a.id) - Number(b.id));
  }
  return waves;
}

// Wave rank per task number, from the waves `waveOrder` returned.
function waveRanks(waves) {
  const rankOf = new Map();
  waves.forEach((wave, rank) => {
    for (const number of wave.tasks) {
      if (!rankOf.has(number)) {
        rankOf.set(number, rank);
      }
    }
  });
  return rankOf;
}

// The derived edges: the wave order (a later task waits on every earlier one)
// and the `after` edges the graph states.
function derivedEdges(graph, numbers, rankOf) {
  const edges = [];
  for (const [from, rank] of rankOf) {
    if (!numbers.has(from)) {
      continue;
    }
    for (const [to, other] of rankOf) {
      if (numbers.has(to) && other < rank) {
        edges.push({ from, to });
      }
    }
  }
  if (graph.found && graph.error === null) {
    for (const [rawFrom, list] of Object.entries(graph.after)) {
      const from = String(rawFrom);
      if (!Array.isArray(list) || !numbers.has(from)) {
        continue;
      }
      for (const rawTo of list) {
        const to = String(rawTo);
        if (numbers.has(to) && from !== to) {
          edges.push({ from, to });
        }
      }
    }
  }
  return edges;
}

// Every strongly connected component that closes a loop — more than one member —
// members in numeric order. A self edge is `TASK_BLOCKED_BY_SELF` on its own and
// is never a cycle here. The twin of `graph.js`'s routine, kept local because
// this module owns its own edge set.
function cycles(nodes, edges) {
  const adjacency = new Map([...nodes].map((node) => [node, []]));
  for (const { from, to } of edges) {
    if (adjacency.has(from) && adjacency.has(to)) {
      adjacency.get(from).push(to);
    }
  }

  let counter = 0;
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const found = [];

  const visit = (node) => {
    index.set(node, counter);
    low.set(node, counter);
    counter += 1;
    stack.push(node);
    onStack.add(node);

    for (const next of adjacency.get(node)) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), index.get(next)));
      }
    }

    if (low.get(node) === index.get(node)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1) {
        found.push(component.sort(compareNumbers));
      }
    }
  };

  for (const node of [...nodes].sort(compareNumbers)) {
    if (!index.has(node)) {
      visit(node);
    }
  }
  return found;
}

// The block a brief's declared set attaches to: the first block in wave order —
// waves as the graph lists them, and inside one wave the graph's own listing
// order — a block the graph places nowhere counting only after every placed
// one, in file order. The one reading the plan and this checker both take.
export function carrierBlock(tasks, waves) {
  const placed = new Set();
  for (const wave of waves) {
    for (const raw of wave.tasks) {
      const number = String(raw);
      placed.add(number);
      if (tasks.items.has(number)) {
        return number;
      }
    }
  }
  for (const raw of tasks.order) {
    const number = String(raw);
    if (!placed.has(number)) {
      return number;
    }
  }
  return null;
}

function specName(spec) {
  if (spec === null || spec === undefined) {
    return null;
  }
  const parts = String(spec).split('/').filter((part) => part !== '');
  return parts.length === 0 ? null : parts[parts.length - 1];
}

function specRoot(spec) {
  if (spec === null || spec === undefined) {
    return null;
  }
  const parts = String(spec).split('/').filter((part) => part !== '');
  return parts.length < 2 ? null : parts.slice(0, -1).join('/');
}

// Whether `<root>/<name>/tasks.md` exists in the tree and holds that task. Never
// a directory read: the tree port answers both questions.
function resolves(tree, root, name, number) {
  if (!SPEC_NAME.test(name) || !TASK_NUMBER.test(number)) {
    return false;
  }
  const path = `${root}/${name}/tasks.md`;
  if (!tree.exists(path)) {
    return false;
  }
  let text;
  try {
    text = tree.read(path);
  } catch {
    return false;
  }
  return parseTasks(text).items.has(number);
}

// The brief's own `_BlockedBy:` line, above the first `##` heading and outside a
// fenced block: `{ value, line }`, or null when the brief declares none.
function briefLine(text) {
  const lines = splitLines(text);
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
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
      return { value: match[1], line: index + 1 };
    }
  }
  return null;
}

/**
 * Check the declared blockers of one specification.
 *
 * `text` is its `tasks.md` and `file` its name in the report; `spec` is the
 * specification's own directory (`specs/demo`) and `tree` the port a brief's ids
 * resolve through. `brief` is the light lane's brief text, whose ids name
 * another specification and a task of it. `tasks` is an optional
 * `parseTasks(text)` result. Findings come back ordered by file, line and code,
 * the way `checkGraph` returns them.
 */
export function checkBlockedBy({
  text,
  file = 'tasks.md',
  spec = null,
  tasks = null,
  tree = null,
  brief = null,
} = {}) {
  const source = asText(text);
  const findings = [];
  const parsed = tasks !== null && typeof tasks === 'object' && tasks.items instanceof Map
    ? tasks
    : parseTasks(source);
  const numbers = new Set(parsed.order.map(String));
  const lineOf = (number) => {
    const item = parsed.items.get(String(number));
    return item === undefined ? null : item.line;
  };

  const graph = parseGraph(source);
  const waves = waveOrder(graph);
  const rankOf = waveRanks(waves);

  // The declared edges of every task block.
  const declared = [];
  for (const raw of parsed.order) {
    const item = parsed.items.get(raw);
    const task = String(item.number);
    for (const piece of item.blockedBy.malformed) {
      findings.push(
        makeFinding(
          'TASK_BLOCKED_BY_UNKNOWN',
          file,
          item.line,
          `task ${task} declares blocker "${piece}", which is no task number`,
        ),
      );
    }
    for (const id of item.blockedBy.ids) {
      if (!numbers.has(id)) {
        findings.push(
          makeFinding(
            'TASK_BLOCKED_BY_UNKNOWN',
            file,
            item.line,
            `task ${task} is blocked by task ${id}, which the file does not define`,
          ),
        );
        continue;
      }
      if (id === task) {
        findings.push(
          makeFinding(
            'TASK_BLOCKED_BY_SELF',
            file,
            item.line,
            `task ${task} declares itself as its own blocker`,
          ),
        );
        continue;
      }
      declared.push({ from: task, to: id });
      const fromRank = rankOf.get(task);
      const toRank = rankOf.get(id);
      if (fromRank !== undefined && toRank !== undefined && toRank > fromRank) {
        findings.push(
          makeFinding(
            'TASK_BLOCKED_BY_FORWARD',
            file,
            item.line,
            `task ${task} is blocked by task ${id}, which sits in a later wave`,
          ),
        );
      }
    }
  }

  // A cycle the declared edges close together with the derived ones. A cycle the
  // derived edges close alone belongs to the graph checker.
  const derived = derivedEdges(graph, numbers, rankOf);
  const declaredPairs = new Set(declared.map(({ from, to }) => `${from}>${to}`));
  const nodes = new Set([...derived, ...declared].flatMap(({ from, to }) => [from, to]));
  for (const component of cycles(nodes, [...derived, ...declared])) {
    const carries = component.some(
      (from) => component.some((to) => declaredPairs.has(`${from}>${to}`)),
    );
    if (!carries) {
      continue;
    }
    const line = component.map(lineOf).find((value) => value !== null) ?? null;
    findings.push(
      makeFinding(
        'TASK_BLOCKED_BY_CYCLE',
        file,
        line,
        `the blockers of tasks ${component.join(', ')} form a cycle`,
      ),
    );
  }

  // The brief's declared set: ids, not task numbers, resolved through the tree.
  if (brief !== null && brief !== undefined) {
    const field = briefLine(brief);
    if (field !== null) {
      const declaredBrief = parseBlockedBy(field.value, 'brief');
      const self = carrierBlock(parsed, waves);
      const name = specName(spec);
      const root = specRoot(spec);
      for (const piece of declaredBrief.malformed) {
        findings.push(
          makeFinding(
            'TASK_BLOCKED_BY_UNKNOWN',
            BRIEF_FILE,
            field.line,
            `the brief declares blocker "${piece}", which is not shaped <spec>#<task>`,
          ),
        );
      }
      for (const id of declaredBrief.ids) {
        const cut = id.indexOf('#');
        const target = id.slice(0, cut);
        const number = id.slice(cut + 1);
        if (name !== null && target === name && number === self) {
          findings.push(
            makeFinding(
              'TASK_BLOCKED_BY_SELF',
              BRIEF_FILE,
              field.line,
              `the brief declares blocker ${id}, which is the block carrying this declared set`,
            ),
          );
          continue;
        }
        if (root === null || tree === null || !resolves(tree, root, target, number)) {
          findings.push(
            makeFinding(
              'TASK_BLOCKED_BY_UNKNOWN',
              BRIEF_FILE,
              field.line,
              `the brief is blocked by ${id}, which names no task in the specification tree`,
            ),
          );
        }
      }
    }
  }

  findings.sort(compareFindings);
  return findings;
}

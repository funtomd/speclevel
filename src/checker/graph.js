// Wave graph checker: the `## Task Dependency Graph` section of `tasks.md`.
//
// Pure: text in, findings out. It reads no file, spawns nothing and prints
// nothing. The JSON object is found by brace balance rather than by a regular
// expression, so a quoted brace cannot end the scan; an unclosed structure and
// an unparsable body are different defects and are never reported together
// (see specs/speclevel-mvp/contracts/findings.md, the `GRAPH_*` family).

import { makeFinding } from '../findings.js';
import { parseTasks } from '../markers.js';

const HEADING = /^##[ \t]+Task Dependency Graph[ \t]*$/;
const ANY_HEADING = /^##(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const OBJECT_ERRORS = Object.freeze({
  'no-json': 'GRAPH_NO_JSON',
  unclosed: 'GRAPH_UNCLOSED_JSON',
  invalid: 'GRAPH_INVALID_JSON',
  shape: 'GRAPH_INVALID_JSON',
});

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

/**
 * Locate the `## Task Dependency Graph` section.
 *
 * The body runs from the heading to the next level-two heading, headings and
 * fences inside a fenced code block excluded. `startLine` is the 1-based line
 * of the heading; when the section is absent the result is `{ found: false }`.
 */
export function findGraphBlock(text) {
  const lines = splitLines(text);
  let fence = null;
  let start = -1;

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const match = FENCE.exec(line);

    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      continue;
    }

    if (start === -1) {
      if (HEADING.test(line)) {
        start = index;
      }
      continue;
    }
    if (ANY_HEADING.test(line)) {
      return { found: true, startLine: start + 1, text: lines.slice(start + 1, index).join('\n') };
    }
  }

  if (start === -1) {
    return { found: false };
  }
  return { found: true, startLine: start + 1, text: lines.slice(start + 1).join('\n') };
}

// The first balanced `{...}` in the section, scanned as characters: quotes
// open a string, a backslash inside one escapes the next character, and only
// a brace outside a string moves the depth. Returns null when no `{` is there.
function scanObject(text) {
  let depth = 0;
  let start = -1;
  let end = -1;
  let startLine = 0;
  let inString = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === '\\') {
        index += 1;
        continue;
      }
      if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      if (start === -1) {
        start = index;
        startLine = text.slice(0, index).split('\n').length - 1;
      }
      depth += 1;
      continue;
    }
    if (char === '}' && start !== -1) {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }

  if (start === -1) {
    return null;
  }
  return {
    json: end === -1 ? text.slice(start) : text.slice(start, end + 1),
    startLine,
    closed: end !== -1,
  };
}

// The full scan, including what `parseGraph` does not expose: whether the
// `after` value was an object at all and whether the JSON parsed.
function scanGraph(text) {
  const block = findGraphBlock(text);
  const empty = { found: false, json: null, error: null, line: null, waves: [], after: {} };

  if (!block.found) {
    return { ...empty, parsed: null, afterError: false };
  }

  const object = scanObject(block.text);
  if (object === null) {
    return {
      found: true,
      json: null,
      error: 'no-json',
      line: block.startLine,
      waves: [],
      after: {},
      parsed: null,
      afterError: false,
    };
  }

  const line = block.startLine + 1 + object.startLine;
  if (!object.closed) {
    return {
      found: true,
      json: object.json,
      error: 'unclosed',
      line,
      waves: [],
      after: {},
      parsed: null,
      afterError: false,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(object.json);
  } catch {
    return {
      found: true,
      json: object.json,
      error: 'invalid',
      line,
      waves: [],
      after: {},
      parsed: null,
      afterError: false,
    };
  }

  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.waves)) {
    return {
      found: true,
      json: object.json,
      error: 'shape',
      line,
      waves: [],
      after: {},
      parsed: null,
      afterError: false,
    };
  }

  const rawAfter = parsed.after;
  const afterError = rawAfter !== undefined && (rawAfter === null || typeof rawAfter !== 'object' || Array.isArray(rawAfter));
  return {
    found: true,
    json: object.json,
    error: null,
    line,
    waves: parsed.waves,
    after: afterError ? {} : (rawAfter ?? {}),
    parsed,
    afterError,
  };
}

/**
 * Parse the dependency graph section.
 *
 * `error` is `null`, `no-json` (no `{` in the section), `unclosed` (braces
 * never balance), `invalid` (balanced but `JSON.parse` throws) or `shape`
 * (parsed, but `waves` is not an array). `line` is the 1-based line where the
 * object starts, or where the heading is when the object is absent.
 */
export function parseGraph(text) {
  const graph = scanGraph(text);
  return {
    found: graph.found,
    json: graph.json,
    error: graph.error,
    line: graph.line,
    waves: graph.waves,
    after: graph.after,
  };
}

// One entry per `after` edge, once both ends are known, non-self tasks.
function afterEdges(after, numbers) {
  const edges = [];
  for (const [rawFrom, list] of Object.entries(after)) {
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
  return edges;
}

// Every strongly connected component that closes a loop — more than one member,
// or one member with an edge to itself — as one finding per cycle, members in
// numeric order.
function cycles(nodes, edges) {
  const list = Array.from(nodes);
  const adjacency = new Map(list.map((node) => [node, []]));
  const selfLoops = new Set();
  for (const { from, to } of edges) {
    if (from === to) {
      selfLoops.add(from);
    } else if (adjacency.has(from) && adjacency.has(to)) {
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
      if (component.length > 1 || selfLoops.has(component[0])) {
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
 * Check the dependency graph of one `tasks.md` text.
 *
 * `tasks` is an optional `parseTasks(text)` result; the text is parsed when it
 * is absent. Findings come back ordered by file, line and code.
 */
export function checkGraph({ text, file = 'tasks.md', tasks } = {}) {
  const source = asText(text);
  const findings = [];
  const parsed = tasks !== null && typeof tasks === 'object' && tasks.items instanceof Map
    ? tasks
    : parseTasks(source);
  const graph = scanGraph(source);

  if (!graph.found) {
    findings.push(
      makeFinding('GRAPH_NO_HEADING', file, null, 'the section "## Task Dependency Graph" is absent'),
    );
    return findings;
  }

  if (graph.error !== null) {
    const messages = {
      'no-json': 'the graph section holds no JSON object',
      unclosed: 'the braces of the graph JSON do not balance',
      invalid: 'the graph JSON does not parse',
      shape: 'the graph JSON does not parse into an object with a "waves" array',
    };
    findings.push(makeFinding(OBJECT_ERRORS[graph.error], file, graph.line, messages[graph.error]));
    return findings;
  }

  const numbers = new Set(parsed.order.map(String));
  const lineOf = (number) => {
    const item = parsed.items.get(String(number));
    return item === undefined ? null : item.line;
  };

  const waves = graph.waves.map((wave) => {
    const entry = wave !== null && typeof wave === 'object' && !Array.isArray(wave) ? wave : {};
    return {
      rank: 0,
      id: String(entry.id),
      tasks: Array.isArray(entry.tasks) ? entry.tasks : [],
      dependsOn: Array.isArray(entry.dependsOn) ? entry.dependsOn : [],
    };
  });
  // "Earlier wave" is numeric when every id is a number; otherwise the listed
  // order is the wave order.
  if (waves.every((wave) => /^-?[0-9]+$/.test(wave.id))) {
    waves.sort((a, b) => Number(a.id) - Number(b.id));
  }
  waves.forEach((wave, rank) => {
    wave.rank = rank;
  });

  // Wave membership in wave order.
  const waveOfTask = new Map();
  const rankOfTask = new Map();
  for (const wave of waves) {
    for (const raw of wave.tasks) {
      const number = String(raw);
      if (!numbers.has(number)) {
        findings.push(
          makeFinding(
            'GRAPH_UNKNOWN_TASK',
            file,
            graph.line,
            `wave ${wave.id} names task ${number}, which the file does not define`,
          ),
        );
        continue;
      }
      const first = waveOfTask.get(number);
      if (first !== undefined) {
        if (first !== wave.id) {
          findings.push(
            makeFinding(
              'GRAPH_TASK_IN_MULTIPLE_WAVES',
              file,
              lineOf(number),
              `task ${number} appears in wave ${first} and again in wave ${wave.id}`,
            ),
          );
        }
        continue;
      }
      waveOfTask.set(number, wave.id);
      rankOfTask.set(number, wave.rank);
    }
  }

  for (const number of parsed.order) {
    if (!waveOfTask.has(number)) {
      findings.push(
        makeFinding('GRAPH_TASK_UNASSIGNED', file, lineOf(number), `task ${number} belongs to no wave`),
      );
    }
  }

  // Block order against the wave order: every task that arrives before one the
  // waves place earlier is one finding on its own line.
  const expected = new Map();
  for (const wave of waves) {
    for (const raw of wave.tasks) {
      const number = String(raw);
      if (waveOfTask.has(number) && !expected.has(number)) {
        expected.set(number, expected.size);
      }
    }
  }
  let furthest = -1;
  let furthestTask = null;
  for (const number of parsed.order) {
    if (!expected.has(number)) {
      continue;
    }
    const position = expected.get(number);
    if (position < furthest) {
      findings.push(
        makeFinding(
          'GRAPH_BLOCK_ORDER',
          file,
          lineOf(number),
          `task ${number} appears before task ${furthestTask} in the file but after it in the wave order`,
        ),
      );
      continue;
    }
    furthest = position;
    furthestTask = number;
  }

  // `after`: shape, existence, self-reference and agreement with the waves.
  if (graph.afterError) {
    findings.push(
      makeFinding('GRAPH_AFTER_NOT_OBJECT', file, graph.line, '"after" must be a JSON object'),
    );
  } else {
    for (const [rawFrom, list] of Object.entries(graph.after)) {
      const from = String(rawFrom);
      const fromLine = lineOf(from) ?? graph.line;
      const knownFrom = numbers.has(from);

      if (!knownFrom) {
        findings.push(
          makeFinding(
            'GRAPH_AFTER_UNKNOWN_TASK',
            file,
            graph.line,
            `"after" names task ${from}, which the file does not define`,
          ),
        );
      }
      if (!Array.isArray(list)) {
        findings.push(
          makeFinding(
            'GRAPH_AFTER_NOT_ARRAY',
            file,
            fromLine,
            `the "after" value of task ${from} is not an array`,
          ),
        );
        continue;
      }

      for (const rawTo of list) {
        const to = String(rawTo);
        if (!numbers.has(to)) {
          findings.push(
            makeFinding(
              'GRAPH_AFTER_UNKNOWN_TASK',
              file,
              fromLine,
              `task ${from} is placed after task ${to}, which the file does not define`,
            ),
          );
          continue;
        }
        if (from === to) {
          findings.push(
            makeFinding('GRAPH_AFTER_SELF', file, fromLine, `task ${from} is declared after itself`),
          );
          continue;
        }
        if (!knownFrom) {
          continue;
        }

        const fromRank = rankOfTask.get(from);
        const toRank = rankOfTask.get(to);
        if (fromRank === undefined || toRank === undefined) {
          continue;
        }
        if (toRank > fromRank) {
          findings.push(
            makeFinding(
              'GRAPH_AFTER_CONTRADICTS_WAVES',
              file,
              fromLine,
              `task ${from} is placed after task ${to}, which sits in a later wave`,
            ),
          );
        } else if (toRank < fromRank) {
          findings.push(
            makeFinding(
              'GRAPH_AFTER_REDUNDANT',
              file,
              fromLine,
              `task ${from} is placed after task ${to}, which the wave order already requires`,
            ),
          );
        }
      }
    }

    const edges = afterEdges(graph.after, numbers);
    const nodes = new Set();
    for (const { from, to } of edges) {
      nodes.add(from);
      nodes.add(to);
    }
    for (const component of cycles(nodes, edges)) {
      const line = component.map((number) => lineOf(number)).find((value) => value !== null) ?? graph.line;
      findings.push(
        makeFinding(
          'GRAPH_AFTER_CYCLE',
          file,
          line,
          `the "after" edges of tasks ${component.join(', ')} form a cycle`,
        ),
      );
    }
  }

  // `dependsOn` between waves: a foreign id is a warning, a loop is critical.
  // Only the edges the JSON states explicitly are followed; the implicit
  // "every earlier wave" cannot close a loop on its own.
  const waveIds = new Set(waves.map((wave) => wave.id));
  const waveEdges = [];
  for (const wave of waves) {
    for (const raw of wave.dependsOn) {
      const dependency = String(raw);
      if (!waveIds.has(dependency)) {
        findings.push(
          makeFinding(
            'GRAPH_WAVE_UNKNOWN_DEPENDS_ON',
            file,
            graph.line,
            `wave ${wave.id} depends on wave ${dependency}, which this file does not define`,
          ),
        );
        continue;
      }
      waveEdges.push({ from: wave.id, to: dependency });
    }
  }
  for (const component of cycles(waveIds, waveEdges)) {
    findings.push(
      makeFinding(
        'GRAPH_WAVE_CYCLE',
        file,
        graph.line,
        `waves ${component.join(', ')} depend on each other`,
      ),
    );
  }

  findings.sort(compareFindings);
  return findings;
}

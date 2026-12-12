// The ownership relation between plans (see
// specs/spec-normal-form/contracts/normal-form.md, "Shape 4: the ownership
// relation").
//
// Pure: the plans are read through the tree port and the discovery module, and
// nothing is written. Path identity is the one src/checker/forward.js fixes for
// `Inputs:`, imported rather than derived a second time.
//
// The pair is the consumer's obligation, so a run that names one unit compares
// only the pairs whose consumer it is; a run over the whole tree compares every
// consumer the cut-off admits.

import { makeFinding } from '../findings.js';
import { parseTasks } from '../markers.js';
import { parseFrontmatter } from '../frontmatter.js';
import { discoverSpecs, primaryArtifact } from './discover.js';
import { parseGraph } from './graph.js';
import { EXEMPT, SINCE } from './normform.js';
import { covers, keyOf, resolvePath } from './forward.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN = 'Spec dependsOn:';

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

// A closed task is history and orders nothing. A manual task is closed the way
// planStateOf reads it, so one plan state decides both readers.
function isOpen(task) {
  return task.marker !== 'x' && task.manual !== true;
}

// First path written for a key wins, so the message quotes the text a reader
// can find and the count stays one per resolved path.
function addPath(map, raw) {
  const resolved = resolvePath(raw);
  if (resolved.path === '') {
    return;
  }
  const key = keyOf(resolved);
  if (!map.has(key)) {
    map.set(key, asText(raw).trim());
  }
}

// The cut-off of the sibling contract: its constant and its exception list are
// the ones normform.js exports, so a unit the run does not judge owes nothing.
function judged(unit) {
  return unit.started !== null
    ? unit.started >= SINCE
    : !EXEMPT.some((row) => row.unit === unit.name);
}

function startedOf(files) {
  const primary = primaryArtifact(files);
  if (primary.text === null) {
    return null;
  }
  const parsed = parseFrontmatter(primary.text);
  const started = parsed.ok && typeof parsed.fields.started === 'string'
    ? parsed.fields.started.trim()
    : '';
  return DATE.test(started) ? started : null;
}

// One list of slugs, written either as a JSON array or as a comma-separated run
// of bare slugs; the wrapper carries no meaning.
function listOf(raw) {
  const body = asText(raw).trim();
  if (body === '') {
    return [];
  }
  if (body.startsWith('[')) {
    const close = body.indexOf(']');
    if (close !== -1) {
      try {
        const parsed = JSON.parse(body.slice(0, close + 1));
        if (Array.isArray(parsed)) {
          return parsed
            .filter((name) => typeof name === 'string')
            .map((name) => name.trim())
            .filter((name) => name !== '');
        }
      } catch {
        // not JSON; fall through to the comma run
      }
    }
  }
  return body
    .split(',')
    .map((part) => part.trim().replace(/^["']|["']$/g, ''))
    .filter((part) => part !== '');
}

// The declaration of the task graph: the graph parser locates and validates the
// object, this reader takes its top-level `dependsOn` array.
function graphNames(text) {
  const graph = parseGraph(text);
  if (graph.error !== null || typeof graph.json !== 'string') {
    return [];
  }
  try {
    const parsed = JSON.parse(graph.json);
    return Array.isArray(parsed?.dependsOn)
      ? parsed.dependsOn.filter((name) => typeof name === 'string').map((name) => name.trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

// The declaration in the Notes: a `Spec dependsOn:` line, either inside a code
// span the token writes, or followed by one, or bare.
function notesNames(text) {
  const names = [];
  for (const line of asText(text).split(/\r?\n/)) {
    const at = line.indexOf(TOKEN);
    if (at === -1) {
      continue;
    }
    let rest = line.slice(at + TOKEN.length).trim();
    if (rest.startsWith('`')) {
      const close = rest.indexOf('`', 1);
      rest = rest.slice(1, close === -1 ? rest.length : close);
    } else {
      const tick = rest.indexOf('`');
      if (tick !== -1) {
        rest = rest.slice(0, tick);
      }
    }
    names.push(...listOf(rest));
  }
  return names;
}

// A plan writing both carriers declares the union of them.
function declaredNames(text) {
  return new Set([...graphNames(text), ...notesNames(text)]);
}

function unitOf(spec) {
  const text = typeof spec.files.tasks === 'string' ? spec.files.tasks : null;
  const tasks = text === null ? [] : [...parseTasks(text).items.values()].filter(isOpen);
  const outputs = new Map();
  const consumed = new Map();
  for (const task of tasks) {
    for (const raw of task.outputs) {
      addPath(outputs, raw);
    }
    for (const raw of task.files) {
      addPath(consumed, raw);
    }
    for (const raw of task.inputs) {
      addPath(consumed, raw);
    }
  }
  return {
    name: spec.name,
    dir: spec.dir,
    text,
    started: startedOf(spec.files),
    outputs,
    consumed,
  };
}

// One ordered pair, or null: the consumer lists a path the producer outputs, or
// both output the same path. The union of paths is the count the message
// carries; a shared output is the stronger evidence when both kinds match.
function pairOf(consumer, producer) {
  const paths = new Map();
  let shared = false;

  for (const [key, raw] of consumer.outputs) {
    if (producer.outputs.has(key)) {
      shared = true;
      if (!paths.has(key)) {
        paths.set(key, raw);
      }
    }
  }
  for (const [key, raw] of consumer.consumed) {
    for (const outputKey of producer.outputs.keys()) {
      if (covers(outputKey, key)) {
        if (!paths.has(key)) {
          paths.set(key, raw);
        }
        break;
      }
    }
  }

  if (paths.size === 0) {
    return null;
  }
  return {
    kind: shared ? 'shared output' : 'consumed path',
    count: paths.size,
    example: paths.values().next().value,
  };
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  return a.code === b.code ? 0 : a.code < b.code ? -1 : 1;
}

/**
 * Check the ownership relation of every plan under `specsDir`.
 *
 * `target` is the consumer scope: the specification directory or name a
 * targeted run names, whose pairs alone are compared; a run that passes none
 * compares every admitted consumer. A unit the cut-off does not judge yields no
 * finding. Findings land at the consuming plan's `tasks.md`, one per ordered
 * pair, with no line.
 */
export function checkOwnership(options = {}) {
  const given = options !== null && typeof options === 'object' ? options : {};
  const { tree } = given;
  if (tree === null || tree === undefined) {
    return [];
  }
  const specsDir = typeof given.specsDir === 'string' ? given.specsDir : 'specs';
  const target = typeof given.target === 'string' && given.target !== '' ? given.target : null;
  const consumer = target === null
    ? null
    : target.split(/[\\/]/).filter((part) => part !== '').pop() ?? null;

  // An archived or planless specification owns nothing and owes nothing.
  const units = discoverSpecs(tree, specsDir).specs
    .filter((spec) => spec.empty !== true
      && spec.status !== 'archived'
      && typeof spec.files.tasks === 'string')
    .map(unitOf);

  const findings = [];
  for (const unit of units) {
    if (consumer !== null && unit.name !== consumer && unit.dir !== target) {
      continue;
    }
    if (!judged(unit)) {
      continue;
    }
    const declarations = declaredNames(unit.text);
    for (const producer of units) {
      if (producer === unit) {
        continue;
      }
      if (declarations.has(producer.name) || declarations.has(producer.dir)) {
        continue;
      }
      const pair = pairOf(unit, producer);
      if (pair === null) {
        continue;
      }
      findings.push(
        makeFinding(
          'OWNERSHIP_UNDECLARED',
          `${unit.dir}/tasks.md`,
          null,
          `${unit.name} consumes ${pair.count} path${pair.count === 1 ? '' : 's'} that ${producer.name} outputs `
            + `(${pair.kind}: ${pair.example}) and its Spec dependsOn names no such specification`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

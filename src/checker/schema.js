// Lane schema and custom-artifact checker: lane files in, findings out.
//
// The contract is specs/schema-profiles-explore/contracts/data-files.md, "Lane record"
// and "## Errors". The grammar stays the loader's: `parseLane` decides whether a lane
// file is valid and, on failure, gives the reason code and the line. The checker only
// translates that verdict into a finding and, for the three cases the contract makes
// name more than the loader's one line - a cycle (every artifact on it), a duplicate
// (both lines) and a path that leaves the directory (the segment) - it reads the same
// text again to fill the message. It also judges the three things the loader does not:
// the heavy frame set, a custom file artifact with no sections, and the specification's
// own lane (an unknown lane and a required artifact that is absent).
//
// Pure: text in, findings out. It imports no `node:fs`; a caller supplies the lane
// files it read, the specification state and a Tree port for artifact presence.

import { makeFinding } from '../findings.js';
import { FRAME, parseLane, resolveLane } from '../schema.js';
import { parseDocument } from '../yaml.js';

// The lifecycle states in which the review ledger is required: "from the approved state
// onward" (contracts/data-files.md). A skipped archived specification never reaches the
// checker, so the four states a run validates are the whole set it needs.
const REVIEW_REQUIRED = Object.freeze(['approved', 'in-progress', 'done', 'shipped']);

// The code a loader failure maps to. A null reason is the restricted-subset or
// closed-field failure, which the contract calls `SCHEMA_INVALID`; every other reason
// has its own row.
const REASON_CODE = Object.freeze({
  version: 'SCHEMA_VERSION',
  name: 'SCHEMA_BAD_NAME',
  kind: 'SCHEMA_UNKNOWN_KIND',
  duplicate: 'SCHEMA_DUP_ARTIFACT',
  'requires-unknown': 'SCHEMA_REQUIRES_UNKNOWN',
  'requires-self': 'SCHEMA_REQUIRES_SELF',
  'requires-cycle': 'SCHEMA_REQUIRES_CYCLE',
  'path-outside': 'SCHEMA_PATH_OUTSIDE',
});

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

// Where each field sits, the same indentation scan the loader uses: values carry no
// positions, and a finding must name a line.
function positions(text) {
  const top = {};
  const records = [];
  let record = null;
  const lines = String(text).split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const content = raw.trim();
    if (content === '' || content.startsWith('#')) continue;
    const depth = (raw.length - raw.trimStart().length) / 2;
    const at = index + 1;
    if (depth === 0) {
      record = null;
      const colon = content.indexOf(':');
      if (colon !== -1) top[content.slice(0, colon).trim()] = at;
    } else if (depth === 1 && content.startsWith('- ')) {
      record = { at, fields: {} };
      records.push(record);
      const rest = content.slice(2);
      const colon = rest.indexOf(':');
      if (colon !== -1) record.fields[rest.slice(0, colon).trim()] = at;
    } else if (depth === 2 && record !== null) {
      const colon = content.indexOf(':');
      if (colon !== -1) record.fields[content.slice(0, colon).trim()] = at;
    }
  }
  return { top, records };
}

function fieldLine(spots, index, field) {
  const record = spots.records[index];
  if (record === undefined) return 1;
  return record.fields[field] ?? record.at;
}

// The raw artifact entries of a text that parsed, or none. Used only to name the members
// a loader failure did not: the loader itself is the authority on whether the lane is valid.
function recordsOf(text) {
  const parsed = parseDocument(text);
  if (!parsed.ok || !isObject(parsed.value) || !Array.isArray(parsed.value.artifacts)) {
    return [];
  }
  return parsed.value.artifacts;
}

// The ids on one cycle, in order, or null when the edges are acyclic. A self-edge and an
// edge to an undeclared id are skipped: the loader reports those first and on its own.
function cycleMembers(artifacts) {
  const index = new Map();
  artifacts.forEach((artifact, at) => {
    if (isObject(artifact) && typeof artifact.id === 'string') index.set(artifact.id, at);
  });
  const state = new Map();

  function visit(id, stack) {
    state.set(id, 1);
    stack.push(id);
    const artifact = artifacts[index.get(id)];
    const requires = isObject(artifact) && Array.isArray(artifact.requires) ? artifact.requires : [];
    for (const next of requires) {
      if (typeof next !== 'string' || next === id || !index.has(next)) continue;
      if (state.get(next) === 1) {
        return stack.slice(stack.indexOf(next));
      }
      if (state.get(next) !== 2) {
        const hit = visit(next, stack);
        if (hit !== null) return hit;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  }

  for (const id of index.keys()) {
    if (state.get(id) === 2) continue;
    const hit = visit(id, []);
    if (hit !== null) return hit;
  }
  return null;
}

function cycleMessage(text, file) {
  const members = cycleMembers(recordsOf(text));
  if (members === null) return null;
  return `${file} has a requires cycle through ${members.join(' -> ')}`;
}

function duplicateMessage(text, file) {
  const artifacts = recordsOf(text);
  const spots = positions(text);
  const ids = new Map();
  const paths = new Map();
  for (let at = 0; at < artifacts.length; at += 1) {
    const artifact = artifacts[at];
    if (!isObject(artifact)) continue;
    if (typeof artifact.id === 'string') {
      if (ids.has(artifact.id)) {
        const first = ids.get(artifact.id);
        return `${file} declares the artifact ${artifact.id} twice (lines ${fieldLine(spots, first, 'id')} and ${fieldLine(spots, at, 'id')})`;
      }
      ids.set(artifact.id, at);
    }
    if (typeof artifact.path === 'string') {
      if (paths.has(artifact.path)) {
        const first = paths.get(artifact.path);
        return `${file} declares the path ${artifact.path} twice (lines ${fieldLine(spots, first, 'path')} and ${fieldLine(spots, at, 'path')})`;
      }
      paths.set(artifact.path, at);
    }
  }
  return null;
}

function pathMessage(text, file) {
  for (const artifact of recordsOf(text)) {
    if (!isObject(artifact) || typeof artifact.path !== 'string') continue;
    const path = artifact.path;
    let segment = null;
    if (path.startsWith('/')) segment = '/';
    else if (path.includes('\\')) segment = '\\';
    else if (path.split('/').includes('..')) segment = '..';
    if (segment !== null) {
      return `${file} declares the path ${path}, which leaves the specification directory at the ${segment} segment`;
    }
  }
  return null;
}

// The loader's failure as one finding. A typed reason keeps its own code; a null reason
// is `SCHEMA_INVALID`. The three names-everything cases rewrite the loader's one-line
// message with the detail the contract asks for.
function grammarFinding(text, file, error) {
  const code = REASON_CODE[error.reason] ?? 'SCHEMA_INVALID';
  let message = error.message;
  if (error.reason === 'requires-cycle') {
    message = cycleMessage(text, file) ?? message;
  } else if (error.reason === 'duplicate') {
    message = duplicateMessage(text, file) ?? message;
  } else if (error.reason === 'path-outside') {
    message = pathMessage(text, file) ?? message;
  }
  return makeFinding(code, file, error.line, message);
}

// The artifact ids the frozen checker set owns: the heavy frame, plus the light lane's `brief`,
// which `src/checker/brief.js` checks the same way the frame ids have their own checkers. The
// generic custom-artifact rules (absence, no-sections) never apply to an id owned here.
const OWNED_IDS = Object.freeze([...FRAME, 'brief']);

// A `heavy` lane must require every frame artifact, not merely declare it: six records
// with one of them optional does not satisfy it.
function heavyFindings(lane, text, file) {
  if (lane.lane !== 'heavy') return [];
  const spots = positions(text);
  const findings = [];
  for (const id of FRAME) {
    const at = lane.artifacts.findIndex((artifact) => artifact.id === id);
    if (at === -1) {
      findings.push(makeFinding(
        'SCHEMA_HEAVY_INCOMPLETE',
        file,
        spots.top.lane ?? 1,
        `the heavy lane does not declare the frame artifact ${id}`,
      ));
    } else if (lane.artifacts[at].required !== true) {
      findings.push(makeFinding(
        'SCHEMA_HEAVY_INCOMPLETE',
        file,
        fieldLine(spots, at, 'required'),
        `the heavy lane does not require the frame artifact ${id}`,
      ));
    }
  }
  return findings;
}

// A custom `file` artifact that declares no sections is only presence-checked, and the
// contract reports that at warn. A built-in id and a `dir` are ignored: their own
// checkers own them.
function noSectionsFindings(lane, text, file) {
  const spots = positions(text);
  const findings = [];
  lane.artifacts.forEach((artifact, at) => {
    if (artifact.kind !== 'file' || OWNED_IDS.includes(artifact.id) || artifact.sections.length !== 0) {
      return;
    }
    findings.push(makeFinding(
      'SCHEMA_NO_SECTIONS',
      file,
      fieldLine(spots, at, 'sections'),
      `the custom artifact ${artifact.id} declares no sections, so only its presence is checked`,
    ));
  });
  return findings;
}

function absent(tree, dir, artifact) {
  const target = join(dir, artifact.path);
  if (artifact.kind === 'dir') {
    if (!tree.isDir(target)) return true;
    return !tree.list(target).some((name) => name.endsWith('.md') && !tree.isDir(join(target, name)));
  }
  return !tree.exists(target);
}

// A required artifact that is absent. The frozen catalogue owns the absence of intent,
// architecture, contracts, tasks and grill; this checker owns the review ledger (from
// `approved` only) and every custom id, so no specification that passes today starts
// failing. Exported for the lane the specification actually resolved to, which is the
// bundled one when the project declares no lane file of its own.
export function missingFindings({ lane, state, tree, dir }) {
  const findings = [];
  for (const artifact of lane.artifacts) {
    if (artifact.required !== true) continue;
    const custom = !OWNED_IDS.includes(artifact.id);
    const ledger = artifact.id === 'review' && state !== null && REVIEW_REQUIRED.includes(state);
    if (!custom && !ledger) continue;
    if (!absent(tree, dir, artifact)) continue;
    findings.push(makeFinding(
      'SCHEMA_ARTIFACT_MISSING',
      artifact.path,
      null,
      `the required artifact ${artifact.id} is absent at ${artifact.path}`,
    ));
  }
  return findings;
}

function compareFindings(a, b) {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left < right ? -1 : 1;
  }
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return 0;
}

/**
 * Check the declared lanes and the specification's lane.
 *
 * `lanes` is the lane files the caller read, each `{ file, text }`: every lane file is
 * grammar-checked, because a broken one is a project defect even when no specification
 * selects it. `workflow` and `defaultWorkflow` are the fields that select a lane, so an
 * unknown name is reported. `state` is the specification's lifecycle status, which decides
 * whether the review ledger is required. `tree` is the Tree port and `dir` the
 * specification directory its artifact paths are relative to; without a tree the artifact
 * presence is not judged. Returns findings sorted by file, then line (null first), then code.
 */
export function checkSchema(options = {}) {
  const input = isObject(options) ? options : {};
  const lanes = Array.isArray(input.lanes) ? input.lanes : [];
  const state = typeof input.state === 'string' ? input.state : null;
  const tree = input.tree === undefined || input.tree === null ? null : input.tree;
  const dir = typeof input.dir === 'string' ? input.dir : '';

  const findings = [];
  const files = {};

  for (const entry of lanes) {
    if (!isObject(entry)) continue;
    const file = typeof entry.file === 'string' && entry.file !== '' ? entry.file : 'lane.yaml';
    const text = typeof entry.text === 'string' ? entry.text : '';
    const parsed = parseLane(text, file);
    if (parsed.ok) {
      files[parsed.lane.lane] = parsed.lane;
      findings.push(...heavyFindings(parsed.lane, text, file));
      findings.push(...noSectionsFindings(parsed.lane, text, file));
    } else {
      findings.push(grammarFinding(text, file, parsed.error));
    }
  }

  // The lane the specification runs. An unknown name comes from a field, never from the
  // constant default, so an absent configuration is not reported as an unknown lane.
  const resolved = resolveLane({
    workflow: input.workflow,
    defaultWorkflow: input.defaultWorkflow,
    files,
  });
  if (resolved.lane === null && resolved.source !== 'default') {
    findings.push(makeFinding(
      'SCHEMA_UNKNOWN_LANE',
      'intent.md',
      null,
      `the specification selects the lane ${resolved.name}, which no lane file declares`,
    ));
  }

  const selected = resolved.lane === null ? files.heavy ?? null : resolved.lane;
  if (selected !== null && tree !== null) {
    findings.push(...missingFindings({ lane: selected, state, tree, dir }));
  }

  findings.sort(compareFindings);
  return findings;
}

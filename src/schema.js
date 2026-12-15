// Payload schemas and the validator every emitter calls.
//
// The contract is specs/speclevel-mvp/contracts/schemas.md for the seven base
// payloads, and specs/verb-surface/contracts/schemas.md for the `start`, `list` and
// `show` payloads this unit adds beside the plan's: three rows, ten payloads, the
// keys each one where a value is a closed set. Validation never coerces — a number
// where a string is declared is a mismatch, not a repaired payload — and an
// undeclared key is allowed, because forward compatibility is cheap.
//
// A rule is one of the type names ('string', 'number', 'boolean', 'integer',
// 'object', 'array', 'null'), 'string[]', a `/` union such as 'string/null', a
// nested descriptor (the same object shape as a schema) or an array descriptor
// ({ type: 'array', items, minItems }). A nested descriptor may carry
// `nullable: true`, which accepts null beside its own shape — the `next` field of
// `list` and `show` is `{ number, title }` or null. A typed string rule may carry
// a `pattern` and a `format` name for the reason text; the contract names two
// such formats, a decimal string and an ISO date. `closed` on an object rule
// names the allowed values of its keys.
//
// Pure: no filesystem, no process, no console.

import { CliError } from './exit.js';
import { parseDocument } from './yaml.js';

// The eight states of contracts/lifecycle.md, in ordinal order: the base seven keep their order
// around the `done` state this unit adds between `in-progress` and `shipped`. Declared here rather
// than imported from the lifecycle checker: the payload layer owns the payload vocabulary and must
// not depend on a checker module.
const LIFECYCLE_STATES = Object.freeze([
  'draft',
  'grilled',
  'approved',
  'in-progress',
  'done',
  'shipped',
  'archived',
  'superseded',
]);

// A plan task's state comes from its lane: the heavy lane reads the marker (ready, blocked or
// already-implemented) and the light lane reads the brief's `State:` line (open, claimed or done),
// so the closed set holds both vocabularies rather than the heavy one alone.
const PLAN_STATES = Object.freeze([
  'ready',
  'blocked',
  'already-implemented',
  'open',
  'claimed',
  'done',
]);
const RUNSTATE_EVENT_STATES = Object.freeze(['started', 'finished']);
const AMENDMENT_STATES = Object.freeze(['draft', 'approved', 'applied', 'rejected']);
const LANES = Object.freeze(['heavy', 'light']);

// `evidence.task` is a decimal string, and `lifecycle.updated` is an ISO date:
// both are allowed-value rules the contract states outside the plain types.
const DECIMAL_STRING = Object.freeze({
  type: 'string',
  format: 'decimal string',
  pattern: /^\d+$/,
});
const ISO_DATE = Object.freeze({
  type: 'string',
  format: 'YYYY-MM-DD date',
  pattern: /^\d{4}-\d{2}-\d{2}$/,
});

// The execution bundle descriptor, shared by the `bundle` payload and by each task of the `start`
// payload: the same five sections, so a bundle nested in a batch is judged by the same rule as the
// one `context` prints alone.
const BUNDLE_SCHEMA = Object.freeze({
  type: 'object',
  required: ['task', 'requirements', 'architecture', 'contracts', 'files', 'verification'],
  keys: {
    task: 'string',
    requirements: 'array',
    architecture: 'array',
    contracts: 'array',
    files: 'array',
    verification: {
      type: 'object',
      required: ['commands', 'checks'],
      keys: {
        commands: 'array',
        checks: 'array',
      },
    },
  },
});

// The `next` field `list` and `show` print: the plan's task as `{ number, title }`, or null when
// the plan hands out none. A task identifier is a decimal string, the same rule `start` follows.
const NEXT_TASK_SCHEMA = Object.freeze({
  type: 'object',
  nullable: true,
  required: ['number', 'title'],
  keys: {
    number: DECIMAL_STRING,
    title: 'string',
  },
});

export const SCHEMA_NAMES = Object.freeze([
  'report',
  'plan',
  'start',
  'list',
  'show',
  'bundle',
  'evidence',
  'runstate',
  'lifecycle',
  'amendment',
]);

export const SCHEMAS = Object.freeze({
  report: {
    type: 'object',
    required: ['tool', 'version', 'ok', 'checked', 'global', 'summary'],
    keys: {
      tool: 'string',
      version: 'string',
      ok: 'boolean',
      checked: {
        type: 'array',
        items: {
          type: 'object',
          required: ['spec', 'status', 'findings'],
          keys: {
            spec: 'string',
            status: 'string',
            lane: 'string',
            findings: { type: 'array', items: { type: 'object' } },
          },
          closed: { status: LIFECYCLE_STATES },
        },
      },
      global: { type: 'array', items: { type: 'object' } },
      summary: {
        type: 'object',
        required: ['specs', 'tasks', 'critical', 'warn', 'info'],
        keys: {
          specs: 'integer',
          tasks: 'integer',
          critical: 'integer',
          warn: 'integer',
          info: 'integer',
        },
      },
    },
  },

  plan: {
    type: 'object',
    required: ['command', 'spec', 'waves', 'tasks', 'frontier', 'next', 'drifted'],
    keys: {
      command: 'string',
      spec: 'string',
      waves: 'array',
      tasks: {
        type: 'array',
        items: {
          type: 'object',
          required: ['number', 'title', 'wave', 'state', 'blockedBy', 'blockedByOpen', 'writeSet', 'parallelSafe', 'conflictGroup'],
          keys: {
            number: 'integer',
            title: 'string',
            wave: 'integer',
            state: 'string',
            blockedBy: { type: 'array', items: 'integer' },
            blockedByOpen: { type: 'array', items: 'integer' },
            // Sorted, normalised paths from the task's `Files:`, `Outputs:` and `Modifies:` lines;
            // a directory keeps its trailing slash so it covers paths beneath it.
            writeSet: 'string[]',
            // False when the write set contains a shared/generated conflict path or overlaps
            // another task that is not done.
            parallelSafe: 'boolean',
            // Sorted, comma-joined task numbers of the connected component of tasks sharing paths
            // (a task with no conflicts gets its own number as a string).
            conflictGroup: 'string',
          },
          closed: { state: PLAN_STATES },
        },
      },
      frontier: { type: 'array', items: DECIMAL_STRING },
      next: 'string/null',
      drifted: 'array',
    },
  },

  // `start <slug> --json`: the work batch the command opens. The key order below is the order the
  // object is printed in (`contracts/schemas.md`), and a task identifier is a decimal string in
  // `number`, in `blockedBy` and in `next` alike. `wave` is an integer or null, because a wave is a
  // position and not an identifier; an empty batch is the same object with `wave: null`,
  // `tasks: []` and `next: null`.
  start: {
    type: 'object',
    required: ['event', 'command', 'spec', 'status', 'branch', 'wave', 'tasks', 'next'],
    keys: {
      event: 'string',
      command: 'string',
      spec: 'string',
      status: 'string',
      branch: 'string',
      wave: 'integer/null',
      tasks: {
        type: 'array',
        items: {
          type: 'object',
          required: ['number', 'title', 'wave', 'files', 'outputs', 'inputs', 'blockedBy', 'bundle'],
          keys: {
            number: DECIMAL_STRING,
            title: 'string',
            wave: 'integer',
            files: 'string[]',
            outputs: 'string[]',
            inputs: 'string[]',
            blockedBy: { type: 'array', items: DECIMAL_STRING },
            bundle: BUNDLE_SCHEMA,
          },
        },
      },
      next: 'string/null',
    },
    closed: {
      event: ['result'],
      command: ['start'],
      status: ['in-progress'],
    },
  },

  // `list --json`: one element per specification, in name order, with the lane discovery reads, the
  // lifecycle status, the two counts, the plan's `next` and the recorded branch.
  list: {
    type: 'object',
    required: ['event', 'command', 'specs'],
    keys: {
      event: 'string',
      command: 'string',
      specs: {
        type: 'array',
        items: {
          type: 'object',
          required: ['spec', 'lane', 'status', 'done', 'tasks', 'next', 'branch'],
          keys: {
            spec: 'string',
            lane: 'string',
            status: 'string',
            done: 'integer',
            tasks: 'integer',
            next: NEXT_TASK_SCHEMA,
            branch: 'string/null',
          },
          closed: { lane: LANES, status: LIFECYCLE_STATES },
        },
      },
    },
    closed: {
      event: ['result'],
      command: ['list'],
    },
  },

  // `show <slug> --json`: the primary artifact's path and text byte for byte, the contract paths in
  // name order, the four marker counts and the same `next` the `list` object prints.
  show: {
    type: 'object',
    required: ['event', 'command', 'spec', 'artifact', 'text', 'contracts', 'tasks', 'next'],
    keys: {
      event: 'string',
      command: 'string',
      spec: 'string',
      artifact: 'string',
      text: 'string',
      contracts: 'string[]',
      tasks: {
        type: 'object',
        required: ['done', 'claimed', 'open', 'total'],
        keys: {
          done: 'integer',
          claimed: 'integer',
          open: 'integer',
          total: 'integer',
        },
      },
      next: NEXT_TASK_SCHEMA,
    },
    closed: {
      event: ['result'],
      command: ['show'],
    },
  },

  bundle: BUNDLE_SCHEMA,

  evidence: {
    type: 'object',
    required: ['task', 'owner', 'claimedAt', 'claimCommit', 'doneAt', 'files'],
    keys: {
      task: DECIMAL_STRING,
      owner: 'string',
      claimedAt: 'string',
      claimCommit: 'string/null',
      doneAt: 'string/null',
      files: 'string[]',
      // Full changed-path list found at done; optional for records written before the field existed.
      commitPaths: 'string[]',
      // The task's history, optional because a record written before the field existed still reads;
      // the newest five only, so the file does not grow with every release.
      attempts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['owner', 'at', 'outcome'],
          keys: {
            owner: 'string',
            at: 'string',
            outcome: 'string',
            reason: 'string/null',
          },
          closed: { outcome: ['claimed', 'released', 'done'] },
        },
      },
    },
  },

  runstate: {
    type: 'object',
    required: ['command', 'startedAt', 'pid', 'args'],
    keys: {
      command: 'string',
      startedAt: 'string',
      pid: 'integer',
      args: 'string[]',
      events: {
        type: 'array',
        items: {
          type: 'object',
          required: ['event', 'state'],
          keys: {
            event: 'string',
            state: 'string',
          },
          closed: { state: RUNSTATE_EVENT_STATES },
        },
      },
    },
  },

  lifecycle: {
    type: 'object',
    required: ['status', 'updated', 'revision'],
    keys: {
      status: 'string',
      updated: ISO_DATE,
      revision: 'integer',
    },
    closed: { status: LIFECYCLE_STATES },
  },

  amendment: {
    type: 'object',
    required: ['status', 'revision', 'affects', 'evidence'],
    keys: {
      status: 'string',
      revision: 'integer',
      affects: { type: 'array', minItems: 1 },
      evidence: 'string',
    },
    closed: { status: AMENDMENT_STATES },
  },
});

const TYPE_TESTS = Object.freeze({
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  boolean: (value) => typeof value === 'boolean',
  integer: (value) => typeof value === 'number' && Number.isInteger(value),
  object: (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
  array: (value) => Array.isArray(value),
  null: (value) => value === null,
});

function describe(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

// A payload path, rendered for a human: the root is `payload`, a child is
// `parent.key` and an array item is `parent[index]`.
function label(at) {
  return at === '' ? 'payload' : at;
}

function join(at, key) {
  return at === '' ? key : `${at}.${key}`;
}

function show(value) {
  return typeof value === 'string' ? `"${value}"` : String(value);
}

function mismatch(at, text) {
  return { path: at, reason: `${label(at)} ${text}` };
}

// The first mismatch the rule finds, or null when the value matches. The rule is
// applied exactly as declared, so nothing is coerced along the way.
function check(value, rule, at) {
  if (typeof rule === 'string') {
    return checkType(value, rule, at);
  }
  if (rule === null || typeof rule !== 'object') {
    throw new Error(`unknown schema rule: ${String(rule)}`);
  }
  // A nested descriptor may accept null beside its own shape: `list` and `show` declare `next` as
  // `{ number, title }` or null.
  if (rule.nullable === true && value === null) {
    return null;
  }
  if (rule.type === 'object') {
    return checkObject(value, rule, at);
  }
  if (rule.type === 'array') {
    return checkArray(value, rule, at);
  }
  return checkType(value, rule, at);
}

function checkType(value, rule, at) {
  const type = typeof rule === 'string' ? rule : rule.type;
  if (type.includes('/')) {
    for (const part of type.split('/')) {
      if (checkType(value, part, at) === null) {
        return null;
      }
    }
    return mismatch(at, `is declared ${type}, found ${describe(value)}`);
  }
  if (type === 'string[]') {
    if (!Array.isArray(value)) {
      return mismatch(at, `is declared string[], found ${describe(value)}`);
    }
    for (let index = 0; index < value.length; index += 1) {
      if (typeof value[index] !== 'string') {
        return mismatch(`${at}[${index}]`, `is declared string, found ${describe(value[index])}`);
      }
    }
    return null;
  }
  const test = TYPE_TESTS[type];
  if (test === undefined) {
    throw new Error(`unknown schema rule: ${type}`);
  }
  if (!test(value)) {
    return mismatch(at, `is declared ${type}, found ${describe(value)}`);
  }
  if (typeof rule === 'object' && rule.pattern !== undefined && !rule.pattern.test(value)) {
    return mismatch(at, `is not a ${rule.format}`);
  }
  return null;
}

function checkObject(value, rule, at) {
  if (!TYPE_TESTS.object(value)) {
    return mismatch(at, `is declared object, found ${describe(value)}`);
  }
  for (const key of rule.required ?? []) {
    if (!Object.hasOwn(value, key)) {
      return mismatch(join(at, key), 'is required but missing');
    }
  }
  for (const [key, child] of Object.entries(rule.keys ?? {})) {
    if (!Object.hasOwn(value, key)) {
      continue;
    }
    const childAt = join(at, key);
    const problem = check(value[key], child, childAt);
    if (problem !== null) {
      return problem;
    }
    const allowed = rule.closed?.[key];
    if (allowed !== undefined && !allowed.includes(value[key])) {
      return mismatch(childAt, `is not one of ${allowed.join(', ')} (found ${show(value[key])})`);
    }
  }
  return null;
}

function checkArray(value, rule, at) {
  if (!Array.isArray(value)) {
    return mismatch(at, `is declared array, found ${describe(value)}`);
  }
  if (rule.minItems !== undefined && value.length < rule.minItems) {
    const items = rule.minItems === 1 ? 'item' : 'items';
    return mismatch(at, `must hold at least ${rule.minItems} ${items}, found ${value.length}`);
  }
  if (rule.items !== undefined) {
    for (let index = 0; index < value.length; index += 1) {
      const problem = check(value[index], rule.items, `${at}[${index}]`);
      if (problem !== null) {
        return problem;
      }
    }
  }
  return null;
}

/**
 * Validate a payload against the schema of its name.
 *
 * Returns `{ ok: true }`, or `{ ok: false, reason, path }` where `reason` is one
 * sentence and `path` is the dotted path of the first mismatch. An unknown
 * schema name is a programmer error, so it throws instead of reporting.
 */
export function validate(name, value) {
  if (!Object.hasOwn(SCHEMAS, name)) {
    throw new Error(`unknown payload schema: ${name}`);
  }
  const problem = check(value, SCHEMAS[name], '');
  if (problem === null) {
    return { ok: true };
  }
  return { ok: false, reason: problem.reason, path: problem.path };
}

/**
 * The payload, or `E_INTERNAL` naming the reason and the path: a malformed
 * payload is the tool's defect, never the caller's, so it exits 2.
 */
export function assertValid(name, value) {
  const result = validate(name, value);
  if (result.ok) {
    return value;
  }
  const where = result.path === '' ? '<root>' : result.path;
  throw new CliError('E_INTERNAL', `${result.reason} at ${where}`);
}

// ---------------------------------------------------------------------------
// Lane loader: the schema a data file declares, and the lane a run uses.
//
// The contract is specs/schema-profiles-explore/contracts/data-files.md. `parseLane` reads the text a
// reader already read; `resolveLane` picks one of the already-parsed lanes. Neither touches a file, a
// process or the console: text in, objects out, and every failure is a value carrying the line and,
// where the contract distinguishes them, the reason the checker maps to its own finding.
// ---------------------------------------------------------------------------

// The six artifact ids every specification owns, in the order the frame is declared. A constant in
// code, never a value read from a data file, so editing a lane cannot weaken the guarantee.
export const FRAME = Object.freeze(['intent', 'architecture', 'contracts', 'tasks', 'grill', 'review']);

const LANE_VERSION = '1';
const LANE_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const LANE_KINDS = Object.freeze(['file', 'dir']);
const RECORD_KEYS = Object.freeze(['id', 'path', 'kind', 'required', 'requires', 'sections']);
const RECORD_REQUIRED = Object.freeze(['id', 'path', 'kind', 'required', 'requires']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The name a file promises to carry: its base name without `.yaml`.
function laneBaseName(file) {
  const parts = String(file).split(/[\\/]/);
  const name = parts[parts.length - 1];
  return name.endsWith('.yaml') ? name.slice(0, -'.yaml'.length) : name;
}

function laneFailure(line, message, reason) {
  return { ok: false, error: { line, message, reason: reason ?? null } };
}

// Where each field sits. The parser returns values without positions, and a finding must name a line,
// so this scan reads indentation and keys only - a document that parsed under the subset is regular
// enough for that.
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

// The first record whose edge closes a requires cycle, or null. A self-edge is skipped on purpose:
// `requires-self` owns it and reports it once, so a one-record cycle is never reported twice.
function cycleRecord(artifacts) {
  const index = new Map(artifacts.map((artifact, at) => [artifact.id, at]));
  const open = new Set();
  const done = new Set();

  function visit(at) {
    open.add(artifacts[at].id);
    for (const id of artifacts[at].requires) {
      if (id === artifacts[at].id || !index.has(id)) continue;
      const next = index.get(id);
      if (open.has(id)) return at;
      if (!done.has(id)) {
        const hit = visit(next);
        if (hit !== null) return hit;
      }
    }
    open.delete(artifacts[at].id);
    done.add(artifacts[at].id);
    return null;
  }

  for (let at = 0; at < artifacts.length; at += 1) {
    if (done.has(artifacts[at].id)) continue;
    const hit = visit(at);
    if (hit !== null) return hit;
  }
  return null;
}

/**
 * The lane a file's text declares, or `{ ok: false, error: { line, message, reason } }`.
 *
 * The text must be the restricted YAML map of the contract: `version: 1`, `lane` equal to the file's
 * base name, and a list of closed records. `reason` is `version`, `name`, `kind`, `duplicate`,
 * `requires-unknown`, `requires-self`, `requires-cycle` or `path-outside` where the contract
 * distinguishes the case, and null otherwise.
 */
export function parseLane(text, file) {
  const where = file === undefined || file === null ? '<lane>' : String(file);

  const parsed = parseDocument(text);
  if (!parsed.ok) {
    return laneFailure(parsed.error.line, parsed.error.message);
  }
  const spots = positions(text);
  const doc = parsed.value;
  if (!isObject(doc)) {
    return laneFailure(1, `${where} must contain a map`);
  }

  if (doc.version !== LANE_VERSION) {
    return laneFailure(spots.top.version ?? 1, `${where} must declare version 1`, 'version');
  }
  if (typeof doc.lane !== 'string' || !LANE_NAME.test(doc.lane)) {
    return laneFailure(spots.top.lane ?? 1, `${where} declares a lane that is not a lane id`, 'name');
  }
  const base = laneBaseName(where);
  if (!LANE_NAME.test(base)) {
    return laneFailure(spots.top.lane ?? 1, `${where} carries a base name that is not a lane id`, 'name');
  }
  if (doc.lane !== base) {
    return laneFailure(
      spots.top.lane ?? 1,
      `${where} declares the lane ${doc.lane}, which is not its own base name`,
      'name',
    );
  }
  if (!Array.isArray(doc.artifacts)) {
    return laneFailure(spots.top.artifacts ?? 1, `${where} carries no artifacts list`);
  }

  const artifacts = [];
  const ids = new Map();
  const paths = new Map();

  for (let at = 0; at < doc.artifacts.length; at += 1) {
    const record = doc.artifacts[at];
    if (!isObject(record)) {
      return laneFailure(fieldLine(spots, at, 'id'), `${where} carries a record that is not a map`);
    }
    for (const key of Object.keys(record)) {
      if (!RECORD_KEYS.includes(key)) {
        return laneFailure(fieldLine(spots, at, key), `${where} carries the unknown field ${key}`);
      }
    }
    for (const key of RECORD_REQUIRED) {
      if (!Object.hasOwn(record, key)) {
        return laneFailure(fieldLine(spots, at, 'id'), `${where} record ${at} is missing ${key}`);
      }
    }
    if (typeof record.id !== 'string' || !LANE_NAME.test(record.id)) {
      return laneFailure(fieldLine(spots, at, 'id'), `${where} declares an artifact id that is not a lane id`);
    }
    if (ids.has(record.id)) {
      return laneFailure(
        fieldLine(spots, at, 'id'),
        `${where} declares the artifact ${record.id} twice`,
        'duplicate',
      );
    }
    if (typeof record.path !== 'string') {
      return laneFailure(fieldLine(spots, at, 'path'), `${where} declares a non-string path`);
    }
    if (record.path.startsWith('/') || record.path.includes('\\') || record.path.split('/').includes('..')) {
      return laneFailure(
        fieldLine(spots, at, 'path'),
        `${where} declares the path ${record.path}, which leaves the specification directory`,
        'path-outside',
      );
    }
    if (paths.has(record.path)) {
      return laneFailure(
        fieldLine(spots, at, 'path'),
        `${where} declares the path ${record.path} twice`,
        'duplicate',
      );
    }
    if (!LANE_KINDS.includes(record.kind)) {
      return laneFailure(
        fieldLine(spots, at, 'kind'),
        `${where} declares the kind ${record.kind}, which is neither file nor dir`,
        'kind',
      );
    }
    if (record.required !== 'true' && record.required !== 'false') {
      return laneFailure(
        fieldLine(spots, at, 'required'),
        `${where} declares a required value that is not a boolean`,
      );
    }
    if (!Array.isArray(record.requires) || record.requires.some((id) => typeof id !== 'string')) {
      return laneFailure(
        fieldLine(spots, at, 'requires'),
        `${where} declares requires that is not a list of ids`,
      );
    }
    const sections = record.sections === undefined ? [] : record.sections;
    if (!Array.isArray(sections) || sections.some((title) => typeof title !== 'string')) {
      return laneFailure(
        fieldLine(spots, at, 'sections'),
        `${where} declares sections that is not a list of strings`,
      );
    }

    ids.set(record.id, at);
    paths.set(record.path, at);
    artifacts.push({
      id: record.id,
      path: record.path,
      kind: record.kind,
      required: record.required === 'true',
      requires: [...record.requires],
      sections: [...sections],
    });
  }

  for (let at = 0; at < artifacts.length; at += 1) {
    for (const id of artifacts[at].requires) {
      if (id === artifacts[at].id) {
        return laneFailure(
          fieldLine(spots, at, 'requires'),
          `${where} artifact ${id} requires itself`,
          'requires-self',
        );
      }
      if (!ids.has(id)) {
        return laneFailure(
          fieldLine(spots, at, 'requires'),
          `${where} artifact ${artifacts[at].id} requires the undeclared ${id}`,
          'requires-unknown',
        );
      }
    }
  }

  const closed = cycleRecord(artifacts);
  if (closed !== null) {
    return laneFailure(
      fieldLine(spots, closed, 'requires'),
      `${where} has a requires cycle through ${artifacts[closed].id}`,
      'requires-cycle',
    );
  }

  return { ok: true, lane: { lane: doc.lane, file: where, artifacts } };
}

/**
 * The lane in force: the `workflow` frontmatter field, then `defaultWorkflow`, then `heavy`.
 *
 * `files` is the already-parsed lanes, keyed by lane name, and is never read from disk: a name
 * matching none of them answers `lane: null`, which is the report of an unresolved lane rather than
 * an attempt to create one. The answer names the chosen `name` and the `source` that decided it
 * (`frontmatter`, `config` or `default`); an empty string counts as absent at either level.
 */
export function resolveLane({ workflow, defaultWorkflow, files } = {}) {
  const parsed = isObject(files) ? files : {};

  let source = 'default';
  let name = 'heavy';
  if (typeof defaultWorkflow === 'string' && defaultWorkflow !== '') {
    source = 'config';
    name = defaultWorkflow;
  }
  if (typeof workflow === 'string' && workflow !== '') {
    source = 'frontmatter';
    name = workflow;
  }

  const lane = parsed[name];
  return { name, source, lane: lane === undefined ? null : lane };
}

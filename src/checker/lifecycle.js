// Lifecycle checker: the frontmatter block at the top of the primary artifact of
// the lane — `intent.md` for a heavy specification, `brief.md` for a light one.
//
// Pure: text in, findings out. The module touches no filesystem, process or
// console and never throws on any input. The eight states, their order and the
// per-state field requirements are those of contracts/lifecycle.md.
//
// The task set is optional: a caller that has already parsed `tasks.md` (the
// pipeline does) passes it, and a specification whose every task is done while
// its status is still `in-progress` is reported as a status drift — the work is
// finished but `close` has not run. A `done` specification is the closed state
// and produces nothing. Without a task set a pure run judges the frontmatter
// alone and never drifts.
//
// A field with an empty value (`branch:` with nothing after it) is unset, the
// same meaning `parseFrontmatter` gives it and the same meaning the transition
// guard gives it: the state is present, the value is null.

import { readFileSync } from 'node:fs';

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

// Ordinal order: the index IS the ordinal. `done` sits between `in-progress` and
// `shipped`, the state `close` writes.
export const LIFECYCLE_STATES = Object.freeze([
  'draft',
  'grilled',
  'approved',
  'in-progress',
  'done',
  'shipped',
  'archived',
  'superseded',
]);

export const VERDICTS = Object.freeze(['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);

export const SHA_PATTERN = /^[0-9a-f]{7,40}$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const STATES_REQUIRING_BRANCH = new Set(['in-progress', 'shipped']);
const DATE_FIELDS = Object.freeze(['started', 'updated', 'archived']);

// The two fields the approver is recorded in (`contracts/lifecycle.md`, "The approval").
export const ATTESTATION_FIELDS = Object.freeze(['agreed_by', 'agreed_at']);

// The shipped grandfather list (`contracts/lifecycle.md`, "The grandfather"). A build without the file
// exempts nothing rather than refusing to run, exactly as the start lock reads it.
const GRANDFATHER_URL = new URL('../lifecycle/grandfathered.json', import.meta.url);

let grandfatherData;

/**
 * The ordinal of a lifecycle state, `0..7`, or `null` when the value is not one
 * of the eight.
 */
export function stateOrdinal(state) {
  const index = LIFECYCLE_STATES.indexOf(state);
  return index === -1 ? null : index;
}

/**
 * Whether `to` is a strictly later state than `from`. False when either side is
 * unknown, and false for a transition to the current state (a no-op, not a
 * move).
 */
export function isForward(from, to) {
  const fromOrdinal = stateOrdinal(from);
  const toOrdinal = stateOrdinal(to);
  if (fromOrdinal === null || toOrdinal === null) {
    return false;
  }
  return toOrdinal > fromOrdinal;
}

// The 1-based line of every `key:` line of the leading block. A later duplicate
// key keeps its first position and takes its last line, matching the value that
// `parseFrontmatter` keeps. Only called once the block is known to be closed.
function fieldLines(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const positions = new Map();
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === '---') {
      break;
    }
    const colon = line.indexOf(':');
    if (colon === -1) {
      continue;
    }
    const key = line.slice(0, colon).trim();
    if (key === '') {
      continue;
    }
    positions.set(key, index + 1);
  }
  return positions;
}

export function checkLifecycle(options = {}) {
  const { text, file = 'intent.md', specNames, tasks } = options ?? {};
  const source = typeof text === 'string' ? text : '';
  const parsed = parseFrontmatter(source);

  // A file without a closed block has one defect, not six: everything below
  // depends on the block.
  if (!parsed.ok) {
    return [
      makeFinding(
        'LIFECYCLE_NO_FRONTMATTER',
        file,
        1,
        `${file} does not start with a closed frontmatter block`,
      ),
    ];
  }

  const fields = parsed.fields;
  const positions = fieldLines(source);

  const valueOf = (key) => (Object.hasOwn(fields, key) ? fields[key] : undefined);
  const isSet = (key) => {
    const value = valueOf(key);
    return value !== undefined && value !== '';
  };
  const lineOf = (key) => (positions.has(key) ? positions.get(key) : null);

  const findings = [];
  const status = valueOf('status');

  if (stateOrdinal(status) === null) {
    const message =
      status === undefined
        ? `${file} has no "status" field`
        : `status "${status}" is not one of the eight lifecycle states`;
    findings.push(makeFinding('LIFECYCLE_UNKNOWN_STATUS', file, lineOf('status'), message));
  }

  if (STATES_REQUIRING_BRANCH.has(status) && !isSet('branch')) {
    findings.push(
      makeFinding(
        'LIFECYCLE_NO_BRANCH',
        file,
        lineOf('branch'),
        `status "${status}" requires a non-empty "branch" field`,
      ),
    );
  }

  if (status === 'shipped') {
    if (!isSet('shipped') || !SHA_PATTERN.test(valueOf('shipped'))) {
      findings.push(
        makeFinding(
          'LIFECYCLE_NO_COMMIT',
          file,
          lineOf('shipped'),
          'status "shipped" requires a commit sha in the "shipped" field',
        ),
      );
    }
  } else if (status === 'archived' && isSet('shipped') && !SHA_PATTERN.test(valueOf('shipped'))) {
    // An archived specification may have been shipped or abandoned, so the sha
    // is optional there — but when it is written it must still be a sha.
    findings.push(
      makeFinding(
        'LIFECYCLE_NO_COMMIT',
        file,
        lineOf('shipped'),
        '"shipped" on an archived specification is not a commit sha',
      ),
    );
  }

  if (status === 'superseded') {
    const target = valueOf('superseded_by');
    if (target === undefined || target === '') {
      findings.push(
        makeFinding(
          'LIFECYCLE_NO_SUPERSEDED_BY',
          file,
          lineOf('superseded_by'),
          'status "superseded" requires a non-empty "superseded_by" field',
        ),
      );
    } else if (Array.isArray(specNames) && !specNames.includes(target)) {
      // The names come from the caller: a pure checker cannot scan the tree for
      // itself, so without the list only presence can be checked.
      findings.push(
        makeFinding(
          'LIFECYCLE_NO_SUPERSEDED_BY',
          file,
          lineOf('superseded_by'),
          `"superseded_by" names no specification: "${target}"`,
        ),
      );
    }
  }

  for (const key of DATE_FIELDS) {
    if (!isSet(key)) {
      if (key === 'updated') {
        findings.push(
          makeFinding('LIFECYCLE_BAD_DATE', file, lineOf(key), `${file} has no "updated" field`),
        );
      }
      continue;
    }
    if (!DATE_PATTERN.test(valueOf(key))) {
      findings.push(
        makeFinding(
          'LIFECYCLE_BAD_DATE',
          file,
          lineOf(key),
          `"${key}" is not a YYYY-MM-DD date: "${valueOf(key)}"`,
        ),
      );
    }
  }

  if (isSet('verdict') && !VERDICTS.includes(valueOf('verdict'))) {
    findings.push(
      makeFinding(
        'LIFECYCLE_UNKNOWN_VERDICT',
        file,
        lineOf('verdict'),
        `verdict "${valueOf('verdict')}" is not APPROVED, CHANGES REQUESTED or BLOCKED`,
      ),
    );
  }

  if (isSet('blockers') && !/^\d+$/.test(valueOf('blockers'))) {
    findings.push(
      makeFinding(
        'LIFECYCLE_BAD_BLOCKERS',
        file,
        lineOf('blockers'),
        `blockers "${valueOf('blockers')}" is not a non-negative integer`,
      ),
    );
  }

  // `source:` holds the request the specification was written from, so a later reader compares a
  // criterion against the words it answers. The field is context, not a gate: a specification
  // written before it existed carries no field and reports nothing, while a field an author left
  // empty is a placeholder.
  if (Object.hasOwn(fields, 'source') && fields.source === '') {
    findings.push(
      makeFinding(
        'SOURCE_MISSING',
        file,
        lineOf('source'),
        'the "source" field is empty; paste the request it was written from, verbatim',
      ),
    );
  }

  const doneTasks = driftTaskCount(status, tasks);
  if (doneTasks !== null) {
    findings.push(
      makeFinding(
        'LIFECYCLE_STATUS_DRIFT',
        file,
        null,
        `every one of the ${doneTasks} tasks is done while the status is ${status}`,
      ),
    );
  }

  findings.sort(compareFindings);
  return findings;
}

// The shipped grandfather table, read once and cached. `null` for a build that ships no file.
export function attestationGrandfather() {
  if (grandfatherData === undefined) {
    try {
      grandfatherData = JSON.parse(readFileSync(GRANDFATHER_URL, 'utf8'));
    } catch {
      grandfatherData = null;
    }
  }
  return grandfatherData;
}

function isoDate(value) {
  return typeof value === 'string' && DATE_PATTERN.test(value.trim()) ? value.trim() : null;
}

/**
 * True when `unit` is exempt from the attestation finding.
 *
 * A row excuses a unit only while it is valid: the unit is named in the list, its own `started`
 * matches the row's and is not later than the cut-off, and the unit carries no attestation field. A
 * unit rewritten with its record is a dead row, which is what makes the list shrink by itself and
 * never grow to excuse a unit written after the rule.
 */
export function isAttestationGrandfathered({ unit, started = null, attested = false } = {}) {
  if (typeof unit !== 'string' || unit.trim() === '' || attested === true) {
    return false;
  }
  const table = attestationGrandfather();
  const since = isoDate(table === null || table === undefined ? null : table.since);
  if (since === null || !Array.isArray(table.units)) {
    return false;
  }
  const row = table.units.find((entry) => entry !== null && typeof entry === 'object' && entry.unit === unit);
  if (row === undefined) {
    return false;
  }
  const rowStarted = isoDate(row.started);
  if (rowStarted === null || rowStarted > since) {
    return false;
  }
  return isoDate(started) === rowStarted;
}

/**
 * The attestation rule of the aligned lifecycle: a status of `approved` or later must carry who
 * approved it and the date, and a state that claims an approval without the record is
 * `LIFECYCLE_NO_ATTESTATION` at `critical` (`contracts/lifecycle.md`, "The approval").
 *
 * This entry point sits beside `checkLifecycle` rather than inside it because the exemption needs the
 * unit's directory name and its `started` date, which the twelve field checks are not given; the
 * pipeline passes both. A file without a closed block is the frontmatter checker's finding alone.
 */
export function checkAttestation({ text, file = 'intent.md', unit = null, started = null } = {}) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  if (!parsed.ok) {
    return [];
  }

  const fields = parsed.fields;
  const status = fields.status;
  const ordinal = stateOrdinal(status);
  if (ordinal === null || ordinal < stateOrdinal('approved')) {
    return [];
  }

  const isSet = (key) => typeof fields[key] === 'string' && fields[key].trim() !== '';
  const missing = ATTESTATION_FIELDS.filter((key) => !isSet(key));
  if (missing.length === 0) {
    return [];
  }
  if (isAttestationGrandfathered({ unit, started, attested: ATTESTATION_FIELDS.some(isSet) })) {
    return [];
  }

  return [
    makeFinding(
      'LIFECYCLE_NO_ATTESTATION',
      file,
      null,
      `status "${status}" requires ${ATTESTATION_FIELDS.join(', ')}; missing ${missing.join(', ')}`,
    ),
  ];
}

/**
 * The number of tasks a status drift covers, or `null` when there is none: the
 * status is still `in-progress` and the task set holds at least one task, every
 * one of them marked `x`. A `done` status is the closed state and never drifts;
 * an empty set is vacuous truth, not a disagreement, and a `~` or ` ` task —
 * manual or not — is work that is not done.
 */
function driftTaskCount(status, tasks) {
  if (tasks === null || tasks === undefined || typeof tasks !== 'object') {
    return null;
  }
  const order = Array.isArray(tasks.order) ? tasks.order : null;
  const items = tasks.items instanceof Map ? tasks.items : null;
  if (order === null || items === null || order.length === 0) {
    return null;
  }
  if (stateOrdinal(status) !== stateOrdinal('in-progress')) {
    return null;
  }
  for (const number of order) {
    const task = items.get(number);
    if (task === undefined || task.marker !== 'x') {
      return null;
    }
  }
  return order.length;
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const byLine = compareLines(a.line, b.line);
  if (byLine !== 0) {
    return byLine;
  }
  if (a.code === b.code) {
    return 0;
  }
  return a.code < b.code ? -1 : 1;
}

function compareLines(a, b) {
  const left = a === null || a === undefined ? null : a;
  const right = b === null || b === undefined ? null : b;
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return -1;
  }
  if (right === null) {
    return 1;
  }
  return left - right;
}

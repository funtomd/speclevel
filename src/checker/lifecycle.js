// Lifecycle checker: the frontmatter block at the top of the primary artifact of
// the lane — `intent.md` for a heavy specification, `brief.md` for a light one.
//
// Pure: text in, findings out. The module touches no filesystem, process or
// console and never throws on any input. The seven states, their order and the
// per-state field requirements are those of contracts/lifecycle.md.
//
// A field with an empty value (`branch:` with nothing after it) is unset, the
// same meaning `parseFrontmatter` gives it and the same meaning the transition
// guard gives it: the state is present, the value is null.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

// Ordinal order: the index IS the ordinal.
export const LIFECYCLE_STATES = Object.freeze([
  'draft',
  'grilled',
  'approved',
  'in-progress',
  'shipped',
  'archived',
  'superseded',
]);

export const VERDICTS = Object.freeze(['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);

export const SHA_PATTERN = /^[0-9a-f]{7,40}$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const STATES_REQUIRING_BRANCH = new Set(['in-progress', 'shipped']);
const DATE_FIELDS = Object.freeze(['started', 'updated', 'archived']);

/**
 * The ordinal of a lifecycle state, `0..6`, or `null` when the value is not one
 * of the seven.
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
  const { text, file = 'intent.md', specNames } = options ?? {};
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
        : `status "${status}" is not one of the seven lifecycle states`;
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

  findings.sort(compareFindings);
  return findings;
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

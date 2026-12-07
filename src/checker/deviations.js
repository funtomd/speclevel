// Deviation checker: the lane boundary of `deviations.md`.
//
// Pure: text in, findings out. The entry grammar lives in `src/amend.js`, which
// already marks a contract path or a requirement identifier inside an entry;
// this module turns those marks into findings.
//
// A deviation records an implementation choice inside an existing contract and
// changes nothing a caller observes. One that names a contract path or a
// requirement identifier did change observable behaviour, so it belongs to the
// amendment lane and is `DEVIATION_OUT_OF_LANE` at warn, at the line of the
// mention.

import { parseDeviations } from '../amend.js';
import { makeFinding } from '../findings.js';

/**
 * Check one `deviations.md` text.
 *
 * Every entry that names a contract path or a requirement identifier yields one
 * `DEVIATION_OUT_OF_LANE` at the line of its first mention; a clean entry, one
 * that records a choice and its reason alone, produces nothing. The result is
 * sorted by line, then code.
 */
export function checkDeviations({ text, file = 'deviations.md' } = {}) {
  const name = typeof file === 'string' && file !== '' ? file : 'deviations.md';
  const source = typeof text === 'string' ? text : '';
  const findings = [];

  for (const entry of parseDeviations(source, name)) {
    for (const error of entry.errors) {
      if (error.code !== 'DEVIATION_OUT_OF_LANE') {
        continue;
      }
      findings.push(makeFinding(error.code, name, error.line ?? null, error.message));
    }
  }

  findings.sort(compareFindings);
  return findings;
}

function compareFindings(a, b) {
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) {
      return -1;
    }
    if (right === null) {
      return 1;
    }
    return left - right;
  }
  if (a.code === b.code) {
    return 0;
  }
  return a.code < b.code ? -1 : 1;
}
